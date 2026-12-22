import * as THREE from 'three';
import { CELL_WORLD_SIZE, type NaturalPond } from '../core';
import {
  SEA_WATER_Y,
  WORLD_EXTENT_MAX,
  WORLD_EXTENT_MIN,
  evaluatePondBasinElevation,
  evaluatePondFieldForPond,
  evaluateTerrainElevation,
} from './islandBuilder';
import {
  MAX_LANTERN_LIGHTS,
  type QuackSharedUniforms,
} from './quackShader';

/** Sunk naturally beneath meadow `y = 0` inside the carved pond basin (`f = 0.42`). */
export const WATER_SURFACE_Y = -0.14;
const MAX_DUCK_WAKES = 24;
const MAX_DUCK_SHADOWS = 8;

interface ActiveWake {
  x: number;
  z: number;
  age: number;
  duration: number;
  maxRadius: number;
  active: boolean;
}

const SHARED_POND_SHADER_UTILS = /* glsl */ `
float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

float smoothNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash12(i), hash12(i + vec2(1.0, 0.0)), u.x),
    mix(hash12(i + vec2(0.0, 1.0)), hash12(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

// Synchronized with quackShader.ts computeCloudShadowCover so clouds sweep seamlessly over land & water
float computePondCloudCover(vec2 worldXZ, float timeSec, float daylight, float twilightWarmth) {
  float dayMask = smoothstep(0.28, 0.85, daylight) * (1.0 - clamp(twilightWarmth, 0.0, 1.0) * 0.55);
  if (dayMask <= 0.002) return 0.0;
  vec2 p1 = worldXZ * 0.052 - vec2(timeSec * 0.022, timeSec * 0.016);
  vec2 p2 = worldXZ * 0.098 - vec2(timeSec * 0.036, timeSec * 0.025) + vec2(13.7, -8.3);
  float c = smoothNoise(p1) * 0.64 + smoothNoise(p2) * 0.36;
  return smoothstep(0.55, 0.84, c) * dayMask;
}

float computePondMistFactor(vec3 worldPos, vec4 fogBounds, vec4 fogParams, float timeSec) {
  float northMargin = fogParams.x;
  float northFade   = max(0.01, fogParams.y);
  float southMargin = fogParams.z;
  float southFade   = max(0.01, fogParams.w);
  float tNorthX = clamp((fogBounds.x - northMargin - worldPos.x) / northFade, 0.0, 1.5);
  float tNorthZ = clamp((fogBounds.z - northMargin - worldPos.z) / northFade, 0.0, 1.5);
  float tSouthX = clamp((worldPos.x - (fogBounds.y + southMargin)) / southFade, 0.0, 1.5);
  float tSouthZ = clamp((worldPos.z - (fogBounds.w + southMargin)) / southFade, 0.0, 1.5);
  float fx = max(tNorthX, tSouthX);
  float fz = max(tNorthZ, tSouthZ);
  float rawDist = length(vec2(fx, fz));
  if (rawDist <= 0.0001) return 0.0;
  if (rawDist >= 1.12) return 1.0;
  float wisp = (smoothNoise(worldPos.xz * 0.085 + vec2(timeSec * 0.005, -timeSec * 0.004)) - 0.5) * 0.14;
  float modulated = rawDist + wisp * smoothstep(0.02, 0.42, rawDist) * (1.0 - smoothstep(0.86, 1.12, rawDist));
  return smoothstep(0.0, 1.0, modulated);
}

float samplePondShadow(
  highp sampler2DShadow smap,
  mat4 shadowVP,
  float shadowEnabled,
  float shadowStrength,
  float shadowMapRes,
  float shadowQuality,
  vec3 worldPos
) {
  if (shadowEnabled < 0.5 || shadowStrength <= 0.001) return 1.0;
  vec4 shadowClip = shadowVP * vec4(worldPos + vec3(0.0, 0.018, 0.0), 1.0);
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

  float res = max(512.0, shadowMapRes);
  float texel = 1.0 / res;
  float cmpDepth = refDepth - 0.00055;

  if (shadowQuality < 0.5) {
    return texture(smap, vec3(shadowUv, cmpDepth));
  }

  float accum = texture(smap, vec3(shadowUv, cmpDepth)) * 0.28;
  accum += texture(smap, vec3(shadowUv + vec2( 1.10,  0.46) * texel, cmpDepth)) * 0.18;
  accum += texture(smap, vec3(shadowUv + vec2(-0.46,  1.10) * texel, cmpDepth)) * 0.18;
  accum += texture(smap, vec3(shadowUv + vec2(-1.10, -0.46) * texel, cmpDepth)) * 0.18;
  accum += texture(smap, vec3(shadowUv + vec2( 0.46, -1.10) * texel, cmpDepth)) * 0.18;
  return accum;
}
`;

const POND_BASIN_VERTEX_SHADER = /* glsl */ `
attribute float aPondField;

varying vec3 vWorldPos;
varying vec3 vWorldNormal;
varying float vPondField;

void main() {
  vPondField = aPondField;
  vec4 worldPos4 = modelMatrix * vec4(position, 1.0);
  vWorldPos = worldPos4.xyz;
  vWorldNormal = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * worldPos4;
}
`;

