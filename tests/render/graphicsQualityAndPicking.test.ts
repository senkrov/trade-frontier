import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
   computeMapMicroBounds,
  confirmBuildPlacement,
  generateInitialTownState,
  placeTileItem,
  type TownState,
} from '../../src/core';
import {
  buildMeshTriangleBvh,
  rayHitsCoarseOccupancy,
  raycastMeshTriangleBvh,
  raycastObjectTriangleBvh,
  type CoarseOccupancyGrid,
} from '../../src/render/assetRegistry';
import { MAX_CAMERA_ZOOM } from '../../src/render/cameraController';
import { evaluateTerrainElevation } from '../../src/render/islandBuilder';
import {
  LightingSystem,
  coalesceGroupedSockets,
  selectVisibleNightSockets,
  type RegisteredLightSocket,
} from '../../src/render/lightingSystem';
import {
  AutoQualityController,
  ECO_SHADOW_UPDATE_INTERVAL_SEC,
  HD_SHADOW_UPDATE_INTERVAL_SEC,
  buildGraphicsQualityProfile,
  classifyInitialAutoTier,
  probeWebGLHardware,
  type HardwareCapabilitySnapshot,
} from '../../src/render/qualityController';
import { createQuackSharedUniforms } from '../../src/render/quackShader';
import {
  FARM_PLOT_GROUND_CLEARANCE_Y,
  buildRimCampEntranceApronGeometry,
  intersectAnalyticalTerrain,
  rimDirtTrailVariantFor,
  shouldPreferUncoveredAlleyPathOverBuildingHit,
} from '../../src/render/worldScene';
import { loadUserSettings, saveUserSettings } from '../../src/ui/settingsStore';

const MODERN_GPU: HardwareCapabilitySnapshot = {
  maxTextureSize: 16384,
  maxSamples: 8,
  supportsHalfFloatRenderTarget: true,
  supportsGpuTimerQuery: true,
  unmaskedRenderer: 'ANGLE (Apple, Apple M3 Pro, OpenGL 4.1)',
};

const SOFTWARE_GPU: HardwareCapabilitySnapshot = {
  maxTextureSize: 8192,
  maxSamples: 4,
  supportsHalfFloatRenderTarget: true,
  supportsGpuTimerQuery: false,
  unmaskedRenderer: 'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)))',
};

