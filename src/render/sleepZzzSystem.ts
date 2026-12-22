import * as THREE from 'three';
import {
  DYNAMIC_SHADOW_LAYER,
  FOLIAGE_SHADOW_LAYER,
  SHADOW_CASTER_LAYER,
  type QuackSharedUniforms,
} from './quackShader';

/** Maximum concurrent floating 3D sleep 'z'/'Z' glyphs across the town (1 draw call). */
export const MAX_SLEEP_ZZZ_PARTICLES = 96;

interface ZzzParticle {
  x: number;
  y: number;
  z: number;
  vy: number;
  breezeX: number;
  breezeZ: number;
  swayAmp: number;
  swayFreq: number;
  swayPhase: number;
  scaleStart: number;
  scaleEnd: number;
  tiltBase: number;
  tiltAmp: number;
  tiltFreq: number;
  sizeTier: number;
  age: number;
  maxAge: number;
}

function createEmptyZzz(): ZzzParticle {
  return {
    x: 0,
    y: 0,
    z: 0,
    vy: 0.48,
    breezeX: 0,
    breezeZ: 0,
    swayAmp: 0.12,
    swayFreq: 2.2,
    swayPhase: 0,
    scaleStart: 0.16,
    scaleEnd: 0.30,
    tiltBase: 0,
    tiltAmp: 0.16,
    tiltFreq: 2.0,
    sizeTier: 0,
    age: 0,
    maxAge: 2.1,
  };
}

