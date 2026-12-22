import { CELL_WORLD_SIZE, isWalkableForVillager, type TownState } from '../core';

export type SocialChatArchetype = 'casual' | 'lively' | 'curious' | 'laugh' | 'quick';

export type SocialChatCueKind = 'dots' | 'question' | 'exclaim' | 'heart' | 'music';

export interface SocialAgentView {
  readonly id: string;
  readonly wanderSeed: number;
  readonly homeBuildingId: string | null;
  readonly temperament: string;
  readonly assignmentKind: string;
  curX: number;
  curZ: number;
  facingY: number;
  curSpeed: number;
  idleBehavior: string;
  behaviorTimer: number;
  behaviorDuration: number;
  chatPartnerId: string | null;
  chatThirdPartnerId: string | null;
  /** 0 = lead in 2-person or slot 0 in 3-person; 1 = partner in 2-person or slot 1 in 3-person; 2 = 3rd member in 3-person circle. */
  chatGroupIndex: 0 | 1 | 2;
  lastChatPartnerId: string | null;
  chatCooldown: number;
  chatLead: boolean;
  chatStyle: SocialChatArchetype;
  chatEncounterId: number;
  chatSpotX: number;
  chatSpotZ: number;
  chatHopPhase: number;
  chatTurnDuration: number;
  walkCompanionId: string | null;
  walkCompanionTimer: number;
  walkCompanionLaneSign: 1 | -1;
  reservedBenchKey: string | null;
  benchSubPhase: string;
  yieldTimer: number;
  hoverWasEngaged: boolean;
  readonly visible: boolean;
  readonly rootY: number;
  readonly personalScale: number;
}

const SQRT3 = Math.sqrt(3);
const SQRT3_OVER_2 = SQRT3 * 0.5;
const TWO_PI_OVER_3 = (Math.PI * 2) / 3;
const CIRCLE_FALLBACK_OFFSETS = [0, Math.PI / 6, -Math.PI / 6] as const;

const CIRCLE_JOIN_MAX_DIST = 2.45;
const CIRCLE_JOIN_MIN_REMAINING_SEC = 3.2;
const CIRCLE_JOIN_EXTENSION_SEC = 1.8;

