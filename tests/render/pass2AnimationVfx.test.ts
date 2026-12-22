import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  blendPoseChannels,
  captureArticulatedRig,
  createPoseBlender,
  createPoseChannels,
  snapPoseToTarget,
  stepPoseBlender,
} from '../../src/ai/poseBlender';
import { HERO_SLICE_MODEL_IDS } from '../../src/render/assetRegistry';
import {
  DYNAMIC_SHADOW_LAYER,
  FOLIAGE_SHADOW_LAYER,
  SHADOW_CASTER_LAYER,
  createQuackSharedUniforms,
} from '../../src/render/quackShader';
import {
  MAX_SLEEP_ZZZ_PARTICLES,
  SleepZzzSystem,
} from '../../src/render/sleepZzzSystem';
import {
  MAX_PUFF_PARTICLES,
  MAX_SHARD_PARTICLES,
  WorldVfxSystem,
} from '../../src/render/vfxSystem';

function makeDummyRig(twelveNode: boolean): THREE.Group {
  const root = new THREE.Group();
  const body = new THREE.Group();
  body.name = 'Body';
  const head = new THREE.Group();
  head.name = 'Head';
  const armL = new THREE.Group();
  armL.name = 'Arm_L';
  const armR = new THREE.Group();
  armR.name = 'Arm_R';
  const legL = new THREE.Group();
  legL.name = 'Leg_L';
  const legR = new THREE.Group();
  legR.name = 'Leg_R';

  body.add(head, armL, armR);
  if (twelveNode) {
    const hips = new THREE.Group();
    hips.name = 'Hips';
    hips.position.set(0, 0.56, 0);
    const forearmL = new THREE.Group();
    forearmL.name = 'Forearm_L';
    const forearmR = new THREE.Group();
    forearmR.name = 'Forearm_R';
    const toolSocket = new THREE.Group();
    toolSocket.name = 'Tool_Socket';
    const shinL = new THREE.Group();
    shinL.name = 'Shin_L';
    const shinR = new THREE.Group();
    shinR.name = 'Shin_R';

    armL.add(forearmL);
    armR.add(forearmR);
    forearmR.add(toolSocket);
    legL.add(shinL);
    legR.add(shinR);
    hips.add(body, legL, legR);
    root.add(hips);
  } else {
    root.add(body, legL, legR);
  }
  return root;
}

describe('Pass 2 — Critically-Damped Pose Blender', () => {
  it('converges smoothly without 1-frame snaps across all stiffness profiles', () => {
    const cur = createPoseChannels();
    const tgt = createPoseChannels();
    tgt.armRPitch = -1.5;
    tgt.forearmRPitch = -1.1;
    tgt.shinLPitch = 1.25;
    tgt.hipsY = -0.22;
    tgt.bodyPitch = 0.28;

    // One 60Hz frame should move partway smoothly — never teleport in 1 frame
    blendPoseChannels(cur, tgt, 1 / 60, 'normal');
    expect(cur.armRPitch).toBeLessThan(-0.15);
    expect(cur.armRPitch).toBeGreaterThan(-0.8);
    expect(cur.forearmRPitch).toBeLessThan(-0.1);
    expect(cur.shinLPitch).toBeGreaterThan(0.1);
    expect(cur.hipsY).toBeLessThan(-0.02);

    // Over 0.6s, channels smoothly settle within ~1% of target
    for (let i = 0; i < 36; i += 1) {
      blendPoseChannels(cur, tgt, 1 / 60, 'normal');
    }
    expect(Math.abs(cur.armRPitch - tgt.armRPitch)).toBeLessThan(0.02);
    expect(Math.abs(cur.forearmRPitch - tgt.forearmRPitch)).toBeLessThan(0.02);
    expect(Math.abs(cur.shinLPitch - tgt.shinLPitch)).toBeLessThan(0.02);
    expect(Math.abs(cur.hipsY - tgt.hipsY)).toBeLessThan(0.005);
  });

  it('captures full 12-node rigs and falls back cleanly on legacy 6-node rigs', () => {
    const rig12 = captureArticulatedRig(makeDummyRig(true));
    expect(rig12.hips).not.toBeNull();
    expect(rig12.forearmL).not.toBeNull();
    expect(rig12.forearmR).not.toBeNull();
    expect(rig12.shinL).not.toBeNull();
    expect(rig12.shinR).not.toBeNull();
    expect(rig12.toolSocket).not.toBeNull();

    const blender12 = createPoseBlender(rig12);
    blender12.target.hipsY = -0.2;
    blender12.target.forearmRPitch = -1.2;
    blender12.target.shinRPitch = 1.3;
    snapPoseToTarget(blender12);
    expect(rig12.hips!.obj.position.y).toBeCloseTo(0.36, 4);

    const rig6 = captureArticulatedRig(makeDummyRig(false));
    expect(rig6.hips).toBeNull();
    expect(rig6.forearmR).toBeNull();
    expect(rig6.shinL).toBeNull();
    const blender6 = createPoseBlender(rig6);
    blender6.target.hipsY = -0.15;
    blender6.target.armRPitch = -0.9;
    expect(() => stepPoseBlender(blender6, 1 / 60, 'snappy')).not.toThrow();
  });
});