const POND_BASIN_FRAGMENT_SHADER = /* glsl */ `
layout(location = 0) out vec4 outColor;

uniform float uTime;
uniform vec3 uLightDir;
uniform float uDaylight;
uniform float uTwilightWarmth;
uniform float uWarmGlow;

uniform int uLanternCount;
uniform vec4 uLanternPosRadius[${MAX_LANTERN_LIGHTS}];
uniform vec4 uLanternColorIntensity[${MAX_LANTERN_LIGHTS}];

uniform highp sampler2DShadow uShadowMap;
uniform mat4 uShadowVPMatrix;
uniform float uShadowEnabled;
uniform float uShadowStrength;
uniform float uShadowMapRes;
uniform float uShadowQuality;

uniform vec4 uFogBounds;
uniform vec3 uFogColor;
uniform vec3 uFogColorSrgb;
uniform vec4 uFogParams;

varying vec3 vWorldPos;
varying vec3 vWorldNormal;
varying float vPondField;

${SHARED_POND_SHADER_UTILS}

void main() {
  vec3 minFloor = vec3(18.0 / 255.0, 22.0 / 255.0, 23.0 / 255.0);
  vec3 maxCeil  = vec3(0.965, 0.960, 0.945);

  float f = vPondField;
  vec2 p = vWorldPos.xz;
  float nMacro = smoothNoise(p * 1.65);
  float nBank = smoothNoise(p * 3.8 + vec2(17.3, -9.1));

  // Subtle organic band warping so bank edges & shore transitions never look like concentric rings
  float fWarp = f + (nMacro - 0.5) * 0.028 + (nBank - 0.5) * 0.014;

  // Crisp, tight river-stone waterline collar hugging the turquoise pond (zero wide muddy halo!)
  float edgeAlpha = smoothstep(0.34, 0.40, fWarp);
  if (edgeAlpha <= 0.004) discard;

  float mist = computePondMistFactor(vWorldPos, uFogBounds, uFogParams, uTime);
  if (mist >= 0.992) {
    outColor = vec4(clamp(uFogColorSrgb, minFloor, maxCeil), edgeAlpha);
    return;
  }

  float nPebbleA = smoothNoise(p * 9.5 + vec2(-5.2, 11.7));
  float nPebbleB = smoothNoise(p * 16.0 + vec2(23.1, 4.9));

  // Hand-painted natural river-bank progression:
  // Earthy loam & dappled slate-buff river pebbles -> damp wet shore -> clear shallow shelf -> deep silt
  vec3 warmEarth   = vec3(0.660, 0.610, 0.470);
  vec3 riverLoam   = vec3(0.555, 0.515, 0.400);
  vec3 pebbleLight = vec3(0.725, 0.712, 0.655);
  vec3 pebbleDark  = vec3(0.435, 0.475, 0.485);
  vec3 wetShore    = vec3(0.425, 0.410, 0.335);
  vec3 shallowBed  = vec3(0.455, 0.540, 0.500);
  vec3 deepBed     = vec3(0.135, 0.355, 0.465);

  // 1. Tight river-earth & mottled stone-pebble rim hugging the waterline (f ~ 0.25..0.52)
  vec3 bankBase = mix(riverLoam, warmEarth, smoothstep(0.26, 0.78, nBank));
  float pebbleSpot = smoothstep(0.56, 0.82, nPebbleA * 0.62 + nPebbleB * 0.38);
  float darkCobble = smoothstep(0.62, 0.86, (1.0 - nPebbleA) * 0.55 + nPebbleB * 0.45);
  vec3 shoreCol = mix(bankBase, pebbleLight, pebbleSpot * 0.68);
  shoreCol = mix(shoreCol, pebbleDark, darkCobble * 0.48);
  vec3 col = shoreCol;

  // 2. Damp waterline darkening right where water laps the bank (f ~ 0.36..0.50)
  float wetBand = smoothstep(0.35, 0.42, f) * (1.0 - smoothstep(0.48, 0.68, f));
  col = mix(col, mix(wetShore, shoreCol * 0.74, 0.42), wetBand * 0.62);

  // 3. Submerged sunlit shallow pebble shelf -> cool silt deep basin (f > 0.43)
  float subShallow = smoothstep(0.42, 0.70, f);
  vec3 subCol = mix(shallowBed, pebbleLight * 0.84, pebbleSpot * 0.46);
  col = mix(col, subCol, subShallow * 0.74);
  col = mix(col, deepBed, smoothstep(0.68, 1.18, f) * 0.94);

  // Studio painterly directional + hemisphere lighting (harmonized with quackShader.ts)
  vec3 nWorld = normalize(vWorldNormal);
  float ndl = max(0.0, dot(nWorld, normalize(uLightDir)));
  float shadow = mix(1.0, samplePondShadow(uShadowMap, uShadowVPMatrix, uShadowEnabled, uShadowStrength, uShadowMapRes, uShadowQuality, vWorldPos), uShadowStrength);

  float directLit = ndl * shadow;
  float dayShade = mix(0.74, 1.05, clamp(directLit * 0.86 + 0.20, 0.0, 1.0));
  vec3 dayColor = col * dayShade;
  dayColor = mix(dayColor * vec3(0.84, 0.93, 0.94), dayColor, mix(0.45, 1.0, shadow));

  vec3 duskColor = col * vec3(0.86, 0.74, 0.66) * mix(0.68, 1.0, directLit * 0.75 + 0.25);
  vec3 nightColor = col * vec3(0.32, 0.44, 0.53) * mix(0.84, 1.0, ndl * 0.5 + 0.5);

  vec3 lit = mix(nightColor, dayColor, uDaylight);
  lit = mix(lit, duskColor, uTwilightWarmth * 0.72);

  if (shadow > 0.05) {
    float basinCloud = computePondCloudCover(vWorldPos.xz, uTime, uDaylight, uTwilightWarmth);
    if (basinCloud > 0.002) {
      float cloudShade = basinCloud * 0.48 * smoothstep(0.05, 0.85, shadow);
      lit = mix(lit, lit * vec3(0.74, 0.84, 0.92), cloudShade);
    }
  }

  // Warm dusk/night lantern pools illuminating the bank & pebbles
  if (uWarmGlow > 0.01 && uLanternCount > 0) {
    float pool = 0.0;
    for (int i = 0; i < ${MAX_LANTERN_LIGHTS}; i++) {
      if (i >= uLanternCount) break;
      vec4 lp = uLanternPosRadius[i];
      vec2 dXZ = lp.xz - vWorldPos.xz;
      float maxR = max(0.1, lp.w);
      if (abs(dXZ.x) > maxR || abs(dXZ.y) > maxR) continue;
      float d = length(dXZ);
      float nd = clamp(1.0 - d / maxR, 0.0, 1.0);
      pool += nd * sqrt(nd) * uLanternColorIntensity[i].w;
    }
    float warmT = (1.0 - exp(-pool * 1.05)) * uWarmGlow;
    lit = mix(lit, lit * vec3(1.24, 1.04, 0.74) + vec3(0.16, 0.11, 0.045), clamp(warmT * 0.78, 0.0, 0.78));
  }

  if (mist > 0.0001) {
    lit = mix(lit, uFogColorSrgb, mist);
  }

  outColor = vec4(clamp(lit, minFloor, maxCeil), edgeAlpha);
}
`;

