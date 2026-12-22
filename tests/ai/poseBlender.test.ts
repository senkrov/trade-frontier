import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  AssetRegistry,
  BOOT_ESSENTIAL_MODEL_IDS,
  HERO_SLICE_MODEL_IDS,
  isDynamicNodeName,
  resolveFallbackModelId,
} from '../../src/render/assetRegistry';
import { createQuackSharedUniforms } from '../../src/render/quackShader';
import {
  HEAD_PITCH_MAX_RAD,
  HEAD_PITCH_MIN_RAD,
  HEAD_PITCH_UP_LIMIT_RAD,
  HEAD_ROLL_LIMIT_RAD,
  HEAD_YAW_LIMIT_RAD,
  PERIPHERAL_LOOK_CONE_RAD,
  POSE_STIFFNESS_PROFILES,
  applyCursorReactionPose,
  applyPoseChannelsToRig,
  applyTwoHandCarryOverlay,
  asymmetricStrikeWave,
  blendPoseChannels,
  captureArticulatedRig,
  computeCameraLookUpPitch,
  computeRelativeLookAngles,
  copyPoseChannels,
  createPoseBlender,
  createPoseChannels,
  rebindPoseBlenderRig,
  resetPoseTarget,
  snapPoseToTarget,
  stepPoseBlender,
  type CarryHoldStyle,
  type PoseStiffnessProfile,
} from '../../src/ai/poseBlender';

function buildFull12NodeVillagerGroup(options?: {
  readonly includeCarrySocket?: boolean;
  readonly includeToolSocket?: boolean;
}): THREE.Group {
  const withCarry = options?.includeCarrySocket ?? true;
  const withTool = options?.includeToolSocket ?? true;

  const root = new THREE.Group();
  root.name = 'Villager_Root';

  const hips = new THREE.Group();
  hips.name = 'Hips';
  hips.position.set(0, 0.56, 0);
  root.add(hips);

  const body = new THREE.Group();
  body.name = 'Body';
  body.position.set(0, 0, 0);
  hips.add(body);

  const head = new THREE.Group();
  head.name = 'Head';
  head.position.set(0, 0.47, 0);
  body.add(head);

  if (withCarry) {
    const carrySocket = new THREE.Object3D();
    carrySocket.name = 'Carry_Socket';
    carrySocket.position.set(0, 0.22, 0.24);
    body.add(carrySocket);
  }

  const armL = new THREE.Group();
  armL.name = 'Arm_L';
  armL.position.set(0.215, 0.40, 0);
  body.add(armL);

  const forearmL = new THREE.Group();
  forearmL.name = 'Forearm_L';
  forearmL.position.set(0, -0.18, 0);
  armL.add(forearmL);

  const armR = new THREE.Group();
  armR.name = 'Arm_R';
  armR.position.set(-0.215, 0.40, 0);
  body.add(armR);

  const forearmR = new THREE.Group();
  forearmR.name = 'Forearm_R';
  forearmR.position.set(0, -0.18, 0);
  armR.add(forearmR);

  if (withTool) {
    const toolSocket = new THREE.Object3D();
    toolSocket.name = 'Tool_Socket';
    toolSocket.position.set(0, -0.175, 0.02);
    forearmR.add(toolSocket);
  }

  const legL = new THREE.Group();
  legL.name = 'Leg_L';
  legL.position.set(0.095, 0, 0);
  hips.add(legL);

  const shinL = new THREE.Group();
  shinL.name = 'Shin_L';
  shinL.position.set(0, -0.28, 0);
  legL.add(shinL);

  const legR = new THREE.Group();
  legR.name = 'Leg_R';
  legR.position.set(-0.095, 0, 0);
  hips.add(legR);

  const shinR = new THREE.Group();
  shinR.name = 'Shin_R';
  shinR.position.set(0, -0.28, 0);
  legR.add(shinR);

  root.updateMatrixWorld(true);
  return root;
}

function buildLegacy6NodeFlatRig(): THREE.Group {
  const root = new THREE.Group();
  for (const [name, x, y, z] of [
    ['Body', 0, 0.48, 0],
    ['Head', 0, 1.04, 0],
    ['Arm_L', 0.23, 0.94, 0],
    ['Arm_R', -0.23, 0.94, 0],
    ['Leg_L', 0.09, 0.48, 0],
    ['Leg_R', -0.09, 0.48, 0],
  ] as const) {
    const node = new THREE.Group();
    node.name = name;
    node.position.set(x, y, z);
    root.add(node);
  }
  root.updateMatrixWorld(true);
  return root;
}