describe('Studio HD Graphics, Auto/Eco/HD Quality Controller & Fast Analytical Picking', () => {
  it('classifies Frame-0 hardware capabilities accurately into HD vs Eco profiles', () => {
    expect(classifyInitialAutoTier(MODERN_GPU)).toBe('hd');
    expect(classifyInitialAutoTier(SOFTWARE_GPU)).toBe('eco');
    expect(
      classifyInitialAutoTier({
        ...MODERN_GPU,
        unmaskedRenderer: 'ANGLE (ARM, Mali-G68 MC4, OpenGL ES 3.2)',
      }),
    ).toBe('eco');
    expect(
      classifyInitialAutoTier({
        ...MODERN_GPU,
        unmaskedRenderer: 'Adreno (TM) 640',
      }),
    ).toBe('eco');
    expect(
      classifyInitialAutoTier({
        ...MODERN_GPU,
        maxTextureSize: 2048,
      }),
    ).toBe('eco');
    expect(
      classifyInitialAutoTier({
        ...MODERN_GPU,
        maxSamples: 0,
      }),
    ).toBe('eco');

    const hdProfile = buildGraphicsQualityProfile('hd', 'hd', MODERN_GPU, false);
    expect(hdProfile.shadowMapRes).toBe(4096);
    expect(hdProfile.maxDpr).toBe(2.25);
    expect(hdProfile.desktopSsaaScale).toBe(1.0);
    expect(hdProfile.maxBufferHeight).toBe(2160);
    expect(hdProfile.useHdrFloatBuffer).toBe(false);
    expect(hdProfile.shadowSplitFoliageWind).toBe(true);
    expect(hdProfile.shadowUpdateIntervalSec).toBeCloseTo(HD_SHADOW_UPDATE_INTERVAL_SEC, 6);
    expect(hdProfile.shadowHighQualityPcf).toBe(true);
    expect(hdProfile.enableContactAo).toBe(false);
    expect(hdProfile.enableKawaseBloom).toBe(true);
    expect(hdProfile.maxActiveNightSockets).toBe(64);
    expect(hdProfile.maxFps).toBe(0);

    // Mobile/touch S26 Ultra Auto mode caps maxFps cleanly at 60 FPS while keeping desktop HD uncapped (0)
    const mobileAutoHd = buildGraphicsQualityProfile('auto', 'hd', {
      ...MODERN_GPU,
      isMobileOrTouch: true,
    });
    expect(mobileAutoHd.maxFps).toBe(60);
    expect(mobileAutoHd.shadowUpdateIntervalSec).toBeCloseTo(1 / 30, 6);

    const desktopAutoHd = buildGraphicsQualityProfile('auto', 'hd', {
      ...MODERN_GPU,
      isMobileOrTouch: false,
    });
    expect(desktopAutoHd.maxFps).toBe(0);

    const hdSmallTexProfile = buildGraphicsQualityProfile('hd', 'hd', {
      ...MODERN_GPU,
      maxTextureSize: 2048,
    });
    expect(hdSmallTexProfile.shadowMapRes).toBe(2048);

    const ecoProfile = buildGraphicsQualityProfile('eco', 'eco', MODERN_GPU, false);
    expect(ecoProfile.shadowMapRes).toBe(2048);
    expect(ecoProfile.maxDpr).toBe(1.75);
    expect(ecoProfile.desktopSsaaScale).toBe(1.0);
    expect(ecoProfile.maxBufferHeight).toBe(1440);
    expect(ecoProfile.useHdrFloatBuffer).toBe(false);
    expect(ecoProfile.shadowSplitFoliageWind).toBe(true);
    expect(ecoProfile.shadowUpdateIntervalSec).toBeCloseTo(ECO_SHADOW_UPDATE_INTERVAL_SEC, 6);
    expect(ecoProfile.shadowHighQualityPcf).toBe(false);
    expect(ecoProfile.enableContactAo).toBe(false);
    expect(ecoProfile.enableKawaseBloom).toBe(false);
    expect(ecoProfile.maxActiveNightSockets).toBe(48);
    expect(ecoProfile.coalescePlotSockets).toBe(true);
    expect(ecoProfile.grassDensityScale).toBe(0.65);
    expect(ecoProfile.vfxBudgetScale).toBe(0.5);
    expect(ecoProfile.maxFps).toBe(60);
  });

  it('steps AutoQualityController down cleanly from hd -> eco while ignoring warmup and background tab spikes', () => {
    const transitions: string[] = [];
    const ctrl = new AutoQualityController(MODERN_GPU, 'auto', {
      onProfileChanged: (p) => transitions.push(p.tier),
    });
    expect(ctrl.resolvedTier).toBe('hd');
    expect(ctrl.currentProfile.desktopSsaaScale).toBe(1.0);

    // 1. Warmup window (1.8s): even 25ms frames during shader compile are ignored
    for (let i = 0; i < 80; i += 1) {
      ctrl.recordFrameSample(25);
    }
    expect(ctrl.resolvedTier).toBe('hd');

    // 2. Background tab spike (> 125ms) resets current window without downgrading
    ctrl.recordFrameSample(450);
    expect(ctrl.resolvedTier).toBe('hd');

    // 3. Mild frame times below 19.8ms threshold stay cleanly in HD
    for (let f = 0; f < 120; f += 1) {
      ctrl.recordFrameSample(17.2);
    }
    expect(ctrl.resolvedTier).toBe('hd');
    expect(transitions).toEqual([]);

    // 4. Sustained heavy load (22.5ms > 19.8ms) across 3 windows steps down and latches Eco
    for (let f = 0; f < 180; f += 1) {
      ctrl.recordFrameSample(22.5);
    }
    expect(ctrl.resolvedTier).toBe('eco');
    expect(transitions).toEqual(['eco']);

    // 5. Fast 7ms frames in Eco do NOT oscillate back up into HD
    for (let f = 0; f < 240; f += 1) {
      ctrl.recordFrameSample(7.0);
    }
    expect(ctrl.resolvedTier).toBe('eco');

    // 6. Explicit user switch to HD overrides immediately; re-enabling Auto re-evaluates fresh
    ctrl.setSetting('hd');
    expect(ctrl.resolvedTier).toBe('hd');
    ctrl.setSetting('auto');
    expect(ctrl.resolvedTier).toBe('hd');
    expect(ctrl.currentProfile.desktopSsaaScale).toBe(1.0);
  });

  it('updates LightingSystem camera frustum without deadzone stutter and marks shadow dirty only on texel/span/sun change', () => {
    const shared = createQuackSharedUniforms();
    const lighting = new LightingSystem(shared);
    lighting.setCameraFrustum({ focusX: 22.5, focusZ: 22.5, viewWidth: 32, viewHeight: 18 });
    lighting.update(1.0, 600, 1);
    expect(lighting.didShadowFrustumMove).toBe(true);
    lighting.clearShadowDirtyFlag();
    expect(lighting.didShadowFrustumMove).toBe(false);

    // Sub-texel micro-pan (0.002u) updates frustum smoothly without triggering full static shadow rebuild
    lighting.setCameraFrustum({ focusX: 22.502, focusZ: 22.502, viewWidth: 32, viewHeight: 18 });
    lighting.update(1.016, 600.016, 1);
    expect(lighting.didShadowFrustumMove).toBe(false);

    // Panning >= 1 shadow texel marks shadow dirty immediately
    lighting.setCameraFrustum({ focusX: 22.75, focusZ: 22.5, viewWidth: 32, viewHeight: 18 });
    lighting.update(1.032, 600.032, 1);
    expect(lighting.didShadowFrustumMove).toBe(true);
    lighting.clearShadowDirtyFlag();

    // Sun direction change > ~0.0014 rad marks shadow dirty
    lighting.update(10.0, 630, 1);
    expect(lighting.didShadowFrustumMove).toBe(true);
  });

  it('frustum-culls night sockets with smooth edge fade and prevents multi-torch farm plots from starving nearby cottage windows', () => {
    const sockets: RegisteredLightSocket[] = [];
    // 4 wheat farms with 5 torches each (20 lantern sockets near focus)
    for (let f = 0; f < 4; f += 1) {
      for (let t = 0; t < 5; t += 1) {
        sockets.push({
          x: 20 + f * 3 + t * 0.4,
          y: 0.9,
          z: 20 + f * 2,
          kind: 'lantern',
          radius: 4.6,
          phase: f + t,
          coalesceGroup: `bldg_farm_${f}`,
        });
      }
    }
    // 6 nearby cottage windows
    for (let w = 0; w < 6; w += 1) {
      sockets.push({
        x: 22 + w * 1.2,
        y: 1.1,
        z: 22,
        kind: 'window',
        radius: 3.6,
        phase: w,
      });
    }
    // 1 far off-screen torch (at x = 85, well outside focus=24, viewWidth=30)
    sockets.push({
      x: 85,
      y: 1.0,
      z: 85,
      kind: 'lantern',
      radius: 5.0,
      phase: 0,
    });

    const frustum = { focusX: 24, focusZ: 22, viewWidth: 30, viewHeight: 18 };

    // HD mode (48 cap, no coalescing): keeps all 20 torches + all 6 windows, culls far off-screen torch
    const hdSelected = selectVisibleNightSockets(sockets, frustum, 48, false);
    expect(hdSelected.length).toBe(26);
    expect(hdSelected.filter((s) => s.kind === 'window').length).toBe(6);

    // Eco mode (12 cap, plot coalescing): coalesces 20 farm torches -> 4 representative plot lights,
    // leaving plenty of budget so all 6 nearby cottage windows STILL glow warmly!
    const coalesced = coalesceGroupedSockets(sockets);
    expect(coalesced.filter((s) => s.coalesceGroup?.startsWith('bldg_farm_')).length).toBe(4);
    const ecoSelected = selectVisibleNightSockets(sockets, frustum, 12, true);
    expect(ecoSelected.length).toBe(10);
    expect(ecoSelected.filter((s) => s.kind === 'window').length).toBe(6);

    // Verify all visible on-screen lights stay at full brightness (edgeFade === 1.0)
    // and only fade smoothly strictly OUTSIDE the visible screen edge!
    const sweepSockets: RegisteredLightSocket[] = [0, 8, 14, 18, 21].map((dx, idx) => ({
      x: 24 + dx,
      y: 1,
      z: 22,
      kind: 'lantern',
      radius: 4.5,
      phase: idx,
    }));
    const sweep = selectVisibleNightSockets(sweepSockets, frustum, 64, false);
    expect(sweep.length).toBe(5);
    for (const s of sweep) {
      expect(s.edgeFade).toBe(1);
    }

    // Wide 20:9 mobile viewport: lights on the far left & right screen edges stay at full brightness!
    const wideFrustum = { focusX: 25, focusZ: 25, viewWidth: 44, viewHeight: 19.8 };
    // Along screen-right (+dx, -dz): projX = (dx - dz)/sqrt(2) = 21.2 (right at edge of halfW=22)
    const wideEdgeSockets: RegisteredLightSocket[] = [
      { x: 25, y: 1, z: 25, kind: 'lantern', radius: 7.2, phase: 0 },
      { x: 25 + 15, y: 1, z: 25 - 15, kind: 'lantern', radius: 7.2, phase: 1 },
      { x: 25 - 15, y: 1, z: 25 + 15, kind: 'lantern', radius: 7.2, phase: 2 },
    ];
    const wideRes = selectVisibleNightSockets(wideEdgeSockets, wideFrustum, 32, true);
    expect(wideRes.length).toBe(3);
    for (const s of wideRes) {
      expect(s.edgeFade).toBe(1);
    }

    // Regression test for smooth slow panning (0.05u/frame): must refresh night lights reliably!
    const shared = createQuackSharedUniforms();
    const lighting = new LightingSystem(shared);
    lighting.setLightSockets([
      { x: 20, y: 1, z: 20, kind: 'lantern', radius: 7.2, phase: 0 },
      { x: 60, y: 1, z: 60, kind: 'lantern', radius: 7.2, phase: 1 },
    ]);
    lighting.setCameraFrustum({ focusX: 20, focusZ: 20, viewWidth: 20, viewHeight: 12 });
    // Night timestamp: 2200s (deep night -> uWarmGlow === 1.0)
    lighting.update(1.0, 2200, 1);
    expect(shared.uLanternCount.value).toBe(1);
    expect(shared.uLanternPosRadius.value[0]!.x).toBeCloseTo(20, 2);

    // Smoothly pan from (20,20) to (60,60) in tiny 0.05u increments per frame (800 frames)
    for (let step = 1; step <= 800; step += 1) {
      const p = 20 + step * 0.05;
      lighting.setCameraFrustum({ focusX: p, focusZ: p, viewWidth: 20, viewHeight: 12 });
      lighting.update(1.0 + step * 0.016, 2200, 1);
    }
    expect(shared.uLanternCount.value).toBe(1);
    expect(shared.uLanternPosRadius.value[0]!.x).toBeCloseTo(60, 2);
  });

  it('intersects analytical heightfield accurately across flat meadow, sunken ponds, and sloping NE/NW rim', () => {
    const state = generateInitialTownState({
      initialTrueTimestampMillis: 1_700_000_000_000,
      clockSource: 'Server Clock',
      isNtpSynced: true,
      populateWilderness: true,
      randomSeed: 4242,
    });
    const bounds = computeMapMicroBounds(state);
    // True isometric ray direction from camera (+1, +1, +1) -> (-1, -1, -1) normalized
    const dir = new THREE.Vector3(-1, -1, -1).normalize();

    const testTargets = [
      { x: 22.5, z: 22.5 }, // Town center meadow
      { x: 7.2, z: 18.4 },  // Sloping NW forest rim
      { x: 19.6, z: 6.8 },  // Sloping NE cliff/forest rim
    ];
    if (state.ponds.length > 0 && state.ponds[0]!.cells.length > 0) {
      const c = state.ponds[0]!.cells[0]!;
      testTargets.push({ x: c.col + 0.5, z: c.row + 0.5 });
    }

    for (const pt of testTargets) {
      const trueY = evaluateTerrainElevation(state.ponds, pt.x, pt.z, bounds);
      // Shoot ray backwards from exact surface point so exact intersection is (pt.x, trueY, pt.z)
      const origin = {
        x: pt.x - dir.x * 60,
        y: trueY - dir.y * 60,
        z: pt.z - dir.z * 60,
      };
      const hit = intersectAnalyticalTerrain(origin, dir, state.ponds, bounds);
      expect(hit).not.toBeNull();
      expect(hit!.x).toBeCloseTo(pt.x, 3);
      expect(hit!.z).toBeCloseTo(pt.z, 3);
      expect(hit!.y).toBeCloseTo(trueY, 3);
    }
  });

  it('rejects empty air beside tall spires via CoarseOccupancyGrid and raises MAX_CAMERA_ZOOM to 30x', () => {
    expect(MAX_CAMERA_ZOOM).toBe(30);

    // 10x10x10 coarse bitset where only a narrow central spire column (vx=4..5, vz=4..5) is occupied
    const bits = new Uint32Array(32);
    for (let vy = 0; vy < 10; vy += 1) {
      for (let vz = 4; vz <= 5; vz += 1) {
        for (let vx = 4; vx <= 5; vx += 1) {
          const idx = vy * 100 + vz * 10 + vx;
          bits[idx >>> 5]! |= 1 << (idx & 31);
        }
      }
    }
    const grid: CoarseOccupancyGrid = {
      min: new THREE.Vector3(-2, 0, -2),
      size: new THREE.Vector3(4, 4, 4),
      bits,
    };

    // Ray straight through central spire hits
    expect(
      rayHitsCoarseOccupancy(
        grid,
        new THREE.Vector3(0, 2, 10),
        new THREE.Vector3(0, 0, -1),
      ),
    ).toBe(true);

    // Ray clipping outer bounding box corner (x = -1.6) misses empty air cleanly!
    expect(
      rayHitsCoarseOccupancy(
        grid,
        new THREE.Vector3(-1.6, 3.2, 10),
        new THREE.Vector3(0, 0, -1),
      ),
    ).toBe(false);
  });

  it('persists graphicsQuality in UserSettings with clean fallback to auto for legacy v3 storage', () => {
    const store = new Map<string, string>();
    const prevStorage = globalThis.localStorage;
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => {
          store.set(k, v);
        },
      },
    });
    try {
      // Legacy JSON without graphicsQuality or volume steppers -> defaults to 'auto' + 0/80/60
      store.set('trade_frontier_settings_v3', JSON.stringify({ soundEnabled: false, musicEnabled: true }));
      const migrated = loadUserSettings();
      expect(migrated).toEqual({
        graphicsQuality: 'auto',
        soundVolume: 0,
        musicVolume: 60,
        soundEnabled: false,
        musicEnabled: true,
        notificationsEnabled: false,
      });

      saveUserSettings({
        graphicsQuality: 'eco',
        soundVolume: 40,
        musicVolume: 0,
        soundEnabled: true,
        musicEnabled: false,
        notificationsEnabled: false,
      });
      expect(loadUserSettings()).toEqual({
        graphicsQuality: 'eco',
        soundVolume: 40,
        musicVolume: 0,
        soundEnabled: true,
        musicEnabled: false,
        notificationsEnabled: false,
      });
    } finally {
      Object.defineProperty(globalThis, 'localStorage', {
        configurable: true,
        value: prevStorage,
      });
    }
  });

  it('safely disables RGBA16F MSAA in probeWebGLHardware when driver lacks FP16 multisample support', () => {
    const mockRenderer = (fp16Samples: number[]) =>
      ({
        capabilities: { maxTextureSize: 8192, maxSamples: 4 },
        getContext: () => ({
          RENDERBUFFER: 0x8d41,
          RGBA16F: 0x881a,
          SAMPLES: 0x80a9,
          getExtension: (name: string) => (name === 'EXT_color_buffer_float' ? {} : null),
          getInternalformatParameter: () => new Int32Array(fp16Samples),
        }),
      }) as unknown as THREE.WebGLRenderer;

    expect(probeWebGLHardware(mockRenderer([4, 2, 1])).supportsHalfFloatRenderTarget).toBe(true);
    expect(probeWebGLHardware(mockRenderer([2, 1])).supportsHalfFloatRenderTarget).toBe(false);
    expect(probeWebGLHardware(mockRenderer([0])).supportsHalfFloatRenderTarget).toBe(false);
  });

  it('performs pixel-accurate Triangle BVH picking, skips empty AABB corners & hidden subtrees, and preserves true 3D depth order', () => {
    // 1. Single pitched roof triangle inside [0,2] x [0,2] x [0,0]:
    //    vertices (0,0,0), (2,0,0), (1,2,0). Upper-left AABB corner (0.15, 1.85) is pure empty air!
    const roofGeo = new THREE.BufferGeometry();
    roofGeo.setAttribute(
      'position',
      new THREE.Float32BufferAttribute([0, 0, 0, 2, 0, 0, 1, 2, 0], 3),
    );
    const roofBvh = buildMeshTriangleBvh(roofGeo);
    expect(roofBvh.triCount).toBe(1);

    // Direct hit near triangle center at z = 0 from z = 5 -> exact distance t = 5.0
    const centerRay = new THREE.Ray(new THREE.Vector3(1.0, 0.7, 5.0), new THREE.Vector3(0, 0, -1));
    const centerHit = raycastMeshTriangleBvh(centerRay, roofBvh);
    expect(centerHit).not.toBeNull();
    expect(centerHit!).toBeCloseTo(5.0, 5);

    // Grazing ray inside AABB [0..2, 0..2] but outside triangle silhouette (empty air beside roof) -> null!
    const grazingRay = new THREE.Ray(
      new THREE.Vector3(0.15, 1.85, 5.0),
      new THREE.Vector3(0, 0, -1),
    );
    expect(raycastMeshTriangleBvh(grazingRay, roofBvh)).toBeNull();

    // 2. Hidden parent group (parent.visible = false while child.visible = true) MUST be skipped completely
    //    (proves hidden Stock_Primary_* and hidden DirtTrail_* nodes never steal path hovers!)
    const buildingRoot = new THREE.Group();
    const hiddenStockParent = new THREE.Group();
    hiddenStockParent.name = 'Stock_Primary_4';
    hiddenStockParent.visible = false;
    const stockChildMesh = new THREE.Mesh(
      new THREE.BoxGeometry(2, 2, 2),
      new THREE.MeshBasicMaterial(),
    );
    stockChildMesh.visible = true; // Child is visible, parent is hidden!
    hiddenStockParent.add(stockChildMesh);
    buildingRoot.add(hiddenStockParent);

    const throughHiddenRay = new THREE.Ray(
      new THREE.Vector3(0, 0, 8),
      new THREE.Vector3(0, 0, -1),
    );
    expect(raycastObjectTriangleBvh(throughHiddenRay, buildingRoot)).toBeNull();

    // Making the parent visible immediately enables picking at exact front face distance (z = 1 -> dist = 7)
    hiddenStockParent.visible = true;
    const visibleStockDist = raycastObjectTriangleBvh(throughHiddenRay, buildingRoot);
    expect(visibleStockDist).not.toBeNull();
    expect(visibleStockDist!).toBeCloseTo(7.0, 4);

    // 3. True 3D depth ordering: closer small mesh vs larger background mesh
    const scenePair = new THREE.Group();
    const bigBackMesh = new THREE.Mesh(
      new THREE.BoxGeometry(6, 6, 1),
      new THREE.MeshBasicMaterial(),
    );
    bigBackMesh.position.set(0, 0, -4); // front face at z = -3.5 -> dist 13.5 from z = 10

    const smallFrontMesh = new THREE.Mesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshBasicMaterial(),
    );
    smallFrontMesh.position.set(0, 0, 2); // front face at z = 2.5 -> dist 7.5 from z = 10

    // Add background mesh FIRST so ordering is proven to be distance-based, not traversal-order-based
    scenePair.add(bigBackMesh, smallFrontMesh);

    const frontRay = new THREE.Ray(new THREE.Vector3(0, 0, 10), new THREE.Vector3(0, 0, -1));
    const frontDist = raycastObjectTriangleBvh(frontRay, scenePair);
    expect(frontDist).not.toBeNull();
    expect(frontDist!).toBeCloseTo(7.5, 4);

    // Off-center ray missing the small front mesh cleanly hits the larger background mesh at dist 13.5
    const backOnlyRay = new THREE.Ray(new THREE.Vector3(2.0, 0, 10), new THREE.Vector3(0, 0, -1));
    const backDist = raycastObjectTriangleBvh(backOnlyRay, scenePair);
    expect(backDist).not.toBeNull();
    expect(backDist!).toBeCloseTo(13.5, 4);

    // Compare separate objects directly to confirm closer front object beats background object
    const distSmall = raycastObjectTriangleBvh(frontRay, smallFrontMesh);
    const distBig = raycastObjectTriangleBvh(frontRay, bigBackMesh);
    expect(distSmall).not.toBeNull();
    expect(distBig).not.toBeNull();
    expect(distSmall!).toBeLessThan(distBig!);

    // 4. Deep multi-hundred-triangle indexed BVH (exercises internal splits + nearest-child-first pruning)
    const sphereGeo = new THREE.SphereGeometry(1.0, 16, 12);
    const sphereBvh = buildMeshTriangleBvh(sphereGeo);
    expect(sphereBvh.triCount).toBeGreaterThan(200);
    expect(sphereBvh.nodeCount).toBeGreaterThan(20);
    const sphereHit = raycastMeshTriangleBvh(
      new THREE.Ray(new THREE.Vector3(0, 0, 5), new THREE.Vector3(0, 0, -1)),
      sphereBvh,
      THREE.FrontSide,
    );
    expect(sphereHit).not.toBeNull();
    expect(sphereHit!).toBeCloseTo(4.0, 2);
    // Corner of sphere's [-1,1]^3 AABB at (0.95, 0.95) is outside radius 1.0 -> null!
    expect(
      raycastMeshTriangleBvh(
        new THREE.Ray(new THREE.Vector3(0.95, 0.95, 5), new THREE.Vector3(0, 0, -1)),
        sphereBvh,
        THREE.FrontSide,
      ),
    ).toBeNull();

    sphereGeo.dispose();
    roofGeo.dispose();
    stockChildMesh.geometry.dispose();
    bigBackMesh.geometry.dispose();
    smallFrontMesh.geometry.dispose();
  });

  it('prefers uncovered 1-tile alley paths over adjacent building overhang/eave clips while preserving upper-roof building clicks', () => {
    let state: TownState = {
      ...generateInitialTownState({
        populateWilderness: false,
        initialTrueTimestampMillis: 1_700_000_000_000,
      }),
      wildTrees: [],
      groundObstacles: [],
      ponds: [],
      inventory: { WOOD: 5000, STONE: 5000, WHEAT: 5000 },
    };

    // Place two 3x3u (6x6 micro-cell) cottages separated by a 1-tile (2x2 micro-cell = 1.0u) DIRT_PATH alley:
    // North Cottage: rows 20..25, cols 20..25 (x: 10..13, z: 10..13)
    // Alley Road:    rows 26..27, cols 20..25 (x: 10..13, z: 13..14)
    // South Cottage: rows 28..33, cols 20..25 (x: 10..13, z: 14..17)
    const cNorth = confirmBuildPlacement(state, 'COTTAGE', 20, 20);
    expect(cNorth.ok).toBe(true);
    if (cNorth.ok) state = cNorth.newState;
    const cSouth = confirmBuildPlacement(state, 'COTTAGE', 28, 20);
    expect(cSouth.ok).toBe(true);
    if (cSouth.ok) state = cSouth.newState;
    const roadA = placeTileItem(state, 26, 22, 'DIRT_PATH');
    expect(roadA.ok).toBe(true);
    if (roadA.ok) state = roadA.newState;

    const southBldg = state.tiles.find((t) => t.building && t.building.microRow === 28)!.building!;
    const dir = new THREE.Vector3(-1, -1, -1).normalize();

    // Case 1: Ray aimed squarely at center of uncovered 1-tile alley (wx=11.5, wz=13.5, row=27, col=23),
    // clipping South Cottage's North wall/eave at hitY = 0.80u (hitZ = 14.30 -> outer 0.30u margin) -> PREFER PATH!
    const alleyGx = 11.5;
    const alleyGz = 13.5;
    const alleyOrigin = {
      x: alleyGx - dir.x * 40,
      y: 0 - dir.y * 40,
      z: alleyGz - dir.z * 40,
    };
    const groundT = 40;
    const eaveClipDist = groundT - 0.80 / -dir.y;
    expect(
      shouldPreferUncoveredAlleyPathOverBuildingHit({
        state,
        groundX: alleyGx,
        groundY: 0,
        groundZ: alleyGz,
        rayOrigin: alleyOrigin,
        rayDirection: dir,
        buildingId: southBldg.id,
        meshDist: eaveClipDist,
      }),
    ).toBe(true);

    // Case 2: Low skirt / porch overhang near ground (hitY = 0.25u < 0.45u) over any uncovered road -> PREFER PATH!
    const standaloneRoad = placeTileItem(state, 34, 22, 'DIRT_PATH');
    expect(standaloneRoad.ok).toBe(true);
    if (standaloneRoad.ok) state = standaloneRoad.newState;
    const frontGx = 11.5;
    const frontGz = 17.2;
    const frontOrigin = {
      x: frontGx - dir.x * 40,
      y: 0 - dir.y * 40,
      z: frontGz - dir.z * 40,
    };
    const lowSkirtDist = groundT - 0.25 / -dir.y;
    expect(
      shouldPreferUncoveredAlleyPathOverBuildingHit({
        state,
        groundX: frontGx,
        groundY: 0,
        groundZ: frontGz,
        rayOrigin: frontOrigin,
        rayDirection: dir,
        buildingId: southBldg.id,
        meshDist: lowSkirtDist,
      }),
    ).toBe(true);

    // Case 3: Clicking squarely on the upper main roof of South Cottage (hitX=11.5, hitY=1.85, hitZ=15.35,
    // deep inside [10..13]x[14..17] with inset=1.35u) whose ground ray happens to pass behind onto row 27 alley -> KEEP BUILDING!
    const roofHitY = 1.85;
    const roofGroundX = 11.5 - roofHitY; // 9.65 -> shift X so ground lands on col 22 (11.2) while hitX=12.15 stays deep inside [10..13]
    const roofGx = 11.15;
    const roofGz = 13.5; // hitZ = 13.5 + 1.85 = 15.35 (center of South Cottage z=[14..17]!), hitX = 11.15 + 1.85 = 13.0 -> use 10.65 so hitX=12.50 (inset 0.50 -> use 10.35? col 20 is x=10..10.5)
    // Put road at col 20 (x: 10.0..11.0): ground=(10.4, 13.5) -> hit=(12.25, 1.85, 15.35), inset = min(2.25, 0.75, 1.35, 1.65) = 0.75 >= 0.55!
    const roadWest = placeTileItem(state, 26, 20, 'DIRT_PATH');
    expect(roadWest.ok).toBe(true);
    if (roadWest.ok) state = roadWest.newState;
    const upperRoofOrigin = {
      x: 10.4 - dir.x * 40,
      y: 0 - dir.y * 40,
      z: roofGz - dir.z * 40,
    };
    const upperRoofDist = groundT - roofHitY / -dir.y;
    expect(
      shouldPreferUncoveredAlleyPathOverBuildingHit({
        state,
        groundX: 10.4,
        groundY: 0,
        groundZ: roofGz,
        rayOrigin: upperRoofOrigin,
        rayDirection: dir,
        buildingId: southBldg.id,
        meshDist: upperRoofDist,
      }),
    ).toBe(false);
    void roofGroundX;
    void roofGx;
  });

  it('maintains +0.015u FARM_PLOT bed depth clearance and builds townward graded Rim Camp dirt aprons across NE, NW, and Corner plots', () => {
    expect(FARM_PLOT_GROUND_CLEARANCE_Y).toBeCloseTo(0.015, 5);

    expect(rimDirtTrailVariantFor(1, 3)).toBe('NE');
    expect(rimDirtTrailVariantFor(3, 1)).toBe('NW');
    expect(rimDirtTrailVariantFor(1, 1)).toBe('Corner');

    for (const campType of ['LOGGING_CAMP', 'STONE_QUARRY'] as const) {
      const neGeo = buildRimCampEntranceApronGeometry(campType, 'NE');
      const nwGeo = buildRimCampEntranceApronGeometry(campType, 'NW');
      const cornerGeo = buildRimCampEntranceApronGeometry(campType, 'Corner');

      for (const geo of [neGeo, nwGeo, cornerGeo]) {
        const pos = geo.getAttribute('position');
        expect(pos.count).toBeGreaterThan(20);
        geo.computeBoundingBox();
        const bb = geo.boundingBox!;
        // Tucks cleanly under 0.0145 RoadRibbon_Dirt and feathers smoothly down toward 0.0008 grass
        expect(bb.max.y).toBeLessThan(0.0145);
        expect(bb.max.y).toBeGreaterThan(0.013);
        expect(bb.min.y).toBeGreaterThanOrEqual(0.0005);
        // Extends townward past the +2.50u plot edge
        expect(bb.max.z).toBeGreaterThan(2.9);
      }

      // Corner apron fans strictly into (+X, +Z) town corner (>= 2.44u on both axes)
      const cBox = cornerGeo.boundingBox!;
      expect(cBox.min.x).toBeGreaterThanOrEqual(2.43);
      expect(cBox.min.z).toBeGreaterThanOrEqual(2.43);
      expect(cBox.max.x).toBeGreaterThan(2.9);

      neGeo.dispose();
      nwGeo.dispose();
      cornerGeo.dispose();
    }
  });
});