function clamp01(v: number): number {
  return v <= 0 ? 0 : v >= 1 ? 1 : v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

const SLEEP_ZZZ_VERTEX_SHADER = /* glsl */ `
attribute vec3 aCenter;
attribute vec4 aParams; // x = world scale, y = alpha, z = 2D tilt radians, w = sizeTier (0..1)

varying vec2 vUv;
varying float vAlpha;
varying float vSizeTier;

void main() {
  vUv = uv;
  vAlpha = aParams.y;
  vSizeTier = aParams.w;

  // Camera-aligned billboard basis extracted from viewMatrix
  vec3 camRight = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
  vec3 camUp    = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);

  float c = cos(aParams.z);
  float s = sin(aParams.z);
  vec2 rotPos = vec2(
    position.x * c - position.y * s,
    position.x * s + position.y * c
  ) * aParams.x;

  vec3 worldPos = aCenter + camRight * rotPos.x + camUp * rotPos.y;
  gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
}
`;

const SLEEP_ZZZ_FRAGMENT_SHADER = /* glsl */ `
layout(location = 0) out vec4 outColor;

uniform float uDaylight;
uniform float uTwilightWarmth;

varying vec2 vUv;
varying float vAlpha;
varying float vSizeTier;

float sdSegment(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a;
  vec2 ba = b - a;
  float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-6), 0.0, 1.0);
  return length(pa - ba * h);
}

float sdStorybookZ(vec2 p) {
  // Warm chunky hand-lettered 'Z' with rounded caps/joins and slight italic slant
  vec2 q = vec2(p.x - p.y * 0.07, p.y);
  vec2 tl = vec2(-0.46,  0.50);
  vec2 tr = vec2( 0.46,  0.50);
  vec2 bl = vec2(-0.46, -0.50);
  vec2 br = vec2( 0.46, -0.50);
  float dTop  = sdSegment(q, tl, tr);
  float dDiag = sdSegment(q, tr, bl);
  float dBot  = sdSegment(q, bl, br);
  float halfStroke = mix(0.145, 0.132, vSizeTier);
  return min(min(dTop, dDiag), dBot) - halfStroke;
}

void main() {
  if (vAlpha <= 0.005) discard;

  vec2 p = vUv * 2.0 - 1.0;
  float d = sdStorybookZ(p);
  float dShadow = sdStorybookZ(p - vec2(0.055, -0.065));

  float aa = max(fwidth(d) * 1.15, 0.025);
  float outlineWidth = 0.095;

  float fillMask = 1.0 - smoothstep(-aa, aa, d);
  float outlineMask = 1.0 - smoothstep(outlineWidth - aa, outlineWidth + aa, d);
  float shadowMask = (1.0 - smoothstep(outlineWidth - aa, outlineWidth + aa * 2.0, dShadow)) * 0.28;

  float totalAlpha = max(outlineMask, shadowMask) * vAlpha;
  if (totalAlpha < 0.01) discard;

  // Soft storybook pastel cream -> gentle sleep-sky gradient inside the 'Z'
  vec3 fillBot = mix(vec3(0.82, 0.89, 0.96), vec3(0.88, 0.93, 0.98), uDaylight);
  vec3 fillTop = mix(vec3(0.95, 0.94, 0.88), vec3(0.98, 0.97, 0.92), uDaylight);
  vec3 fillCol = mix(fillBot, fillTop, clamp(vUv.y, 0.0, 1.0));
  fillCol = mix(fillCol, fillCol * vec3(1.03, 0.98, 0.91), uTwilightWarmth * 0.35);

  // Warm dark-woodland slate outline (never pure #000)
  vec3 inkCol = mix(vec3(0.13, 0.17, 0.23), vec3(0.20, 0.25, 0.30), uDaylight);

  // Subtle moonlight clarity at Dusk/Night without exceeding bloom shoulder
  float timeLift = mix(0.86, 1.0, uDaylight);
  vec3 glyphCol = mix(inkCol, fillCol * timeLift, fillMask);
  vec3 finalCol = mix(inkCol * 0.82, glyphCol, outlineMask);

  vec3 minFloor = vec3(18.0 / 255.0, 22.0 / 255.0, 23.0 / 255.0);
  vec3 maxCeil  = vec3(0.945, 0.942, 0.920);
  outColor = vec4(clamp(finalCol, minFloor, maxCeil), clamp(totalAlpha, 0.0, 0.94));
}
`;

/**
 * Pooled 1-draw-call GPU billboard renderer for storybook floating 'z'/'Z' sleep glyphs
 * rising gently from seated napping workers inside their plots.
 *
 * Strictly renders on default layer 0 (excluded from all shadow layers), uses resolution-
 * independent GLSL3 SDF rendering (zero canvas/DOM dependencies), and allocates zero heap
 * memory inside `update()`.
 */
export class SleepZzzSystem {
  public readonly mesh: THREE.InstancedMesh;

  private readonly geometry: THREE.PlaneGeometry;
  private readonly material: THREE.ShaderMaterial;
  private readonly centers: Float32Array;
  private readonly params: Float32Array;
  private readonly centerAttr: THREE.InstancedBufferAttribute;
  private readonly paramsAttr: THREE.InstancedBufferAttribute;
  private readonly pool: ZzzParticle[];
  private activeCount = 0;

  constructor(sharedUniforms: QuackSharedUniforms) {
    this.geometry = new THREE.PlaneGeometry(1, 1);
    this.centers = new Float32Array(MAX_SLEEP_ZZZ_PARTICLES * 3);
    this.params = new Float32Array(MAX_SLEEP_ZZZ_PARTICLES * 4);
    this.centerAttr = new THREE.InstancedBufferAttribute(this.centers, 3);
    this.centerAttr.setUsage(THREE.DynamicDrawUsage);
    this.paramsAttr = new THREE.InstancedBufferAttribute(this.params, 4);
    this.paramsAttr.setUsage(THREE.DynamicDrawUsage);
    this.geometry.setAttribute('aCenter', this.centerAttr);
    this.geometry.setAttribute('aParams', this.paramsAttr);

    this.material = new THREE.ShaderMaterial({
      name: 'SleepZzzBillboards',
      glslVersion: THREE.GLSL3,
      transparent: true,
      depthTest: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.NormalBlending,
      uniforms: {
        uDaylight: sharedUniforms.uDaylight,
        uTwilightWarmth: sharedUniforms.uTwilightWarmth,
      },
      vertexShader: SLEEP_ZZZ_VERTEX_SHADER,
      fragmentShader: SLEEP_ZZZ_FRAGMENT_SHADER,
    });

    this.mesh = new THREE.InstancedMesh(this.geometry, this.material, MAX_SLEEP_ZZZ_PARTICLES);
    this.mesh.name = 'SleepZzzPool';
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
    this.mesh.renderOrder = 12;
    this.mesh.layers.set(0);
    this.mesh.layers.disable(SHADOW_CASTER_LAYER);
    this.mesh.layers.disable(FOLIAGE_SHADOW_LAYER);
    this.mesh.layers.disable(DYNAMIC_SHADOW_LAYER);

    // Identity instance matrices (positions are driven directly by `aCenter` in the shader)
    const identity = new THREE.Matrix4();
    for (let i = 0; i < MAX_SLEEP_ZZZ_PARTICLES; i += 1) {
      this.mesh.setMatrixAt(i, identity);
    }
    this.mesh.instanceMatrix.needsUpdate = true;

    this.pool = new Array<ZzzParticle>(MAX_SLEEP_ZZZ_PARTICLES);
    for (let i = 0; i < MAX_SLEEP_ZZZ_PARTICLES; i += 1) {
      this.pool[i] = createEmptyZzz();
    }
  }

  public get activeParticleCount(): number {
    return this.activeCount;
  }

  /**
   * Emits a single floating 'z'/'Z' glyph above a sleeping villager.
   * `beat` cycles `0` (small 'z') -> `1` (medium 'z') -> `2` (larger 'Z').
   */
  public emitZzz(x: number, y: number, z: number, beat: number, seed = 0): void {
    let slot: ZzzParticle;
    if (this.activeCount < MAX_SLEEP_ZZZ_PARTICLES) {
      slot = this.pool[this.activeCount]!;
      this.activeCount += 1;
    } else {
      // Recycle oldest active particle when pool is saturated
      let oldestIdx = 0;
      let maxAge = -1;
      for (let i = 0; i < this.activeCount; i += 1) {
        const p = this.pool[i]!;
        if (p.age > maxAge) {
          maxAge = p.age;
          oldestIdx = i;
        }
      }
      slot = this.pool[oldestIdx]!;
    }

    const tier = ((beat % 3) + 3) % 3; // 0, 1, 2
    const tierFrac = tier * 0.5; // 0.0, 0.5, 1.0
    const jitter = Math.sin(seed * 12.9898 + beat * 78.233) * 0.5;

    slot.x = x + jitter * 0.07;
    slot.y = y;
    slot.z = z - jitter * 0.07;
    slot.vy = 0.68 + tier * 0.05;
    // Gentle diagonal curl up-right in isometric screen space (+X, -Z) so z -> z -> Z stay cleanly separated
    slot.breezeX = 0.16 + jitter * 0.03;
    slot.breezeZ = -0.16 + jitter * 0.03;
    slot.swayAmp = 0.14 + tier * 0.025;
    slot.swayFreq = 2.15 + (tier === 1 ? 0.25 : 0);
    slot.swayPhase = seed * 0.73 + tier * 1.4;
    slot.scaleStart = 0.22 + tier * 0.055;
    slot.scaleEnd = 0.36 + tier * 0.085;
    slot.tiltBase = (tier === 1 ? -0.16 : 0.14) + jitter * 0.08;
    slot.tiltAmp = 0.14;
    slot.tiltFreq = 2.0;
    slot.sizeTier = tierFrac;
    slot.age = 0;
    slot.maxAge = 2.15 + tier * 0.22;
  }

  public update(dtSeconds: number, elapsedSec: number): void {
    const dt = Math.min(0.1, Math.max(0, dtSeconds));
    const prevCount = this.activeCount;

    let i = 0;
    while (i < this.activeCount) {
      const p = this.pool[i]!;
      p.age += dt;
      if (p.age >= p.maxAge) {
        const lastIdx = this.activeCount - 1;
        if (i !== lastIdx) {
          this.pool[i] = this.pool[lastIdx]!;
          this.pool[lastIdx] = p;
        }
        this.activeCount = lastIdx;
        continue;
      }

      const wave = elapsedSec * p.swayFreq + p.swayPhase;
      const sway = Math.sin(wave) * p.swayAmp;
      // Perpendicular screen-horizontal sway in isometric view: (+1, -1) / sqrt(2)
      p.x += (p.breezeX + sway * 0.707) * dt;
      p.y += p.vy * dt;
      p.z += (p.breezeZ - sway * 0.707) * dt;

      const t = p.age / p.maxAge;
      const easeOut = 1.0 - (1.0 - t) * (1.0 - t);
      const scale = p.scaleStart + (p.scaleEnd - p.scaleStart) * easeOut;
      const fadeIn = smoothstep(0.0, 0.18, t);
      const fadeOut = 1.0 - smoothstep(0.60, 1.0, t);
      const alpha = fadeIn * fadeOut * 0.94;
      const tilt = p.tiltBase + Math.sin(elapsedSec * p.tiltFreq + p.swayPhase) * p.tiltAmp;

      const cIdx = i * 3;
      this.centers[cIdx] = p.x;
      this.centers[cIdx + 1] = p.y;
      this.centers[cIdx + 2] = p.z;

      const pIdx = i * 4;
      this.params[pIdx] = scale;
      this.params[pIdx + 1] = alpha;
      this.params[pIdx + 2] = tilt;
      this.params[pIdx + 3] = p.sizeTier;

      i += 1;
    }

    if (this.activeCount !== prevCount || this.activeCount > 0) {
      this.mesh.count = this.activeCount;
      if (this.activeCount > 0) {
        this.centerAttr.needsUpdate = true;
        this.paramsAttr.needsUpdate = true;
      }
    }
  }

  public clear(): void {
    this.activeCount = 0;
    this.mesh.count = 0;
  }

  public dispose(): void {
    this.clear();
    this.geometry.dispose();
    this.material.dispose();
    this.mesh.dispose();
  }
}
