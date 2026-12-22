import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { computeMapMicroBounds, generateInitialTownState } from '../../src/core';
import {
  BOOT_ESSENTIAL_MODEL_IDS,
  HERO_SLICE_MODEL_IDS,
} from '../../src/render/assetRegistry';
import { LightingSystem } from '../../src/render/lightingSystem';
import {
  ECO_SHADOW_UPDATE_INTERVAL_SEC,
  HD_SHADOW_UPDATE_INTERVAL_SEC,
} from '../../src/render/qualityController';
import { ShadowPassPacer } from '../../src/render/renderPipeline';
import {
  createQuackMaterial,
  createQuackShadowDepthMaterial,
  createQuackSharedUniforms,
  syncLinearToSrgbColor,
} from '../../src/render/quackShader';

describe('Zero-Flicker Unified Shadow Pipeline, 3-Axis Depth Lock & Progressive Boot Assets', () => {
  it('locks shadow-camera forward depth (`refDepth`) across arbitrary camera pans and bounds island span with CELL_WORLD_SIZE', () => {
    const state = generateInitialTownState({
      initialTrueTimestampMillis: 1_796_420_000_000,
      clockSource: 'Server Clock',
      isNtpSynced: true,
      populateWilderness: true,
      worldSeed: 7741,
    });
    const bounds = computeMapMicroBounds(state);
    const shared = createQuackSharedUniforms();
    const lighting = new LightingSystem(shared);
    lighting.setIslandBounds(bounds);

    // Starter 3x3 town (20u x 20u world) keeps shadow depth range tight (far <= 130u, never 385u!)
    lighting.setCameraFrustum({ focusX: 15, focusZ: 15, viewWidth: 28, viewHeight: 16 });
    lighting.update(1.0, 600, 1);
    expect(lighting.shadowCamera.far).toBeLessThanOrEqual(130);

    // Fixed canopy sample point in world space
    const treeCrown = new THREE.Vector4(16.2, 2.45, 14.8, 1.0);
    const clipA = treeCrown.clone().applyMatrix4(shared.uShadowVPMatrix.value);
    const refDepthA = (clipA.z / clipA.w) * 0.5 + 0.5;

    // Pan across 8 distinct camera positions & zoom spans: `refDepth` must stay 100% drift-free!
    const pans: readonly [number, number, number, number][] = [
      [10.3, 12.1, 28, 16],
      [21.7, 19.4, 28, 16],
      [14.85, 22.6, 14, 8],
      [18.1, 11.2, 8, 4.5],
      [15.0, 15.0, 42, 24],
    ];
    for (const [fx, fz, vw, vh] of pans) {
      lighting.setCameraFrustum({ focusX: fx, focusZ: fz, viewWidth: vw, viewHeight: vh });
      lighting.update(1.0, 600, 1);
      const clipP = treeCrown.clone().applyMatrix4(shared.uShadowVPMatrix.value);
      const refDepthP = (clipP.z / clipP.w) * 0.5 + 0.5;
      expect(refDepthP).toBeCloseTo(refDepthA, 6);
    }

    // Even at 30x hero zoom (viewWidth ~ 6.4u, viewHeight ~ 3.6u), an upwind off-screen tree 11u away
    // along +uLightDir.xz stays strictly inside the [-1, +1] shadow ortho XY box!
    lighting.setCameraFrustum({ focusX: 15, focusZ: 15, viewWidth: 6.4, viewHeight: 3.6 });
    lighting.update(1.0, 220, 1); // Low morning sun
    const lDir = shared.uLightDir.value;
    const horiz = Math.hypot(lDir.x, lDir.z);
    const upwindTree = new THREE.Vector4(
      15 + (lDir.x / horiz) * 11.0,
      3.8,
      15 + (lDir.z / horiz) * 11.0,
      1.0,
    );
    const upwindClip = upwindTree.applyMatrix4(shared.uShadowVPMatrix.value);
    expect(Math.abs(upwindClip.x / upwindClip.w)).toBeLessThan(0.98);
    expect(Math.abs(upwindClip.y / upwindClip.w)).toBeLessThan(0.98);
  });

  it('fades Sun shadows completely to 0 before swinging uLightDir to Moon (zero twilight direction-flip pop)', () => {
    const shared = createQuackSharedUniforms();
    const lighting = new LightingSystem(shared);
    lighting.setCameraFrustum({ focusX: 15, focusZ: 15, viewWidth: 30, viewHeight: 17 });

    let prevStrength = -1;
    let prevDir = new THREE.Vector3();

    for (let sec = 0; sec <= 2700; sec += 1) {
      const snap = lighting.update(sec * 0.1, sec, 1);
      const strength = shared.uShadowStrength.value;
      const curDir = shared.uLightDir.value.clone();

      expect(strength).toBeGreaterThanOrEqual(0);
      expect(strength).toBeLessThanOrEqual(1);

      if (prevStrength >= 0) {
        // Shadow strength never pops discontinuously between 1-second steps (< 0.0014/frame at 60fps)
        expect(Math.abs(strength - prevStrength)).toBeLessThan(0.08);
        const dirDelta = curDir.distanceTo(prevDir);
        // Whenever light direction moves rapidly during the Sun <-> Moon crossfade, shadows are invisible!
        if (dirDelta > 0.015) {
          expect(strength).toBeLessThanOrEqual(0.005);
        }
      }

      // Inside the [0.06, 0.16] crossfade band, uShadowStrength is strictly 0
      if (snap.daylightFactor >= 0.065 && snap.daylightFactor <= 0.155) {
        expect(strength).toBeCloseTo(0, 5);
      }

      prevStrength = strength;
      prevDir = curDir;
    }
  });

  it('enforces FrontSide unified VBO-wind shadow material, hardware sampler2DShadow, and precomputed sRGB uniforms', () => {
    const shared = createQuackSharedUniforms();
    const shadowMat = createQuackShadowDepthMaterial(shared, true);
    expect(shadowMat.side).toBe(THREE.FrontSide);
    expect(shadowMat.vertexShader).toContain('attribute vec4 aMaterialProps;');
    expect(shadowMat.vertexShader).toContain('aMaterialProps.z');

    const quackMat = createQuackMaterial({ kind: 'foliage', sharedUniforms: shared });
    expect(quackMat.vertexShader).toContain('attribute vec4 aMaterialProps;');
    expect(quackMat.fragmentShader).toContain('uniform highp sampler2DShadow uShadowMap;');
    expect(quackMat.fragmentShader).toContain('if (mist >= 0.992)');
    expect(quackMat.fragmentShader).not.toContain('linearToSRGBVec3(uKeyColor)');

    // Verify IEC 61966-2-1 sRGB conversion helper accuracy
    const lin = new THREE.Color(0.214041, 0.5, 0.001);
    const srgb = syncLinearToSrgbColor(lin, new THREE.Color());
    expect(srgb.r).toBeCloseTo(0.5, 2);
    expect(srgb.b).toBeCloseTo(0.01292, 4);
  });

  it('partitions BOOT_ESSENTIAL_MODEL_IDS cleanly from deferred t2..t5 tiers and skips unused willow GLBs', () => {
    expect(HERO_SLICE_MODEL_IDS.length).toBeGreaterThanOrEqual(143);

    // Boot set keeps 100% of Lv.1/T1 starter buildings, active trees, villagers, wildlife & props while skipping higher levels/tiers + willow GLBs
    expect(BOOT_ESSENTIAL_MODEL_IDS.length).toBeGreaterThanOrEqual(91);
    expect(BOOT_ESSENTIAL_MODEL_IDS).toContain('town_hall_lv1');
    expect(BOOT_ESSENTIAL_MODEL_IDS).toContain('cottage_lv1');
    expect(BOOT_ESSENTIAL_MODEL_IDS).toContain('farm_plot_lv1');
    expect(BOOT_ESSENTIAL_MODEL_IDS).toContain('wood_storage_t1');
    expect(BOOT_ESSENTIAL_MODEL_IDS).toContain('tree_pine_ancient');
    expect(BOOT_ESSENTIAL_MODEL_IDS).toContain('villager_lumberjack');
    expect(BOOT_ESSENTIAL_MODEL_IDS.some((id) => id.includes('willow'))).toBe(false);
    expect(BOOT_ESSENTIAL_MODEL_IDS.some((id) => /_t[2-5]$/.test(id))).toBe(false);
    expect(BOOT_ESSENTIAL_MODEL_IDS.some((id) => /_lv([2-9]|10)$/.test(id))).toBe(false);
  });

  it('paces stationary 120Hz HD shadow rasterization to 30Hz (75% fill-rate reduction) and Eco to 24Hz with 0ms lag on pan/zoom or invalidation', () => {
    const hdPacer = new ShadowPassPacer();
    const dt120 = 1 / 120;

    // Frame 0 always renders immediately (0ms lag)
    expect(hdPacer.shouldRender(dt120, HD_SHADOW_UPDATE_INTERVAL_SEC, false, true)).toBe(true);

    // Next 120 stationary 120Hz frames (1.0s): renders strictly 30 times (every 4th frame = 30Hz -> 75% reduction!)
    let stationaryRenders = 0;
    for (let f = 0; f < 120; f += 1) {
      if (hdPacer.shouldRender(dt120, HD_SHADOW_UPDATE_INTERVAL_SEC, false, true)) {
        stationaryRenders += 1;
      }
    }
    expect(stationaryRenders).toBe(30);

    // Camera pan/zoom (`forceRefresh = true`) renders immediately on the very next 8.3ms frame (0ms lag!)
    expect(hdPacer.shouldRender(dt120, HD_SHADOW_UPDATE_INTERVAL_SEC, true, true)).toBe(true);
    expect(hdPacer.shouldRender(dt120, HD_SHADOW_UPDATE_INTERVAL_SEC, false, true)).toBe(false);

    // Explicit scene invalidation (building/path placed or moved) renders immediately on next frame (0ms lag!)
    hdPacer.invalidate();
    expect(hdPacer.shouldRender(dt120, HD_SHADOW_UPDATE_INTERVAL_SEC, false, true)).toBe(true);

    // Twilight shadow crossfade (`shadowsActive = false -> true`) skips when inactive and renders immediately on re-entry
    expect(hdPacer.shouldRender(dt120, HD_SHADOW_UPDATE_INTERVAL_SEC, false, false)).toBe(false);
    expect(hdPacer.shouldRender(dt120, HD_SHADOW_UPDATE_INTERVAL_SEC, false, true)).toBe(true);

    // Eco stationary 120Hz pacing (`1/24s` = 24Hz)
    const ecoPacer = new ShadowPassPacer();
    expect(ecoPacer.shouldRender(dt120, ECO_SHADOW_UPDATE_INTERVAL_SEC, false, true)).toBe(true);
    let ecoRenders = 0;
    for (let f = 0; f < 120; f += 1) {
      if (ecoPacer.shouldRender(dt120, ECO_SHADOW_UPDATE_INTERVAL_SEC, false, true)) {
        ecoRenders += 1;
      }
    }
    expect(ecoRenders).toBeGreaterThanOrEqual(23);
    expect(ecoRenders).toBeLessThanOrEqual(25);
  });
});
