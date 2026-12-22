import * as THREE from 'three';

/**
 * Captured rest transform for a single articulated villager node.
 */
export interface PartPose {
  readonly obj: THREE.Object3D;
  readonly restPos: THREE.Vector3;
  readonly restQuat: THREE.Quaternion;
  /** True when the node is a direct child of the model root (legacy flat fallback rigs). */
  readonly isDirectChildOfRoot: boolean;
}

/**
 * 12-node articulated villager hierarchy with `Tool_Socket` + `Carry_Socket` and full
 * graceful fallback for legacy 6-node rigs:
 *   `Hips` -> (`Body` -> (`Head`, `Carry_Socket`, `Arm_L` -> `Forearm_L`,
 *                         `Arm_R` -> `Forearm_R` -> `Tool_Socket`),
 *              `Leg_L` -> `Shin_L`, `Leg_R` -> `Shin_R`)
 * All optional joint/socket nodes are nullable so procedural fallbacks and legacy GLBs never throw.
 */
export interface ArticulatedRig {
  readonly root: THREE.Group;
  readonly hips: PartPose | null;
  readonly body: PartPose | null;
  readonly head: PartPose | null;
  readonly armL: PartPose | null;
  readonly forearmL: PartPose | null;
  readonly armR: PartPose | null;
  readonly forearmR: PartPose | null;
  readonly legL: PartPose | null;
  readonly shinL: PartPose | null;
  readonly legR: PartPose | null;
  readonly shinR: PartPose | null;
  readonly toolSocket: THREE.Object3D | null;
  readonly carrySocket: THREE.Object3D | null;
  readonly hasFull12NodeRig: boolean;
}

/**
 * Per-agent scalar pose channels (radians for rotations, world units for `hipsY`).
 *
 * Local axis conventions for Blender `-Y -> Three.js +Z` facing characters:
 * - Raising/swinging arms or thighs forward (`+Z`): **negative** pitch (`rx < 0`)
 * - Bending elbows (`forearm*Pitch`) forward/up: **negative** pitch (`rx < 0`)
 * - Bending knees (`shin*Pitch`) backward anatomically: **positive** pitch (`rx > 0`)
 * - Leaning torso (`bodyPitch`) or nodding head (`headPitch`/`lookPitch`) forward/down: **positive** pitch (`rx > 0`)
 * - Turning head/gaze left (`+X`): **positive** yaw (`ry > 0`); right (`-X`): **negative** yaw (`ry < 0`)
 * - Banking hips/torso left (`+X`): **negative** roll (`rz < 0`); right (`-X`): **positive** roll (`rz > 0`)
 * - Abducting `Arm_L` outward (`+X`): **positive** roll; `Arm_R` outward (`-X`): **negative** roll
 */
export interface PoseChannels {
  hipsY: number;
  hipsPitch: number;
  hipsYaw: number;
  hipsRoll: number;

  bodyPitch: number;
  bodyYaw: number;
  bodyRoll: number;

  headPitch: number;
  headYaw: number;
  headRoll: number;

  /** Independent additive head/eye attention layer (blended at `rates.attention` & coupled into upper chest). */
  lookPitch: number;
  lookYaw: number;
  lookRoll: number;

  armLPitch: number;
  armLYaw: number;
  armLRoll: number;
  forearmLPitch: number;

  armRPitch: number;
  armRYaw: number;
  armRRoll: number;
  forearmRPitch: number;

  legLPitch: number;
  legLRoll: number;
  shinLPitch: number;

  legRPitch: number;
  legRRoll: number;
  shinRPitch: number;
}

export type PoseStiffnessProfile =
  | 'normal'
  | 'snappy'
  | 'relaxed'
  | 'heavy_carry'
  | 'attentive';

export interface PoseStiffnessRates {
  readonly hips: number;
  readonly torsoHead: number;
  readonly limbs: number;
  readonly attention: number;
}

/**
 * Critically-damped exponential approach rates (`1 - Math.exp(-k * dt)`):
 * - `normal`: everyday walk, turn bank & smooth work transitions
 * - `snappy`: crisp strike impacts without 1-frame snaps
 * - `relaxed`: idle breathing, bench sitting, warming hands & fidget transitions
 * - `heavy_carry`: grounded laden locomotion with weighted upper-body inertia
 * - `attentive`: brisk social/POI gaze tracking while maintaining natural body follow
 */
export const POSE_STIFFNESS_PROFILES: Readonly<Record<PoseStiffnessProfile, PoseStiffnessRates>> = {
  normal: { hips: 13, torsoHead: 11, limbs: 16, attention: 9.5 },
  snappy: { hips: 20, torsoHead: 18, limbs: 28, attention: 13 },
  relaxed: { hips: 8, torsoHead: 8, limbs: 8, attention: 6.5 },
  heavy_carry: { hips: 9, torsoHead: 8, limbs: 12, attention: 7 },
  attentive: { hips: 12, torsoHead: 11, limbs: 15, attention: 14 },
};