describe('Pass 2 — Pooled WorldVfxSystem', () => {
  it('stays under 2 draw calls, keeps pools capped, excludes shadow layers, and cleans up idle particles', () => {
    const uniforms = createQuackSharedUniforms();
    const vfx = new WorldVfxSystem(uniforms);

    expect(vfx.group.children.length).toBeLessThanOrEqual(2);
    for (const child of vfx.group.children) {
      expect(child.layers.isEnabled(SHADOW_CASTER_LAYER)).toBe(false);
      expect(child.layers.isEnabled(FOLIAGE_SHADOW_LAYER)).toBe(false);
    }

    // Idle state draws zero instances
    vfx.update(0.016, 0);
    expect(vfx.activeShardCount).toBe(0);
    expect(vfx.activePuffCount).toBe(0);

    // Emit all work impact kinds + bursts & test pool overflow recycling
    vfx.emitWorkImpact('wood_chips', 10, 0.5, 10, 1, 0);
    vfx.emitWorkImpact('stone_sparks', 11, 0.5, 11, 0, 1);
    vfx.emitWorkImpact('wheat_chaff', 12, 0.5, 12);
    vfx.emitWorkImpact('wool_tufts', 13, 0.5, 13);
    vfx.emitWorkImpact('water_splash', 14, 0.5, 14);
    vfx.emitSmokePuff(10, 3.0, 10, true);
    vfx.emitPlacementDust(15, 0.1, 15, 2.0);
    vfx.emitCelebrationBurst(16, 1.5, 16, 0xf7d060, 14);
    vfx.emitTreeFallBurst(17, 1.0, 17, 'BIRCH');
    vfx.emitBoulderCrumble(18, 0.4, 18);

    for (let i = 0; i < 60; i += 1) {
      vfx.emitCelebrationBurst(10, 1, 10, 0xf7d060, 10);
      vfx.emitPlacementDust(10, 0.1, 10, 1.5);
    }
    vfx.update(0.016, 0.016);
    expect(vfx.activeShardCount).toBeGreaterThan(0);
    expect(vfx.activeShardCount).toBeLessThanOrEqual(MAX_SHARD_PARTICLES);
    expect(vfx.activePuffCount).toBeGreaterThan(0);
    expect(vfx.activePuffCount).toBeLessThanOrEqual(MAX_PUFF_PARTICLES);

    // Falling tree animation completes and detaches cleanly
    const fakeTree = new THREE.Group();
    fakeTree.name = 'TestFallingTree';
    vfx.spawnFallingTree(fakeTree, 20, 0, 20, 0.8);
    expect(vfx.activeFallingTreeCount).toBe(1);

    // Advance 5 seconds so every particle & falling tree settles cleanly to 0
    for (let s = 0; s < 100; s += 1) {
      vfx.update(0.05, s * 0.05);
    }
    expect(vfx.activeFallingTreeCount).toBe(0);
    expect(vfx.activeShardCount).toBe(0);
    expect(vfx.activePuffCount).toBe(0);

    vfx.dispose();
  });

  it('pools 3D floating SleepZzzSystem glyphs in 1 draw call off all shadow layers and expires cleanly', () => {
    const uniforms = createQuackSharedUniforms();
    const zzz = new SleepZzzSystem(uniforms);

    expect(zzz.mesh.layers.isEnabled(SHADOW_CASTER_LAYER)).toBe(false);
    expect(zzz.mesh.layers.isEnabled(FOLIAGE_SHADOW_LAYER)).toBe(false);
    expect(zzz.mesh.layers.isEnabled(DYNAMIC_SHADOW_LAYER)).toBe(false);
    expect(zzz.activeParticleCount).toBe(0);
    expect(zzz.mesh.count).toBe(0);

    for (let i = 0; i < MAX_SLEEP_ZZZ_PARTICLES + 24; i += 1) {
      zzz.emitZzz(10 + (i % 5), 1.0, 12, i % 3, i * 17);
    }
    zzz.update(0.05, 0.05);
    expect(zzz.activeParticleCount).toBe(MAX_SLEEP_ZZZ_PARTICLES);
    expect(zzz.mesh.count).toBe(MAX_SLEEP_ZZZ_PARTICLES);

    // Advance 4 seconds so every glyph fades out cleanly to 0
    for (let s = 0; s < 80; s += 1) {
      zzz.update(0.05, 0.1 + s * 0.05);
    }
    expect(zzz.activeParticleCount).toBe(0);
    expect(zzz.mesh.count).toBe(0);

    zzz.dispose();
  });

  it('emits pooled upgrade celebrations, dusk pond mist wisps, and soft-blinking fireflies within strict pool caps', () => {
    const uniforms = createQuackSharedUniforms();
    const vfx = new WorldVfxSystem(uniforms);

    // 1. Standard upgrade celebration vs stronger tier evolution celebration
    vfx.emitUpgradeCelebration(12, 2.2, 14, 0, 1.8, false);
    const stdShards = vfx.activeShardCount;
    const stdPuffs = vfx.activePuffCount;
    expect(stdShards).toBeGreaterThan(10);
    expect(stdPuffs).toBeGreaterThan(10);

    // Clear by advancing past particle maxAge
    for (let s = 0; s < 60; s += 1) vfx.update(0.05, s * 0.05);
    expect(vfx.activeShardCount).toBe(0);
    expect(vfx.activePuffCount).toBe(0);

    vfx.emitUpgradeCelebration(12, 2.4, 14, 0, 2.0, true);
    expect(vfx.activeShardCount).toBeGreaterThan(stdShards);
    expect(vfx.activeShardCount).toBeLessThanOrEqual(MAX_SHARD_PARTICLES);
    expect(vfx.activePuffCount).toBeLessThanOrEqual(MAX_PUFF_PARTICLES);

    // 2. Pond mist wisps & soft-blinking fireflies emit cleanly and respect headroom/pool limits
    for (let s = 0; s < 60; s += 1) vfx.update(0.05, 3 + s * 0.05);
    vfx.emitPondMistWisp(16, 0.05, 18);
    expect(vfx.activePuffCount).toBe(1);
    expect(vfx.emitFirefly(16, 0.8, 18)).toBe(true);
    expect(vfx.activeShardCount).toBe(1);

    // Flood test stays strictly capped within MAX_SHARD_PARTICLES / MAX_PUFF_PARTICLES and 2 draw calls
    for (let i = 0; i < 200; i += 1) {
      vfx.emitPondMistWisp(16, 0.05, 18);
      vfx.emitFirefly(16, 0.8, 18);
    }
    vfx.update(0.05, 6.5);
    expect(vfx.group.children.length).toBeLessThanOrEqual(2);
    expect(vfx.activeShardCount).toBeLessThanOrEqual(MAX_SHARD_PARTICLES);
    expect(vfx.activePuffCount).toBeLessThanOrEqual(MAX_PUFF_PARTICLES);

    // Every ambient wisp & firefly expires cleanly to 0 after ~7 seconds
    for (let s = 0; s < 160; s += 1) {
      vfx.update(0.05, 6.6 + s * 0.05);
    }
    expect(vfx.activeShardCount).toBe(0);
    expect(vfx.activePuffCount).toBe(0);

    vfx.dispose();
  });
});