const POND_WATER_VERTEX_SHADER = /* glsl */ `
attribute float aPondDepth;

varying vec3 vWorldPos;
varying vec3 vViewNormal;
varying float vPondDepth;

void main() {
  vPondDepth = aPondDepth;
  vec4 worldPos4 = modelMatrix * vec4(position, 1.0);
  vWorldPos = worldPos4.xyz;
  vec3 worldNormal = vec3(0.0, 1.0, 0.0);
  vViewNormal = normalize((viewMatrix * vec4(worldNormal, 0.0)).xyz);
  gl_Position = projectionMatrix * viewMatrix * worldPos4;
}
`;

const POND_WATER_FRAGMENT_SHADER = /* glsl */ `
layout(location = 0) out vec4 outColor;

uniform float uTime;
uniform float uDaylight;
uniform float uTwilightWarmth;
uniform float uWarmGlow;
uniform float uHighlight;
uniform float uIsSea;

uniform int uWakeCount;
uniform vec4 uWakes[${MAX_DUCK_WAKES}];

uniform int uDuckCount;
uniform vec4 uDucks[${MAX_DUCK_SHADOWS}];

uniform int uLanternCount;
uniform vec4 uLanternPosRadius[${MAX_LANTERN_LIGHTS}];
uniform vec4 uLanternColorIntensity[${MAX_LANTERN_LIGHTS}];

uniform highp sampler2DShadow uShadowMap;
uniform mat4 uShadowVPMatrix;
uniform float uShadowEnabled;
uniform float uShadowStrength;
uniform float uShadowMapRes;
uniform float uShadowQuality;

uniform vec4 uFogBounds;
uniform vec3 uFogColor;
uniform vec3 uFogColorSrgb;
uniform vec4 uFogParams;

varying vec3 vWorldPos;
varying vec3 vViewNormal;
varying float vPondDepth;

${SHARED_POND_SHADER_UTILS}

void main() {
  vec3 minFloor = vec3(18.0 / 255.0, 22.0 / 255.0, 23.0 / 255.0);
  vec3 maxCeil  = vec3(0.965, 0.960, 0.945);

  // Early-out on opaque misted sea channel pixels: skips 100% of dual wave noise, shadows & foam!
  float mist = computePondMistFactor(vWorldPos, uFogBounds, uFogParams, uTime);
  if (uIsSea > 0.5 && mist >= 0.992) {
    outColor = vec4(clamp(uFogColorSrgb, minFloor, maxCeil), 1.0);
    return;
  }

  // Subtle slow wind-driven water surface ripples (organic dual scrolling wave field)
  float rippleScale = (uIsSea > 0.5) ? 0.55 : 1.0;
  vec2 wUv1 = vWorldPos.xz * 1.45 * rippleScale + vec2(uTime * 0.18, uTime * 0.12);
  vec2 wUv2 = vWorldPos.xz * 2.35 * rippleScale + vec2(-uTime * 0.14, uTime * 0.20);
  float n1 = smoothNoise(wUv1);
  float n2 = smoothNoise(wUv2);
  float windRipple = (n1 * 0.6 + n2 * 0.4) - 0.5;

  // For natural ponds, discard strictly outside the curved organic shoreline & feather cleanly
  float rawDepth = vPondDepth + windRipple * ((uIsSea > 0.5) ? 0.045 : 0.026);
  if (uIsSea < 0.5 && rawDepth <= 0.002) discard;
  if (mist >= 0.992) {
    float edgeFeatherMist = smoothstep(0.0, 0.125, rawDepth);
    float depthOpacityMist = mix(0.64, 0.95, smoothstep(0.06, 0.72, clamp(rawDepth, 0.0, 1.0)));
    outColor = vec4(clamp(uFogColorSrgb, minFloor, maxCeil), clamp(edgeFeatherMist * depthOpacityMist, 0.0, 0.96));
    return;
  }

  // Crisp, inviting jewel turquoise -> clear cerulean -> rich deep pond sapphire-teal
  vec3 dayBank      = vec3(0.455, 0.815, 0.810);
  vec3 dayShallow   = vec3(0.285, 0.725, 0.805);
  vec3 dayMid       = vec3(0.175, 0.575, 0.725);
  vec3 dayDeep      = vec3(0.105, 0.415, 0.585);
  vec3 daySheen     = vec3(0.815, 0.965, 0.980);

  vec3 duskBank     = vec3(0.320, 0.575, 0.665);
  vec3 duskShallow  = vec3(0.220, 0.495, 0.640);
  vec3 duskMid      = vec3(0.155, 0.380, 0.555);
  vec3 duskDeep     = vec3(0.105, 0.275, 0.455);
  vec3 duskSheen    = vec3(0.955, 0.765, 0.555);

  vec3 nightBank    = vec3(0.155, 0.340, 0.475);
  vec3 nightShallow = vec3(0.118, 0.295, 0.460);
  vec3 nightMid     = vec3(0.088, 0.228, 0.388);
  vec3 nightDeep    = vec3(0.064, 0.165, 0.315);
  vec3 nightSheen   = vec3(0.320, 0.515, 0.695);

  vec3 bankCol    = mix(nightBank, dayBank, uDaylight);
  vec3 shallowCol = mix(nightShallow, dayShallow, uDaylight);
  vec3 midCol     = mix(nightMid, dayMid, uDaylight);
  vec3 deepCol    = mix(nightDeep, dayDeep, uDaylight);
  vec3 sheenCol   = mix(nightSheen, daySheen, uDaylight);

  bankCol    = mix(bankCol, duskBank, uTwilightWarmth * 0.78);
  shallowCol = mix(shallowCol, duskShallow, uTwilightWarmth * 0.78);
  midCol     = mix(midCol, duskMid, uTwilightWarmth * 0.78);
  deepCol    = mix(deepCol, duskDeep, uTwilightWarmth * 0.78);
  sheenCol   = mix(sheenCol, duskSheen, uTwilightWarmth * 0.72);

  // Smooth water depth color absorption
  float depth = clamp(rawDepth, 0.0, 1.0);
  vec3 waterCol = mix(bankCol, shallowCol, smoothstep(0.0, 0.22, depth));
  waterCol = mix(waterCol, midCol, smoothstep(0.16, 0.54, depth));
  waterCol = mix(waterCol, deepCol, smoothstep(0.48, 0.94, depth));

  if (uIsSea > 0.5) {
    vec3 deepSea = deepCol * vec3(0.76, 0.88, 0.98);
    waterCol = mix(waterCol, deepSea, smoothstep(0.55, 0.98, depth) * 0.68);

    // Subtle sunlit turquoise shallow-cove clarity right off the sandy SE shore
    float coveShallow = (1.0 - smoothstep(0.02, 0.30, depth)) * smoothstep(-0.02, 0.05, vPondDepth);
    vec3 coveGlow = mix(bankCol, sheenCol, 0.28);
    waterCol = mix(waterCol, coveGlow, coveShallow * 0.24 * (0.42 + 0.58 * uDaylight));

    // Dual shoreward-rolling coastal surf bands (primary inner swash + softer outer wave crest)
    float shoreNoise = smoothNoise(vWorldPos.xz * 1.75 + vec2(uTime * 0.18, -uTime * 0.14));
    float fineLace = smoothNoise(vWorldPos.xz * 4.2 + vec2(-uTime * 0.24, uTime * 0.19));
    float surgeOffset = (shoreNoise - 0.5) * 0.045;
    float surfDepth = vPondDepth + surgeOffset;

    float innerBand = (1.0 - smoothstep(0.005, 0.135, surfDepth)) * smoothstep(-0.04, 0.012, surfDepth);
    float innerWave = sin(uTime * 1.48 + surfDepth * 26.0 + shoreNoise * 3.4);
    float innerFoam = innerBand * smoothstep(0.18, 0.80, shoreNoise * 0.56 + fineLace * 0.26 + innerWave * 0.34 + 0.18);

    float outerBand = smoothstep(0.08, 0.16, surfDepth) * (1.0 - smoothstep(0.20, 0.36, surfDepth));
    float outerWave = sin(uTime * 1.15 + surfDepth * 19.5 + shoreNoise * 2.6 + 1.8);
    float outerCrest = outerBand * smoothstep(0.46, 0.90, outerWave * 0.58 + shoreNoise * 0.42) * smoothstep(0.32, 0.78, fineLace);

    vec3 seaFoamCol = mix(bankCol, sheenCol, 0.80);
    float totalFoam = clamp(innerFoam * 0.62 + outerCrest * 0.34, 0.0, 0.62);
    waterCol = mix(waterCol, seaFoamCol, totalFoam);

    // Gentle offshore rolling swell & day/dusk/moonlight horizon shimmer
    float seaSwell = smoothNoise(vWorldPos.xz * 0.26 + vec2(-uTime * 0.085, uTime * 0.065));
    float swellRidge = smoothstep(0.54, 0.84, seaSwell) * smoothstep(0.16, 0.58, depth);
    float seaCrest = smoothstep(0.09, 0.28, windRipple) * smoothstep(0.15, 0.55, depth);
    float sunGlint = smoothstep(0.58, 0.88, seaSwell * 0.58 + n1 * 0.42) * smoothstep(0.14, 0.52, depth);
    float glintWeight = mix(0.13, 0.20, uDaylight) + uTwilightWarmth * 0.08;
    waterCol = mix(waterCol, sheenCol, clamp(seaCrest * 0.24 + swellRidge * 0.10 + sunGlint * glintWeight, 0.0, 0.42));
  }

  // Trees & buildings cast soft shadows onto the water surface (synchronized with pop-free uShadowStrength)
  float pondShadow = mix(1.0, samplePondShadow(uShadowMap, uShadowVPMatrix, uShadowEnabled, uShadowStrength, uShadowMapRes, uShadowQuality, vWorldPos), uShadowStrength);

  if (uIsSea < 0.5) {
    vec2 cUvA = vWorldPos.xz * 2.55 + vec2(uTime * 0.19, -uTime * 0.15);
    vec2 cUvB = vWorldPos.xz * 3.25 + vec2(-uTime * 0.16, uTime * 0.22);
    float caustA = 1.0 - abs(smoothNoise(cUvA) * 2.0 - 1.0);
    float caustB = 1.0 - abs(smoothNoise(cUvB) * 2.0 - 1.0);
    float causticWeb = pow(clamp(caustA * caustB, 0.0, 1.0), 2.1);
    float shallowShelfMask = smoothstep(0.04, 0.18, depth) * (1.0 - smoothstep(0.42, 0.82, depth));
    float causticStrength = causticWeb * shallowShelfMask * uDaylight * mix(0.20, 1.0, pondShadow);
    waterCol = mix(waterCol, mix(bankCol, sheenCol, 0.72), clamp(causticStrength * 0.44, 0.0, 0.36));

    float shallowEdge = (1.0 - smoothstep(0.02, 0.20, depth)) * smoothstep(0.0, 0.04, depth);
    float shoreRipple = smoothNoise(vWorldPos.xz * 3.8 + vec2(uTime * 0.32, -uTime * 0.24));
    float foamShimmer = shallowEdge * smoothstep(0.44, 0.84, shoreRipple + 0.15 * sin(uTime * 1.95 - depth * 28.0));
    waterCol = mix(waterCol, mix(bankCol, sheenCol, 0.74), foamShimmer * 0.48);

    float waveCrest = smoothstep(0.11, 0.30, windRipple) * smoothstep(0.09, 0.36, depth);
    waterCol = mix(waterCol, sheenCol, waveCrest * 0.34 * mix(0.22, 1.0, uDaylight) * mix(0.22, 1.0, pondShadow));
  }

  vec3 shadedWater = mix(waterCol * vec3(0.62, 0.72, 0.80), deepCol * 0.74, 0.28);
  waterCol = mix(shadedWater, waterCol, pondShadow);

  // Soft drifting cloud shadows sweeping continuously across ponds & SE coastal water
  if (pondShadow > 0.05) {
    float waterCloud = computePondCloudCover(vWorldPos.xz, uTime, uDaylight, uTwilightWarmth);
    if (waterCloud > 0.002) {
      float cloudShade = waterCloud * 0.44 * smoothstep(0.05, 0.85, pondShadow);
      waterCol = mix(waterCol, mix(waterCol * vec3(0.74, 0.84, 0.93), deepCol * 0.84, 0.24), cloudShade);
    }
  }

  for (int i = 0; i < ${MAX_DUCK_SHADOWS}; i++) {
    if (i >= uDuckCount) break;
    vec4 duck = uDucks[i];
    vec2 dOff = vWorldPos.xz - (duck.xy + vec2(-0.06, 0.08));
    float ell = length(vec2(dOff.x * 0.95, dOff.y * 1.12));
    float softShad = 1.0 - smoothstep(0.10, 0.36, ell);
    waterCol = mix(waterCol, deepCol * 0.68, softShad * 0.55);
  }

  float wakeSoft = 0.0;
  for (int i = 0; i < ${MAX_DUCK_WAKES}; i++) {
    if (i >= uWakeCount) break;
    vec4 wk = uWakes[i];
    float age = clamp(wk.z, 0.0, 1.0);
    float eased = 1.0 - (1.0 - age) * (1.0 - age);
    float outerR = mix(0.14, wk.w, eased);
    float dist = length(vWorldPos.xz - wk.xy);

    float wobble = (n2 - 0.5) * 0.07;
    float dRing = abs((dist + wobble) - outerR);
    float gauss = exp(-(dRing * dRing) / 0.0045);
    float env = smoothstep(0.0, 0.16, age) * (1.0 - age) * (1.0 - age);
    wakeSoft = max(wakeSoft, gauss * env * 0.65);
  }
  waterCol = mix(waterCol, sheenCol, clamp(wakeSoft * 0.40, 0.0, 0.30) * smoothstep(0.05, 0.24, depth));

  if (uWarmGlow > 0.01 && uLanternCount > 0) {
    float waterPool = 0.0;
    for (int i = 0; i < ${MAX_LANTERN_LIGHTS}; i++) {
      if (i >= uLanternCount) break;
      vec4 lp = uLanternPosRadius[i];
      vec2 dXZ = lp.xz - vWorldPos.xz;
      float maxR = max(0.1, lp.w * 1.05);
      if (abs(dXZ.x) > maxR || abs(dXZ.y) > maxR) continue;
      vec4 lc = uLanternColorIntensity[i];
      float d = length(dXZ);
      float nd = clamp(1.0 - d / maxR, 0.0, 1.0);
      waterPool += nd * sqrt(nd) * lc.w;
    }
    float refl = smoothstep(0.05, 0.82, waterPool * uWarmGlow) * (0.80 + 0.34 * n1);
    vec3 warmRefl = mix(vec3(0.78, 0.61, 0.37), vec3(0.94, 0.80, 0.54), refl);
    waterCol = mix(waterCol, warmRefl, clamp(refl * 0.62, 0.0, 0.64));
  }

  if (uHighlight > 0.001) {
    float shimmer = 0.5 + 0.5 * sin(uTime * 3.2 + (vWorldPos.x + vWorldPos.z) * 2.4);
    vec3 aquaWhite = vec3(0.80, 0.97, 1.0);
    waterCol = mix(waterCol, aquaWhite, uHighlight * (0.18 + 0.12 * shimmer));
  }

  if (mist > 0.0001) {
    waterCol = mix(waterCol, uFogColorSrgb, mist);
  }

  waterCol = clamp(waterCol, minFloor, maxCeil);

  float outAlpha = 1.0;
  if (uIsSea < 0.5) {
    float edgeFeather = smoothstep(0.0, 0.085, rawDepth);
    float depthOpacity = mix(0.66, 0.95, smoothstep(0.05, 0.65, depth));
    outAlpha = clamp(edgeFeather * depthOpacity, 0.0, 0.96);
  }

  outColor = vec4(waterCol, outAlpha);
}
`;