export const HEAD_YAW_LIMIT_RAD = 0.78;
export const HEAD_PITCH_UP_LIMIT_RAD = -0.62;
export const HEAD_PITCH_MIN_RAD = HEAD_PITCH_UP_LIMIT_RAD;
export const HEAD_PITCH_MAX_RAD = 0.48;
export const HEAD_ROLL_LIMIT_RAD = 0.32;
export const PERIPHERAL_LOOK_CONE_RAD = 1.38;

export type CarryHoldStyle = 'crate' | 'sack' | 'basket' | 'log_shoulder';

export type CursorReactionHandMode =
  | 'unencumbered'
  | 'right_hand_tool'
  | 'two_hand_carry';

export interface CursorReactionPoseParams {
  /** Normalized Stage-1 notice blend `[0..1]` (`1` while hovered, smooth `1 -> 0` decay over `0.45s` linger). */
  readonly noticeWeight: number;
  /** Normalized Stage-2 engagement blend `[0..1]` (ramps `0 -> 1` once `hoverDwellSec >= 0.65s`). */
  readonly engageWeight: number;
  /** Signed yaw angle (radians) from villager's current `facingY` toward the camera. */
  readonly relativeCameraYaw: number;
  /** Upward camera elevation pitch (radians, negative = looking up; defaults to `-0.58`). */
  readonly cameraLookPitch?: number;
  /** Elapsed time in seconds driving smooth ~5.5 Hz wave oscillation & cheerful bounce. */
  readonly elapsedSec: number;
  /** Per-villager deterministic seed for natural phase & head-tilt personality. */
  readonly seed: number;
  /** Hand occupancy mode selecting right-arm wave vs left-arm wave / tool salute vs cargo double-nod. */
  readonly handMode: CursorReactionHandMode;
  /** Engagement cycle counter (`0, 1, 2...`, increments every `3.6s`) alternating left-arm wave & tool salute. */
  readonly cycleIndex?: number;
  /** Seconds elapsed within the current `3.6s` engagement cycle. */
  readonly cycleElapsedSec?: number;
  /** True when the villager is seated on a bench so seated legs/hips stay anchored. */
  readonly isSeatedOnBench?: boolean;
}

export interface RelativeLookAngles {
  readonly yaw: number;
  readonly pitch: number;
  readonly inFrontCone: boolean;
}

export interface AsymmetricStrikeSample {
  readonly lift: number;
  readonly strike: number;
  readonly recovery: number;
  readonly impactPulse: number;
}

export interface PoseBlender {
  rig: ArticulatedRig;
  readonly current: PoseChannels;
  readonly target: PoseChannels;
}

const TMP_EULER = new THREE.Euler();
const TMP_QUAT = new THREE.Quaternion();
const TWO_PI = Math.PI * 2;

