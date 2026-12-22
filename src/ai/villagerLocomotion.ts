import { resetPoseTarget, type PoseChannels } from './poseBlender';

/**
 * Extended idle/stroll arm-carriage & cadence personalities layered over base locomotion.
 */
export type ExtendedStrollStyle =
  | 'NORMAL'
  | 'CLASPS_BACK'
  | 'BELT_HOOK'
  | 'JAUNTY_SWING'
  | 'COZY_WRIST_TUCK';

/**
 * Expanded standing idle fidget vocabulary combining the 5 classic village fidgets
 * with 3 personality-rich frontier vignettes.
 */
export type ExtendedFidgetKind =
  | 'LOOK_AROUND'
  | 'SKY_GLANCE'
  | 'HIP_SHIFT'
  | 'ARM_STRETCH'
  | 'HANDS_ON_HIPS'
  | 'KNEEL_INSPECT_FLORA'
  | 'BOOT_DUST_CHECK'
  | 'HAPPY_WHISTLE_SWAY';

/**
 * Per-villager locomotion nuance scalars applied right after base walk generation.
 */
export interface LocomotionPersonalityParams {
  readonly postureLean: number;
  readonly armSwingScale: number;
  readonly bounceScale: number;
  readonly strollStyle: ExtendedStrollStyle;
}

const TWO_PI = Math.PI * 2;