function extractLocalEulerXYZ(obj: THREE.Object3D): THREE.Euler {
  return new THREE.Euler().setFromQuaternion(obj.quaternion, 'XYZ');
}

describe('Asset Contract — Parallel Blender Character Variants, Builder Hammer & Rig Protection', () => {
  it('pre-registers new townsfolk variants, villager_builder, and tool_hammer with clean zero-404 fallbacks', async () => {
    const newIds = [
      'villager_townsfolk_b',
      'villager_townsfolk_c',
      'villager_townsfolk_d',
      'villager_builder',
      'tool_hammer',
    ] as const;

    for (const id of newIds) {
      expect(HERO_SLICE_MODEL_IDS).toContain(id);
      expect(BOOT_ESSENTIAL_MODEL_IDS).toContain(id);
    }

    expect(resolveFallbackModelId('villager_townsfolk_b')).toBe('villager_idle');
    expect(resolveFallbackModelId('villager_townsfolk_c')).toBe('villager_idle');
    expect(resolveFallbackModelId('villager_townsfolk_d')).toBe('villager_idle');
    expect(resolveFallbackModelId('villager_builder')).toBe('villager_sawyer');
    expect(resolveFallbackModelId('tool_hammer')).toBe('tool_axe');

    const uniforms = createQuackSharedUniforms();
    const reg = new AssetRegistry(uniforms);

    const makeFakeRealTpl = (id: string) => ({
      id,
      root: buildFull12NodeVillagerGroup(),
      sockets: [],
      localBounds: new THREE.Box3(),
      occupancy: null,
      instancedParts: [],
      isFallback: false,
    });

    const internal = reg as unknown as {
      manifestIds: Set<string>;
      templates: Map<string, ReturnType<typeof makeFakeRealTpl>>;
    };
    internal.manifestIds = new Set(['villager_idle', 'villager_sawyer', 'tool_axe']);
    internal.templates.set('villager_idle', makeFakeRealTpl('villager_idle'));
    internal.templates.set('villager_sawyer', makeFakeRealTpl('villager_sawyer'));
    internal.templates.set('tool_axe', makeFakeRealTpl('tool_axe'));

    for (const id of newIds) {
      expect(reg.hasRealTemplate(id)).toBe(true);
      const loaded = await reg.loadModel(id, '/assets/models');
      expect(loaded.isFallback).toBe(false);
    }

    expect((await reg.loadModel('villager_townsfolk_b')).id).toBe('villager_idle');
    expect((await reg.loadModel('villager_builder')).id).toBe('villager_sawyer');
    expect((await reg.loadModel('tool_hammer')).id).toBe('tool_axe');

    reg.dispose();
  });

  it('protects all 12 articulated villager rig nodes, Carry_Socket, Tool_Socket, and Prop_* from mesh consolidation', () => {
    const protectedNodes = [
      'Hips',
      'Body',
      'Head',
      'Arm_L',
      'Forearm_L',
      'Arm_R',
      'Forearm_R',
      'Leg_L',
      'Shin_L',
      'Leg_R',
      'Shin_R',
      'Tool_Socket',
      'Carry_Socket',
      'Prop_Hammer',
      'Prop_FellingAxe',
    ];
    for (const name of protectedNodes) {
      expect(isDynamicNodeName(name), `Expected "${name}" to be protected`).toBe(true);
    }
    expect(isDynamicNodeName('TownHall_T1_Body')).toBe(false);

    // Simulate processLoadedScene on a villager GLB where Body & Sibling meshes sit at identity (0,0,0)
    const uniforms = createQuackSharedUniforms();
    const reg = new AssetRegistry(uniforms);
    const scene = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial({ name: 'Mat_Char_Villager', color: 0xffffff });
    const makeColoredGeo = () => {
      const g = new THREE.BoxGeometry(0.1, 0.1, 0.1);
      const count = g.getAttribute('position').count;
      g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(count * 3).fill(0.8), 3));
      return g;
    };

    const hips = new THREE.Group();
    hips.name = 'Hips';
    scene.add(hips);

    const bodyMesh = new THREE.Mesh(makeColoredGeo(), mat);
    bodyMesh.name = 'Body';
    hips.add(bodyMesh);

    const headMesh = new THREE.Mesh(makeColoredGeo(), mat);
    headMesh.name = 'Head'; // identity transform leaf mesh — must NEVER be merged away!
    bodyMesh.add(headMesh);

    const carrySock = new THREE.Object3D();
    carrySock.name = 'Carry_Socket';
    bodyMesh.add(carrySock);

    const armL = new THREE.Mesh(makeColoredGeo(), mat);
    armL.name = 'Arm_L';
    bodyMesh.add(armL);
    const forearmL = new THREE.Mesh(makeColoredGeo(), mat);
    forearmL.name = 'Forearm_L';
    armL.add(forearmL);

    const armR = new THREE.Mesh(makeColoredGeo(), mat);
    armR.name = 'Arm_R';
    bodyMesh.add(armR);
    const forearmR = new THREE.Mesh(makeColoredGeo(), mat);
    forearmR.name = 'Forearm_R';
    armR.add(forearmR);
    const toolSock = new THREE.Object3D();
    toolSock.name = 'Tool_Socket';
    forearmR.add(toolSock);
    const propHammer = new THREE.Mesh(makeColoredGeo(), mat);
    propHammer.name = 'Prop_Hammer';
    toolSock.add(propHammer);

    const legL = new THREE.Mesh(makeColoredGeo(), mat);
    legL.name = 'Leg_L';
    hips.add(legL);
    const shinL = new THREE.Mesh(makeColoredGeo(), mat);
    shinL.name = 'Shin_L';
    legL.add(shinL);

    const legR = new THREE.Mesh(makeColoredGeo(), mat);
    legR.name = 'Leg_R';
    hips.add(legR);
    const shinR = new THREE.Mesh(makeColoredGeo(), mat);
    shinR.name = 'Shin_R';
    legR.add(shinR);

    const processed = (
      reg as unknown as {
        processLoadedScene: (id: string, root: THREE.Group) => { root: THREE.Group };
      }
    ).processLoadedScene('villager_builder', scene);

    const captured = captureArticulatedRig(processed.root);
    expect(captured.hasFull12NodeRig).toBe(true);
    expect(captured.hips).not.toBeNull();
    expect(captured.body).not.toBeNull();
    expect(captured.head).not.toBeNull();
    expect(captured.armL).not.toBeNull();
    expect(captured.forearmL).not.toBeNull();
    expect(captured.armR).not.toBeNull();
    expect(captured.forearmR).not.toBeNull();
    expect(captured.legL).not.toBeNull();
    expect(captured.shinL).not.toBeNull();
    expect(captured.legR).not.toBeNull();
    expect(captured.shinR).not.toBeNull();
    expect(captured.toolSocket).not.toBeNull();
    expect(captured.carrySocket).not.toBeNull();
    expect(processed.root.getObjectByName('Prop_Hammer')).toBeDefined();

    reg.dispose();
  });
});