describe('Pass 2 — Asset Manifest & Registry Parity', () => {
  it('registers every exported GLB in HERO_SLICE_MODEL_IDS including villager roles, clearer tools, wildlife, and survey markers', () => {
    const manifestPath = resolve(process.cwd(), 'public/assets/models/manifest.json');
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf-8')) as {
      count: number;
      list: string[];
    };
    const manifestStems = new Set(manifest.list.map((f) => f.replace(/\.glb$/i, '')));
    const registryStems = new Set<string>(HERO_SLICE_MODEL_IDS);

    expect(manifest.count).toBeGreaterThanOrEqual(143);
    expect(manifestStems.size).toBe(manifest.count);
    expect(HERO_SLICE_MODEL_IDS.length).toBeGreaterThanOrEqual(manifestStems.size);
    for (const req of [
      'villager_shepherd',
      'villager_sawyer',
      'villager_stonemason',
      'tool_axe',
      'tool_pickaxe',
      'tool_shovel',
      'wildlife_duck_mallard',
      'wildlife_duck_hen',
      'wildlife_deer',
      'wildlife_rabbit',
      'wildlife_bird',
      'survey_stake',
      'survey_cairn',
    ]) {
      expect(manifestStems.has(req)).toBe(true);
      expect(registryStems.has(req)).toBe(true);
    }
    for (const stem of manifestStems) {
      expect(registryStems.has(stem)).toBe(true);
    }
  });
});
