import type { StationWorkAction } from './buildingStations';
import {
  asymmetricStrikeWave,
  resetPoseTarget,
  type PoseChannels,
  type PoseStiffnessProfile,
} from './poseBlender';

export type WorkImpactVfxKind =
  | 'wood_chips'
  | 'stone_sparks'
  | 'wheat_chaff'
  | 'wool_tufts'
  | 'water_splash';

export interface WorkChoreoAgentLike {
  workPhaseClock: number;
  lastImpactBeatIndex: number;
  readonly wanderSeed: number;
  readonly decisionStep: number;
  readonly workerSlotIndex?: number;
  readonly stationIndex?: number;
  readonly curX: number;
  readonly curZ: number;
  readonly facingY: number;
  readonly poseBlender: { readonly target: PoseChannels };
}

export interface WorkChoreoCallbacks {
  readonly emitWorkImpact: (
    kind: WorkImpactVfxKind,
    x: number,
    y: number,
    z: number,
    dirX?: number,
    dirZ?: number,
  ) => void;
  readonly stepPose: (dt: number, stiffness: PoseStiffnessProfile) => void;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function smoothstep01(t: number): number {
  const u = clamp(t, 0, 1);
  return u * u * (3 - 2 * u);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/**
 * Returns `true` on every 3rd deterministic work cycle (`(decisionStep + wanderSeed) % 3 === 2`),
 * gating expressive specialist tail-recovery micro-beats without disturbing core impact cadence.
 */
export function isSpecialistMicroBeatCycle(ag: WorkChoreoAgentLike): boolean {
  const n = Math.trunc(ag.decisionStep + ag.wanderSeed);
  return ((n % 3) + 3) % 3 === 2;
}

function emitAgentWorkImpact(
  ag: WorkChoreoAgentLike,
  callbacks: WorkChoreoCallbacks,
  kind: WorkImpactVfxKind,
  groundY: number,
  forwardDist = 0.55,
  heightOffset = 0.55,
): void {
  const dirX = Math.sin(ag.facingY);
  const dirZ = Math.cos(ag.facingY);
  callbacks.emitWorkImpact(
    kind,
    ag.curX + dirX * forwardDist,
    groundY + heightOffset,
    ag.curZ + dirZ * forwardDist,
    dirX,
    dirZ,
  );
}

/** Pond filler: 3-phase dig -> scoop/heave fill dirt -> follow-through with `'water_splash'` VFX. */
export function animatePondShovel(
  ag: WorkChoreoAgentLike,
  dt: number,
  groundY: number,
  callbacks: WorkChoreoCallbacks,
): void {
  const period = 1.28;
  ag.workPhaseClock += dt;
  const beatIndex = Math.floor(ag.workPhaseClock / period);
  const t = (ag.workPhaseClock % period) / period;
  const p = ag.poseBlender.target;
  resetPoseTarget(p);

  let stiffness: PoseStiffnessProfile = 'normal';
  if (t < 0.36) {
    // Dig / thrust shovel downward into soil
    const u = smoothstep01(t / 0.36);
    p.hipsY = -0.11 * u;
    p.bodyPitch = 0.34 * u;
    p.bodyYaw = -0.18 * u;
    p.headPitch = 0.22 * u;
    p.armRPitch = -0.45 * u;
    p.forearmRPitch = -0.58 * u;
    p.armLPitch = -0.62 * u;
    p.armLYaw = 0.24 * u;
    p.forearmLPitch = -0.72 * u;
    p.legLPitch = -0.36 * u;
    p.shinLPitch = 0.48 * u;
    p.legRPitch = 0.14 * u;
    p.shinRPitch = 0.22 * u;
  } else if (t < 0.64) {
    // Scoop & heave fill dirt forward into pond!
    const u = smoothstep01((t - 0.36) / 0.28);
    stiffness = 'snappy';
    p.hipsY = -0.11 * (1 - u) + 0.02 * u;
    p.bodyPitch = 0.34 - 0.32 * u;
    p.bodyYaw = -0.18 + 0.42 * u;
    p.headPitch = 0.22 - 0.18 * u;
    p.armRPitch = -0.45 - 0.72 * u;
    p.forearmRPitch = -0.58 - 0.15 * u;
    p.armLPitch = -0.62 - 0.46 * u;
    p.armLYaw = 0.24 - 0.08 * u;
    p.forearmLPitch = -0.72 + 0.12 * u;
    p.legLPitch = -0.36 * (1 - u) - 0.08;
    p.shinLPitch = 0.48 * (1 - u) + 0.12;
    p.legRPitch = 0.14 * (1 - u) + 0.08;
    p.shinRPitch = 0.22 * (1 - u) + 0.08;

    if (t >= 0.56 && beatIndex !== ag.lastImpactBeatIndex) {
      ag.lastImpactBeatIndex = beatIndex;
      emitAgentWorkImpact(ag, callbacks, 'water_splash', groundY, 0.82, 0.14);
    }
  } else {
    // Follow-through & reset
    const u = smoothstep01((t - 0.64) / 0.36);
    const r = 1 - u;
    p.hipsY = 0.02 * r;
    p.bodyPitch = 0.04;
    p.bodyYaw = 0.24 * r;
    p.armRPitch = -1.17 * r - 0.22 * u;
    p.forearmRPitch = -0.73 * r - 0.38 * u;
    p.armLPitch = -1.08 * r - 0.20 * u;
    p.forearmLPitch = -0.60 * r - 0.34 * u;
    p.legLPitch = -0.08;
    p.shinLPitch = 0.12;
    p.legRPitch = 0.08;
    p.shinRPitch = 0.08;
  }

  callbacks.stepPose(dt, stiffness);
}

// =========================================================================
// ALL 16 MULTI-BEAT ROLE CRAFTSMANSHIP CHOREOGRAPHIES + IMPACT VFX
// =========================================================================

/** Stone Miner & rock clearer: 3 `asymmetricStrikeWave` overhead strikes + 1 brow-wipe/inspect beat. */
export function animateRockPickaxeWork(
  ag: WorkChoreoAgentLike,
  dt: number,
  groundY: number,
  callbacks: WorkChoreoCallbacks,
): void {
  const swingDur = 1.38;
  const inspectDur = 1.75;
  const phraseDur = swingDur * 3 + inspectDur;
  ag.workPhaseClock += dt;

  const phraseIndex = Math.floor(ag.workPhaseClock / phraseDur);
  const inPhrase = ag.workPhaseClock % phraseDur;
  const p = ag.poseBlender.target;
  resetPoseTarget(p);

  if (inPhrase < swingDur * 3) {
    const subBeat = Math.floor(inPhrase / swingDur);
    const beatIndex = phraseIndex * 4 + subBeat;
    const t = (inPhrase % swingDur) / swingDur;
    const w = asymmetricStrikeWave(t);
    const stiffness: PoseStiffnessProfile = w.impactPulse > 0.08 ? 'snappy' : 'normal';

    p.hipsY = -0.045 * w.lift - 0.10 * w.strike;
    p.bodyPitch = -0.16 * w.lift + (0.30 - 0.08 * w.recovery) * w.strike;
    p.bodyYaw = -0.28 * w.lift + 0.22 * w.strike;
    p.headPitch = -0.10 * w.lift + 0.20 * w.strike;
    p.headYaw = 0.14 * w.lift;

    p.armRPitch = -1.72 * w.lift + (0.64 - 0.22 * w.recovery) * w.strike;
    p.armRRoll = -0.12 * w.lift - 0.08 * w.strike;
    p.forearmRPitch = -0.58 * w.lift - 0.24 * w.strike - 0.26 * (1 - w.lift - w.strike);

    p.armLPitch = -1.44 * w.lift + (0.46 - 0.16 * w.recovery) * w.strike;
    p.armLYaw = 0.34 * w.lift + 0.20 * w.strike;
    p.armLRoll = 0.14 * w.lift;
    p.forearmLPitch = -0.68 * w.lift - 0.32 * w.strike - 0.22 * (1 - w.lift - w.strike);

    p.legLPitch = -0.18 * w.lift - 0.30 * w.strike - 0.08 * (1 - w.lift - w.strike);
    p.shinLPitch = 0.26 * w.lift + 0.44 * w.strike + 0.10 * (1 - w.lift - w.strike);
    p.legRPitch = 0.12 * w.lift + 0.16 * w.strike + 0.08 * (1 - w.lift - w.strike);
    p.shinRPitch = 0.18 * w.lift + 0.24 * w.strike + 0.08 * (1 - w.lift - w.strike);

    if (t >= 0.58 && beatIndex !== ag.lastImpactBeatIndex) {
      ag.lastImpactBeatIndex = beatIndex;
      emitAgentWorkImpact(ag, callbacks, 'stone_sparks', groundY, 0.58, 0.48);
    }

    callbacks.stepPose(dt, stiffness);
    return;
  }

  // Beat 4: Brow wipe & quick inspect of rock face
  const u = (inPhrase - swingDur * 3) / inspectDur;
  const wipe = Math.sin(clamp(u / 0.65, 0, 1) * Math.PI);
  p.hipsY = 0;
  p.bodyPitch = -0.05 * wipe + 0.04 * (1 - wipe);
  p.headPitch = -0.10 * wipe + 0.08 * (1 - wipe);
  p.headYaw = Math.sin(u * Math.PI * 2) * 0.24;
  p.armLPitch = -1.24 * wipe - 0.10 * (1 - wipe);
  p.armLYaw = 0.36 * wipe;
  p.armLRoll = 0.12;
  p.forearmLPitch = -1.36 * wipe - 0.26 * (1 - wipe);
  p.armRPitch = 0.12;
  p.armRRoll = -0.08;
  p.forearmRPitch = -0.32;
  callbacks.stepPose(dt, 'relaxed');
}

/** Lumberjack & tree/brush clearer: diagonal `asymmetricStrikeWave` felling chop + brief re-grip. */
export function animateAxeChopWork(
  ag: WorkChoreoAgentLike,
  dt: number,
  groundY: number,
  callbacks: WorkChoreoCallbacks,
  swingDur = 1.28,
): number {
  const restDur = 1.25;
  const phraseDur = swingDur * 3 + restDur;
  ag.workPhaseClock += dt;

  const phraseIndex = Math.floor(ag.workPhaseClock / phraseDur);
  const inPhrase = ag.workPhaseClock % phraseDur;
  const p = ag.poseBlender.target;
  resetPoseTarget(p);

  if (inPhrase < swingDur * 3) {
    const subBeat = Math.floor(inPhrase / swingDur);
    const beatIndex = phraseIndex * 4 + subBeat;
    const t = (inPhrase % swingDur) / swingDur;
    const w = asymmetricStrikeWave(t);
    const stiffness: PoseStiffnessProfile = w.impactPulse > 0.08 ? 'snappy' : 'normal';
    const restWeight = Math.max(0, 1 - w.lift - w.strike);

    p.hipsY = -0.05 * w.lift - 0.105 * w.strike;
    p.hipsYaw = -0.14 * w.lift + 0.16 * w.strike;
    p.bodyPitch = -0.12 * w.lift + (0.26 - 0.07 * w.recovery) * w.strike;
    p.bodyYaw = -0.34 * w.lift + 0.30 * w.strike;
    p.bodyRoll = 0.08 * w.lift - 0.06 * w.strike;
    p.headPitch = 0.18 * w.strike;
    p.headYaw = 0.20 * w.lift;

    p.armRPitch = -1.60 * w.lift + (0.64 - 0.20 * w.recovery) * w.strike;
    p.armRYaw = -0.28 * w.lift + 0.08 * w.strike;
    p.armRRoll = -0.16 * w.lift;
    p.forearmRPitch = -0.62 * w.lift - 0.24 * w.strike - 0.30 * restWeight;

    p.armLPitch = -1.36 * w.lift + (0.48 - 0.16 * w.recovery) * w.strike;
    p.armLYaw = 0.42 * w.lift + 0.26 * w.strike;
    p.forearmLPitch = -0.78 * w.lift - 0.36 * w.strike - 0.28 * restWeight;

    p.legLPitch = -0.18 * w.lift - 0.28 * w.strike - 0.08 * restWeight;
    p.shinLPitch = 0.25 * w.lift + 0.43 * w.strike + 0.10 * restWeight;
    p.legRPitch = 0.16 * (w.lift + w.strike) + 0.08 * restWeight;
    p.shinRPitch = 0.18 * w.lift + 0.22 * w.strike + 0.08 * restWeight;

    if (t >= 0.58 && beatIndex !== ag.lastImpactBeatIndex) {
      ag.lastImpactBeatIndex = beatIndex;
      emitAgentWorkImpact(ag, callbacks, 'wood_chips', groundY, 0.56, 0.56);
    }

    const impactStrength = t >= 0.58 ? Math.max(0, 1 - ((t - 0.58) / 0.42) * 2.6) : 0;
    callbacks.stepPose(dt, stiffness);
    return impactStrength;
  }

  // Brief breather & re-grip beat
  const u = (inPhrase - swingDur * 3) / restDur;
  const breath = Math.sin(u * Math.PI);
  p.bodyPitch = 0.04 - 0.05 * breath;
  p.headYaw = Math.sin(u * Math.PI * 2) * 0.16;
  p.armRPitch = -0.32;
  p.forearmRPitch = -0.58 - 0.16 * breath;
  p.armLPitch = -0.28;
  p.armLYaw = 0.18;
  p.forearmLPitch = -0.54 - 0.14 * breath;
  callbacks.stepPose(dt, 'relaxed');
  return 0;
}

/**
 * Sawyer & Logging Camp sawbuck: braced asymmetric push-pull sawing + stack/inspect beat.
 * Every 3rd cycle adds a brief plank-edge sighting tilt (`headRoll`, eye-level grain inspect).
 */
export function animateSawWork(
  ag: WorkChoreoAgentLike,
  dt: number,
  groundY: number,
  callbacks: WorkChoreoCallbacks,
): void {
  const strokeDur = 0.78;
  const inspectDur = 1.55;
  const phraseDur = strokeDur * 4 + inspectDur;
  ag.workPhaseClock += dt;

  const phraseIndex = Math.floor(ag.workPhaseClock / phraseDur);
  const inPhrase = ag.workPhaseClock % phraseDur;
  const p = ag.poseBlender.target;
  resetPoseTarget(p);

  if (inPhrase < strokeDur * 4) {
    const subBeat = Math.floor(inPhrase / strokeDur);
    const beatIndex = phraseIndex * 5 + subBeat;
    const t = (inPhrase % strokeDur) / strokeDur;
    const w = asymmetricStrikeWave(t);
    const push = w.strike - w.lift * 0.85;

    p.hipsY = -0.065 - w.strike * 0.02;
    p.hipsYaw = push * 0.09;
    p.bodyPitch = 0.22 + push * 0.13;
    p.bodyYaw = push * 0.13;
    p.headPitch = 0.16 - push * 0.04;
    p.headYaw = -push * 0.08;

    p.armRPitch = -0.82 + push * 0.46;
    p.armRYaw = -0.10;
    p.armRRoll = -0.08;
    p.forearmRPitch = -0.86 + push * 0.36;

    p.armLPitch = -0.76 - push * 0.26;
    p.armLYaw = 0.18;
    p.armLRoll = 0.08;
    p.forearmLPitch = -0.84 - push * 0.28;

    p.legLPitch = -0.24;
    p.shinLPitch = 0.30;
    p.legRPitch = 0.18;
    p.shinRPitch = 0.22;

    if (t >= 0.56 && beatIndex !== ag.lastImpactBeatIndex) {
      ag.lastImpactBeatIndex = beatIndex;
      emitAgentWorkImpact(ag, callbacks, 'wood_chips', groundY, 0.56, 0.58);
    }
    callbacks.stepPose(dt, 'normal');
    return;
  }

  // Turn slightly to inspect & stack freshly milled timber
  const u = (inPhrase - strokeDur * 4) / inspectDur;
  const turn = Math.sin(u * Math.PI);
  p.bodyPitch = 0.08 * turn;
  p.bodyYaw = 0.34 * turn;
  p.headYaw = 0.24 * turn;
  p.armLPitch = -0.60 * turn - 0.12;
  p.forearmLPitch = -0.76 * turn - 0.25;
  p.armRPitch = -0.56 * turn - 0.12;
  p.forearmRPitch = -0.74 * turn - 0.25;

  // Specialist micro-beat (every 3rd cycle): brief plank-edge sighting tilt & eye-level inspect
  if (isSpecialistMicroBeatCycle(ag)) {
    const sight = Math.sin(clamp((u - 0.12) / 0.76, 0, 1) * Math.PI);
    p.hipsY += -0.05 * sight;
    p.bodyPitch += 0.12 * sight;
    p.headPitch += -0.10 * sight;
    p.headRoll += 0.22 * sight;
    p.lookYaw += -0.14 * sight;
    p.armLPitch += -0.22 * sight;
    p.forearmLPitch += -0.18 * sight;
  }

  callbacks.stepPose(dt, 'relaxed');
}

/**
 * Villager-Powered Sawmill Drive (`'power_sawmill'`):
 * Two-handed full-body cranking / pump-lever power stroke driving the Sawmill flywheel & frame-saw!
 */
export function animatePowerSawmillWork(
  ag: WorkChoreoAgentLike,
  dt: number,
  groundY: number,
  callbacks: WorkChoreoCallbacks,
): void {
  const revDur = 1.22;
  const breatherDur = 1.35;
  const phraseDur = revDur * 4 + breatherDur;
  ag.workPhaseClock += dt;

  const phraseIndex = Math.floor(ag.workPhaseClock / phraseDur);
  const inPhrase = ag.workPhaseClock % phraseDur;
  const p = ag.poseBlender.target;
  resetPoseTarget(p);

  if (inPhrase < revDur * 4) {
    const subBeat = Math.floor(inPhrase / revDur);
    const beatIndex = phraseIndex * 5 + subBeat;
    const theta = ((inPhrase % revDur) / revDur) * Math.PI * 2;
    const reach = Math.sin(theta);
    const height = Math.cos(theta);

    p.hipsY = -0.075 + Math.max(-0.045, height * 0.045);
    p.bodyPitch = 0.26 + reach * 0.16;
    p.bodyRoll = Math.sin(theta) * 0.05;
    p.headPitch = 0.14 - reach * 0.06;
    p.headYaw = -0.18;

    const armPitch = -0.92 - height * 0.34 + reach * 0.16;
    const elbowBend = -0.82 + reach * 0.32 + height * 0.12;
    p.armLPitch = armPitch;
    p.armLYaw = 0.20;
    p.armLRoll = 0.06;
    p.forearmLPitch = elbowBend;

    p.armRPitch = armPitch;
    p.armRYaw = -0.20;
    p.armRRoll = -0.06;
    p.forearmRPitch = elbowBend;

    p.legLPitch = -0.26 - reach * 0.08;
    p.shinLPitch = 0.36 + Math.max(0, -height) * 0.14;
    p.legRPitch = 0.18 - reach * 0.06;
    p.shinRPitch = 0.24 + Math.max(0, -height) * 0.12;

    if (theta >= Math.PI * 1.15 && beatIndex !== ag.lastImpactBeatIndex) {
      ag.lastImpactBeatIndex = beatIndex;
      emitAgentWorkImpact(ag, callbacks, 'wood_chips', groundY, 0.56, 0.58);
    }
    callbacks.stepPose(dt, 'normal');
    return;
  }

  const u = (inPhrase - revDur * 4) / breatherDur;
  const breath = Math.sin(u * Math.PI);
  p.hipsY = -0.03 * breath;
  p.bodyPitch = 0.10 - 0.05 * breath;
  p.bodyYaw = 0.28 * breath;
  p.headYaw = 0.32 * breath;
  p.armLPitch = -0.56;
  p.armLYaw = 0.18;
  p.forearmLPitch = -0.68;
  p.armRPitch = -0.56;
  p.armRYaw = -0.18;
  p.forearmRPitch = -0.68;
  callbacks.stepPose(dt, 'relaxed');
}

/**
 * Stonemason & Quarry dresser: crisp `asymmetricStrikeWave` mallet-and-chisel beats + symmetry inspect.
 * Every 3rd cycle adds a crisp dust-blow lean followed by a proud inspect nod.
 */
export function animateChiselWork(
  ag: WorkChoreoAgentLike,
  dt: number,
  groundY: number,
  callbacks: WorkChoreoCallbacks,
): void {
  const tapDur = 0.58;
  const inspectDur = 1.75;
  const phraseDur = tapDur * 5 + inspectDur;
  ag.workPhaseClock += dt;

  const phraseIndex = Math.floor(ag.workPhaseClock / phraseDur);
  const inPhrase = ag.workPhaseClock % phraseDur;
  const p = ag.poseBlender.target;
  resetPoseTarget(p);

  if (inPhrase < tapDur * 5) {
    const subBeat = Math.floor(inPhrase / tapDur);
    const beatIndex = phraseIndex * 6 + subBeat;
    const t = (inPhrase % tapDur) / tapDur;
    const w = asymmetricStrikeWave(t);
    const stiffness: PoseStiffnessProfile = w.impactPulse > 0.08 ? 'snappy' : 'normal';

    p.hipsY = -0.04 - 0.015 * w.strike;
    p.bodyPitch = 0.18 + 0.07 * w.strike;
    p.bodyYaw = -0.10;
    p.headPitch = 0.22;
    p.headYaw = 0.08;
    p.legLPitch = -0.12;
    p.shinLPitch = 0.18;
    p.legRPitch = 0.10;
    p.shinRPitch = 0.14;

    // Left hand holds chisel steadily on the carved block
    p.armLPitch = -0.84;
    p.armLYaw = 0.24;
    p.armLRoll = 0.08;
    p.forearmLPitch = -1.08 + w.impactPulse * 0.06;

    // Right hand lifts mallet & strikes with cushioned rebound
    p.armRPitch = -0.62 - 0.58 * w.lift + (0.08 - 0.12 * w.recovery) * w.strike;
    p.forearmRPitch = -0.72 - 0.58 * w.lift + (0.10 - 0.14 * w.recovery) * w.strike;
    p.armRRoll = -0.10;

    if (t >= 0.58 && beatIndex !== ag.lastImpactBeatIndex) {
      ag.lastImpactBeatIndex = beatIndex;
      emitAgentWorkImpact(ag, callbacks, 'stone_sparks', groundY, 0.52, 0.62);
    }
    callbacks.stepPose(dt, stiffness);
    return;
  }

  // Step back slightly, tilt head and inspect stonework symmetry!
  const u = (inPhrase - tapDur * 5) / inspectDur;
  const tilt = Math.sin(u * Math.PI);
  p.hipsY = 0;
  p.bodyPitch = -0.05 * tilt;
  p.headPitch = -0.04 * tilt;
  p.headRoll = 0.16 * tilt;
  p.headYaw = Math.sin(u * Math.PI * 2) * 0.24;
  p.armLPitch = -0.22;
  p.forearmLPitch = -0.68;
  p.armRPitch = -0.36;
  p.forearmRPitch = -0.95;

  // Specialist micro-beat (every 3rd cycle): crisp dust-blow lean & proud inspect nod
  if (isSpecialistMicroBeatCycle(ag)) {
    if (u < 0.52) {
      const blow = Math.sin(clamp(u / 0.52, 0, 1) * Math.PI);
      p.hipsY += -0.035 * blow;
      p.bodyPitch += 0.22 * blow;
      p.headPitch += 0.16 * blow;
      p.armRPitch += -0.12 * blow;
    } else {
      const nodPhase = clamp((u - 0.52) / 0.48, 0, 1);
      const nodEnv = Math.sin(nodPhase * Math.PI);
      const nodPulse = Math.max(0, Math.sin(clamp((u - 0.56) / 0.36, 0, 1) * Math.PI * 2));
      p.bodyPitch += -0.04 * nodEnv;
      p.headPitch += 0.14 * nodPulse;
      p.headRoll += 0.08 * nodEnv;
    }
  }

  callbacks.stepPose(dt, 'relaxed');
}

/**
 * Farm Plot Cultivation (`'farm'`): sweeping pitchfork arcs + bend-and-gather sheaf beat.
 * Every 3rd cycle adds a brief sun-shade hand-to-brow glance across the field during recovery.
 */
export function animateFarmWork(
  ag: WorkChoreoAgentLike,
  dt: number,
  groundY: number,
  hungrySlow: boolean,
  callbacks: WorkChoreoCallbacks,
): void {
  const sweepDur = 1.32;
  const gatherDur = 1.75;
  const phraseDur = sweepDur * 3 + gatherDur;
  ag.workPhaseClock += dt;

  const phraseIndex = Math.floor(ag.workPhaseClock / phraseDur);
  const inPhrase = ag.workPhaseClock % phraseDur;
  const p = ag.poseBlender.target;
  resetPoseTarget(p);

  const tiredDrop = hungrySlow ? 0.10 : 0;
  const amp = hungrySlow ? 0.78 : 1.0;

  if (inPhrase < sweepDur * 3) {
    const subBeat = Math.floor(inPhrase / sweepDur);
    const beatIndex = phraseIndex * 4 + subBeat;
    const t = (inPhrase % sweepDur) / sweepDur;
    const sweep = Math.sin(t * Math.PI * 2);
    const lift = Math.cos(t * Math.PI * 2);

    p.hipsY = -0.045 + lift * 0.025 * amp;
    p.hipsYaw = sweep * 0.12 * amp;
    p.bodyPitch = 0.16 + tiredDrop + lift * 0.09 * amp;
    p.bodyYaw = sweep * 0.34 * amp;
    p.headPitch = 0.12 + tiredDrop;
    p.headYaw = -sweep * 0.18 * amp;

    p.armRPitch = -0.80 + sweep * 0.46 * amp;
    p.armRYaw = -0.14 + sweep * 0.18 * amp;
    p.armRRoll = -0.08;
    p.forearmRPitch = -0.66 - lift * 0.26 * amp;

    p.armLPitch = -0.64 - sweep * 0.26 * amp;
    p.armLYaw = 0.22;
    p.armLRoll = 0.08;
    p.forearmLPitch = -0.74;

    p.legLPitch = -0.14;
    p.shinLPitch = 0.20;
    p.legRPitch = 0.12;
    p.shinRPitch = 0.16;

    if (t >= 0.44 && beatIndex !== ag.lastImpactBeatIndex) {
      ag.lastImpactBeatIndex = beatIndex;
      emitAgentWorkImpact(ag, callbacks, 'wheat_chaff', groundY, 0.60, 0.45);
    }
    callbacks.stepPose(dt, hungrySlow ? 'relaxed' : 'normal');
    return;
  }

  // Bend-and-gather golden wheat sheaf beat
  const u = (inPhrase - sweepDur * 3) / gatherDur;
  const bend = Math.sin(clamp(u / 0.65, 0, 1) * Math.PI);
  const cradle = smoothstep01((u - 0.45) / 0.35) * (1 - smoothstep01((u - 0.85) / 0.15));

  p.hipsY = -0.14 * bend;
  p.bodyPitch = 0.38 * bend + tiredDrop;
  p.headPitch = 0.24 * bend + tiredDrop;
  p.legLPitch = -0.42 * bend;
  p.shinLPitch = 0.56 * bend;
  p.legRPitch = -0.32 * bend;
  p.shinRPitch = 0.44 * bend;
  p.armLPitch = -0.95 * bend - 0.68 * cradle;
  p.armLYaw = 0.26 * (bend + cradle);
  p.forearmLPitch = -0.82 * bend - 1.08 * cradle;
  p.armRPitch = -0.95 * bend - 0.68 * cradle;
  p.armRYaw = -0.26 * (bend + cradle);
  p.forearmRPitch = -0.82 * bend - 1.08 * cradle;

  // Specialist micro-beat (every 3rd cycle): brief sun-shade hand-to-brow glance across the field
  if (isSpecialistMicroBeatCycle(ag) && u >= 0.52) {
    const tailU = clamp((u - 0.52) / 0.46, 0, 1);
    const shade = Math.sin(tailU * Math.PI);
    p.bodyPitch += -0.08 * shade;
    p.headPitch += -0.10 * shade;
    p.headYaw += Math.sin(tailU * Math.PI * 2) * 0.24 * shade;
    p.lookPitch += -0.08 * shade;
    p.armLPitch = lerp(p.armLPitch, -1.38, shade);
    p.armLYaw = lerp(p.armLYaw, -0.24, shade);
    p.armLRoll = lerp(p.armLRoll, 0.14, shade);
    p.forearmLPitch = lerp(p.forearmLPitch, -1.26, shade);
  }

  callbacks.stepPose(dt, 'normal');
}

/**
 * Farm Plot Young Sprout Watering (`'water_crops'`):
 * - Equips `'tool_watering_can'`, gentle forward lean, right arm extended sweeping smoothly
 *   left-to-right (`armRYaw` + `forearmRPitch` pour tilt), left hand counter-balancing on hip,
 *   and periodic `'water_splash'` droplets!
 */
export function animateWaterCropsWork(
  ag: WorkChoreoAgentLike,
  dt: number,
  groundY: number,
  hungrySlow: boolean,
  callbacks: WorkChoreoCallbacks,
): void {
  const cycleDur = 1.75;
  ag.workPhaseClock += dt;
  const beatIndex = Math.floor(ag.workPhaseClock / cycleDur);
  const t = (ag.workPhaseClock % cycleDur) / cycleDur;
  const sweep = Math.sin(t * Math.PI * 2);
  const pourTilt = Math.sin(t * Math.PI * 4);
  const tiredDrop = hungrySlow ? 0.08 : 0;

  const p = ag.poseBlender.target;
  resetPoseTarget(p);

  p.hipsY = -0.035;
  p.hipsYaw = sweep * 0.08;
  p.bodyPitch = 0.16 + tiredDrop;
  p.bodyYaw = sweep * 0.18;
  p.headPitch = 0.18 + tiredDrop;
  p.headYaw = sweep * 0.22;

  // Right arm holding watering can extended & sweeping smoothly left-to-right with pour tilt
  p.armRPitch = -0.78 + pourTilt * 0.04;
  p.armRYaw = sweep * 0.36;
  p.armRRoll = -0.14;
  p.forearmRPitch = -0.54 + pourTilt * 0.10;

  // Left hand counter-balancing comfortably on hip
  p.armLPitch = -0.12;
  p.armLYaw = -0.16;
  p.armLRoll = 0.34;
  p.forearmLPitch = -1.14;

  p.legLPitch = -0.10;
  p.shinLPitch = 0.16;
  p.legRPitch = 0.10;
  p.shinRPitch = 0.14;

  if (t >= 0.42 && beatIndex !== ag.lastImpactBeatIndex) {
    ag.lastImpactBeatIndex = beatIndex;
    emitAgentWorkImpact(ag, callbacks, 'water_splash', groundY, 0.58, 0.26);
  }

  callbacks.stepPose(dt, hungrySlow ? 'relaxed' : 'normal');
}

/**
 * Farm Plot Ripe Bed Harvesting (`'harvest_crop'`):
 * - Deep rhythmic crouch-and-gather with both hands pulling stalks & placing into hip/ground
 *   basket + `'wheat_chaff'` harvest burst!
 * - Every 3rd cycle adds a brief sun-shade hand-to-brow glance across the field during recovery.
 */
export function animateHarvestCropWork(
  ag: WorkChoreoAgentLike,
  dt: number,
  groundY: number,
  hungrySlow: boolean,
  callbacks: WorkChoreoCallbacks,
): void {
  const cycleDur = 1.56;
  ag.workPhaseClock += dt;
  const beatIndex = Math.floor(ag.workPhaseClock / cycleDur);
  const t = (ag.workPhaseClock % cycleDur) / cycleDur;
  const tiredDrop = hungrySlow ? 0.08 : 0;

  const p = ag.poseBlender.target;
  resetPoseTarget(p);

  if (t < 0.56) {
    // Deep crouch & dual-hand pull on ripe crop stalks
    const u = smoothstep01(t / 0.56);
    const pull = Math.sin(u * Math.PI);
    p.hipsY = -0.17 * pull - 0.04;
    p.bodyPitch = 0.40 * pull + 0.12 + tiredDrop;
    p.headPitch = 0.24 * pull + 0.08;

    p.legLPitch = -0.56 * pull - 0.12;
    p.shinLPitch = 0.74 * pull + 0.16;
    p.legRPitch = -0.44 * pull - 0.10;
    p.shinRPitch = 0.60 * pull + 0.14;

    p.armLPitch = -0.96 + u * 0.24;
    p.armLYaw = -0.22;
    p.forearmLPitch = -0.88 - u * 0.22;

    p.armRPitch = -0.96 + u * 0.24;
    p.armRYaw = 0.22;
    p.forearmRPitch = -0.88 - u * 0.22;

    if (t >= 0.34 && beatIndex !== ag.lastImpactBeatIndex) {
      ag.lastImpactBeatIndex = beatIndex;
      emitAgentWorkImpact(ag, callbacks, 'wheat_chaff', groundY, 0.54, 0.34);
    }
    callbacks.stepPose(dt, 'normal');
    return;
  }

  // Rise slightly & tuck harvested bundle into side/ground basket
  const u = smoothstep01((t - 0.56) / 0.44);
  const place = Math.sin(u * Math.PI);
  p.hipsY = -0.08 * place - 0.03;
  p.bodyPitch = 0.20 + tiredDrop;
  p.bodyYaw = 0.34 * place;
  p.headPitch = 0.14;
  p.headYaw = 0.22 * place;

  p.legLPitch = -0.22;
  p.shinLPitch = 0.30;
  p.legRPitch = -0.18;
  p.shinRPitch = 0.24;

  p.armLPitch = -0.64;
  p.armLYaw = 0.28 * place - 0.14;
  p.forearmLPitch = -0.96;

  p.armRPitch = -0.68;
  p.armRYaw = 0.42 * place;
  p.forearmRPitch = -1.02;

  // Specialist micro-beat (every 3rd cycle): brief sun-shade hand-to-brow glance across the field
  if (isSpecialistMicroBeatCycle(ag) && t >= 0.62) {
    const tailU = clamp((t - 0.62) / 0.36, 0, 1);
    const shade = Math.sin(tailU * Math.PI);
    p.bodyPitch += -0.12 * shade;
    p.headPitch += -0.14 * shade;
    p.headYaw += 0.20 * shade;
    p.lookPitch += -0.08 * shade;
    p.armLPitch = lerp(p.armLPitch, -1.36, shade);
    p.armLYaw = lerp(p.armLYaw, -0.24, shade);
    p.armLRoll = lerp(p.armLRoll, 0.14, shade);
    p.forearmLPitch = lerp(p.forearmLPitch, -1.26, shade);
  }

  callbacks.stepPose(dt, 'normal');
}

/**
 * Shepherd & Rancher (`'tend'`): kneels & leans gently to shear/pat live animals.
 * Every 3rd cycle adds a warm double-pat & affectionate beckon head-tilt during recovery.
 */
export function animateShepherdTend(
  ag: WorkChoreoAgentLike,
  dt: number,
  groundY: number,
  isSheepPasture: boolean,
  callbacks: WorkChoreoCallbacks,
): void {
  const cycleDur = 1.45;
  ag.workPhaseClock += dt;
  const beatIndex = Math.floor(ag.workPhaseClock / cycleDur);
  const t = (ag.workPhaseClock % cycleDur) / cycleDur;
  const snip = Math.sin(t * Math.PI * 4);
  const pat = Math.sin(t * Math.PI * 2);
  const p = ag.poseBlender.target;
  resetPoseTarget(p);

  // Gentle kneeling/crouching posture beside livestock
  p.hipsY = -0.15 + pat * 0.015;
  p.bodyPitch = 0.30 + pat * 0.05;
  p.bodyYaw = pat * 0.08;
  p.headPitch = 0.22;
  p.headRoll = 0.06 * pat;

  p.legLPitch = -0.58;
  p.shinLPitch = 0.76;
  p.legRPitch = -0.38;
  p.shinRPitch = 0.54;

  // Right hand gentle shearing/grooming motion; left hand soothing pat
  p.armRPitch = -0.86 + snip * 0.16;
  p.armRYaw = -0.18;
  p.forearmRPitch = -0.96 + snip * 0.28;

  p.armLPitch = -0.78 + pat * 0.08;
  p.armLYaw = 0.22;
  p.forearmLPitch = -0.74 + pat * 0.20;

  // Specialist micro-beat (every 3rd cycle): warm double-pat & beckon tilt toward animals
  if (isSpecialistMicroBeatCycle(ag) && t >= 0.62) {
    const tailU = clamp((t - 0.62) / 0.36, 0, 1);
    const env = Math.sin(tailU * Math.PI);
    const doublePat = Math.sin(tailU * Math.PI * 4) * env;
    p.headRoll += 0.14 * env;
    p.headPitch += -0.06 * env;
    p.headYaw += 0.10 * Math.sin(tailU * Math.PI * 2) * env;
    p.armLPitch += 0.12 * doublePat;
    p.forearmLPitch += 0.24 * doublePat;
  }

  if (isSheepPasture && t >= 0.42 && beatIndex !== ag.lastImpactBeatIndex) {
    ag.lastImpactBeatIndex = beatIndex;
    emitAgentWorkImpact(ag, callbacks, 'wool_tufts', groundY, 0.56, 0.42);
  }

  callbacks.stepPose(dt, 'normal');
}

/**
 * Livestock Pen Feed Trough (`'feed_trough'`):
 * - Rhythmic grain-scooping dip into feed pail at left hip followed by a wide horizontal
 *   scatter arc (`armRPitch` + `armRYaw` sweep) across the East feed trough!
 * - Every 3rd cycle adds a warm whistling beckon head-tilt & welcoming hand flick toward animals.
 */
export function animateFeedTroughWork(
  ag: WorkChoreoAgentLike,
  dt: number,
  groundY: number,
  callbacks: WorkChoreoCallbacks,
): void {
  const cycleDur = 1.48;
  ag.workPhaseClock += dt;
  const beatIndex = Math.floor(ag.workPhaseClock / cycleDur);
  const t = (ag.workPhaseClock % cycleDur) / cycleDur;
  const p = ag.poseBlender.target;
  resetPoseTarget(p);

  // Left arm cradles the grain feed bucket/sack at left hip
  p.armLPitch = -0.56;
  p.armLYaw = -0.26;
  p.armLRoll = 0.12;
  p.forearmLPitch = -0.98;

  p.legLPitch = -0.12;
  p.shinLPitch = 0.16;
  p.legRPitch = 0.10;
  p.shinRPitch = 0.14;

  if (t < 0.42) {
    // Dip right hand / scoop into feed pail
    const u = Math.sin((t / 0.42) * Math.PI);
    p.hipsY = -0.06 * u;
    p.bodyPitch = 0.22 * u + 0.06;
    p.bodyYaw = 0.22 * u;
    p.headPitch = 0.18 * u + 0.06;
    p.headYaw = 0.16 * u;

    p.armRPitch = -0.52 - 0.16 * u;
    p.armRYaw = 0.34 * u;
    p.forearmRPitch = -1.08;
    callbacks.stepPose(dt, 'normal');
    return;
  }

  // Wide horizontal grain-scattering arc across the trough
  const u = smoothstep01((t - 0.42) / 0.58);
  const arcEnv = Math.sin(u * Math.PI);
  p.hipsY = -0.02;
  p.bodyPitch = 0.12;
  p.bodyYaw = 0.20 - 0.46 * u;
  p.headPitch = 0.10;
  p.headYaw = 0.18 - 0.42 * u;

  p.armRPitch = -0.82 - 0.14 * arcEnv;
  p.armRYaw = 0.28 - 0.72 * u;
  p.armRRoll = -0.18 * arcEnv;
  p.forearmRPitch = -0.92 + 0.52 * arcEnv;

  if (t >= 0.62 && beatIndex !== ag.lastImpactBeatIndex) {
    ag.lastImpactBeatIndex = beatIndex;
    emitAgentWorkImpact(ag, callbacks, 'wheat_chaff', groundY, 0.56, 0.48);
  }

  // Specialist micro-beat (every 3rd cycle): whistling beckon tilt & welcoming flick toward animals
  if (isSpecialistMicroBeatCycle(ag) && t >= 0.74) {
    const tailU = clamp((t - 0.74) / 0.26, 0, 1);
    const beckon = Math.sin(tailU * Math.PI);
    const callWave = Math.sin(tailU * Math.PI * 3) * beckon;
    p.headPitch += -0.10 * beckon;
    p.headRoll += 0.14 * beckon;
    p.headYaw += 0.14 * beckon;
    p.armRPitch += -0.18 * beckon;
    p.forearmRPitch += -0.26 * beckon + 0.16 * callWave;
  }

  callbacks.stepPose(dt, 'normal');
}

/**
 * Baker (`'bake'`): 3-beat oven peel extension -> warm oven gaze inspection -> loaf lift & turn.
 * Every 3rd cycle adds an oven-aroma hand waft / heat check glance (`headPitch -0.08`, gentle forearm fan).
 */
export function animateBakeWork(
  ag: WorkChoreoAgentLike,
  dt: number,
  callbacks: WorkChoreoCallbacks,
): void {
  const phraseDur = 4.7;
  ag.workPhaseClock += dt;
  const t = ag.workPhaseClock % phraseDur;
  const p = ag.poseBlender.target;
  resetPoseTarget(p);

  if (t < 1.5) {
    // Beat 1: Extend baker's peel smoothly into oven with forward weight transfer
    const u = smoothstep01(t / 1.5);
    p.hipsY = -0.04 * u;
    p.bodyPitch = 0.24 * u;
    p.headPitch = 0.10 * u;
    p.armRPitch = -1.06 * u;
    p.armRYaw = -0.12 * u;
    p.forearmRPitch = -0.36 * u - 0.15;
    p.armLPitch = -0.88 * u;
    p.armLYaw = 0.18 * u;
    p.forearmLPitch = -0.46 * u - 0.15;
    p.legLPitch = -0.20 * u;
    p.shinLPitch = 0.24 * u;
    p.legRPitch = 0.16 * u;
    p.shinRPitch = 0.18 * u;
  } else if (t < 2.9) {
    // Beat 2: Pause peering attentively into glowing oven chamber
    const u = (t - 1.5) / 1.4;
    p.hipsY = -0.03;
    p.bodyPitch = 0.18;
    p.headPitch = -0.04;
    p.lookPitch = 0.08;
    p.lookYaw = Math.sin(u * Math.PI * 2) * 0.16;
    p.armRPitch = -0.98;
    p.forearmRPitch = -0.48;
    p.armLPitch = -0.82;
    p.armLYaw = 0.16;
    p.forearmLPitch = -0.58;
    p.legLPitch = -0.16;
    p.shinLPitch = 0.20;
    p.legRPitch = 0.14;
    p.shinRPitch = 0.15;
  } else {
    // Beat 3: Pull warm loaf out & turn slightly toward bread counter
    const u = (t - 2.9) / 1.8;
    const pull = Math.sin(u * Math.PI);
    p.hipsY = 0;
    p.hipsYaw = 0.14 * pull;
    p.bodyPitch = 0.08 - 0.06 * pull;
    p.bodyYaw = 0.36 * pull;
    p.headYaw = 0.24 * pull;
    p.armRPitch = -0.78;
    p.armRYaw = -0.14;
    p.forearmRPitch = -0.94;
    p.armLPitch = -0.76;
    p.armLYaw = 0.18;
    p.forearmLPitch = -0.94;

    // Specialist micro-beat (every 3rd cycle): oven-aroma hand waft / heat check glance
    if (isSpecialistMicroBeatCycle(ag)) {
      const microEnv = Math.sin(clamp((u - 0.18) / 0.72, 0, 1) * Math.PI);
      const fan = Math.sin(u * Math.PI * 5);
      p.headPitch += -0.08 * microEnv;
      p.headRoll += 0.06 * microEnv;
      p.lookPitch += -0.05 * microEnv;
      p.armLPitch = lerp(p.armLPitch, -1.08, microEnv);
      p.armLYaw += fan * 0.14 * microEnv;
      p.forearmLPitch += (-0.24 + fan * 0.18) * microEnv;
    }
  }

  callbacks.stepPose(dt, 'normal');
}

/**
 * Windmill Miller (`'mill'`):
 * - Two-beat loop alternating hoisting/tilting grain into the millstone hopper & bending down
 *   to check and pat plump flour sacks at the chute!
 * - Every 3rd cycle adds a subtle flour-texture inspection nod during recovery.
 */
export function animateMillWork(
  ag: WorkChoreoAgentLike,
  dt: number,
  groundY: number,
  callbacks: WorkChoreoCallbacks,
): void {
  const phraseDur = 4.2;
  ag.workPhaseClock += dt;
  const beatIndex = Math.floor(ag.workPhaseClock / phraseDur);
  const t = ag.workPhaseClock % phraseDur;
  const p = ag.poseBlender.target;
  resetPoseTarget(p);

  if (t < 2.15) {
    // Beat 1: Hoist heavy grain sack up & tilt into mill hopper
    const u = t / 2.15;
    const hoist = Math.sin(clamp(u / 0.72, 0, 1) * Math.PI * 0.5);
    const pour = u > 0.45 ? Math.sin(((u - 0.45) / 0.55) * Math.PI) : 0;

    p.hipsY = -0.09 * (1 - hoist) + 0.01 * pour;
    p.bodyPitch = 0.26 * (1 - hoist) + 0.12 * pour;
    p.headPitch = -0.12 * hoist + 0.08 * pour;

    p.armLPitch = -0.62 - 0.64 * hoist;
    p.armLYaw = -0.32;
    p.forearmLPitch = -1.04 + 0.24 * pour;

    p.armRPitch = -0.62 - 0.64 * hoist;
    p.armRYaw = 0.32;
    p.forearmRPitch = -1.04 + 0.24 * pour;

    p.legLPitch = -0.22 * (1 - hoist) - 0.08;
    p.shinLPitch = 0.30 * (1 - hoist) + 0.10;
    p.legRPitch = -0.16 * (1 - hoist) + 0.08;
    p.shinRPitch = 0.22 * (1 - hoist) + 0.08;

    if (u >= 0.58 && beatIndex !== ag.lastImpactBeatIndex) {
      ag.lastImpactBeatIndex = beatIndex;
      emitAgentWorkImpact(ag, callbacks, 'wheat_chaff', groundY, 0.54, 0.88);
    }
    callbacks.stepPose(dt, 'normal');
    return;
  }

  // Beat 2: Bend toward flour chute to check & pat freshly milled flour sacks
  const u = (t - 2.15) / 2.05;
  const bend = Math.sin(u * Math.PI);
  const pat = Math.sin(u * Math.PI * 5) * bend;

  p.hipsY = -0.12 * bend;
  p.bodyPitch = 0.30 * bend;
  p.bodyYaw = 0.14 * bend;
  p.headPitch = 0.20 * bend + Math.max(0, pat) * 0.06;

  p.legLPitch = -0.34 * bend;
  p.shinLPitch = 0.46 * bend;
  p.legRPitch = -0.26 * bend;
  p.shinRPitch = 0.36 * bend;

  p.armLPitch = -0.74 * bend;
  p.armLYaw = -0.22;
  p.forearmLPitch = -0.86 + pat * 0.14;

  p.armRPitch = -0.78 * bend;
  p.armRYaw = 0.22;
  p.forearmRPitch = -0.90 - pat * 0.18;

  // Specialist micro-beat (every 3rd cycle): subtle inspection nod checking flour fineness/texture
  if (isSpecialistMicroBeatCycle(ag) && u >= 0.56) {
    const tailU = clamp((u - 0.56) / 0.42, 0, 1);
    const env = Math.sin(tailU * Math.PI);
    const nod = Math.max(0, Math.sin(tailU * Math.PI * 2));
    p.headPitch += 0.10 * nod * env - 0.04 * env;
    p.headRoll += 0.09 * env;
    p.lookPitch += 0.08 * env;
    p.forearmRPitch += -0.16 * env;
  }

  callbacks.stepPose(dt, 'normal');
}

/**
 * Smokehouse Cook (`'smoke_cook'`):
 * - Probing & turning hanging meats with `Prop_CookFork`, then leaning back slightly from the
 *   warm woodsmoke and wafting savory aroma toward nose with free left hand!
 */
export function animateSmokeCookWork(
  ag: WorkChoreoAgentLike,
  dt: number,
  callbacks: WorkChoreoCallbacks,
): void {
  const phraseDur = 4.4;
  ag.workPhaseClock += dt;
  const t = ag.workPhaseClock % phraseDur;
  const p = ag.poseBlender.target;
  resetPoseTarget(p);

  if (t < 2.4) {
    // Beat 1: Probe & turn hanging meats / spit roast with Prop_CookFork
    const u = t / 2.4;
    const probe = Math.sin(u * Math.PI * 4);
    const twist = Math.cos(u * Math.PI * 2);

    p.hipsY = -0.03;
    p.bodyPitch = 0.16 + probe * 0.04;
    p.bodyYaw = twist * 0.12;
    p.headPitch = 0.08;
    p.headYaw = -twist * 0.10;

    p.armRPitch = -0.94 + probe * 0.22;
    p.armRYaw = twist * 0.16;
    p.armRRoll = -0.10 + probe * 0.12;
    p.forearmRPitch = -0.58 - probe * 0.22;

    p.armLPitch = -0.14;
    p.armLRoll = 0.30;
    p.forearmLPitch = -1.08;

    p.legLPitch = -0.14;
    p.shinLPitch = 0.18;
    p.legRPitch = 0.12;
    p.shinRPitch = 0.14;

    callbacks.stepPose(dt, 'normal');
    return;
  }

  // Beat 2: Lean back slightly from warm smoke & waft savory aroma with left hand
  const u = (t - 2.4) / 2.0;
  const env = Math.sin(u * Math.PI);
  const waft = Math.sin(u * Math.PI * 4);

  p.bodyPitch = -0.07 * env;
  p.bodyYaw = 0.10 * env;
  p.headPitch = -0.06 * env + (u > 0.6 ? Math.sin(((u - 0.6) / 0.4) * Math.PI) * 0.14 : 0);
  p.headRoll = 0.08 * env;

  p.armLPitch = -1.08 * env - 0.12 * (1 - env);
  p.armLYaw = (-0.24 + waft * 0.16) * env;
  p.armLRoll = 0.10;
  p.forearmLPitch = (-1.18 + waft * 0.22) * env - 0.30 * (1 - env);

  p.armRPitch = -0.44;
  p.armRRoll = -0.08;
  p.forearmRPitch = -0.72;

  callbacks.stepPose(dt, 'relaxed');
}

/**
 * Dairy Creamery (`'churn'`):
 * - Rhythmic two-handed vertical plunging motion (`Arm_L` + `Arm_R` gripping `Prop_ChurnPaddle`
 *   dasher shaft up and down with knees bouncing subtly on every weighted downstroke)!
 * - Every 3rd cycle adds a subtle butter-texture inspection nod during stroke recovery.
 */
export function animateChurnWork(
  ag: WorkChoreoAgentLike,
  dt: number,
  callbacks: WorkChoreoCallbacks,
): void {
  const cycleDur = 0.96;
  ag.workPhaseClock += dt;
  const t = (ag.workPhaseClock % cycleDur) / cycleDur;
  const w = asymmetricStrikeWave(t);
  const plunge = w.strike - w.lift; // [-1 high lift .. +1 deep plunge]

  const p = ag.poseBlender.target;
  resetPoseTarget(p);

  p.hipsY = -0.03 - w.strike * 0.068;
  p.bodyPitch = 0.10 + w.strike * 0.14 - w.lift * 0.04;
  p.headPitch = 0.14 + w.strike * 0.08;

  // Both hands grip vertical churn plunger shaft centered ahead of chest
  p.armLPitch = -0.96 + plunge * 0.36;
  p.armLYaw = -0.34;
  p.armLRoll = 0.08;
  p.forearmLPitch = -0.94 - plunge * 0.18;

  p.armRPitch = -1.02 + plunge * 0.36;
  p.armRYaw = 0.34;
  p.armRRoll = -0.08;
  p.forearmRPitch = -0.98 - plunge * 0.18;

  // Subtle knee bounce absorbing each downward plunge
  p.legLPitch = -0.10 - w.strike * 0.14;
  p.shinLPitch = 0.14 + w.strike * 0.20;
  p.legRPitch = -0.08 - w.strike * 0.14;
  p.shinRPitch = 0.12 + w.strike * 0.20;

  // Specialist micro-beat (every 3rd cycle): subtle inspection nod checking butter texture
  if (isSpecialistMicroBeatCycle(ag) && t >= 0.62) {
    const tailU = clamp((t - 0.62) / 0.38, 0, 1);
    const nodEnv = Math.sin(tailU * Math.PI);
    p.headPitch += 0.12 * nodEnv;
    p.headRoll += 0.08 * nodEnv;
    p.lookPitch += 0.10 * nodEnv;
  }

  callbacks.stepPose(dt, w.impactPulse > 0.12 ? 'snappy' : 'normal');
}

/**
 * Tailor's Loom (`'weave'`):
 * - Crisp 2-beat Weaver rhythm: Beat 1 throws shuttle right-to-left (`armRYaw`/`armLYaw` cross),
 *   Beat 2 pulls horizontal beater bar firmly toward chest with both hands!
 * - Every 3rd cycle adds a subtle cloth-texture inspection nod during Beat 2 recovery.
 */
export function animateWeaveWork(
  ag: WorkChoreoAgentLike,
  dt: number,
  callbacks: WorkChoreoCallbacks,
): void {
  const cycleDur = 1.68;
  ag.workPhaseClock += dt;
  const t = (ag.workPhaseClock % cycleDur) / cycleDur;
  const p = ag.poseBlender.target;
  resetPoseTarget(p);

  if (t < 0.5) {
    // Beat 1: Throw shuttle briskly right-to-left across warp threads
    const u = smoothstep01(t / 0.5);
    const throwArc = Math.sin(u * Math.PI);

    p.hipsY = -0.025;
    p.bodyPitch = 0.10;
    p.bodyYaw = -0.16 + 0.36 * u;
    p.headPitch = 0.12;
    p.headYaw = -0.18 + 0.38 * u;

    p.armRPitch = -0.80 - 0.10 * throwArc;
    p.armRYaw = -0.26 + 0.64 * u;
    p.armRRoll = -0.10;
    p.forearmRPitch = -0.86 + 0.38 * throwArc;

    p.armLPitch = -0.76 - 0.08 * throwArc;
    p.armLYaw = 0.24 - 0.42 * u;
    p.armLRoll = 0.10;
    p.forearmLPitch = -0.72 - 0.24 * u;

    // Left foot presses loom treadle
    p.legLPitch = -0.22 * throwArc - 0.06;
    p.shinLPitch = 0.28 * throwArc + 0.08;
    p.legRPitch = 0.06;
    p.shinRPitch = 0.10;

    callbacks.stepPose(dt, 'normal');
    return;
  }

  // Beat 2: Grip horizontal beater bar & pull firmly toward chest with both hands
  const u = (t - 0.5) / 0.5;
  const pull = Math.sin(u * Math.PI);

  p.hipsY = -0.035 * pull - 0.015;
  p.bodyPitch = 0.16 - 0.13 * pull;
  p.headPitch = 0.14 + 0.05 * pull;

  p.armLPitch = -0.98 + 0.40 * pull;
  p.armLYaw = -0.18;
  p.armLRoll = 0.10;
  p.forearmLPitch = -0.60 - 0.56 * pull;

  p.armRPitch = -0.98 + 0.40 * pull;
  p.armRYaw = 0.18;
  p.armRRoll = -0.10;
  p.forearmRPitch = -0.60 - 0.56 * pull;

  // Right foot presses alternate loom treadle
  p.legLPitch = 0.06;
  p.shinLPitch = 0.10;
  p.legRPitch = -0.22 * pull - 0.06;
  p.shinRPitch = 0.28 * pull + 0.08;

  // Specialist micro-beat (every 3rd cycle): subtle inspection nod checking cloth weave texture
  if (isSpecialistMicroBeatCycle(ag) && u >= 0.55) {
    const tailU = clamp((u - 0.55) / 0.45, 0, 1);
    const inspectEnv = Math.sin(tailU * Math.PI);
    p.headPitch += 0.11 * inspectEnv;
    p.headYaw += 0.14 * Math.sin(tailU * Math.PI * 2) * inspectEnv;
    p.headRoll += -0.09 * inspectEnv;
    p.lookPitch += 0.08 * inspectEnv;
  }

  callbacks.stepPose(dt, pull > 0.65 ? 'snappy' : 'normal');
}

/**
 * Carpenter Construction (`'construct'`):
 * - 4 beats of crisp weighted framing-hammer strikes (`asymmetricStrikeWave` + `'wood_chips'` VFX)
 * - Followed by 1 beat of intelligent carpenter inspection (stepping back slightly, looking up at
 *   roof framing `lookPitch = -0.28`, left hand shading brow or on hip, approving nod).
 */
export function animateBuilderConstructWork(
  ag: WorkChoreoAgentLike,
  dt: number,
  groundY: number,
  callbacks: WorkChoreoCallbacks,
): void {
  const strikeDur = 0.86;
  const inspectDur = 1.66;
  const phraseDur = strikeDur * 4 + inspectDur; // 5.10s -> always completes inside 5.4-7.5s dwell!
  ag.workPhaseClock += dt;

  const phraseIndex = Math.floor(ag.workPhaseClock / phraseDur);
  const inPhrase = ag.workPhaseClock % phraseDur;
  const p = ag.poseBlender.target;
  resetPoseTarget(p);

  if (inPhrase < strikeDur * 4) {
    const subBeat = Math.floor(inPhrase / strikeDur);
    const beatIndex = phraseIndex * 5 + subBeat;
    const t = (inPhrase % strikeDur) / strikeDur;
    const w = asymmetricStrikeWave(t);
    const stiffness: PoseStiffnessProfile = w.impactPulse > 0.08 ? 'snappy' : 'normal';

    p.hipsY = -0.035 * w.lift - 0.075 * w.strike;
    p.bodyPitch = -0.08 * w.lift + (0.20 - 0.06 * w.recovery) * w.strike + 0.06;
    p.bodyYaw = -0.18 * w.lift + 0.14 * w.strike;
    p.headPitch = -0.06 * w.lift + 0.14 * w.strike;

    // Left hand braces timber framing beam steadily
    p.armLPitch = -0.88;
    p.armLYaw = -0.18;
    p.armLRoll = 0.08;
    p.forearmLPitch = -0.78 + w.impactPulse * 0.05;

    // Right hand swings carpenter hammer with crisp downward snap & rebound
    p.armRPitch = -0.72 - 0.82 * w.lift + (0.24 - 0.18 * w.recovery) * w.strike;
    p.armRYaw = -0.10 * w.lift + 0.08 * w.strike;
    p.armRRoll = -0.12;
    p.forearmRPitch = -0.76 - 0.56 * w.lift + (0.28 - 0.16 * w.recovery) * w.strike;

    p.legLPitch = -0.16;
    p.shinLPitch = 0.22;
    p.legRPitch = 0.14;
    p.shinRPitch = 0.18;

    if (t >= 0.58 && beatIndex !== ag.lastImpactBeatIndex) {
      ag.lastImpactBeatIndex = beatIndex;
      emitAgentWorkImpact(ag, callbacks, 'wood_chips', groundY, 0.52, 0.78);
    }

    callbacks.stepPose(dt, stiffness);
    return;
  }

  // Beat 5: Carpenter roof-framing inspection (`lookPitch = -0.28`, brow shade / hip rest & nod)
  const u = (inPhrase - strikeDur * 4) / inspectDur;
  const env = Math.sin(u * Math.PI);
  const nod = u > 0.56 ? Math.sin(((u - 0.56) / 0.44) * Math.PI) * 0.18 : 0;
  const stationIdx = ag.stationIndex ?? 0;

  p.hipsY = -0.015 * env;
  p.bodyPitch = -0.09 * env;
  p.headPitch = nod;
  p.lookPitch = -0.28;
  p.lookYaw = Math.sin(u * Math.PI * 2) * 0.18;
  p.lookRoll = (stationIdx % 2 === 0 ? 1 : -1) * 0.07 * env;

  if (stationIdx % 2 === 0) {
    // Shade brow with left hand while checking upper rafters
    p.armLPitch = -1.42 * env - 0.12 * (1 - env);
    p.armLYaw = -0.28 * env;
    p.armLRoll = 0.14;
    p.forearmLPitch = -1.28 * env - 0.30 * (1 - env);
  } else {
    // Left hand planted firmly on carpenter belt/hip
    p.armLPitch = -0.12;
    p.armLRoll = 0.36 * env + 0.08 * (1 - env);
    p.forearmLPitch = -1.16 * env - 0.30 * (1 - env);
  }

  p.armRPitch = 0.10;
  p.armRRoll = -0.08;
  p.forearmRPitch = -0.36;

  p.legLPitch = -0.10 * env;
  p.shinLPitch = 0.14 * env;
  p.legRPitch = 0.14 * env;
  p.shinRPitch = 0.16 * env;

  callbacks.stepPose(dt, 'attentive');
}

/** Calm station inventory & craftsmanship inspection scan. */
export function animateInspectWork(
  ag: WorkChoreoAgentLike,
  dt: number,
  callbacks: WorkChoreoCallbacks,
): void {
  ag.workPhaseClock += dt;
  const scan = Math.sin(ag.workPhaseClock * 2.1);
  const nod = Math.max(0, Math.sin(ag.workPhaseClock * 1.4)) * 0.12;
  const p = ag.poseBlender.target;
  resetPoseTarget(p);

  p.hipsRoll = scan * 0.035;
  p.bodyPitch = 0.06;
  p.bodyYaw = scan * 0.14;
  p.headPitch = 0.06 + nod;
  p.headYaw = scan * 0.32;
  p.armRPitch = -0.46;
  p.armRYaw = -0.18;
  p.forearmRPitch = -1.12;
  p.armLPitch = -0.14;
  p.armLRoll = 0.28;
  p.forearmLPitch = -0.98;
  callbacks.stepPose(dt, 'relaxed');
}

/** Dispatches any `StationWorkAction` to its dedicated multi-beat procedural choreography. */
export function animateStationAction(
  ag: WorkChoreoAgentLike,
  action: StationWorkAction,
  workDt: number,
  groundY: number,
  hungrySlow: boolean,
  callbacks: WorkChoreoCallbacks,
  isSheepPasture = false,
): void {
  switch (action) {
    case 'mine':
      animateRockPickaxeWork(ag, workDt, groundY, callbacks);
      return;
    case 'chop':
      animateAxeChopWork(ag, workDt, groundY, callbacks, 1.30);
      return;
    case 'saw':
      animateSawWork(ag, workDt, groundY, callbacks);
      return;
    case 'power_sawmill':
      animatePowerSawmillWork(ag, workDt, groundY, callbacks);
      return;
    case 'chisel':
      animateChiselWork(ag, workDt, groundY, callbacks);
      return;
    case 'bake':
      animateBakeWork(ag, workDt, callbacks);
      return;
    case 'farm':
      animateFarmWork(ag, workDt, groundY, hungrySlow, callbacks);
      return;
    case 'water_crops':
      animateWaterCropsWork(ag, workDt, groundY, hungrySlow, callbacks);
      return;
    case 'harvest_crop':
      animateHarvestCropWork(ag, workDt, groundY, hungrySlow, callbacks);
      return;
    case 'tend':
      animateShepherdTend(ag, workDt, groundY, isSheepPasture, callbacks);
      return;
    case 'feed_trough':
      animateFeedTroughWork(ag, workDt, groundY, callbacks);
      return;
    case 'mill':
      animateMillWork(ag, workDt, groundY, callbacks);
      return;
    case 'smoke_cook':
      animateSmokeCookWork(ag, workDt, callbacks);
      return;
    case 'churn':
      animateChurnWork(ag, workDt, callbacks);
      return;
    case 'weave':
      animateWeaveWork(ag, workDt, callbacks);
      return;
    case 'construct':
      animateBuilderConstructWork(ag, workDt, groundY, callbacks);
      return;
    case 'inspect':
    default:
      animateInspectWork(ag, workDt, callbacks);
  }
}

/** Knee-bent crouch for picking up a finished bundle/tray or stacking it on the yard pile. */
export function animateCrouchTransfer(
  ag: WorkChoreoAgentLike,
  dt: number,
  elapsed: number,
  duration: number,
  callbacks: WorkChoreoCallbacks,
): void {
  const u = Math.sin(clamp(elapsed / Math.max(0.1, duration), 0, 1) * Math.PI);
  const p = ag.poseBlender.target;
  resetPoseTarget(p);

  p.hipsY = -0.16 * u;
  p.bodyPitch = 0.36 * u;
  p.headPitch = 0.16 * u;
  p.armLPitch = -0.88 * u;
  p.armLYaw = 0.22 * u;
  p.armLRoll = 0.08 * u;
  p.forearmLPitch = -0.84 * u;
  p.armRPitch = -0.88 * u;
  p.armRYaw = -0.22 * u;
  p.armRRoll = -0.08 * u;
  p.forearmRPitch = -0.84 * u;
  p.legLPitch = -0.56 * u;
  p.shinLPitch = 0.74 * u;
  p.legRPitch = -0.46 * u;
  p.shinRPitch = 0.62 * u;

  callbacks.stepPose(dt, 'normal');
}

/**
 * Calm brow-wipe & satisfaction check pause after stacking goods on the stockpile.
 * When `hasNearbyPartnerOrSpectator` is true (dual-worker Lv.5+ co-worker or `WATCH_WORK`
 * spectator nearby), blends a warm friendly nod and mini-salute into the tail breather.
 */
export function animateWipeBrowPause(
  ag: WorkChoreoAgentLike,
  dt: number,
  elapsed: number,
  duration: number,
  callbacks: WorkChoreoCallbacks,
  hasNearbyPartnerOrSpectator = false,
): void {
  const u = clamp(elapsed / Math.max(0.1, duration), 0, 1);
  const wipe = Math.sin(clamp(u / 0.62, 0, 1) * Math.PI);
  const breath = Math.sin(u * Math.PI * 2) * 0.025;
  const p = ag.poseBlender.target;
  resetPoseTarget(p);

  p.hipsRoll = Math.sin(u * Math.PI) * 0.03;
  p.bodyPitch = -0.04 * wipe + breath;
  p.headPitch = -0.08 * wipe + 0.04 * (1 - wipe);
  p.headYaw = Math.sin(u * Math.PI * 2) * 0.22;

  p.armRPitch = -1.22 * wipe - 0.10 * (1 - wipe);
  p.armRYaw = -0.32 * wipe;
  p.armRRoll = -0.10;
  p.forearmRPitch = -1.34 * wipe - 0.24 * (1 - wipe);

  p.armLPitch = -0.12;
  p.armLRoll = 0.16 * (1 - wipe) + 0.08;
  p.forearmLPitch = -0.55;

  if (hasNearbyPartnerOrSpectator && u >= 0.56) {
    const tailU = clamp((u - 0.56) / 0.42, 0, 1);
    const ack = Math.sin(tailU * Math.PI);
    const nodWave = Math.sin(tailU * Math.PI * 2);
    const saluteFlick = Math.sin(clamp((u - 0.58) / 0.38, 0, 1) * Math.PI * 2) * ack;

    p.bodyPitch += 0.04 * ack;
    p.headPitch += 0.16 * Math.max(0, nodWave) * ack;
    p.headRoll += 0.08 * ack;
    p.lookPitch += -0.05 * ack;
    p.armRPitch += -0.96 * ack;
    p.armRYaw += -0.18 * ack + 0.12 * saluteFlick;
    p.armRRoll += -0.16 * ack;
    p.forearmRPitch += -0.82 * ack + 0.22 * saluteFlick;
  }

  callbacks.stepPose(dt, 'relaxed');
}

/**
 * Convenience wrapper for `animateWipeBrowPause` with nearby co-worker / `WATCH_WORK` spectator
 * acknowledgment enabled (warm friendly nod + mini-salute during the breather tail).
 */
export function animatePartnerWipeBrowPause(
  ag: WorkChoreoAgentLike,
  dt: number,
  elapsed: number,
  duration: number,
  callbacks: WorkChoreoCallbacks,
): void {
  animateWipeBrowPause(ag, dt, elapsed, duration, callbacks, true);
}