function clampScalar(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function lerpScalar(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function smoothstep01(x: number): number {
  const u = clampScalar(x, 0, 1);
  return u * u * (3 - 2 * u);
}

/**
 * Smooth trapezoidal C1 envelope over `frac01` (`[0..1]`):
 * ramps `0 -> 1` in `[0..inEnd]`, holds `1` across `[inEnd..outStart]`,
 * and eases `1 -> 0` in `[outStart..1]`.
 */
function smoothHoldEnvelope(frac01: number, inEnd: number, outStart: number): number {
  const f = clampScalar(frac01, 0, 1);
  if (f < inEnd) return smoothstep01(f / Math.max(1e-4, inEnd));
  if (f > outStart) return 1 - smoothstep01((f - outStart) / Math.max(1e-4, 1 - outStart));
  return 1;
}

/**
 * Deterministic zero-GC integer seed hash mapping any finite seed to `[0, 1)`.
 */
function hashSeedToUnit01(seed: number): number {
  let h = (Math.floor(seed) | 0) ^ 0x9e3779b9;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h = (h ^ (h >>> 16)) >>> 0;
  return h / 4294967296;
}

function seedParitySign(seed: number): number {
  return Math.abs(Math.floor(seed)) % 2 === 0 ? 1 : -1;
}

/**
 * Soft one-knee / asymmetrical crouch pose for inspecting meadow wildflowers or a Nature Find.
 * Lowers `hipsY` to ~`-0.16`, flexes the front thigh/knee with left hand resting near the knee,
 * and extends the right arm gently forward to point at or inspect the ground flora.
 */
export function writeKneelInspectFloraPose(
  target: PoseChannels,
  elapsedSec: number,
  frac01: number,
  seed: number,
): void {
  resetPoseTarget(target);
  const env = smoothHoldEnvelope(frac01, 0.18, 0.82);
  const breath = Math.sin(elapsedSec * 1.9 + seed * 0.43) * 0.018;
  const inspectSweep = Math.sin(elapsedSec * 1.45 + seed * 0.73);
  const touchBob = Math.sin(elapsedSec * 2.4 + seed * 0.51);
  const tiltSign = seedParitySign(seed);

  target.hipsY = -0.16 * env + breath * 0.25;
  target.hipsPitch = 0.06 * env;
  target.hipsYaw = -0.10 * env;
  target.hipsRoll = -0.04 * env;

  target.bodyPitch = 0.30 * env + breath;
  target.bodyYaw = (0.08 + inspectSweep * 0.05) * env;
  target.bodyRoll = 0.03 * env;

  target.headPitch = (0.26 + Math.sin(elapsedSec * 1.85 + seed) * 0.03) * env;
  target.headYaw = inspectSweep * 0.16 * env;
  target.headRoll = 0.09 * tiltSign * env;

  // Front-left supportive knee bend + crouched rear-right knee tuck
  target.legLPitch = -0.66 * env;
  target.legLRoll = 0.06 * env;
  target.shinLPitch = 0.86 * env;

  target.legRPitch = -0.18 * env;
  target.legRRoll = -0.05 * env;
  target.shinRPitch = 0.82 * env;

  // Left arm resting steadily near the bent front knee
  target.armLPitch = -0.42 * env;
  target.armLYaw = -0.12 * env;
  target.armLRoll = 0.14 * env + 0.06 * (1 - env);
  target.forearmLPitch = -0.78 * env - 0.18 * (1 - env);

  // Right arm reaching gently forward pointing/examining wildflowers
  target.armRPitch = (-0.96 + touchBob * 0.06) * env;
  target.armRYaw = (0.14 + inspectSweep * 0.16) * env;
  target.armRRoll = -0.08 * env - 0.06 * (1 - env);
  target.forearmRPitch = (-0.34 + touchBob * 0.05) * env - 0.18 * (1 - env);
}

/**
 * Playful boot inspection fidget: shifts weight over the planted leg (`hipsRoll`),
 * lifts the opposite shin/boot slightly off the ground with a light dust-tap wiggle,
 * and glances down at the boot while counter-balancing with the arms.
 */
export function writeBootDustCheckPose(
  target: PoseChannels,
  elapsedSec: number,
  frac01: number,
  seed: number,
): void {
  resetPoseTarget(target);
  const env = smoothHoldEnvelope(frac01, 0.16, 0.84);
  const side = seedParitySign(seed); // +1: inspect right boot (balance on left), -1: inspect left boot
  const breath = Math.sin(elapsedSec * 2.0 + seed * 0.37) * 0.018;
  const tapOsc = Math.sin(elapsedSec * 6.2 + seed * 0.61);
  const tapPulse = Math.max(0, tapOsc);
  const checkNod = Math.sin(elapsedSec * 2.5 + seed * 0.89) * 0.035;

  // Shift hips toward the planted leg (left = negative roll, right = positive roll)
  target.hipsY = (-0.014 + tapPulse * 0.008) * env;
  target.hipsRoll = -0.095 * side * env;
  target.hipsYaw = -0.12 * side * env;

  target.bodyPitch = 0.16 * env + breath;
  target.bodyYaw = -0.14 * side * env;
  target.bodyRoll = 0.07 * side * env;

  target.headPitch = (0.34 + checkNod) * env;
  target.headYaw = -0.18 * side * env;
  target.headRoll = 0.08 * side * env;

  if (side > 0) {
    // Planted left leg, lifted right shin/boot with light dust tap
    target.legLPitch = 0.04 * env;
    target.shinLPitch = 0.09 * env;

    target.legRPitch = (-0.34 - tapPulse * 0.06) * env;
    target.legRRoll = -0.10 * env;
    target.shinRPitch = (0.52 + tapPulse * 0.14) * env;

    // Left arm splayed slightly for balance; right arm lowered near inspected boot
    target.armLPitch = -0.10 * env;
    target.armLYaw = 0.06 * env;
    target.armLRoll = 0.28 * env + 0.06 * (1 - env);
    target.forearmLPitch = -0.44 * env - 0.18 * (1 - env);

    target.armRPitch = -0.34 * env;
    target.armRYaw = 0.08 * env;
    target.armRRoll = -0.22 * env - 0.06 * (1 - env);
    target.forearmRPitch = (-0.58 + tapOsc * 0.08) * env - 0.18 * (1 - env);
  } else {
    // Planted right leg, lifted left shin/boot with light dust tap
    target.legRPitch = 0.04 * env;
    target.shinRPitch = 0.09 * env;

    target.legLPitch = (-0.34 - tapPulse * 0.06) * env;
    target.legLRoll = 0.10 * env;
    target.shinLPitch = (0.52 + tapPulse * 0.14) * env;

    // Right arm splayed slightly for balance; left arm lowered near inspected boot
    target.armRPitch = -0.10 * env;
    target.armRYaw = -0.06 * env;
    target.armRRoll = -0.28 * env - 0.06 * (1 - env);
    target.forearmRPitch = -0.44 * env - 0.18 * (1 - env);

    target.armLPitch = -0.34 * env;
    target.armLYaw = -0.08 * env;
    target.armLRoll = 0.22 * env + 0.06 * (1 - env);
    target.forearmLPitch = (-0.58 + tapOsc * 0.08) * env - 0.18 * (1 - env);
  }
}

/**
 * Cheerful whistling idle pose: rhythmic side-to-side hip & shoulder sway,
 * upbeat chin-up tilt, soft knee lilt, and light elbow bounce.
 */
export function writeHappyWhistleSwayPose(
  target: PoseChannels,
  elapsedSec: number,
  frac01: number,
  seed: number,
): void {
  resetPoseTarget(target);
  const env = smoothHoldEnvelope(frac01, 0.14, 0.86);
  const absSeed = Math.abs(Math.floor(seed));
  const phase = elapsedSec * 2.9 + (absSeed % 19) * 0.43;
  const sway = Math.sin(phase);
  const bounce = Math.abs(sway);
  const whistleLilt = Math.sin(phase * 0.5 + 0.6);
  const breath = Math.sin(elapsedSec * 2.0 + seed * 0.29) * 0.016;

  target.hipsY = (-0.014 + bounce * 0.024) * env;
  target.hipsRoll = sway * 0.075 * env;
  target.hipsYaw = sway * 0.08 * env;

  target.bodyPitch = -0.045 * env + breath;
  target.bodyYaw = -sway * 0.10 * env;
  target.bodyRoll = -sway * 0.055 * env;

  // Gentle chin-up whistle tilt + melodic head sway
  target.headPitch = (-0.15 - bounce * 0.04) * env;
  target.headYaw = sway * 0.18 * env;
  target.headRoll = (sway * 0.12 + whistleLilt * 0.04) * env;

  target.armLPitch = (-0.16 + sway * 0.10) * env;
  target.armLYaw = -0.14 * env;
  target.armLRoll = (0.18 + bounce * 0.06) * env + 0.06 * (1 - env);
  target.forearmLPitch = (-0.72 - bounce * 0.18) * env - 0.18 * (1 - env);

  target.armRPitch = (-0.16 - sway * 0.10) * env;
  target.armRYaw = 0.14 * env;
  target.armRRoll = (-0.18 - bounce * 0.06) * env - 0.06 * (1 - env);
  target.forearmRPitch = (-0.72 - bounce * 0.18) * env - 0.18 * (1 - env);

  target.legLPitch = -Math.max(0, sway) * 0.06 * env;
  target.legRPitch = -Math.max(0, -sway) * 0.06 * env;
  target.shinLPitch = (0.05 + Math.max(0, sway) * 0.10 + (1 - bounce) * 0.05) * env;
  target.shinRPitch = (0.05 + Math.max(0, -sway) * 0.10 + (1 - bounce) * 0.05) * env;
}

/**
 * Calm nighttime stargazing & firefly-watching pose:
 * upward `headPitch` in `-0.34..-0.20`, slow sweeping `headYaw`, relaxed chest-back `-0.08`,
 * and hands either loosely clasped behind the back or resting comfortably at the waist.
 */
export function writeStargazePose(
  target: PoseChannels,
  elapsedSec: number,
  seed: number,
): void {
  resetPoseTarget(target);
  const absSeed = Math.abs(Math.floor(seed));
  const breath = Math.sin(elapsedSec * 1.45 + seed * 0.37) * 0.018;
  const skyDrift = Math.sin(elapsedSec * 0.34 + seed * 0.91);
  const fireflyGlance = Math.sin(elapsedSec * 0.72 + seed * 1.37) * 0.06;
  const pitchWave01 = 0.5 + 0.5 * Math.sin(elapsedSec * 0.42 + seed * 0.53);
  const sway = Math.sin(elapsedSec * 0.28 + seed * 0.67);

  target.hipsY = breath * 0.25;
  target.hipsRoll = sway * 0.025;

  target.bodyPitch = -0.08 + breath;
  target.bodyYaw = skyDrift * 0.09;
  target.bodyRoll = -sway * 0.016;

  target.headPitch = clampScalar(-0.20 - 0.14 * pitchWave01, -0.34, -0.20);
  target.headYaw = skyDrift * 0.30 + fireflyGlance;
  target.headRoll = skyDrift * 0.07;

  if (absSeed % 3 !== 0) {
    // Hands loosely clasped behind the lower back
    target.armLPitch = 0.46 + breath * 0.4;
    target.armLYaw = -1.08;
    target.armLRoll = -0.08;
    target.forearmLPitch = -0.82;

    target.armRPitch = 0.46 + breath * 0.4;
    target.armRYaw = 1.08;
    target.armRRoll = 0.08;
    target.forearmRPitch = -0.82;
  } else {
    // Relaxed hands resting comfortably at waist/hips
    target.armLPitch = -0.12 + breath * 0.3;
    target.armLYaw = -0.22;
    target.armLRoll = 0.26;
    target.forearmLPitch = -1.04;

    target.armRPitch = -0.12 + breath * 0.3;
    target.armRYaw = 0.22;
    target.armRRoll = -0.26;
    target.forearmRPitch = -1.04;
  }

  target.shinLPitch = 0.04;
  target.shinRPitch = 0.04;
}

/**
 * Enthusiastic chest-high clapping & celebration cheer pose with a happy rhythmic bob.
 * Returns a vertical grounding offset `hopY` in `[0, 0.075]` for joyful celebratory hops.
 */
export function writeApplaudCheerPose(
  target: PoseChannels,
  elapsedSec: number,
  seed: number,
): number {
  resetPoseTarget(target);
  const absSeed = Math.abs(Math.floor(seed));
  const clapFreq = 3.4 + (absSeed % 5) * 0.12;
  const clapPhase = elapsedSec * (TWO_PI * clapFreq) + (absSeed % 11) * 0.53;
  const clapRaw = 0.5 + 0.5 * Math.sin(clapPhase);
  const clap = clapRaw * clapRaw * (3 - 2 * clapRaw);

  const bob = Math.sin(clapPhase * 0.5);
  const hopCycle = (((elapsedSec * 1.65 + (absSeed % 7) * 0.19) % 1) + 1) % 1;
  const hopArc = hopCycle < 0.45 ? Math.sin((hopCycle / 0.45) * Math.PI) : 0;
  const hopY = clampScalar(hopArc * hopArc * 0.075, 0, 0.075);
  const squatCushion =
    hopCycle >= 0.45 && hopCycle < 0.72
      ? Math.sin(((hopCycle - 0.45) / 0.27) * Math.PI)
      : 0;

  target.hipsY = -0.028 * squatCushion + 0.012 * clap;
  target.hipsRoll = bob * 0.045;

  target.bodyPitch = -0.055 + squatCushion * 0.06 - hopArc * 0.04;
  target.bodyYaw = bob * 0.06;
  target.bodyRoll = -bob * 0.03;

  target.headPitch = -0.10 + clap * 0.06;
  target.headYaw = bob * 0.12;
  target.headRoll = bob * 0.08;

  // Chest-high clapping: arms pitched forward (`< 0`), oscillating inward (`armLYaw < 0`, `armRYaw > 0`)
  target.armLPitch = -0.92 - clap * 0.10;
  target.armLYaw = -0.18 - clap * 0.40;
  target.armLRoll = 0.24 - clap * 0.20;
  target.forearmLPitch = -0.98 - clap * 0.16;

  target.armRPitch = -0.92 - clap * 0.10;
  target.armRYaw = 0.18 + clap * 0.40;
  target.armRRoll = -0.24 + clap * 0.20;
  target.forearmRPitch = -0.98 - clap * 0.16;

  target.legLPitch = -0.08 * squatCushion - 0.12 * hopArc;
  target.legRPitch = -0.08 * squatCushion - 0.12 * hopArc;
  target.shinLPitch = 0.06 + 0.22 * squatCushion + 0.20 * hopArc;
  target.shinRPitch = 0.06 + 0.22 * squatCushion + 0.20 * hopArc;

  return hopY;
}

/**
 * Respectful soft crouch for quietly admiring nearby deer, rabbits, or pond ducks:
 * lowers `hipsY` ~`-0.10` with gentle `0.18` forward lean, warm curious head tilt,
 * and a soft non-threatening beckoning/pointing right hand.
 */
export function writeGentleWildlifeAdmirePose(
  target: PoseChannels,
  elapsedSec: number,
  seed: number,
): void {
  resetPoseTarget(target);
  const tiltSign = seedParitySign(seed);
  const breath = Math.sin(elapsedSec * 1.65 + seed * 0.41) * 0.016;
  const beckon = Math.sin(elapsedSec * 1.35 + seed * 0.77);
  const track = Math.sin(elapsedSec * 0.55 + seed * 1.13);

  target.hipsY = -0.10 + breath * 0.3;
  target.hipsRoll = tiltSign * 0.035;
  target.hipsYaw = -0.06 * tiltSign;

  target.bodyPitch = 0.18 + breath;
  target.bodyYaw = track * 0.07;
  target.bodyRoll = -tiltSign * 0.025;

  target.headPitch = 0.10 + Math.sin(elapsedSec * 0.9 + seed) * 0.035;
  target.headYaw = track * 0.16;
  target.headRoll = tiltSign * (0.14 + Math.sin(elapsedSec * 0.8 + seed) * 0.03);

  target.legLPitch = -0.34;
  target.shinLPitch = 0.54;
  target.legRPitch = -0.26;
  target.shinRPitch = 0.46;

  // Left arm resting softly near the thigh/knee
  target.armLPitch = -0.32;
  target.armLYaw = -0.10;
  target.armLRoll = 0.14;
  target.forearmLPitch = -0.68;

  // Right arm softly offered forward in a calm beckoning/pointing gesture
  target.armRPitch = -0.74 + beckon * 0.07;
  target.armRYaw = 0.10 + track * 0.10;
  target.armRRoll = -0.10;
  target.forearmRPitch = -0.42 + beckon * 0.12;
}

/**
 * Cozy meadow-tending watering pose (`TEND_MEADOW` with `tool_watering_can` in `Tool_Socket`):
 * right arm extended with a gentle tilt-pour oscillation sweeping smoothly side-to-side,
 * counter-balanced by the left hand comfortably on the hip.
 */
export function writeWateringTendPose(
  target: PoseChannels,
  elapsedSec: number,
  seed: number,
): void {
  resetPoseTarget(target);
  const absSeed = Math.abs(Math.floor(seed));
  const cycle = elapsedSec * 0.54 + (absSeed % 13) * 0.31;
  const sweep = Math.sin(cycle * TWO_PI);
  const pourPulse = 0.5 + 0.5 * Math.sin(cycle * TWO_PI * 2 - 0.4);
  const breath = Math.sin(elapsedSec * 1.85 + seed * 0.39) * 0.018;

  target.hipsY = -0.04 + breath * 0.25;
  target.hipsYaw = sweep * 0.09;
  target.hipsRoll = -sweep * 0.03;

  target.bodyPitch = 0.17 + pourPulse * 0.04 + breath;
  target.bodyYaw = sweep * 0.19;
  target.bodyRoll = sweep * 0.025;

  target.headPitch = 0.20 + pourPulse * 0.04;
  target.headYaw = sweep * 0.24;
  target.headRoll = sweep * 0.05;

  // Right arm tilts & sweeps `tool_watering_can` across meadow patches
  target.armRPitch = -0.80 - pourPulse * 0.06;
  target.armRYaw = sweep * 0.38;
  target.armRRoll = -0.14 - pourPulse * 0.05;
  target.forearmRPitch = -0.50 + pourPulse * 0.14;

  // Left hand counter-balancing comfortably on the hip
  target.armLPitch = -0.12;
  target.armLYaw = -0.18;
  target.armLRoll = 0.34;
  target.forearmLPitch = -1.14;

  target.legLPitch = -0.12;
  target.shinLPitch = 0.20;
  target.legRPitch = 0.08;
  target.shinRPitch = 0.16;
}

/**
 * Alert, awake daytime on-duty standby posture:
 * - `isInspectingPile === true`: inspecting/counting goods by the output pile, smoothly
 *   alternating between hands-on-hips inventory scanning and a thoughtful chin tap.
 * - `isInspectingPile === false`: relaxed upright porch watch scanning town activity.
 */
export function writeActiveStandbyTidyPose(
  target: PoseChannels,
  elapsedSec: number,
  seed: number,
  isInspectingPile: boolean,
): void {
  resetPoseTarget(target);
  const absSeed = Math.abs(Math.floor(seed));
  const side = seedParitySign(seed);
  const breath = Math.sin(elapsedSec * 1.95 + seed * 0.59) * 0.02;

  if (isInspectingPile) {
    const cycle = (((elapsedSec * 0.16 + (absSeed % 17) * 0.13) % 1) + 1) % 1;
    const chinWindow = clampScalar((cycle - 0.46) / 0.44, 0, 1);
    const chinWeight =
      cycle >= 0.46 && cycle <= 0.90 ? smoothHoldEnvelope(chinWindow, 0.18, 0.82) : 0;
    const scan = Math.sin(elapsedSec * 1.05 + seed * 0.71);
    const countNod = Math.max(0, Math.sin(elapsedSec * 2.4 + seed * 0.47)) * 0.08;
    const tapOsc = Math.sin(elapsedSec * 5.2 + seed * 0.63) * 0.05 * chinWeight;

    target.hipsRoll = (0.04 + 0.015 * chinWeight) * side;
    target.bodyPitch = lerpScalar(0.05, 0.02, chinWeight) + breath;
    target.bodyYaw = scan * 0.11;
    target.bodyRoll = -target.hipsRoll * 0.55;

    target.headPitch = 0.10 + countNod * (1 - chinWeight) + 0.04 * chinWeight;
    target.headYaw = scan * 0.24;
    target.headRoll = 0.10 * side * chinWeight;

    // Left arm transitions from hip-rest to comfortable waist brace
    target.armLPitch = lerpScalar(-0.12, -0.40, chinWeight);
    target.armLYaw = lerpScalar(-0.16, -0.34, chinWeight);
    target.armLRoll = lerpScalar(0.36, 0.14, chinWeight);
    target.forearmLPitch = lerpScalar(-1.16, -1.14, chinWeight);

    // Right arm transitions from hip-rest to thoughtful chin tap
    target.armRPitch = lerpScalar(-0.12, -1.12, chinWeight);
    target.armRYaw = lerpScalar(0.16, 0.28, chinWeight);
    target.armRRoll = lerpScalar(-0.36, -0.08, chinWeight);
    target.forearmRPitch = lerpScalar(-1.16, -1.36, chinWeight) + tapOsc;

    target.legLPitch = -0.04;
    target.shinLPitch = 0.06;
    target.legRPitch = 0.04;
    target.shinRPitch = 0.05;
    return;
  }

  // Relaxed upright porch watch scanning town
  const townScan = Math.sin(elapsedSec * 0.58 + seed * 0.83);
  const secondaryGlance = Math.sin(elapsedSec * 1.15 + seed * 0.37) * 0.08;
  const sway = Math.sin(elapsedSec * 0.42 + seed * 0.49);

  target.hipsRoll = sway * 0.035;
  target.bodyPitch = -0.02 + breath;
  target.bodyYaw = townScan * 0.12;
  target.bodyRoll = -sway * 0.025;

  target.headPitch = -0.03 + Math.sin(elapsedSec * 0.74 + seed * 0.31) * 0.035;
  target.headYaw = townScan * 0.34 + secondaryGlance;
  target.headRoll = townScan * 0.05;

  if (absSeed % 2 === 0) {
    // Left thumb comfortably hooked at belt while right arm rests easily
    target.armLPitch = -0.10;
    target.armLYaw = -0.22;
    target.armLRoll = 0.30;
    target.forearmLPitch = -1.10;

    target.armRPitch = 0.02 + breath;
    target.armRRoll = -0.08;
    target.forearmRPitch = -0.26;
  } else {
    // Hands loosely clasped behind back while watching the lane
    target.armLPitch = 0.44;
    target.armLYaw = -1.06;
    target.armLRoll = -0.08;
    target.forearmLPitch = -0.80;

    target.armRPitch = 0.44;
    target.armRYaw = 1.06;
    target.armRRoll = 0.08;
    target.forearmRPitch = -0.80;
  }

  target.shinLPitch = 0.05 + Math.max(0, sway) * 0.05;
  target.shinRPitch = 0.05 + Math.max(0, -sway) * 0.05;
}

/**
 * Additive locomotion personality overlay applied right after the base walk pose
 * (does NOT reset `target`). Imparts `postureLean`, `armSwingScale`, `bounceScale`,
 * and `'JAUNTY_SWING'` / `'COZY_WRIST_TUCK'` arm variations while strictly preserving
 * two-handed carry arm holds whenever `carryActive` is `true`.
 */
export function applyPersonalityLocomotionNuance(
  target: PoseChannels,
  walkPhase: number,
  speedNorm: number,
  carryActive: boolean,
  params: LocomotionPersonalityParams,
): void {
  const s = clampScalar(speedNorm, 0, 1.25);
  const moveBlend = smoothstep01(s / 0.22);
  const lean = clampScalar(params.postureLean, -0.14, 0.16);
  const bounceScale = clampScalar(params.bounceScale, 0.5, 1.75);
  const armScale = clampScalar(params.armSwingScale, 0.4, 1.75);

  if (carryActive) {
    // Keep carried load grips completely intact; layer only subtle damped posture & bounce nuance
    const dampedLean = lean * 0.45 * (0.4 + 0.6 * moveBlend);
    target.bodyPitch += dampedLean;
    target.headPitch -= dampedLean * 0.35;
    target.hipsY *= lerpScalar(1, bounceScale, 0.4);
    return;
  }

  const appliedLean = lean * (0.45 + 0.55 * moveBlend);
  target.bodyPitch += appliedLean;
  target.headPitch -= appliedLean * 0.35;
  target.hipsY *= bounceScale;

  const sinP = Math.sin(walkPhase);
  const cosP = Math.cos(walkPhase);
  const stride = sinP * s;

  switch (params.strollStyle) {
    case 'JAUNTY_SWING': {
      const jauntySwing = Math.max(armScale, 1.0) * 1.26;
      target.armLPitch = clampScalar(target.armLPitch * jauntySwing - 0.06 * s, -0.92, 0.72);
      target.armRPitch = clampScalar(target.armRPitch * jauntySwing - 0.06 * s, -0.92, 0.72);
      target.armLRoll += 0.055 * s;
      target.armRRoll -= 0.055 * s;
      target.forearmLPitch -= (0.14 + Math.max(0, stride) * 0.24) * s;
      target.forearmRPitch -= (0.14 + Math.max(0, -stride) * 0.24) * s;
      target.bodyYaw -= stride * 0.035;
      target.headRoll += stride * 0.045;
      target.hipsY += 0.007 * (Math.abs(cosP) - 0.35) * s * bounceScale;
      return;
    }

    case 'COZY_WRIST_TUCK': {
      const tuck = 0.25 + 0.75 * moveBlend;
      const sway = stride * 0.05 * armScale;
      target.bodyYaw *= lerpScalar(1, 0.62, tuck);
      target.armLPitch = lerpScalar(target.armLPitch, -0.22 + sway, tuck);
      target.armLYaw = lerpScalar(target.armLYaw, -0.34, tuck);
      target.armLRoll = lerpScalar(target.armLRoll, 0.16, tuck);
      target.forearmLPitch = lerpScalar(
        target.forearmLPitch,
        -1.16 - Math.abs(cosP) * 0.05 * s,
        tuck,
      );

      target.armRPitch = lerpScalar(target.armRPitch, -0.22 - sway, tuck);
      target.armRYaw = lerpScalar(target.armRYaw, 0.34, tuck);
      target.armRRoll = lerpScalar(target.armRRoll, -0.16, tuck);
      target.forearmRPitch = lerpScalar(
        target.forearmRPitch,
        -1.16 - Math.abs(cosP) * 0.05 * s,
        tuck,
      );
      target.headRoll += stride * 0.025;
      return;
    }

    case 'CLASPS_BACK': {
      // Preserve behind-back arm clasp without multiplying static pitch
      return;
    }

    case 'BELT_HOOK': {
      // Preserve left belt-hook arm; scale only the free swinging right arm
      target.armRPitch = clampScalar(target.armRPitch * armScale, -0.92, 0.78);
      const rightForearmDelta = (armScale - 1) * 0.12 * s;
      target.forearmRPitch -= Math.max(0, -stride) * rightForearmDelta;
      return;
    }

    case 'NORMAL':
    default: {
      target.armLPitch = clampScalar(target.armLPitch * armScale, -0.95, 0.85);
      target.armRPitch = clampScalar(target.armRPitch * armScale, -0.95, 0.85);
      const forearmDelta = (armScale - 1) * 0.12 * s;
      target.forearmLPitch -= Math.max(0, stride) * forearmDelta;
      target.forearmRPitch -= Math.max(0, -stride) * forearmDelta;
      target.bodyYaw *= 1 + (armScale - 1) * 0.25;
    }
  }
}

/**
 * Unified zero-GC writer for all 8 extended idle fidget kinds (5 classic + 3 new).
 */
export function writeExtendedFidgetPose(
  target: PoseChannels,
  kind: ExtendedFidgetKind,
  elapsedSec: number,
  frac01: number,
  seed: number,
): void {
  const frac = clampScalar(frac01, 0, 1);

  switch (kind) {
    case 'KNEEL_INSPECT_FLORA':
      writeKneelInspectFloraPose(target, elapsedSec, frac, seed);
      return;

    case 'BOOT_DUST_CHECK':
      writeBootDustCheckPose(target, elapsedSec, frac, seed);
      return;

    case 'HAPPY_WHISTLE_SWAY':
      writeHappyWhistleSwayPose(target, elapsedSec, frac, seed);
      return;

    case 'LOOK_AROUND': {
      resetPoseTarget(target);
      const breath = Math.sin(elapsedSec * 2.1 + seed) * 0.024;
      const pan = Math.sin(frac * TWO_PI + seed);
      target.bodyPitch = 0.02 + breath;
      target.bodyYaw = pan * 0.12;
      target.headYaw = pan * 0.42;
      target.headPitch = -0.02;
      target.armLPitch = 0.04 + breath;
      target.armLRoll = 0.06;
      target.forearmLPitch = -0.22;
      target.armRPitch = -0.03 - breath;
      target.armRRoll = -0.06;
      target.forearmRPitch = -0.22;
      return;
    }

    case 'SKY_GLANCE': {
      resetPoseTarget(target);
      const breath = Math.sin(elapsedSec * 2.1 + seed) * 0.024;
      const up = Math.sin(frac * Math.PI);
      target.bodyPitch = -0.07 * up + breath;
      target.headPitch = -0.32 * up;
      target.headYaw = Math.sin(elapsedSec * 0.6 + seed) * 0.18 * up;
      target.armLPitch = 0.08 * up;
      target.armLRoll = 0.10;
      target.forearmLPitch = -0.24;
      target.armRPitch = 0.08 * up;
      target.armRRoll = -0.10;
      target.forearmRPitch = -0.24;
      return;
    }

    case 'HIP_SHIFT': {
      resetPoseTarget(target);
      const breath = Math.sin(elapsedSec * 2.1 + seed) * 0.024;
      const side = seedParitySign(seed);
      const hold = Math.sin(frac * Math.PI);
      target.hipsRoll = 0.07 * side * hold;
      target.bodyRoll = -0.05 * side * hold;
      target.bodyPitch = 0.02 + breath;
      target.headYaw = -0.22 * side * hold;
      if (side > 0) {
        target.legRPitch = -0.10 * hold;
        target.shinRPitch = 0.18 * hold;
      } else {
        target.legLPitch = -0.10 * hold;
        target.shinLPitch = 0.18 * hold;
      }
      target.armLPitch = 0.02;
      target.armLRoll = 0.08;
      target.forearmLPitch = -0.30;
      target.armRPitch = 0.02;
      target.armRRoll = -0.08;
      target.forearmRPitch = -0.30;
      return;
    }

    case 'ARM_STRETCH': {
      resetPoseTarget(target);
      const breath = Math.sin(elapsedSec * 2.1 + seed) * 0.024;
      const stretch = Math.sin(clampScalar((frac - 0.12) / 0.72, 0, 1) * Math.PI);
      target.bodyPitch = -0.10 * stretch + breath;
      target.headPitch = -0.16 * stretch;
      target.armLPitch = -2.30 * stretch;
      target.armLRoll = 0.20 * stretch + 0.06;
      target.forearmLPitch = -0.35 * stretch - 0.18;
      target.armRPitch = -2.30 * stretch;
      target.armRRoll = -0.20 * stretch - 0.06;
      target.forearmRPitch = -0.35 * stretch - 0.18;
      return;
    }

    case 'HANDS_ON_HIPS':
    default: {
      resetPoseTarget(target);
      const breath = Math.sin(elapsedSec * 2.1 + seed) * 0.024;
      const survey = Math.sin(frac * TWO_PI);
      target.bodyPitch = -0.02 + breath;
      target.bodyYaw = survey * 0.10;
      target.headYaw = survey * 0.34;
      target.armLPitch = -0.12;
      target.armLRoll = 0.36;
      target.forearmLPitch = -1.16;
      target.armRPitch = -0.12;
      target.armRRoll = -0.36;
      target.forearmRPitch = -1.16;
    }
  }
}

interface WeightedFidgetEntry {
  readonly kind: ExtendedFidgetKind;
  readonly cumWeight: number;
}

const FIDGET_WEIGHTS_NATURE_LOVER: readonly WeightedFidgetEntry[] = [
  { kind: 'KNEEL_INSPECT_FLORA', cumWeight: 0.28 },
  { kind: 'SKY_GLANCE', cumWeight: 0.50 },
  { kind: 'LOOK_AROUND', cumWeight: 0.66 },
  { kind: 'HAPPY_WHISTLE_SWAY', cumWeight: 0.78 },
  { kind: 'HIP_SHIFT', cumWeight: 0.86 },
  { kind: 'BOOT_DUST_CHECK', cumWeight: 0.92 },
  { kind: 'ARM_STRETCH', cumWeight: 0.96 },
  { kind: 'HANDS_ON_HIPS', cumWeight: 1.0 },
];

const FIDGET_WEIGHTS_BRISK: readonly WeightedFidgetEntry[] = [
  { kind: 'ARM_STRETCH', cumWeight: 0.22 },
  { kind: 'BOOT_DUST_CHECK', cumWeight: 0.42 },
  { kind: 'HAPPY_WHISTLE_SWAY', cumWeight: 0.60 },
  { kind: 'HANDS_ON_HIPS', cumWeight: 0.75 },
  { kind: 'LOOK_AROUND', cumWeight: 0.86 },
  { kind: 'HIP_SHIFT', cumWeight: 0.92 },
  { kind: 'SKY_GLANCE', cumWeight: 0.96 },
  { kind: 'KNEEL_INSPECT_FLORA', cumWeight: 1.0 },
];

const FIDGET_WEIGHTS_COZY: readonly WeightedFidgetEntry[] = [
  { kind: 'HIP_SHIFT', cumWeight: 0.22 },
  { kind: 'HAPPY_WHISTLE_SWAY', cumWeight: 0.44 },
  { kind: 'LOOK_AROUND', cumWeight: 0.60 },
  { kind: 'SKY_GLANCE', cumWeight: 0.72 },
  { kind: 'HANDS_ON_HIPS', cumWeight: 0.82 },
  { kind: 'KNEEL_INSPECT_FLORA', cumWeight: 0.90 },
  { kind: 'ARM_STRETCH', cumWeight: 0.96 },
  { kind: 'BOOT_DUST_CHECK', cumWeight: 1.0 },
];

const FIDGET_WEIGHTS_SOCIABLE: readonly WeightedFidgetEntry[] = [
  { kind: 'HAPPY_WHISTLE_SWAY', cumWeight: 0.24 },
  { kind: 'LOOK_AROUND', cumWeight: 0.46 },
  { kind: 'HANDS_ON_HIPS', cumWeight: 0.62 },
  { kind: 'HIP_SHIFT', cumWeight: 0.74 },
  { kind: 'BOOT_DUST_CHECK', cumWeight: 0.84 },
  { kind: 'ARM_STRETCH', cumWeight: 0.90 },
  { kind: 'SKY_GLANCE', cumWeight: 0.95 },
  { kind: 'KNEEL_INSPECT_FLORA', cumWeight: 1.0 },
];

const FIDGET_WEIGHTS_OBSERVANT: readonly WeightedFidgetEntry[] = [
  { kind: 'SKY_GLANCE', cumWeight: 0.24 },
  { kind: 'LOOK_AROUND', cumWeight: 0.46 },
  { kind: 'KNEEL_INSPECT_FLORA', cumWeight: 0.64 },
  { kind: 'HANDS_ON_HIPS', cumWeight: 0.76 },
  { kind: 'HIP_SHIFT', cumWeight: 0.86 },
  { kind: 'HAPPY_WHISTLE_SWAY', cumWeight: 0.92 },
  { kind: 'BOOT_DUST_CHECK', cumWeight: 0.96 },
  { kind: 'ARM_STRETCH', cumWeight: 1.0 },
];

const FIDGET_WEIGHTS_DEFAULT: readonly WeightedFidgetEntry[] = [
  { kind: 'LOOK_AROUND', cumWeight: 0.18 },
  { kind: 'HAPPY_WHISTLE_SWAY', cumWeight: 0.33 },
  { kind: 'HIP_SHIFT', cumWeight: 0.47 },
  { kind: 'SKY_GLANCE', cumWeight: 0.59 },
  { kind: 'HANDS_ON_HIPS', cumWeight: 0.71 },
  { kind: 'KNEEL_INSPECT_FLORA', cumWeight: 0.81 },
  { kind: 'BOOT_DUST_CHECK', cumWeight: 0.91 },
  { kind: 'ARM_STRETCH', cumWeight: 1.0 },
];

function selectFidgetTable(temperament: string): readonly WeightedFidgetEntry[] {
  const normalized = temperament.trim().toUpperCase();
  if (normalized === 'NATURE_LOVER' || normalized === 'OUTDOORSY') {
    return FIDGET_WEIGHTS_NATURE_LOVER;
  }
  if (normalized === 'BRISK' || normalized === 'ENERGETIC' || normalized === 'INDUSTRIOUS') {
    return FIDGET_WEIGHTS_BRISK;
  }
  if (normalized === 'COZY' || normalized === 'WARM' || normalized === 'UNHURRIED') {
    return FIDGET_WEIGHTS_COZY;
  }
  if (normalized === 'SOCIABLE' || normalized === 'SOCIAL' || normalized === 'CHATTY') {
    return FIDGET_WEIGHTS_SOCIABLE;
  }
  if (normalized === 'OBSERVANT' || normalized === 'DREAMER' || normalized === 'CONTEMPLATIVE') {
    return FIDGET_WEIGHTS_OBSERVANT;
  }
  return FIDGET_WEIGHTS_DEFAULT;
}

/**
 * Deterministic temperament-flavored weighted picker across all 8 `ExtendedFidgetKind` values.
 */
export function pickPersonalityFidget(temperament: string, seed: number): ExtendedFidgetKind {
  const table = selectFidgetTable(temperament);
  const r = hashSeedToUnit01(seed);
  for (let i = 0; i < table.length; i += 1) {
    const entry = table[i];
    if (entry && r < entry.cumWeight) {
      return entry.kind;
    }
  }
  return 'LOOK_AROUND';
}