export class PondWaterSystem {
  public readonly group = new THREE.Group();
  private readonly basinMaterial: THREE.ShaderMaterial;
  private readonly material: THREE.ShaderMaterial;
  private readonly highlightMaterial: THREE.ShaderMaterial;
  private readonly hoverMaterial: THREE.ShaderMaterial;
  private readonly seaMaterial: THREE.ShaderMaterial;
  private seaMesh: THREE.Mesh | null = null;
  private seaGeo: THREE.BufferGeometry | null = null;
  private highlightedPondId: string | null = null;
  private hoveredPondId: string | null = null;
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly wakes: ActiveWake[] = [];
  private readonly wakeUniformArray: THREE.Vector4[] = [];
  private readonly duckUniformArray: THREE.Vector4[] = [];

  constructor(sharedUniforms: QuackSharedUniforms) {
    this.group.name = 'NaturalPondsWater';

    for (let i = 0; i < MAX_DUCK_WAKES; i += 1) {
      this.wakes.push({
        x: 0,
        z: 0,
        age: 0,
        duration: 2.6,
        maxRadius: 0.78,
        active: false,
      });
      this.wakeUniformArray.push(new THREE.Vector4(0, 0, 1, 0.78));
    }
    for (let i = 0; i < MAX_DUCK_SHADOWS; i += 1) {
      this.duckUniformArray.push(new THREE.Vector4(-999, -999, 0, 0));
    }

    this.basinMaterial = new THREE.ShaderMaterial({
      name: 'QuackPondBasin',
      glslVersion: THREE.GLSL3,
      transparent: true,
      depthTest: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -2,
      uniforms: {
        uTime: sharedUniforms.uTime,
        uLightDir: sharedUniforms.uLightDir,
        uDaylight: sharedUniforms.uDaylight,
        uTwilightWarmth: sharedUniforms.uTwilightWarmth,
        uWarmGlow: sharedUniforms.uWarmGlow,
        uLanternCount: sharedUniforms.uLanternCount,
        uLanternPosRadius: sharedUniforms.uLanternPosRadius,
        uLanternColorIntensity: sharedUniforms.uLanternColorIntensity,
        uShadowMap: sharedUniforms.uShadowMap,
        uShadowVPMatrix: sharedUniforms.uShadowVPMatrix,
        uShadowEnabled: sharedUniforms.uShadowEnabled,
        uShadowStrength: sharedUniforms.uShadowStrength,
        uShadowMapRes: sharedUniforms.uShadowMapRes,
        uShadowQuality: sharedUniforms.uShadowQuality,
        uFogBounds: sharedUniforms.uFogBounds,
        uFogColor: sharedUniforms.uFogColor,
        uFogColorSrgb: sharedUniforms.uFogColorSrgb,
        uFogParams: sharedUniforms.uFogParams,
      },
      vertexShader: POND_BASIN_VERTEX_SHADER,
      fragmentShader: POND_BASIN_FRAGMENT_SHADER,
    });

    this.material = new THREE.ShaderMaterial({
      name: 'QuackPondWater',
      glslVersion: THREE.GLSL3,
      transparent: true,
      depthTest: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
      uniforms: {
        uTime: sharedUniforms.uTime,
        uDaylight: sharedUniforms.uDaylight,
        uTwilightWarmth: sharedUniforms.uTwilightWarmth,
        uWarmGlow: sharedUniforms.uWarmGlow,
        uHighlight: { value: 0 },
        uIsSea: { value: 0 },
        uWakeCount: { value: 0 },
        uWakes: { value: this.wakeUniformArray },
        uDuckCount: { value: 0 },
        uDucks: { value: this.duckUniformArray },
        uLanternCount: sharedUniforms.uLanternCount,
        uLanternPosRadius: sharedUniforms.uLanternPosRadius,
        uLanternColorIntensity: sharedUniforms.uLanternColorIntensity,
        uShadowMap: sharedUniforms.uShadowMap,
        uShadowVPMatrix: sharedUniforms.uShadowVPMatrix,
        uShadowEnabled: sharedUniforms.uShadowEnabled,
        uShadowStrength: sharedUniforms.uShadowStrength,
        uShadowMapRes: sharedUniforms.uShadowMapRes,
        uShadowQuality: sharedUniforms.uShadowQuality,
        uFogBounds: sharedUniforms.uFogBounds,
        uFogColor: sharedUniforms.uFogColor,
        uFogColorSrgb: sharedUniforms.uFogColorSrgb,
        uFogParams: sharedUniforms.uFogParams,
      },
      vertexShader: POND_WATER_VERTEX_SHADER,
      fragmentShader: POND_WATER_FRAGMENT_SHADER,
    });

    // Same program, shared uniform objects — only the highlight strength differs
    this.highlightMaterial = new THREE.ShaderMaterial({
      name: 'QuackPondWater_Selected',
      glslVersion: THREE.GLSL3,
      transparent: true,
      depthTest: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
      uniforms: { ...this.material.uniforms, uHighlight: { value: 1 } },
      vertexShader: POND_WATER_VERTEX_SHADER,
      fragmentShader: POND_WATER_FRAGMENT_SHADER,
    });
    this.hoverMaterial = new THREE.ShaderMaterial({
      name: 'QuackPondWater_Hovered',
      glslVersion: THREE.GLSL3,
      transparent: true,
      depthTest: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
      uniforms: { ...this.material.uniforms, uHighlight: { value: 0.52 } },
      vertexShader: POND_WATER_VERTEX_SHADER,
      fragmentShader: POND_WATER_FRAGMENT_SHADER,
    });

    this.seaMaterial = new THREE.ShaderMaterial({
      name: 'QuackSeaWater_SE',
      glslVersion: THREE.GLSL3,
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
      uniforms: {
        ...this.material.uniforms,
        uHighlight: { value: 0 },
        uIsSea: { value: 1 },
        uWakeCount: { value: 0 },
        uDuckCount: { value: 0 },
      },
      vertexShader: POND_WATER_VERTEX_SHADER,
      fragmentShader: POND_WATER_FRAGMENT_SHADER,
    });

    this.rebuildSeaWater();
  }