function clampScalar(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function smoothstep01(x: number): number {
  const u = clampScalar(x, 0, 1);
  return u * u * (3 - 2 * u);
}

function normalizeSignedAngle(rad: number): number {
  let d = ((rad + Math.PI) % TWO_PI);
  if (d < 0) d += TWO_PI;
  return d - Math.PI;
}

/** Allocates a fresh zero-initialized `PoseChannels` record. */
export function createPoseChannels(): PoseChannels {
  return {
    hipsY: 0,
    hipsPitch: 0,
    hipsYaw: 0,
    hipsRoll: 0,

    bodyPitch: 0,
    bodyYaw: 0,
    bodyRoll: 0,

    headPitch: 0,
    headYaw: 0,
    headRoll: 0,

    lookPitch: 0,
    lookYaw: 0,
    lookRoll: 0,

    armLPitch: 0,
    armLYaw: 0,
    armLRoll: 0,
    forearmLPitch: 0,

    armRPitch: 0,
    armRYaw: 0,
    armRRoll: 0,
    forearmRPitch: 0,

    legLPitch: 0,
    legLRoll: 0,
    shinLPitch: 0,

    legRPitch: 0,
    legRRoll: 0,
    shinRPitch: 0,
  };
}

/** Resets every channel of `target` back to neutral rest (`0`) in-place (zero GC). */
export function resetPoseTarget(target: PoseChannels): void {
  target.hipsY = 0;
  target.hipsPitch = 0;
  target.hipsYaw = 0;
  target.hipsRoll = 0;

  target.bodyPitch = 0;
  target.bodyYaw = 0;
  target.bodyRoll = 0;

  target.headPitch = 0;
  target.headYaw = 0;
  target.headRoll = 0;

  target.lookPitch = 0;
  target.lookYaw = 0;
  target.lookRoll = 0;

  target.armLPitch = 0;
  target.armLYaw = 0;
  target.armLRoll = 0;
  target.forearmLPitch = 0;

  target.armRPitch = 0;
  target.armRYaw = 0;
  target.armRRoll = 0;
  target.forearmRPitch = 0;

  target.legLPitch = 0;
  target.legLRoll = 0;
  target.shinLPitch = 0;

  target.legRPitch = 0;
  target.legRRoll = 0;
  target.shinRPitch = 0;
}

/** Copies all 27 pose channels from `src` into `dst` in-place. */
export function copyPoseChannels(dst: PoseChannels, src: Readonly<PoseChannels>): void {
  dst.hipsY = src.hipsY;
  dst.hipsPitch = src.hipsPitch;
  dst.hipsYaw = src.hipsYaw;
  dst.hipsRoll = src.hipsRoll;

  dst.bodyPitch = src.bodyPitch;
  dst.bodyYaw = src.bodyYaw;
  dst.bodyRoll = src.bodyRoll;

  dst.headPitch = src.headPitch;
  dst.headYaw = src.headYaw;
  dst.headRoll = src.headRoll;

  dst.lookPitch = src.lookPitch;
  dst.lookYaw = src.lookYaw;
  dst.lookRoll = src.lookRoll;

  dst.armLPitch = src.armLPitch;
  dst.armLYaw = src.armLYaw;
  dst.armLRoll = src.armLRoll;
  dst.forearmLPitch = src.forearmLPitch;

  dst.armRPitch = src.armRPitch;
  dst.armRYaw = src.armRYaw;
  dst.armRRoll = src.armRRoll;
  dst.forearmRPitch = src.forearmRPitch;

  dst.legLPitch = src.legLPitch;
  dst.legLRoll = src.legLRoll;
  dst.shinLPitch = src.shinLPitch;

  dst.legRPitch = src.legRPitch;
  dst.legRRoll = src.legRRoll;
  dst.shinRPitch = src.shinRPitch;
}

/**
 * Pure critically-damped exponential blend of `current` toward `target`.
 * Frame-rate independent (`1 - Math.exp(-k * dt)`), monotonic, overshoot-free.
 */
export function blendPoseChannels(
  current: PoseChannels,
  target: Readonly<PoseChannels>,
  dtSeconds: number,
  stiffnessProfile: PoseStiffnessProfile = 'normal',
): void {
  const dt = Math.max(0, dtSeconds);
  if (dt <= 0) return;

  const rates = POSE_STIFFNESS_PROFILES[stiffnessProfile];
  const aHips = 1 - Math.exp(-rates.hips * dt);
  const aTorso = 1 - Math.exp(-rates.torsoHead * dt);
  const aLimb = 1 - Math.exp(-rates.limbs * dt);
  const aAttention = 1 - Math.exp(-rates.attention * dt);

  current.hipsY += (target.hipsY - current.hipsY) * aHips;
  current.hipsPitch += (target.hipsPitch - current.hipsPitch) * aHips;
  current.hipsYaw += (target.hipsYaw - current.hipsYaw) * aHips;
  current.hipsRoll += (target.hipsRoll - current.hipsRoll) * aHips;

  current.bodyPitch += (target.bodyPitch - current.bodyPitch) * aTorso;
  current.bodyYaw += (target.bodyYaw - current.bodyYaw) * aTorso;
  current.bodyRoll += (target.bodyRoll - current.bodyRoll) * aTorso;

  current.headPitch += (target.headPitch - current.headPitch) * aTorso;
  current.headYaw += (target.headYaw - current.headYaw) * aTorso;
  current.headRoll += (target.headRoll - current.headRoll) * aTorso;

  current.lookPitch += (target.lookPitch - current.lookPitch) * aAttention;
  current.lookYaw += (target.lookYaw - current.lookYaw) * aAttention;
  current.lookRoll += (target.lookRoll - current.lookRoll) * aAttention;

  current.armLPitch += (target.armLPitch - current.armLPitch) * aLimb;
  current.armLYaw += (target.armLYaw - current.armLYaw) * aLimb;
  current.armLRoll += (target.armLRoll - current.armLRoll) * aLimb;
  current.forearmLPitch += (target.forearmLPitch - current.forearmLPitch) * aLimb;

  current.armRPitch += (target.armRPitch - current.armRPitch) * aLimb;
  current.armRYaw += (target.armRYaw - current.armRYaw) * aLimb;
  current.armRRoll += (target.armRRoll - current.armRRoll) * aLimb;
  current.forearmRPitch += (target.forearmRPitch - current.forearmRPitch) * aLimb;

  current.legLPitch += (target.legLPitch - current.legLPitch) * aLimb;
  current.legLRoll += (target.legLRoll - current.legLRoll) * aLimb;
  current.shinLPitch += (target.shinLPitch - current.shinLPitch) * aLimb;

  current.legRPitch += (target.legRPitch - current.legRPitch) * aLimb;
  current.legRRoll += (target.legRRoll - current.legRRoll) * aLimb;
  current.shinRPitch += (target.shinRPitch - current.shinRPitch) * aLimb;
}

function findNodeCaseInsensitive(root: THREE.Object3D, name: string): THREE.Object3D | null {
  let found: THREE.Object3D | null = null;
  const targetLower = name.toLowerCase();
  root.traverse((child) => {
    if (!found && child.name.toLowerCase() === targetLower) {
      found = child;
    }
  });
  return found;
}

function capturePart(root: THREE.Group, name: string): PartPose | null {
  const obj = findNodeCaseInsensitive(root, name);
  if (!obj) return null;
  return {
    obj,
    restPos: obj.position.clone(),
    restQuat: obj.quaternion.clone(),
    isDirectChildOfRoot: obj.parent === root,
  };
}

/**
 * Captures all 12 articulated villager nodes (`Tool_Socket` + `Carry_Socket`) from a Three.js group.
 * Gracefully leaves absent nodes as `null` for legacy 6-node or procedural fallback rigs.
 */
export function captureArticulatedRig(root: THREE.Group): ArticulatedRig {
  const hips = capturePart(root, 'Hips');
  const body = capturePart(root, 'Body');
  const head = capturePart(root, 'Head');
  const armL = capturePart(root, 'Arm_L');
  const forearmL = capturePart(root, 'Forearm_L');
  const armR = capturePart(root, 'Arm_R');
  const forearmR = capturePart(root, 'Forearm_R');
  const legL = capturePart(root, 'Leg_L');
  const shinL = capturePart(root, 'Shin_L');
  const legR = capturePart(root, 'Leg_R');
  const shinR = capturePart(root, 'Shin_R');
  const toolSocket = findNodeCaseInsensitive(root, 'Tool_Socket');
  const carrySocket = findNodeCaseInsensitive(root, 'Carry_Socket');

  return {
    root,
    hips,
    body,
    head,
    armL,
    forearmL,
    armR,
    forearmR,
    legL,
    shinL,
    legR,
    shinR,
    toolSocket,
    carrySocket,
    hasFull12NodeRig: Boolean(hips && forearmL && forearmR && shinL && shinR),
  };
}

function applyPartEulerOffset(
  part: PartPose | null,
  rx: number,
  ry: number,
  rz: number,
  dy = 0,
): void {
  if (!part) return;
  TMP_EULER.set(rx, ry, rz, 'XYZ');
  TMP_QUAT.setFromEuler(TMP_EULER);
  part.obj.quaternion.copy(part.restQuat).multiply(TMP_QUAT);
  part.obj.position.set(part.restPos.x, part.restPos.y + dy, part.restPos.z);
}

/**
 * Applies blended `PoseChannels` onto either a 12-node or legacy 6-node/fallback rig.
 * Couples the additive attention layer (`lookYaw`, `lookPitch`, `lookRoll`) subtly into
 * `Body` (`18%` yaw, `12%` pitch) and clamps final combined neck angles anatomically
 * so heads never owl-spin.
 */
export function applyPoseChannelsToRig(rig: ArticulatedRig, cur: Readonly<PoseChannels>): void {
  const bodyPitch = cur.bodyPitch + cur.lookPitch * 0.12;
  const bodyYaw = cur.bodyYaw + cur.lookYaw * 0.18;

  const headPitch = clampScalar(
    cur.headPitch + cur.lookPitch * 0.88,
    HEAD_PITCH_MIN_RAD,
    HEAD_PITCH_MAX_RAD,
  );
  const headYaw = clampScalar(
    cur.headYaw + cur.lookYaw * 0.82,
    -HEAD_YAW_LIMIT_RAD,
    HEAD_YAW_LIMIT_RAD,
  );
  const headRoll = clampScalar(
    cur.headRoll + cur.lookRoll,
    -HEAD_ROLL_LIMIT_RAD,
    HEAD_ROLL_LIMIT_RAD,
  );

  const armLPitch = rig.forearmL ? cur.armLPitch : cur.armLPitch + cur.forearmLPitch * 0.25;
  const armRPitch = rig.forearmR ? cur.armRPitch : cur.armRPitch + cur.forearmRPitch * 0.25;

  if (rig.hips && !rig.body?.isDirectChildOfRoot) {
    applyPartEulerOffset(rig.hips, cur.hipsPitch, cur.hipsYaw, cur.hipsRoll, cur.hipsY);
    applyPartEulerOffset(rig.body, bodyPitch, bodyYaw, cur.bodyRoll);
    applyPartEulerOffset(rig.head, headPitch, headYaw, headRoll);

    applyPartEulerOffset(rig.armL, armLPitch, cur.armLYaw, cur.armLRoll);
    applyPartEulerOffset(rig.forearmL, cur.forearmLPitch, 0, 0);
    applyPartEulerOffset(rig.armR, armRPitch, cur.armRYaw, cur.armRRoll);
    applyPartEulerOffset(rig.forearmR, cur.forearmRPitch, 0, 0);

    applyPartEulerOffset(rig.legL, cur.legLPitch, 0, cur.legLRoll);
    applyPartEulerOffset(rig.shinL, cur.shinLPitch, 0, 0);
    applyPartEulerOffset(rig.legR, cur.legRPitch, 0, cur.legRRoll);
    applyPartEulerOffset(rig.shinR, cur.shinRPitch, 0, 0);
    return;
  }

  // Graceful legacy 6-node / flat procedural fallback mapping (hips === null)
  applyPartEulerOffset(
    rig.body,
    cur.hipsPitch + bodyPitch,
    cur.hipsYaw + bodyYaw,
    cur.hipsRoll + cur.bodyRoll,
    cur.hipsY,
  );
  applyPartEulerOffset(
    rig.head,
    headPitch,
    headYaw,
    headRoll,
    rig.head?.isDirectChildOfRoot ? cur.hipsY : 0,
  );

  applyPartEulerOffset(
    rig.armL,
    armLPitch,
    cur.armLYaw,
    cur.armLRoll,
    rig.armL?.isDirectChildOfRoot ? cur.hipsY : 0,
  );
  applyPartEulerOffset(rig.forearmL, cur.forearmLPitch, 0, 0);
  applyPartEulerOffset(
    rig.armR,
    armRPitch,
    cur.armRYaw,
    cur.armRRoll,
    rig.armR?.isDirectChildOfRoot ? cur.hipsY : 0,
  );
  applyPartEulerOffset(rig.forearmR, cur.forearmRPitch, 0, 0);

  applyPartEulerOffset(
    rig.legL,
    cur.legLPitch,
    0,
    cur.legLRoll,
    rig.legL?.isDirectChildOfRoot ? cur.hipsY : 0,
  );
  applyPartEulerOffset(rig.shinL, cur.shinLPitch, 0, 0);
  applyPartEulerOffset(
    rig.legR,
    cur.legRPitch,
    0,
    cur.legRRoll,
    rig.legR?.isDirectChildOfRoot ? cur.hipsY : 0,
  );
  applyPartEulerOffset(rig.shinR, cur.shinRPitch, 0, 0);
}

/**
 * Pure zero-GC two-handed carry pose overlay for `Carry_Socket` chest-front and
 * shoulder-braced loads. Layers natural weight bob, grounded knee flexion, counter-balanced
 * spine lean (`bodyPitch`), and inward-cupped `Arm_*`/`Forearm_*` grips onto `target`.
 */
export function applyTwoHandCarryOverlay(
  target: PoseChannels,
  style: CarryHoldStyle,
  walkPhase: number,
  speedNorm: number,
): void {
  const s = clampScalar(speedNorm, 0, 1.25);
  const cosP = Math.cos(walkPhase);
  const sinP = Math.sin(walkPhase);
  const weightBounce = (Math.abs(cosP) - 0.5) * 2; // [-1, +1] twice per stride cycle
  const armCushion = -weightBounce * 0.032 * s;

  // Damp upper-torso twist while hauling so chest-mounted loads stay stable
  target.bodyYaw *= 0.52;

  switch (style) {
    case 'basket': {
      target.hipsY += -0.010 + weightBounce * 0.006 * s;
      target.bodyPitch += 0.055 + 0.015 * s;
      target.headPitch -= 0.020;

      target.armLPitch = -0.74 + armCushion;
      target.armLYaw = -0.38;
      target.armLRoll = 0.08;
      target.forearmLPitch = -0.88 + armCushion * 0.6;

      target.armRPitch = -0.74 + armCushion;
      target.armRYaw = 0.38;
      target.armRRoll = -0.08;
      target.forearmRPitch = -0.88 + armCushion * 0.6;

      target.shinLPitch = Math.max(target.shinLPitch, 0.07) + 0.03 * s;
      target.shinRPitch = Math.max(target.shinRPitch, 0.07) + 0.03 * s;
      return;
    }

    case 'sack': {
      target.hipsY += -0.034 + weightBounce * 0.011 * s;
      target.bodyPitch += 0.145 + 0.028 * s;
      target.headPitch -= 0.048;

      target.armLPitch = -0.62 + armCushion * 1.15;
      target.armLYaw = -0.44;
      target.armLRoll = 0.14;
      target.forearmLPitch = -1.12 + armCushion * 0.75;

      target.armRPitch = -0.62 + armCushion * 1.15;
      target.armRYaw = 0.44;
      target.armRRoll = -0.14;
      target.forearmRPitch = -1.12 + armCushion * 0.75;

      target.shinLPitch = Math.max(target.shinLPitch, 0.16) + 0.06 * s;
      target.shinRPitch = Math.max(target.shinRPitch, 0.16) + 0.06 * s;
      return;
    }

    case 'log_shoulder': {
      target.hipsY += -0.025 + weightBounce * 0.009 * s;
      target.hipsRoll -= 0.025;
      target.bodyPitch += 0.105 + 0.022 * s;
      target.bodyRoll += 0.048;
      target.bodyYaw += -0.06 + sinP * 0.02 * s;
      target.headPitch -= 0.032;
      target.headRoll -= 0.024;

      // Left arm cradles front/underside while right arm braces higher toward right shoulder
      target.armLPitch = -0.72 + armCushion;
      target.armLYaw = -0.32;
      target.armLRoll = 0.10;
      target.forearmLPitch = -0.96 + armCushion * 0.65;

      target.armRPitch = -1.18 + armCushion * 0.85;
      target.armRYaw = 0.34;
      target.armRRoll = -0.06;
      target.forearmRPitch = -1.24 + armCushion * 0.55;

      target.shinLPitch = Math.max(target.shinLPitch, 0.13) + 0.05 * s;
      target.shinRPitch = Math.max(target.shinRPitch, 0.13) + 0.05 * s;
      return;
    }

    case 'crate':
    default: {
      target.hipsY += -0.020 + weightBounce * 0.008 * s;
      target.bodyPitch += 0.095 + 0.020 * s;
      target.headPitch -= 0.032;

      target.armLPitch = -0.68 + armCushion;
      target.armLYaw = -0.34;
      target.armLRoll = 0.12;
      target.forearmLPitch = -0.98 + armCushion * 0.65;

      target.armRPitch = -0.68 + armCushion;
      target.armRYaw = 0.34;
      target.armRRoll = -0.12;
      target.forearmRPitch = -0.98 + armCushion * 0.65;

      target.shinLPitch = Math.max(target.shinLPitch, 0.11) + 0.045 * s;
      target.shinRPitch = Math.max(target.shinRPitch, 0.11) + 0.045 * s;
    }
  }
}

/**
 * Computes an unmistakable upward look-up pitch (`rx ≈ -0.52` to `-0.60 rad`) from a villager's
 * eye height toward the elevated isometric camera (~35.26° elevation).
 */
export function computeCameraLookUpPitch(
  agentX: number,
  agentEyeY: number,
  agentZ: number,
  camX: number,
  camY: number,
  camZ: number,
): number {
  const horizDist = Math.hypot(camX - agentX, camZ - agentZ);
  const dy = Math.max(0.5, camY - agentEyeY);
  const rawPitch = -Math.atan2(dy, Math.max(0.25, horizDist));
  return clampScalar(Math.min(-0.56, rawPitch), HEAD_PITCH_UP_LIMIT_RAD, -0.50);
}

/**
 * Pure zero-GC cursor-hover reaction pose overlay:
 * - **Stage 1 (`noticeWeight`):** Pitches `Head` clearly upward toward the elevated isometric
 *   camera (`rx ≈ -0.50` to `-0.58 rad`), opens chest slightly backward (`bodyPitch ≈ -0.10 rad`),
 *   splits camera yaw smoothly across `Body` + `Head`, and adds a warm curious head tilt (`±0.10 rad`).
 * - **Stage 2 (`engageWeight`):**
 *   - `'unencumbered'`: Enthusiastic ~5.5 Hz overhead right-hand wave (`Arm_R` / `Forearm_R`) +
 *     cheerful `hipsY` bounce + warm smiling nods.
 *   - `'right_hand_tool'`: Enthusiastic ~5.5 Hz overhead FREE LEFT-ARM wave (`Arm_L` / `Forearm_L`)
 *     while keeping the right-hand tool safely low at rest (alternating on odd `3.6s` cycles with
 *     a proud two-beat tool salute & approving double-nod).
 *   - `'two_hand_carry'`: Keeps both arms cradling carried cargo while performing an eager
 *     cheerful double-nod + friendly knee/hip bounce.
 */
export function applyCursorReactionPose(
  target: PoseChannels,
  params: CursorReactionPoseParams,
): void {
  const w1 = clampScalar(params.noticeWeight, 0, 1);
  if (w1 <= 1e-5) return;

  const w2 = clampScalar(params.engageWeight, 0, 1) * w1;
  const tiltSign = params.seed % 2 === 0 ? 1 : -1;
  const upPitch = clampScalar(
    params.cameraLookPitch ?? -0.58,
    HEAD_PITCH_UP_LIMIT_RAD,
    -0.48,
  );

  const yawScale = params.handMode === 'two_hand_carry' ? 0.24 : 0.35;
  const torsoYaw = clampScalar(params.relativeCameraYaw * yawScale, -0.48, 0.48);
  const remYaw = clampScalar(params.relativeCameraYaw - torsoYaw, -0.88, 0.88);

  if (params.handMode === 'two_hand_carry') {
    target.bodyPitch += (-0.09 - target.bodyPitch * 0.28) * w1;
    target.bodyYaw += (torsoYaw - target.bodyYaw) * (0.72 * w1);
    target.headPitch += (-0.06 - target.headPitch) * w1;
  } else {
    target.bodyPitch += (-0.10 - target.bodyPitch) * w1;
    target.bodyYaw += (torsoYaw - target.bodyYaw) * w1;
    target.headPitch += (-0.05 - target.headPitch) * w1;
  }
  target.headYaw += (0 - target.headYaw) * w1;
  target.lookPitch += (upPitch - target.lookPitch) * w1;
  target.lookYaw += (remYaw - target.lookYaw) * w1;
  target.lookRoll += (tiltSign * 0.10 - target.lookRoll) * w1;

  if (w2 <= 1e-5) return;

  const waveOsc = Math.sin(params.elapsedSec * (TWO_PI * 5.5) + (params.seed % 17) * 0.37);
  const bounce = Math.max(
    0,
    Math.sin(params.elapsedSec * (TWO_PI * 2.35) + (params.seed % 11) * 0.41),
  );
  const smileNod =
    Math.sin(params.elapsedSec * (TWO_PI * 1.75) + (params.seed % 13) * 0.29) * 0.055;
  const seated = Boolean(params.isSeatedOnBench);

  if (params.handMode === 'two_hand_carry') {
    const nodCycle = (params.elapsedSec * 0.65 + (params.seed % 7) * 0.14) % 1;
    const doubleNod =
      nodCycle < 0.56 ? Math.pow(Math.sin((nodCycle / 0.56) * Math.PI * 2), 2) : 0;

    target.armLPitch -= 0.055 * bounce * w2;
    target.armRPitch -= 0.055 * bounce * w2;
    target.headPitch += 0.16 * doubleNod * w2;
    if (!seated) {
      target.hipsY += (-0.022 * doubleNod + 0.016 * bounce) * w2;
      target.shinLPitch += 0.095 * doubleNod * w2;
      target.shinRPitch += 0.095 * doubleNod * w2;
    }
    return;
  }

  if (params.handMode === 'right_hand_tool') {
    const cycleIdx = params.cycleIndex ?? 0;
    const cycleElapsed = params.cycleElapsedSec ?? 0;
    const isSaluteBeat = cycleIdx % 2 === 1 && cycleElapsed < 1.6;

    if (isSaluteBeat) {
      // Proud two-beat tool salute + approving double-nod on alternate cycles
      const u = clampScalar(cycleElapsed / 1.6, 0, 1);
      const env = Math.sin(u * Math.PI);
      const twoBeat = Math.pow(Math.sin(u * Math.PI * 2), 2);

      target.armRPitch += (-1.24 - 0.28 * twoBeat - target.armRPitch) * w2;
      target.armRYaw += (-0.14 - target.armRYaw) * w2;
      target.armRRoll += (-0.24 - target.armRRoll) * w2;
      target.forearmRPitch += (-0.86 - 0.20 * twoBeat - target.forearmRPitch) * w2;

      target.armLPitch += (-0.14 - target.armLPitch) * w2;
      target.armLYaw += (-0.14 - target.armLYaw) * w2;
      target.armLRoll += (0.34 - target.armLRoll) * w2;
      target.forearmLPitch += (-1.12 - target.forearmLPitch) * w2;

      target.headPitch += 0.14 * twoBeat * env * w2;
      if (!seated) {
        target.hipsY += 0.015 * twoBeat * env * w2;
      }
      return;
    }

    // Enthusiastic overhead FREE LEFT-ARM wave while holding right-hand tool safely at rest
    target.armLPitch += (-2.35 + waveOsc * 0.08 - target.armLPitch) * w2;
    target.armLYaw += (0.12 - target.armLYaw) * w2;
    target.armLRoll += (0.42 - waveOsc * 0.24 - target.armLRoll) * w2;
    target.forearmLPitch += (-0.54 - waveOsc * 0.34 - target.forearmLPitch) * w2;

    target.armRPitch += (-0.26 - target.armRPitch) * w2;
    target.armRYaw += (-0.12 - target.armRYaw) * w2;
    target.armRRoll += (-0.16 - target.armRRoll) * w2;
    target.forearmRPitch += (-0.56 - target.forearmRPitch) * w2;

    target.headPitch += smileNod * w2;
    target.lookRoll += -waveOsc * 0.035 * w2;
    if (!seated) {
      target.hipsY += (0.022 * bounce - 0.006) * w2;
      target.shinLPitch += (0.08 * (1 - bounce) - target.shinLPitch) * (0.65 * w2);
      target.shinRPitch += (0.08 * (1 - bounce) - target.shinRPitch) * (0.65 * w2);
    }
    return;
  }

  // Unencumbered villager: enthusiastic overhead RIGHT-ARM wave + cheerful bounce & smiling nods
  target.armRPitch += (-2.35 + waveOsc * 0.08 - target.armRPitch) * w2;
  target.armRYaw += (-0.12 - target.armRYaw) * w2;
  target.armRRoll += (-0.42 + waveOsc * 0.24 - target.armRRoll) * w2;
  target.forearmRPitch += (-0.54 + waveOsc * 0.34 - target.forearmRPitch) * w2;

  target.armLPitch += (-0.14 - target.armLPitch) * w2;
  target.armLYaw += (-0.14 - target.armLYaw) * w2;
  target.armLRoll += (0.28 - target.armLRoll) * w2;
  target.forearmLPitch += (-0.94 - target.forearmLPitch) * w2;

  target.headPitch += smileNod * w2;
  target.lookRoll += waveOsc * 0.035 * w2;
  if (!seated) {
    target.hipsY += (0.022 * bounce - 0.006) * w2;
    target.shinLPitch += (0.08 * (1 - bounce) - target.shinLPitch) * (0.65 * w2);
    target.shinRPitch += (0.08 * (1 - bounce) - target.shinRPitch) * (0.65 * w2);
  }
}

/**
 * Computes local head/attention `yaw` and `pitch` from an agent's Three.js `agentFacingY`
 * (`+Z` local forward, `rotation.y = Math.atan2(dx, dz)`) toward a 3D world point of interest.
 *
 * Sign conventions match `PoseChannels`:
 * - `yaw > 0`: target is to the agent's left; `yaw < 0`: target is to the agent's right
 * - `pitch < 0`: target is above `agentEyeY` (looking up); `pitch > 0`: below `agentEyeY` (looking down)
 * - `inFrontCone`: true when raw relative bearing is within `±1.38 rad` (`~79°` peripheral FOV)
 */
export function computeRelativeLookAngles(
  agentX: number,
  agentZ: number,
  agentFacingY: number,
  agentEyeY: number,
  targetX: number,
  targetY: number,
  targetZ: number,
): RelativeLookAngles {
  const dx = targetX - agentX;
  const dy = targetY - agentEyeY;
  const dz = targetZ - agentZ;
  const horizDist = Math.hypot(dx, dz);

  if (horizDist < 1e-5) {
    if (Math.abs(dy) < 1e-5) {
      return { yaw: 0, pitch: 0, inFrontCone: true };
    }
    const vertPitch = 0.46 * Math.tanh((-Math.atan2(dy, 0.18)) / 0.54);
    return { yaw: 0, pitch: vertPitch, inFrontCone: true };
  }

  const worldBearing = Math.atan2(dx, dz);
  const rawYaw = normalizeSignedAngle(worldBearing - agentFacingY);
  const absYaw = Math.abs(rawYaw);
  const inFrontCone = absYaw <= PERIPHERAL_LOOK_CONE_RAD;

  // Smooth C1 rear-hemisphere taper so crossing the ±PI back-seam never flips head yaw
  const rearFade =
    absYaw <= PERIPHERAL_LOOK_CONE_RAD
      ? 1.0
      : 0.5 *
        (1 +
          Math.cos(
            ((absYaw - PERIPHERAL_LOOK_CONE_RAD) / (Math.PI - PERIPHERAL_LOOK_CONE_RAD)) *
              Math.PI,
          ));

  // Soft anatomical saturation: near-1:1 for central glances, softly compressed toward periphery
  const yaw = 0.92 * Math.tanh(rawYaw / 0.96) * rearFade;
  const rawPitch = -Math.atan2(dy, Math.max(0.18, horizDist));
  const pitch = 0.50 * Math.tanh(rawPitch / 0.55) * rearFade;

  return { yaw, pitch, inFrontCone };
}

/**
 * Reusable asymmetric physical strike curve over normalized cycle `phase01` (`[0..1)`):
 * - `0.00 .. 0.48`: slow weighted anticipation wind-up with slight apex hang (`lift: 0 -> 1`)
 * - `0.48 .. 0.62`: fast snappy gravity-assisted downstroke (`lift: 1 -> 0`, `strike: 0 -> 1`)
 * - `0.62 .. 1.00`: cushioned recoil bounce (`recovery` arch) & smooth return (`strike: 1 -> 0`)
 * - `impactPulse`: localized crisp `[0..1]` contact impulse peaking at `phase01 = 0.62`
 */
export function asymmetricStrikeWave(phase01: number): AsymmetricStrikeSample {
  const p = ((phase01 % 1) + 1) % 1;

  let impactPulse = 0;
  if (p > 0.56 && p <= 0.62) {
    impactPulse = smoothstep01((p - 0.56) / 0.06);
  } else if (p > 0.62 && p < 0.72) {
    impactPulse = 1 - smoothstep01((p - 0.62) / 0.10);
  }

  if (p < 0.48) {
    const u = p / 0.48;
    const s = smoothstep01(u);
    // Weighted lift that eases into a brief suspended apex pause before the downstroke
    const lift = 1 - Math.pow(1 - s, 1.75);
    return {
      lift,
      strike: 0,
      recovery: 0,
      impactPulse,
    };
  }

  if (p < 0.62) {
    const u = (p - 0.48) / 0.14;
    // Gravity-assisted acceleration (starts smoothly from apex rest, accelerates into impact)
    const down = u * u * (2.2 - 1.2 * u);
    return {
      lift: 1 - down,
      strike: down,
      recovery: 0,
      impactPulse,
    };
  }

  const u = (p - 0.62) / 0.38;
  const s = smoothstep01(u);
  const settle = 1 - s;
  // C1-smooth cushioned recoil arch: 0 at 0.62 & 1.00, exact peak 1.0 early in recovery (s = 1/3)
  const recovery = 6.75 * s * (1 - s) * (1 - s);
  return {
    lift: 0,
    strike: settle,
    recovery,
    impactPulse,
  };
}

/** Creates a `PoseBlender` bound to an `ArticulatedRig`. */
export function createPoseBlender(rig: ArticulatedRig): PoseBlender {
  return {
    rig,
    current: createPoseChannels(),
    target: createPoseChannels(),
  };
}

/** Rebinds an existing `PoseBlender` to a newly swapped model without flashing neutral T-pose. */
export function rebindPoseBlenderRig(blender: PoseBlender, nextRig: ArticulatedRig): void {
  blender.rig = nextRig;
  applyPoseChannelsToRig(nextRig, blender.current);
}

/** Immediately snaps `current` to `target` and applies to rig (initial spawn only). */
export function snapPoseToTarget(blender: PoseBlender): void {
  copyPoseChannels(blender.current, blender.target);
  applyPoseChannelsToRig(blender.rig, blender.current);
}

/** Smoothly advances the pose blender toward `blender.target` and applies the result to the rig. */
export function stepPoseBlender(
  blender: PoseBlender,
  dtSeconds: number,
  stiffnessProfile: PoseStiffnessProfile = 'normal',
): void {
  if (!blender.rig.root.visible) {
    copyPoseChannels(blender.current, blender.target);
    return;
  }
  blendPoseChannels(blender.current, blender.target, dtSeconds, stiffnessProfile);
  applyPoseChannelsToRig(blender.rig, blender.current);
}