const WALK_COMPANION_MAX_DIST = 1.7;
const WALK_COMPANION_MIN_DOT = 0.62;
const WALK_COMPANION_MIN_SPEED = 0.45;
const WALK_COMPANION_MIN_DUR_SEC = 4.5;
const WALK_COMPANION_DUR_SPAN_SEC = 3.0;

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function socialDeterministicUnit(x: number, y: number, seed: number): number {
  let h =
    Math.imul(x | 0, 374761393) +
    Math.imul(y | 0, 668265263) +
    Math.imul(seed | 0, 2147483647);
  h = (h ^ (h >>> 13)) >>> 0;
  h = Math.imul(h, 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/**
 * Returns true when both villagers share the exact same non-null residential cottage/building.
 */
export function areHousemates(
  a: { readonly homeBuildingId: string | null },
  b: { readonly homeBuildingId: string | null },
): boolean {
  return (
    a.homeBuildingId !== null &&
    a.homeBuildingId.length > 0 &&
    a.homeBuildingId === b.homeBuildingId
  );
}

/**
 * Computes 3 clean equilateral-triangle standing spots around the centroid `(midX, midZ)`
 * with pairwise side length `spacing`, rotationally aligned via 2D Procrustes matching so
 * each villager glides the shortest distance without crossing paths.
 *
 * Returns `null` if any of the 3 computed spots fails `isWalkableForVillager`.
 */
export function computeEquilateralCircleSpots(
  state: TownState,
  ax: number,
  az: number,
  bx: number,
  bz: number,
  cx: number,
  cz: number,
  spacing = 1.16,
): readonly [{ x: number; z: number }, { x: number; z: number }, { x: number; z: number }] | null {
  if (
    !Number.isFinite(ax) ||
    !Number.isFinite(az) ||
    !Number.isFinite(bx) ||
    !Number.isFinite(bz) ||
    !Number.isFinite(cx) ||
    !Number.isFinite(cz) ||
    !Number.isFinite(spacing) ||
    spacing <= 0
  ) {
    return null;
  }

  const midX = (ax + bx + cx) / 3;
  const midZ = (az + bz + cz) / 3;
  const radius = spacing / SQRT3;

  const rx0 = ax - midX;
  const rz0 = az - midZ;
  const rx1 = bx - midX;
  const rz1 = bz - midZ;
  const rx2 = cx - midX;
  const rz2 = cz - midZ;

  // Evaluate both CCW (+1) and CW (-1) equilateral orientations to minimize glide distance
  // and prevent villagers from crossing through the middle when forming a 3-person circle.
  const uPos =
    rx0 +
    (-0.5 * rx1 + SQRT3_OVER_2 * rz1) +
    (-0.5 * rx2 - SQRT3_OVER_2 * rz2);
  const vPos =
    rz0 +
    (-0.5 * rz1 - SQRT3_OVER_2 * rx1) +
    (-0.5 * rz2 + SQRT3_OVER_2 * rx2);
  const magPos = Math.hypot(uPos, vPos);

  const uNeg =
    rx0 +
    (-0.5 * rx1 - SQRT3_OVER_2 * rz1) +
    (-0.5 * rx2 + SQRT3_OVER_2 * rz2);
  const vNeg =
    rz0 +
    (-0.5 * rz1 + SQRT3_OVER_2 * rx1) +
    (-0.5 * rz2 - SQRT3_OVER_2 * rx2);
  const magNeg = Math.hypot(uNeg, vNeg);

  const dir = magNeg > magPos ? -1 : 1;
  const bestU = dir === 1 ? uPos : uNeg;
  const bestV = dir === 1 ? vPos : vNeg;
  const baseTheta = bestU * bestU + bestV * bestV > 1e-8 ? Math.atan2(bestV, bestU) : 0;

  for (let i = 0; i < CIRCLE_FALLBACK_OFFSETS.length; i += 1) {
    const theta0 = baseTheta + CIRCLE_FALLBACK_OFFSETS[i]!;
    const theta1 = theta0 + dir * TWO_PI_OVER_3;
    const theta2 = theta0 + dir * 2 * TWO_PI_OVER_3;

    const s0x = midX + Math.cos(theta0) * radius;
    const s0z = midZ + Math.sin(theta0) * radius;
    const s1x = midX + Math.cos(theta1) * radius;
    const s1z = midZ + Math.sin(theta1) * radius;
    const s2x = midX + Math.cos(theta2) * radius;
    const s2z = midZ + Math.sin(theta2) * radius;

    if (
      isWalkableForVillager(
        state,
        Math.floor(s0z / CELL_WORLD_SIZE),
        Math.floor(s0x / CELL_WORLD_SIZE),
      ) &&
      isWalkableForVillager(
        state,
        Math.floor(s1z / CELL_WORLD_SIZE),
        Math.floor(s1x / CELL_WORLD_SIZE),
      ) &&
      isWalkableForVillager(
        state,
        Math.floor(s2z / CELL_WORLD_SIZE),
        Math.floor(s2x / CELL_WORLD_SIZE),
      )
    ) {
      return [
        { x: s0x, z: s0z },
        { x: s1x, z: s1z },
        { x: s2x, z: s2z },
      ];
    }
  }

  return null;
}

/**
 * Checks if an eligible idle STROLL/FIDGET villager is within `2.45u` of an active 2-person
 * `CHAT` (with `chatThirdPartnerId === null` and `behaviorTimer > 3.2s` remaining) and can
 * form a valid walkable equilateral circle. Strongly prioritizes housemates and `SOCIAL`
 * villagers. On success, upgrades the pair into a synced 3-villager chat circle and returns `true`.
 */
export function tryJoinExistingChatCircle(
  state: TownState,
  candidate: SocialAgentView,
  agents: readonly SocialAgentView[],
  effectiveHoverId: string | null,
  tapGreetId: string | null,
): boolean {
  if (
    !candidate.visible ||
    candidate.assignmentKind !== 'IDLE_ROAM' ||
    (candidate.idleBehavior !== 'STROLL' && candidate.idleBehavior !== 'FIDGET') ||
    candidate.chatPartnerId !== null ||
    candidate.chatThirdPartnerId !== null ||
    candidate.walkCompanionId !== null ||
    candidate.chatCooldown > 0 ||
    candidate.reservedBenchKey !== null ||
    candidate.yieldTimer > 0 ||
    candidate.hoverWasEngaged ||
    candidate.id === effectiveHoverId ||
    candidate.id === tapGreetId
  ) {
    return false;
  }

  const byId = new Map<string, SocialAgentView>();
  for (let i = 0; i < agents.length; i += 1) {
    const ag = agents[i]!;
    byId.set(ag.id, ag);
  }

  const candidateIsSocial = candidate.temperament === 'SOCIAL';

  let bestLead: SocialAgentView | null = null;
  let bestPartner: SocialAgentView | null = null;
  let bestSpots: readonly [
    { x: number; z: number },
    { x: number; z: number },
    { x: number; z: number },
  ] | null = null;
  let bestScore = Infinity;

  for (let i = 0; i < agents.length; i += 1) {
    const first = agents[i]!;
    if (
      first.id === candidate.id ||
      !first.visible ||
      first.assignmentKind !== 'IDLE_ROAM' ||
      first.idleBehavior !== 'CHAT' ||
      first.chatPartnerId === null ||
      first.chatThirdPartnerId !== null ||
      first.behaviorTimer <= CIRCLE_JOIN_MIN_REMAINING_SEC ||
      first.hoverWasEngaged ||
      first.id === effectiveHoverId ||
      first.id === tapGreetId
    ) {
      continue;
    }

    const second = byId.get(first.chatPartnerId);
    if (
      !second ||
      second.id === candidate.id ||
      second.id === first.id ||
      !second.visible ||
      second.assignmentKind !== 'IDLE_ROAM' ||
      second.idleBehavior !== 'CHAT' ||
      second.chatPartnerId !== first.id ||
      second.chatThirdPartnerId !== null ||
      second.behaviorTimer <= CIRCLE_JOIN_MIN_REMAINING_SEC ||
      second.hoverWasEngaged ||
      second.id === effectiveHoverId ||
      second.id === tapGreetId
    ) {
      continue;
    }

    // Visit each unordered 2-person chat pair once
    if (first.id > second.id) continue;

    const midX = (first.curX + second.curX) * 0.5;
    const midZ = (first.curZ + second.curZ) * 0.5;
    const dist = Math.hypot(candidate.curX - midX, candidate.curZ - midZ);
    if (dist > CIRCLE_JOIN_MAX_DIST) continue;

    const housemateMatch =
      areHousemates(candidate, first) || areHousemates(candidate, second);
    const socialBonus =
      candidateIsSocial || first.temperament === 'SOCIAL' || second.temperament === 'SOCIAL';

    // Non-social strangers skip immediately rejoining someone they just finished chatting with
    if (
      !housemateMatch &&
      !candidateIsSocial &&
      (candidate.lastChatPartnerId === first.id || candidate.lastChatPartnerId === second.id)
    ) {
      continue;
    }

    const score = dist - (housemateMatch ? 1.15 : 0) - (socialBonus ? 0.35 : 0);
    if (score >= bestScore) continue;

    const pairA = first.chatLead ? first : second;
    const pairB = pairA === first ? second : first;
    const spots = computeEquilateralCircleSpots(
      state,
      pairA.curX,
      pairA.curZ,
      pairB.curX,
      pairB.curZ,
      candidate.curX,
      candidate.curZ,
    );
    if (!spots) continue;

    bestScore = score;
    bestLead = pairA;
    bestPartner = pairB;
    bestSpots = spots;
  }

  if (!bestLead || !bestPartner || !bestSpots) {
    return false;
  }

  const a = bestLead;
  const b = bestPartner;
  const [spotA, spotB, spotC] = bestSpots;

  if (a.chatLead === b.chatLead) {
    a.chatLead = true;
    b.chatLead = false;
  }

  a.chatThirdPartnerId = candidate.id;
  b.chatThirdPartnerId = candidate.id;
  a.chatGroupIndex = a.chatLead ? 0 : 1;
  b.chatGroupIndex = b.chatLead ? 0 : 1;

  candidate.idleBehavior = 'CHAT';
  candidate.chatPartnerId = a.id;
  candidate.chatThirdPartnerId = b.id;
  candidate.chatGroupIndex = 2;
  candidate.chatLead = false;
  candidate.chatStyle = a.chatStyle;
  candidate.chatEncounterId = a.chatEncounterId;
  candidate.chatHopPhase = 0;
  candidate.chatTurnDuration = a.chatTurnDuration;
  candidate.walkCompanionId = null;
  candidate.walkCompanionTimer = 0;

  // Preserve elapsedInChat (`behaviorDuration - behaviorTimer`) seamlessly while adding
  // +1.8s so the 3rd friend gets a full speaking turn in the circle rotation.
  const maxRemaining = Math.max(a.behaviorTimer, b.behaviorTimer);
  const maxDuration = Math.max(a.behaviorDuration, b.behaviorDuration);
  const syncedTimer = maxRemaining + CIRCLE_JOIN_EXTENSION_SEC;
  const syncedDuration = Math.max(maxDuration + CIRCLE_JOIN_EXTENSION_SEC, syncedTimer);

  a.behaviorDuration = syncedDuration;
  a.behaviorTimer = syncedTimer;
  b.behaviorDuration = syncedDuration;
  b.behaviorTimer = syncedTimer;
  candidate.behaviorDuration = syncedDuration;
  candidate.behaviorTimer = syncedTimer;

  a.chatSpotX = spotA.x;
  a.chatSpotZ = spotA.z;
  b.chatSpotX = spotB.x;
  b.chatSpotZ = spotB.z;
  candidate.chatSpotX = spotC.x;
  candidate.chatSpotZ = spotC.z;

  return true;
}

/**
 * Resolves the active speaker and turn timing for either a 2-person chat (`third === null`)
 * or a 3-person chat circle (`third !== null`).
 *
 * - When `third === null`: matches exact legacy 2-person parity `(turnIdx % 2 === 0) === ag.chatLead`.
 * - When `third !== null`: rotates across the 3 members via `turnIdx % 3` matching `chatGroupIndex`
 *   (`0 -> 1 -> 2 -> 0`), returning the exact `activeSpeakerId` so both listeners gaze at the speaker.
 */
export function resolveActiveCircleSpeakerId(
  ag: SocialAgentView,
  partner: SocialAgentView,
  third: SocialAgentView | null,
): {
  readonly activeSpeakerId: string;
  readonly turnIdx: number;
  readonly turnProgress: number;
  readonly isAgSpeaking: boolean;
} {
  const elapsedInChat = Math.max(0, ag.behaviorDuration - ag.behaviorTimer);
  const turnDur = clamp(ag.chatTurnDuration || 3.0, 1.4, 3.6);
  const turnIdx = Math.floor(elapsedInChat / turnDur);
  const turnProgress = clamp((elapsedInChat - turnIdx * turnDur) / turnDur, 0, 1);

  if (third === null) {
    const isAgSpeaking = (turnIdx % 2 === 0) === ag.chatLead;
    const activeSpeakerId = isAgSpeaking ? ag.id : partner.id;
    return { activeSpeakerId, turnIdx, turnProgress, isAgSpeaking };
  }

  const activeSlot = turnIdx % 3;
  let activeSpeakerId: string;
  if (ag.chatGroupIndex === activeSlot) {
    activeSpeakerId = ag.id;
  } else if (partner.chatGroupIndex === activeSlot) {
    activeSpeakerId = partner.id;
  } else if (third.chatGroupIndex === activeSlot) {
    activeSpeakerId = third.id;
  } else {
    activeSpeakerId = activeSlot === 0 ? ag.id : activeSlot === 1 ? partner.id : third.id;
  }

  return {
    activeSpeakerId,
    turnIdx,
    turnProgress,
    isAgSpeaking: activeSpeakerId === ag.id,
  };
}

/**
 * Pairs nearby idle `STROLL` villagers traveling in similar headings into side-by-side
 * walk-and-talk companions with higher affinity for `SOCIAL` temperaments and housemates.
 */
export function tryPairWalkAndTalkCompanions(
  agents: readonly SocialAgentView[],
  effectiveHoverId: string | null,
  tapGreetId: string | null,
  elapsedSec: number,
): void {
  const eligible: SocialAgentView[] = [];
  for (let i = 0; i < agents.length; i += 1) {
    const ag = agents[i]!;
    if (
      !ag.visible ||
      ag.assignmentKind !== 'IDLE_ROAM' ||
      ag.idleBehavior !== 'STROLL' ||
      ag.chatPartnerId !== null ||
      ag.chatThirdPartnerId !== null ||
      ag.walkCompanionId !== null ||
      ag.chatCooldown > 0 ||
      ag.curSpeed <= WALK_COMPANION_MIN_SPEED ||
      ag.reservedBenchKey !== null ||
      ag.yieldTimer > 0 ||
      ag.hoverWasEngaged ||
      ag.id === effectiveHoverId ||
      ag.id === tapGreetId
    ) {
      continue;
    }
    eligible.push(ag);
  }

  if (eligible.length < 2) return;

  const timeSalt = Math.floor(elapsedSec * 7);
  const pairedIds = new Set<string>();

  for (let i = 0; i < eligible.length; i += 1) {
    const a = eligible[i]!;
    if (pairedIds.has(a.id)) continue;

    const dirAX = Math.sin(a.facingY);
    const dirAZ = Math.cos(a.facingY);

    let bestPartner: SocialAgentView | null = null;
    let bestScore = Infinity;

    for (let j = i + 1; j < eligible.length; j += 1) {
      const b = eligible[j]!;
      if (pairedIds.has(b.id)) continue;

      const dist = Math.hypot(a.curX - b.curX, a.curZ - b.curZ);
      if (dist > WALK_COMPANION_MAX_DIST) continue;

      const dirBX = Math.sin(b.facingY);
      const dirBZ = Math.cos(b.facingY);
      const dot = dirAX * dirBX + dirAZ * dirBZ;
      if (dot <= WALK_COMPANION_MIN_DOT) continue;

      const housemateBonus = areHousemates(a, b) ? 0.55 : 0;
      const socialBonus =
        a.temperament === 'SOCIAL' || b.temperament === 'SOCIAL' ? 0.25 : 0;
      const score = dist - housemateBonus - socialBonus - (dot - WALK_COMPANION_MIN_DOT) * 0.25;
      if (score < bestScore) {
        bestScore = score;
        bestPartner = b;
      }
    }

    if (!bestPartner) continue;

    const b = bestPartner;
    const housemates = areHousemates(a, b);
    const socialCount =
      (a.temperament === 'SOCIAL' ? 1 : 0) + (b.temperament === 'SOCIAL' ? 1 : 0);
    const pairProb = Math.min(
      0.94,
      0.38 +
        (housemates ? 0.34 : 0) +
        (socialCount === 2 ? 0.32 : socialCount === 1 ? 0.22 : 0),
    );

    const aFirst = a.id < b.id;
    const seedLo = aFirst ? a.wanderSeed : b.wanderSeed;
    const seedHi = aFirst ? b.wanderSeed : a.wanderSeed;
    const roll = socialDeterministicUnit(seedLo + timeSalt * 19, seedHi + timeSalt * 37, 673);
    if (roll >= pairProb) continue;

    const durRoll = socialDeterministicUnit(seedHi + timeSalt * 13, seedLo + 97, 677);
    const duration = WALK_COMPANION_MIN_DUR_SEC + durRoll * WALK_COMPANION_DUR_SPAN_SEC;

    // Assign opposite lane signs matching their existing side of the shared travel corridor
    const fwdX = dirAX + Math.sin(b.facingY);
    const fwdZ = dirAZ + Math.cos(b.facingY);
    const latX = -fwdZ;
    const latZ = fwdX;
    const relLat = (a.curX - b.curX) * latX + (a.curZ - b.curZ) * latZ;
    let laneSignA: 1 | -1;
    if (relLat > 1e-4) {
      laneSignA = 1;
    } else if (relLat < -1e-4) {
      laneSignA = -1;
    } else {
      laneSignA = ((a.wanderSeed ^ b.wanderSeed) & 1) === 0 ? 1 : -1;
    }

    a.walkCompanionId = b.id;
    b.walkCompanionId = a.id;
    a.walkCompanionTimer = duration;
    b.walkCompanionTimer = duration;
    a.walkCompanionLaneSign = laneSignA;
    b.walkCompanionLaneSign = laneSignA === 1 ? -1 : 1;

    pairedIds.add(a.id);
    pairedIds.add(b.id);
  }
}

/**
 * Finds another visible villager currently seated (`SIT_BENCH` + `SEATED`) sharing the exact
 * same `reservedBenchKey` as `ag`.
 */
export function findSeatedBenchmate(
  ag: SocialAgentView,
  agents: readonly SocialAgentView[],
): SocialAgentView | null {
  if (
    !ag.visible ||
    ag.assignmentKind !== 'IDLE_ROAM' ||
    !ag.reservedBenchKey ||
    ag.idleBehavior !== 'SIT_BENCH' ||
    ag.benchSubPhase !== 'SEATED'
  ) {
    return null;
  }

  for (let i = 0; i < agents.length; i += 1) {
    const other = agents[i]!;
    if (
      other.id !== ag.id &&
      other.visible &&
      other.assignmentKind === 'IDLE_ROAM' &&
      other.idleBehavior === 'SIT_BENCH' &&
      other.benchSubPhase === 'SEATED' &&
      other.reservedBenchKey === ag.reservedBenchKey
    ) {
      return other;
    }
  }

  return null;
}

/**
 * Emits occasional calm alternating `.villager-chat-cue` icons (`dots` / `music` / `heart`)
 * when two villagers sit side-by-side on the same `WOOD_BENCH`.
 */
export function resolveBenchChatCue(
  ag: SocialAgentView,
  benchmate: SocialAgentView,
  elapsedSec: number,
): { readonly kind: SocialChatCueKind; readonly turnKey: string } | null {
  if (
    !ag.visible ||
    !benchmate.visible ||
    ag.id === benchmate.id ||
    !ag.reservedBenchKey ||
    ag.reservedBenchKey !== benchmate.reservedBenchKey ||
    ag.idleBehavior !== 'SIT_BENCH' ||
    ag.benchSubPhase !== 'SEATED' ||
    benchmate.idleBehavior !== 'SIT_BENCH' ||
    benchmate.benchSubPhase !== 'SEATED' ||
    ag.hoverWasEngaged ||
    benchmate.hoverWasEngaged
  ) {
    return null;
  }

  // Quiet down cleanly during the final 0.6s right before either villager stands up
  if (
    (ag.behaviorDuration > 0 && ag.behaviorTimer <= 0.6) ||
    (benchmate.behaviorDuration > 0 && benchmate.behaviorTimer <= 0.6)
  ) {
    return null;
  }

  const agIsFirst = ag.id < benchmate.id;
  const seedLo = agIsFirst ? ag.wanderSeed : benchmate.wanderSeed;
  const seedHi = agIsFirst ? benchmate.wanderSeed : ag.wanderSeed;

  const t = Math.max(0, elapsedSec);
  const slotDur = 3.4 + socialDeterministicUnit(seedLo, seedHi, 733) * 0.6;
  const slotIdx = Math.floor(t / slotDur);
  const slotProgress = (t - slotIdx * slotDur) / slotDur;

  // Gentle breathing pauses between calm bench cues
  if (slotProgress < 0.14 || slotProgress > 0.72) {
    return null;
  }

  // Strictly alternate turns between the two benchmates
  const firstSpeaks = slotIdx % 2 === 0;
  if (agIsFirst !== firstSpeaks) {
    return null;
  }

  const warmAffinity =
    areHousemates(ag, benchmate) ||
    ag.temperament === 'SOCIAL' ||
    benchmate.temperament === 'SOCIAL';

  // Occasional quiet beats where both villagers simply relax and watch the town
  const quietRoll = socialDeterministicUnit(seedLo + slotIdx * 23, seedHi + slotIdx * 41, 739);
  const quietThreshold = warmAffinity ? 0.14 : 0.24;
  if (quietRoll < quietThreshold) {
    return null;
  }

  const kindRoll = socialDeterministicUnit(seedHi + slotIdx * 31, seedLo + slotIdx * 17, 743);
  let kind: SocialChatCueKind;
  if (warmAffinity) {
    kind = kindRoll < 0.45 ? 'dots' : kindRoll < 0.75 ? 'music' : 'heart';
  } else {
    kind = kindRoll < 0.56 ? 'dots' : kindRoll < 0.84 ? 'music' : 'heart';
  }

  return {
    kind,
    turnKey: `bench_${ag.reservedBenchKey}_${slotIdx}_${ag.id}_${kind}`,
  };
}