  private materialForPond(pondId: string): THREE.ShaderMaterial {
    if (this.highlightedPondId !== null && pondId === this.highlightedPondId) {
      return this.highlightMaterial;
    }
    if (this.hoveredPondId !== null && pondId === this.hoveredPondId) {
      return this.hoverMaterial;
    }
    return this.material;
  }

  private syncPondMaterials(): void {
    for (const child of this.group.children) {
      const mesh = child as THREE.Mesh;
      if (!mesh.isMesh || !mesh.name.startsWith('PondWater_')) continue;
      const pondId = mesh.name.slice('PondWater_'.length);
      mesh.material = this.materialForPond(pondId);
    }
  }

  /** Swaps the selected pond's water onto the aqua-white highlight material. */
  public setHighlightedPond(pondId: string | null): void {
    if (this.highlightedPondId === pondId) return;
    this.highlightedPondId = pondId;
    this.syncPondMaterials();
  }

  /** Softly illuminates a hovered pond's water surface without overriding selection. */
  public setHoveredPond(pondId: string | null): void {
    if (this.hoveredPondId === pondId) return;
    this.hoveredPondId = pondId;
    this.syncPondMaterials();
  }

  public rebuildPonds(ponds: readonly NaturalPond[]): void {
    this.clearMeshes();

    // High-res `0.14u` local pond grid eliminates polygonal shoreline chords on curved basins!
    const subStep = 0.14;
    for (const pond of ponds) {
      if (pond.cells.length === 0) continue;

      let xStart: number;
      let xEnd: number;
      let zStart: number;
      let zEnd: number;

      if (pond.shape) {
        const reach =
          (pond.shape.baseRadius * 1.28) / Math.max(0.72, pond.shape.aspect) * 1.40 + 0.45;
        xStart = pond.shape.centerX - reach;
        xEnd = pond.shape.centerX + reach;
        zStart = pond.shape.centerZ - reach;
        zEnd = pond.shape.centerZ + reach;
      } else {
        let minR = Number.POSITIVE_INFINITY;
        let maxR = Number.NEGATIVE_INFINITY;
        let minC = Number.POSITIVE_INFINITY;
        let maxC = Number.NEGATIVE_INFINITY;
        for (const c of pond.cells) {
          if (c.row < minR) minR = c.row;
          if (c.row > maxR) maxR = c.row;
          if (c.col < minC) minC = c.col;
          if (c.col > maxC) maxC = c.col;
        }
        xStart = minC * CELL_WORLD_SIZE - 1.5;
        xEnd = (maxC + 1) * CELL_WORLD_SIZE + 1.5;
        zStart = minR * CELL_WORLD_SIZE - 1.5;
        zEnd = (maxR + 1) * CELL_WORLD_SIZE + 1.5;
      }

      const cols = Math.max(2, Math.round((xEnd - xStart) / subStep));
      const rows = Math.max(2, Math.round((zEnd - zStart) / subStep));
      const dx = (xEnd - xStart) / cols;
      const dz = (zEnd - zStart) / rows;
      const vCols = cols + 1;
      const vRows = rows + 1;

      const fieldGrid = new Float32Array(vCols * vRows);
      const basinPositions = new Float32Array(vCols * vRows * 3);
      const waterPositions = new Float32Array(vCols * vRows * 3);
      const depths = new Float32Array(vCols * vRows);

      for (let rz = 0; rz < vRows; rz += 1) {
        const wz = zStart + rz * dz;
        for (let cx = 0; cx < vCols; cx += 1) {
          const wx = xStart + cx * dx;
          const idx = rz * vCols + cx;
          const f = evaluatePondFieldForPond(pond, wx, wz);
          fieldGrid[idx] = f;

          const basinY = evaluatePondBasinElevation(f);
          basinPositions[idx * 3] = wx;
          basinPositions[idx * 3 + 1] = basinY;
          basinPositions[idx * 3 + 2] = wz;

          waterPositions[idx * 3] = wx;
          waterPositions[idx * 3 + 1] = WATER_SURFACE_Y;
          waterPositions[idx * 3 + 2] = wz;

          // Smooth depth `[0, 1]`: exact waterline at f = 0.42 -> deep center (Large reaches 1.0)
          depths[idx] = Math.max(-0.22, Math.min(1.0, (f - 0.415) / 0.96));
        }
      }

      const basinIndices: number[] = [];
      const waterIndices: number[] = [];
      for (let rz = 0; rz < rows; rz += 1) {
        for (let cx = 0; cx < cols; cx += 1) {
          const a = rz * vCols + cx;
          const b = (rz + 1) * vCols + cx;
          const c = (rz + 1) * vCols + (cx + 1);
          const d = rz * vCols + (cx + 1);

          const maxF = Math.max(
            fieldGrid[a]!,
            fieldGrid[b]!,
            fieldGrid[c]!,
            fieldGrid[d]!,
          );
          if (maxF >= 0.08) {
            basinIndices.push(a, b, c, a, c, d);
          }
          if (maxF >= 0.34) {
            waterIndices.push(a, b, c, a, c, d);
          }
        }
      }

      if (basinIndices.length > 0) {
        const basinGeo = new THREE.BufferGeometry();
        basinGeo.setAttribute('position', new THREE.BufferAttribute(basinPositions, 3));
        basinGeo.setAttribute('aPondField', new THREE.BufferAttribute(fieldGrid, 1));
        basinGeo.setIndex(basinIndices);
        basinGeo.computeVertexNormals();
        basinGeo.computeBoundingBox();
        basinGeo.computeBoundingSphere();

        const basinMesh = new THREE.Mesh(basinGeo, this.basinMaterial);
        basinMesh.name = `PondBasin_${pond.id}`;
        basinMesh.renderOrder = 1;
        this.group.add(basinMesh);
        this.geometries.push(basinGeo);
      }

      if (waterIndices.length > 0) {
        const waterGeo = new THREE.BufferGeometry();
        waterGeo.setAttribute('position', new THREE.BufferAttribute(waterPositions, 3));
        waterGeo.setAttribute('aPondDepth', new THREE.BufferAttribute(depths, 1));
        waterGeo.setIndex(waterIndices);
        waterGeo.computeVertexNormals();
        waterGeo.computeBoundingBox();
        waterGeo.computeBoundingSphere();

        const waterMesh = new THREE.Mesh(waterGeo, this.materialForPond(pond.id));
        waterMesh.name = `PondWater_${pond.id}`;
        waterMesh.renderOrder = 2;
        this.group.add(waterMesh);
        this.geometries.push(waterGeo);
      }
    }
  }