describe('PoseBlender — Rig Capture, Stiffness Profiles, Attention Layer & Biomechanical Helpers', () => {
  it('captures 12-node rigs with Carry_Socket + Tool_Socket and degrades gracefully on partial or 6-node rigs', () => {
    const fullGroup = buildFull12NodeVillagerGroup({
      includeCarrySocket: true,
      includeToolSocket: true,
    });
    const fullRig = captureArticulatedRig(fullGroup);

    expect(fullRig.hasFull12NodeRig).toBe(true);
    expect(fullRig.carrySocket).not.toBeNull();
    expect(fullRig.carrySocket?.name).toBe('Carry_Socket');
    expect(fullRig.toolSocket).not.toBeNull();
    expect(fullRig.toolSocket?.name).toBe('Tool_Socket');
    expect(fullRig.hips?.isDirectChildOfRoot).toBe(true);
    expect(fullRig.body?.isDirectChildOfRoot).toBe(false);

    // 12-node rig before Carry_Socket is added in GLB still reports hasFull12NodeRig = true
    const preCarryRig = captureArticulatedRig(
      buildFull12NodeVillagerGroup({ includeCarrySocket: false }),
    );
    expect(preCarryRig.hasFull12NodeRig).toBe(true);
    expect(preCarryRig.carrySocket).toBeNull();
    expect(preCarryRig.toolSocket).not.toBeNull();

    // Legacy 6-node flat fallback rig
    const legacyGroup = buildLegacy6NodeFlatRig();
    const legacyRig = captureArticulatedRig(legacyGroup);
    expect(legacyRig.hasFull12NodeRig).toBe(false);
    expect(legacyRig.hips).toBeNull();
    expect(legacyRig.forearmL).toBeNull();
    expect(legacyRig.shinL).toBeNull();
    expect(legacyRig.carrySocket).toBeNull();
    expect(legacyRig.toolSocket).toBeNull();
    expect(legacyRig.head?.isDirectChildOfRoot).toBe(true);

    // Applying channels onto legacy 6-node and completely empty rigs never throws
    const blender = createPoseBlender(legacyRig);
    blender.target.hipsY = -0.05;
    blender.target.bodyPitch = 0.12;
    blender.target.forearmLPitch = -0.8;
    blender.target.lookYaw = 0.4;
    snapPoseToTarget(blender);
    expect(legacyRig.body!.obj.position.y).toBeCloseTo(0.43, 5);
    expect(legacyRig.head!.obj.position.y).toBeCloseTo(0.99, 5);

    const emptyRig = captureArticulatedRig(new THREE.Group());
    rebindPoseBlenderRig(blender, emptyRig);
    expect(() => stepPoseBlender(blender, 0.016, 'normal')).not.toThrow();
  });

  it('maintains frame-rate independence and strict monotonicity across all 5 stiffness profiles', () => {
    const profiles: readonly PoseStiffnessProfile[] = [
      'normal',
      'snappy',
      'relaxed',
      'heavy_carry',
      'attentive',
    ];

    expect(POSE_STIFFNESS_PROFILES.normal.attention).toBeCloseTo(9.5, 5);
    expect(POSE_STIFFNESS_PROFILES.snappy.attention).toBeCloseTo(13, 5);
    expect(POSE_STIFFNESS_PROFILES.relaxed.attention).toBeCloseTo(6.5, 5);
    expect(POSE_STIFFNESS_PROFILES.heavy_carry).toEqual({
      hips: 9,
      torsoHead: 8,
      limbs: 12,
      attention: 7,
    });
    expect(POSE_STIFFNESS_PROFILES.attentive).toEqual({
      hips: 12,
      torsoHead: 11,
      limbs: 15,
      attention: 14,
    });

    for (const profile of profiles) {
      const target = createPoseChannels();
      target.hipsY = -0.18;
      target.bodyPitch = 0.32;
      target.headYaw = 0.25;
      target.lookYaw = 0.62;
      target.lookPitch = -0.24;
      target.lookRoll = 0.12;
      target.armLPitch = -1.15;
      target.shinRPitch = 0.54;

      const fine = createPoseChannels();
      const coarse = createPoseChannels();
      const single = createPoseChannels();

      let prevLookYaw = 0;
      let prevArmLPitch = 0;
      for (let i = 0; i < 60; i += 1) {
        blendPoseChannels(fine, target, 0.01, profile);
        // Strictly monotonic toward target without overshoot
        expect(fine.lookYaw).toBeGreaterThan(prevLookYaw);
        expect(fine.lookYaw).toBeLessThanOrEqual(target.lookYaw);
        expect(fine.armLPitch).toBeLessThan(prevArmLPitch);
        expect(fine.armLPitch).toBeGreaterThanOrEqual(target.armLPitch);
        prevLookYaw = fine.lookYaw;
        prevArmLPitch = fine.armLPitch;
      }

      for (let i = 0; i < 12; i += 1) {
        blendPoseChannels(coarse, target, 0.05, profile);
      }
      blendPoseChannels(single, target, 0.6, profile);

      // Exact exponential integration matches regardless of frame timestep subdivision
      for (const key of Object.keys(target) as (keyof typeof target)[]) {
        expect(fine[key]).toBeCloseTo(coarse[key], 10);
        expect(fine[key]).toBeCloseTo(single[key], 10);
      }
    }

    // Verify zero/negative dt is a clean no-op and reset/copy cover attention channels
    const ch = createPoseChannels();
    ch.lookYaw = 0.5;
    ch.lookPitch = -0.2;
    ch.lookRoll = 0.1;
    const copy = createPoseChannels();
    copyPoseChannels(copy, ch);
    expect(copy.lookYaw).toBe(0.5);
    expect(copy.lookPitch).toBe(-0.2);
    expect(copy.lookRoll).toBe(0.1);

    resetPoseTarget(ch);
    expect(ch.lookYaw).toBe(0);
    expect(ch.lookPitch).toBe(0);
    expect(ch.lookRoll).toBe(0);
    blendPoseChannels(copy, ch, 0, 'attentive');
    expect(copy.lookYaw).toBe(0.5);
  });

  it('couples 18% lookYaw / 12% lookPitch into Body and anatomically clamps combined neck angles', () => {
    const rig = captureArticulatedRig(buildFull12NodeVillagerGroup());
    const cur = createPoseChannels();
    cur.bodyYaw = 0.10;
    cur.bodyPitch = 0.05;
    cur.headYaw = 0.15;
    cur.headPitch = -0.08;
    cur.headRoll = 0.05;

    cur.lookYaw = 0.50;
    cur.lookPitch = 0.25;
    cur.lookRoll = 0.10;

    applyPoseChannelsToRig(rig, cur);

    const bodyEuler = extractLocalEulerXYZ(rig.body!.obj);
    const headEuler = extractLocalEulerXYZ(rig.head!.obj);

    // Body receives 18% of lookYaw and 12% of lookPitch
    expect(bodyEuler.y).toBeCloseTo(0.10 + 0.50 * 0.18, 5);
    expect(bodyEuler.x).toBeCloseTo(0.05 + 0.25 * 0.12, 5);

    // Head receives 82% of lookYaw and 88% of lookPitch (unclamped range)
    expect(headEuler.y).toBeCloseTo(0.15 + 0.50 * 0.82, 5);
    expect(headEuler.x).toBeCloseTo(-0.08 + 0.25 * 0.88, 5);
    expect(headEuler.z).toBeCloseTo(0.15, 5);

    // Extreme combined base + attention angles clamp strictly to anatomical limits (never owl-spin!)
    cur.headYaw = 0.65;
    cur.lookYaw = 1.20;
    cur.headPitch = 0.40;
    cur.lookPitch = 0.80;
    cur.headRoll = 0.28;
    cur.lookRoll = 0.40;
    applyPoseChannelsToRig(rig, cur);

    const clampedPos = extractLocalEulerXYZ(rig.head!.obj);
    expect(clampedPos.y).toBeCloseTo(HEAD_YAW_LIMIT_RAD, 5);
    expect(clampedPos.x).toBeCloseTo(HEAD_PITCH_MAX_RAD, 5);
    expect(clampedPos.z).toBeCloseTo(HEAD_ROLL_LIMIT_RAD, 5);

    cur.headYaw = -0.65;
    cur.lookYaw = -1.20;
    cur.headPitch = -0.35;
    cur.lookPitch = -0.90;
    cur.headRoll = -0.28;
    cur.lookRoll = -0.40;
    applyPoseChannelsToRig(rig, cur);

    const clampedNeg = extractLocalEulerXYZ(rig.head!.obj);
    expect(clampedNeg.y).toBeCloseTo(-HEAD_YAW_LIMIT_RAD, 5);
    expect(clampedNeg.x).toBeCloseTo(HEAD_PITCH_MIN_RAD, 5);
    expect(clampedNeg.z).toBeCloseTo(-HEAD_ROLL_LIMIT_RAD, 5);
  });

  it('computes accurate relative look angles and peripheral cone membership across cardinal and diagonal facings', () => {
    const eyeY = 1.25;
    const facings = [
      0, // +Z
      Math.PI / 2, // +X
      -Math.PI / 2, // -X
      Math.PI, // -Z
      Math.PI / 4, // +X/+Z diagonal
      (-3 * Math.PI) / 4, // -X/-Z diagonal
      Math.PI * 2 + Math.PI / 3, // wrapped > 2π facing
    ];

    for (const facingY of facings) {
      const fwdX = Math.sin(facingY);
      const fwdZ = Math.cos(facingY);
      // Agent's local left (+X when facing +Z) in world coordinates is (+cos(facingY), -sin(facingY))
      const leftX = Math.cos(facingY);
      const leftZ = -Math.sin(facingY);

      // 1. Dead-ahead level target
      const ahead = computeRelativeLookAngles(
        10,
        -6,
        facingY,
        eyeY,
        10 + fwdX * 4,
        eyeY,
        -6 + fwdZ * 4,
      );
      expect(ahead.yaw).toBeCloseTo(0, 6);
      expect(ahead.pitch).toBeCloseTo(0, 6);
      expect(ahead.inFrontCone).toBe(true);

      // 2. +35 deg to agent's left & elevated (+1.4u up -> negative pitch)
      const a35 = (35 * Math.PI) / 180;
      const dirLeft35X = fwdX * Math.cos(a35) + leftX * Math.sin(a35);
      const dirLeft35Z = fwdZ * Math.cos(a35) + leftZ * Math.sin(a35);
      const leftUp = computeRelativeLookAngles(
        10,
        -6,
        facingY,
        eyeY,
        10 + dirLeft35X * 4,
        eyeY + 1.4,
        -6 + dirLeft35Z * 4,
      );
      expect(leftUp.inFrontCone).toBe(true);
      expect(leftUp.yaw).toBeGreaterThan(0.42);
      expect(leftUp.yaw).toBeLessThan(a35);
      expect(leftUp.pitch).toBeLessThan(-0.2);

      // 3. Symmetric -35 deg to agent's right & low (-1.0u down -> positive pitch)
      const dirRight35X = fwdX * Math.cos(a35) - leftX * Math.sin(a35);
      const dirRight35Z = fwdZ * Math.cos(a35) - leftZ * Math.sin(a35);
      const rightDown = computeRelativeLookAngles(
        10,
        -6,
        facingY,
        eyeY,
        10 + dirRight35X * 4,
        eyeY - 1.0,
        -6 + dirRight35Z * 4,
      );
      expect(rightDown.inFrontCone).toBe(true);
      expect(rightDown.yaw).toBeCloseTo(-leftUp.yaw, 6);
      expect(rightDown.pitch).toBeGreaterThan(0.15);

      // 4. Peripheral cone edge: inside (1.35 rad) vs outside (1.42 rad) vs directly behind (π)
      const insideEdge = computeRelativeLookAngles(
        0,
        0,
        facingY,
        eyeY,
        (fwdX * Math.cos(1.35) + leftX * Math.sin(1.35)) * 3,
        eyeY,
        (fwdZ * Math.cos(1.35) + leftZ * Math.sin(1.35)) * 3,
      );
      expect(insideEdge.inFrontCone).toBe(true);
      expect(Math.abs(insideEdge.yaw)).toBeLessThanOrEqual(PERIPHERAL_LOOK_CONE_RAD);

      const outsideEdge = computeRelativeLookAngles(
        0,
        0,
        facingY,
        eyeY,
        (fwdX * Math.cos(1.42) + leftX * Math.sin(1.42)) * 3,
        eyeY,
        (fwdZ * Math.cos(1.42) + leftZ * Math.sin(1.42)) * 3,
      );
      expect(outsideEdge.inFrontCone).toBe(false);

      const behind = computeRelativeLookAngles(
        0,
        0,
        facingY,
        eyeY,
        -fwdX * 3,
        eyeY + 1.0,
        -fwdZ * 3,
      );
      expect(behind.inFrontCone).toBe(false);
      expect(behind.yaw).toBeCloseTo(0, 6);
    }

    // Smooth continuity across ±π rear seam (zero sudden left-to-right neck snap behind back)
    const nearBackLeft = computeRelativeLookAngles(0, 0, 0, eyeY, 0.01, eyeY, -5);
    const nearBackRight = computeRelativeLookAngles(0, 0, 0, eyeY, -0.01, eyeY, -5);
    expect(nearBackLeft.inFrontCone).toBe(false);
    expect(nearBackRight.inFrontCone).toBe(false);
    expect(Math.abs(nearBackLeft.yaw - nearBackRight.yaw)).toBeLessThan(1e-3);

    // Coincident point safety (zero NaNs)
    const sameSpot = computeRelativeLookAngles(3, 4, 0, eyeY, 3, eyeY, 4);
    expect(sameSpot).toEqual({ yaw: 0, pitch: 0, inFrontCone: true });
  });

  it('positions arms, spine lean, and knees across all 4 CarryHoldStyles with two-handed chest cradling', () => {
    const styles: readonly CarryHoldStyle[] = ['crate', 'sack', 'basket', 'log_shoulder'];

    const samples = new Map<CarryHoldStyle, ReturnType<typeof createPoseChannels>>();
    for (const style of styles) {
      const group = buildFull12NodeVillagerGroup();
      const rig = captureArticulatedRig(group);
      const ch = createPoseChannels();
      applyTwoHandCarryOverlay(ch, style, Math.PI * 0.25, 1.0);
      applyPoseChannelsToRig(rig, ch);
      group.updateMatrixWorld(true);
      samples.set(style, ch);

      // Spine leans forward to counterbalance load, knees flex, and arms lift forward
      expect(ch.bodyPitch).toBeGreaterThan(0.05);
      expect(ch.shinLPitch).toBeGreaterThan(0.08);
      expect(ch.shinRPitch).toBeGreaterThan(0.08);
      expect(ch.armLPitch).toBeLessThan(-0.55);
      expect(ch.armRPitch).toBeLessThan(-0.55);
      expect(ch.forearmLPitch).toBeLessThan(-0.80);
      expect(ch.forearmRPitch).toBeLessThan(-0.80);

      // Verify actual 3D wrist/forearm positions project forward (+Z) and inward around chest front
      const wristL = new THREE.Vector3(0, -0.165, 0.02).applyMatrix4(rig.forearmL!.obj.matrixWorld);
      const wristR = new THREE.Vector3(0, -0.165, 0.02).applyMatrix4(rig.forearmR!.obj.matrixWorld);
      expect(wristL.z).toBeGreaterThan(0.22);
      expect(wristR.z).toBeGreaterThan(0.22);
      expect(wristL.x).toBeGreaterThan(0.10);
      expect(wristL.x).toBeLessThan(0.215); // angled inward from +0.215 shoulder!
      expect(wristR.x).toBeLessThan(-0.10);
      expect(wristR.x).toBeGreaterThan(-0.215); // angled inward from -0.215 shoulder!
    }

    // Heavy sack induces deeper knee bend, lower hips, and stronger forward lean than light basket
    const sack = samples.get('sack')!;
    const basket = samples.get('basket')!;
    expect(sack.bodyPitch).toBeGreaterThan(basket.bodyPitch);
    expect(sack.hipsY).toBeLessThan(basket.hipsY);
    expect(sack.shinLPitch).toBeGreaterThan(basket.shinLPitch);

    // Log shoulder raises right arm significantly higher than left cradle arm
    const logShoulder = samples.get('log_shoulder')!;
    expect(logShoulder.armRPitch).toBeLessThan(logShoulder.armLPitch - 0.35);
    expect(Math.abs(logShoulder.bodyRoll)).toBeGreaterThan(0.03);
  });

  it('produces weighted anticipation, fast gravity downstroke, cushioned recovery, and C0 continuity in asymmetricStrikeWave', () => {
    const start = asymmetricStrikeWave(0.0);
    const apex = asymmetricStrikeWave(0.48);
    const impact = asymmetricStrikeWave(0.62);
    const midRecovery = asymmetricStrikeWave(0.74);
    const wrap = asymmetricStrikeWave(1.0);

    expect(start).toEqual({ lift: 0, strike: 0, recovery: 0, impactPulse: 0 });
    expect(wrap).toEqual(start);

    // Apex of anticipation wind-up at 0.48 (with slight hang near top from 0.40..0.48)
    expect(asymmetricStrikeWave(0.40).lift).toBeGreaterThan(0.95);
    expect(apex.lift).toBeCloseTo(1.0, 5);
    expect(apex.strike).toBeCloseTo(0.0, 5);
    expect(apex.recovery).toBeCloseTo(0.0, 5);

    // Crisp bottom of gravity-assisted strike at 0.62
    expect(impact.lift).toBeCloseTo(0.0, 5);
    expect(impact.strike).toBeCloseTo(1.0, 5);
    expect(impact.impactPulse).toBeCloseTo(1.0, 5);

    // Cushioned recoil & recovery in 0.62..1.0
    expect(midRecovery.recovery).toBeGreaterThan(0.75);
    expect(midRecovery.lift).toBe(0);
    expect(midRecovery.strike).toBeGreaterThan(0.2);
    expect(midRecovery.strike).toBeLessThan(0.95);

    // Downstroke rate (1.0 over 0.14 phase) is >3x steeper than anticipation lift (1.0 over 0.48 phase)
    const avgLiftSlope = (apex.lift - start.lift) / 0.48;
    const avgStrikeSlope = (impact.strike - apex.strike) / (0.62 - 0.48);
    expect(avgStrikeSlope).toBeGreaterThan(avgLiftSlope * 3.2);

    // Fine-grid C0 continuity & [0, 1] bounds across full cycle + negative/wrapped phases
    const N = 1000;
    let prev = asymmetricStrikeWave(0);
    for (let i = 1; i <= N; i += 1) {
      const p = i / N;
      const cur = asymmetricStrikeWave(p);
      for (const ch of ['lift', 'strike', 'recovery', 'impactPulse'] as const) {
        expect(cur[ch]).toBeGreaterThanOrEqual(0);
        expect(cur[ch]).toBeLessThanOrEqual(1);
        expect(Math.abs(cur[ch] - prev[ch])).toBeLessThan(0.035);
      }
      prev = cur;
    }

    expect(asymmetricStrikeWave(-0.38).strike).toBeCloseTo(impact.strike, 6);
    expect(asymmetricStrikeWave(1.62).impactPulse).toBeCloseTo(impact.impactPulse, 6);
  });

  it('pitches Head unmistakably UP toward elevated isometric camera and drives right-wave, free-left-wave/tool-salute, and cargo double-nod in applyCursorReactionPose', () => {
    expect(HEAD_PITCH_UP_LIMIT_RAD).toBeLessThanOrEqual(-0.60);
    expect(HEAD_PITCH_MIN_RAD).toBe(HEAD_PITCH_UP_LIMIT_RAD);

    // Isometric camera ~35.26 deg elevation above villager at (12, 1.15, 12)
    const upPitch = computeCameraLookUpPitch(12, 1.15, 12, 32, 22, 32);
    expect(upPitch).toBeLessThanOrEqual(-0.50);
    expect(upPitch).toBeGreaterThanOrEqual(HEAD_PITCH_UP_LIMIT_RAD);

    // Stage 1 notice only (0.0s..0.65s): clear upward lookPitch + backward chest lift + curious tilt
    const stage1 = createPoseChannels();
    applyCursorReactionPose(stage1, {
      noticeWeight: 1,
      engageWeight: 0,
      relativeCameraYaw: 0.42,
      cameraLookPitch: upPitch,
      elapsedSec: 1.0,
      seed: 4,
      handMode: 'unencumbered',
    });
    expect(stage1.lookPitch).toBeLessThanOrEqual(-0.50);
    expect(stage1.bodyPitch).toBeLessThan(-0.08);
    expect(stage1.bodyYaw).toBeGreaterThan(0.10);
    expect(stage1.lookYaw).toBeGreaterThan(0.20);
    expect(Math.abs(stage1.lookRoll)).toBeCloseTo(0.10, 4);

    const rig = captureArticulatedRig(buildFull12NodeVillagerGroup());
    applyPoseChannelsToRig(rig, stage1);
    const headEuler = extractLocalEulerXYZ(rig.head!.obj);
    expect(headEuler.x).toBeLessThan(-0.45);
    expect(Math.abs(headEuler.y)).toBeLessThanOrEqual(HEAD_YAW_LIMIT_RAD + 1e-6);

    // Stage 2A — Unencumbered: high overhead RIGHT-arm wave (~5.5 Hz oscillation)
    const unencA = createPoseChannels();
    const unencB = createPoseChannels();
    applyCursorReactionPose(unencA, {
      noticeWeight: 1,
      engageWeight: 1,
      relativeCameraYaw: 0,
      cameraLookPitch: upPitch,
      elapsedSec: 1.0,
      seed: 2,
      handMode: 'unencumbered',
    });
    applyCursorReactionPose(unencB, {
      noticeWeight: 1,
      engageWeight: 1,
      relativeCameraYaw: 0,
      cameraLookPitch: upPitch,
      elapsedSec: 1.0 + 0.5 / 5.5, // half wave cycle later
      seed: 2,
      handMode: 'unencumbered',
    });
    expect(unencA.armRPitch).toBeLessThan(-2.15);
    expect(unencA.armLPitch).toBeGreaterThan(-0.35);
    expect(Math.abs(unencA.forearmRPitch - unencB.forearmRPitch)).toBeGreaterThan(0.35);
    expect(Math.abs(unencA.armRRoll - unencB.armRRoll)).toBeGreaterThan(0.25);

    // Stage 2B — Right-hand tool specialist: high overhead FREE LEFT-ARM wave while right arm stays low
    const toolWave = createPoseChannels();
    applyCursorReactionPose(toolWave, {
      noticeWeight: 1,
      engageWeight: 1,
      relativeCameraYaw: 0,
      cameraLookPitch: upPitch,
      elapsedSec: 1.2,
      seed: 7,
      handMode: 'right_hand_tool',
      cycleIndex: 0,
      cycleElapsedSec: 0.5,
    });
    expect(toolWave.armLPitch).toBeLessThan(-2.15);
    expect(toolWave.armRPitch).toBeGreaterThan(-0.35);

    // Alternate cycle (`cycleIndex: 1`) starts with a proud two-beat right-hand tool salute
    const toolSalute = createPoseChannels();
    applyCursorReactionPose(toolSalute, {
      noticeWeight: 1,
      engageWeight: 1,
      relativeCameraYaw: 0,
      cameraLookPitch: upPitch,
      elapsedSec: 4.1,
      seed: 7,
      handMode: 'right_hand_tool',
      cycleIndex: 1,
      cycleElapsedSec: 0.4,
    });
    expect(toolSalute.armRPitch).toBeLessThan(-1.20);
    expect(toolSalute.armLPitch).toBeGreaterThan(-0.35);

    // Stage 2C — Two-handed cargo hauler: keeps both arms cradling cargo + double-nod
    const carryPose = createPoseChannels();
    applyTwoHandCarryOverlay(carryPose, 'crate', 0.3, 0);
    applyCursorReactionPose(carryPose, {
      noticeWeight: 1,
      engageWeight: 1,
      relativeCameraYaw: 0.15,
      cameraLookPitch: upPitch,
      elapsedSec: 0.35,
      seed: 0,
      handMode: 'two_hand_carry',
    });
    expect(carryPose.armLPitch).toBeLessThan(-0.55);
    expect(carryPose.armRPitch).toBeLessThan(-0.55);
    expect(carryPose.forearmLPitch).toBeLessThan(-0.85);
    expect(carryPose.forearmRPitch).toBeLessThan(-0.85);
    expect(carryPose.lookPitch).toBeLessThanOrEqual(-0.50);
  });
});