  public spawnWake(x: number, z: number, maxRadius = 0.74, duration = 2.6): void {
    let chosen: ActiveWake | undefined = this.wakes.find((w) => !w.active);
    if (!chosen) {
      let oldestAge = -1;
      for (const w of this.wakes) {
        const norm = w.age / w.duration;
        if (norm > oldestAge) {
          oldestAge = norm;
          chosen = w;
        }
      }
    }
    if (!chosen) return;
    chosen.x = x;
    chosen.z = z;
    chosen.age = 0;
    chosen.duration = duration;
    chosen.maxRadius = maxRadius;
    chosen.active = true;
  }

  public setDuckPositions(
    ducks: readonly { readonly x: number; readonly z: number }[],
  ): void {
    const count = Math.min(ducks.length, MAX_DUCK_SHADOWS);
    this.material.uniforms.uDuckCount!.value = count;
    for (let i = 0; i < count; i += 1) {
      const d = ducks[i]!;
      this.duckUniformArray[i]!.set(d.x, d.z, 0, 0);
    }
  }

  public update(dtSeconds: number): void {
    let activeOut = 0;
    for (const w of this.wakes) {
      if (!w.active) continue;
      w.age += dtSeconds;
      if (w.age >= w.duration) {
        w.active = false;
        continue;
      }
      if (activeOut < MAX_DUCK_WAKES) {
        this.wakeUniformArray[activeOut]!.set(
          w.x,
          w.z,
          w.age / w.duration,
          w.maxRadius,
        );
        activeOut += 1;
      }
    }
    this.material.uniforms.uWakeCount!.value = activeOut;
  }

  /**
   * Builds or refreshes the `SE` sea channel water mesh (`wx = 66 .. worldMax, wz = worldMin .. worldMax`)
   * at `SEA_WATER_Y = -0.22` with bathymetric depth & animated coastal shoreline foam.
   */
  public rebuildSeaWater(
    worldMin = WORLD_EXTENT_MIN,
    worldMax = WORLD_EXTENT_MAX,
  ): void {
    if (this.seaMesh) {
      this.group.remove(this.seaMesh);
      this.seaMesh = null;
    }
    if (this.seaGeo) {
      this.seaGeo.dispose();
      this.seaGeo = null;
    }

    const xStart = 66;
    const xEnd = Math.min(worldMax, 88);
    const zStart = Math.max(worldMin, -12);
    const zEnd = Math.min(worldMax, 88);
    const stepX = 0.45;
    const stepZ = 0.55;

    const cols = Math.max(2, Math.round((xEnd - xStart) / stepX));
    const rows = Math.max(2, Math.round((zEnd - zStart) / stepZ));
    const vCols = cols + 1;
    const vRows = rows + 1;
    const dx = (xEnd - xStart) / cols;
    const dz = (zEnd - zStart) / rows;

    const positions = new Float32Array(vCols * vRows * 3);
    const depths = new Float32Array(vCols * vRows);
    const terrainYs = new Float32Array(vCols * vRows);

    for (let rz = 0; rz < vRows; rz += 1) {
      const wz = zStart + rz * dz;
      for (let cx = 0; cx < vCols; cx += 1) {
        const wx = xStart + cx * dx;
        const idx = rz * vCols + cx;
        const terrainY = evaluateTerrainElevation([], wx, wz);
        terrainYs[idx] = terrainY;
        positions[idx * 3] = wx;
        positions[idx * 3 + 1] = SEA_WATER_Y;
        positions[idx * 3 + 2] = wz;
        depths[idx] = Math.max(-0.25, Math.min(1.15, (SEA_WATER_Y - terrainY) / 0.73));
      }
    }

    const indices: number[] = [];
    const dryCutoff = SEA_WATER_Y + 0.16;
    for (let rz = 0; rz < rows; rz += 1) {
      for (let cx = 0; cx < cols; cx += 1) {
        const a = rz * vCols + cx;
        const b = (rz + 1) * vCols + cx;
        const c = (rz + 1) * vCols + (cx + 1);
        const d = rz * vCols + (cx + 1);
        if (
          terrainYs[a]! < dryCutoff ||
          terrainYs[b]! < dryCutoff ||
          terrainYs[c]! < dryCutoff ||
          terrainYs[d]! < dryCutoff
        ) {
          indices.push(a, b, c, a, c, d);
        }
      }
    }

    if (indices.length === 0) return;

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('aPondDepth', new THREE.BufferAttribute(depths, 1));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    geo.computeBoundingBox();
    geo.computeBoundingSphere();

    const mesh = new THREE.Mesh(geo, this.seaMaterial);
    mesh.name = 'SeaWater_SE';
    this.group.add(mesh);
    this.seaGeo = geo;
    this.seaMesh = mesh;
  }

  private clearMeshes(): void {
    for (let i = this.group.children.length - 1; i >= 0; i -= 1) {
      const child = this.group.children[i]!;
      if (child === this.seaMesh) continue;
      this.group.remove(child);
    }
    for (const g of this.geometries) {
      g.dispose();
    }
    this.geometries.length = 0;
  }

  public dispose(): void {
    this.clearMeshes();
    if (this.seaMesh) {
      this.group.remove(this.seaMesh);
      this.seaMesh = null;
    }
    if (this.seaGeo) {
      this.seaGeo.dispose();
      this.seaGeo = null;
    }
    this.basinMaterial.dispose();
    this.material.dispose();
    this.highlightMaterial.dispose();
    this.hoverMaterial.dispose();
    this.seaMaterial.dispose();
  }
}
