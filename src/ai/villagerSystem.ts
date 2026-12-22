import * as THREE from 'three';
import {
  BUILDING_DEFINITIONS,
  CELL_WORLD_SIZE,
  FARMER_WATER_SPEED_EMPTY,
  FARMER_WATER_SPEED_LADEN,
  GROUND_OBSTACLE_SPECS,
  HAULER_ACTION_PAUSE_SECONDS,
  HAULER_SPEED_EMPTY,
  HAULER_SPEED_LADEN,
  ITEM_DEFINITIONS,
  WATER_BARREL_POUR_PAUSE_SECONDS,
  WATER_WELL_FILL_PAUSE_SECONDS,
  buildingFootprintHeight,
  buildingFootprintWidth,
  buildingStoredUnits,
  calculateTotalResidents,
  computeHaulerLegPlan,
  computeMapMicroBounds,
  computeWaterFetchLegPlan,
  depotFamilyForBuildingOutput,
  evaluateWorldClock,
  findAdjacentWalkableCellForObstacle,
  findAdjacentWalkableCellForPond,
  findAdjacentWalkableCellForTree,
  findBuildingPickupCoord,
  findMicroPath,
  findTownWell,
  getBuildingById,
  getResolvedPathAt,
  getTravelingMerchantWorldPos,
  hungerProductionMultiplier,
  isBuildingOperational,
  isBuildingStorageFull,
  isCollectibleBuildingType,
  isLivestockBuildingType,
  isRawProducerType,
  isStorageBuildingType,
  isTownHungry,
  isWalkableForVillager,
  isWorkshopBuildingType,
  merchantRemainingDaylightSeconds,
  pathFootprintHeight,
  pathFootprintWidth,
  pathSpeedMultiplierAt,
  type BuildingType,
  type DayPhase,
  type GridCoord,
  type ItemBag,
  type MicroBounds,
  type PlacedBuilding,
  type StorableItemId,
  type TownState,
  type VillagerRole,
  type WaterFetchTripState,
} from '../core';
import {
  VILLAGER_VARIANT_MODEL_IDS,
  buildingTierForLevel,
  type AssetRegistry,
  type VillagerModelId,
} from '../render/assetRegistry';
import { deterministicUnit, evaluateTerrainElevation } from '../render/islandBuilder';
import {
  DYNAMIC_SHADOW_LAYER,
  SHADOW_CASTER_LAYER,
  type QuackSharedUniforms,
} from '../render/quackShader';
import type { V2InterimVisualKit } from '../render/v2InterimKit';
import {
  effectiveBuildingRotated,
  findNearestConstructionApproachStation,
  getBuildingInteriorStations,
  getBuildingYardStations,
  getConstructionPerimeterStations,
  getDynamicFarmStations,
  getDynamicLivestockStations,
  getFarmWaterBarrelWorldAnchor,
  isWorldPointInsideBuildingPlot,
  type StationWorkAction,
  type WorldWorkStation,
} from './buildingStations';
import {
  applyCursorReactionPose,
  applyTwoHandCarryOverlay,
  captureArticulatedRig,
  computeCameraLookUpPitch,
  computeRelativeLookAngles,
  createPoseBlender,
  rebindPoseBlenderRig,
  resetPoseTarget,
  snapPoseToTarget,
  stepPoseBlender,
  type ArticulatedRig,
  type CarryHoldStyle,
  type CursorReactionHandMode,
  type PoseBlender,
  type PoseChannels,
  type PoseStiffnessProfile,
} from './poseBlender';
import {
  EXTENDED_TOWNSFOLK_MODEL_VARIANTS,
  buildDeterministicResidentRoster,
  createFallbackIdentity,
  resolveAgentModelIds,
  type VillagerChronotype,
  type VillagerIdentity,
  type VillagerTemperament,
} from './villagerIdentity';
import {
  VillagerSpatialGrid,
  type NearbyEventHit,
  type NearbyWildlifeHit,
  type WildlifeSampleKind,
  type WorldEventKind,
} from './villagerSpatialGrid';
import {
  computeSharedBenchSeatGeometry,
  createVillagerMemory,
  findBrowseCartSpot,
  pickUtilityIdleGoal,
  recordVillagerMemory,
  type PendingIdleGoal,
  type VillagerMemory,
} from './villagerBrain';
import {
  applyPersonalityLocomotionNuance,
  pickPersonalityFidget,
  writeActiveStandbyTidyPose,
  writeApplaudCheerPose,
  writeExtendedFidgetPose,
  writeGentleWildlifeAdmirePose,
  writeKneelInspectFloraPose,
  writeStargazePose,
  writeWateringTendPose,
  type ExtendedFidgetKind,
  type ExtendedStrollStyle,
} from './villagerLocomotion';
import {
  areHousemates,
  findSeatedBenchmate,
  resolveActiveCircleSpeakerId,
  resolveBenchChatCue,
  tryJoinExistingChatCircle,
  tryPairWalkAndTalkCompanions,
  type SocialAgentView,
} from './villagerSocial';
import {
  animateAxeChopWork as choreoAnimateAxeChopWork,
  animateBuilderConstructWork as choreoAnimateBuilderConstructWork,
  animateCrouchTransfer as choreoAnimateCrouchTransfer,
  animatePondShovel as choreoAnimatePondShovel,
  animateRockPickaxeWork as choreoAnimateRockPickaxeWork,
  animateStationAction as choreoAnimateStationAction,
  animateWipeBrowPause as choreoAnimateWipeBrowPause,
  type WorkChoreoCallbacks,
} from './villagerWorkChoreography';
import {
  resolvePersonalizedDialogue,
  type VillagerDialogueMood,
} from './villagerDialogue';

export {
  EXTENDED_TOWNSFOLK_MODEL_VARIANTS,
  buildDeterministicResidentRoster,
  type VillagerChronotype,
  type VillagerDialogueMood,
  type VillagerIdentity,
  type VillagerTemperament,
  type WildlifeSampleKind,
  type WorldEventKind,
};

export type VillagerChatArchetype = 'casual' | 'lively' | 'curious' | 'laugh' | 'quick';

export type VillagerChatCueKind = 'dots' | 'question' | 'exclaim' | 'heart' | 'music';

export interface VillagerChatCue {
  readonly villagerId: string;
  readonly partnerId: string;
  readonly kind: VillagerChatCueKind;
  readonly turnKey: string;
  readonly worldX: number;
  readonly worldY: number;
  readonly worldZ: number;
}

export interface VillagerDialogueBubble {
  readonly villagerId: string;
  readonly lineIndex: number;
  readonly speakerTitle: string; // pure role title e.g. 'Farmer', 'Baker', 'Lumberjack', 'Hauler', 'Villager'
  readonly speakerName: string; // deterministic personal name e.g. 'Maren', 'Bram', or Mayor name
  readonly traitLabel: string; // e.g. 'Brisk', 'Nature-Lover', 'Cozy'
  readonly text: string;
  readonly mood: VillagerDialogueMood;
  readonly intentLabel?: string;
  readonly worldX: number;
  readonly worldY: number; // cleanly above villager head (~elev + 1.95u)
  readonly worldZ: number;
}

export type VillagerLiveStatusKind =
  | 'WORKING'
  | 'HAULING'
  | 'BUILDING'
  | 'CLEARING'
  | 'STANDBY'
  | 'OFF_DUTY'
  | 'ROAMING'
  | 'SLEEPING'
  | 'HUNGRY';

export interface VillagerLiveSummary {
  readonly id: string;
  readonly givenName: string;
  readonly roleTitle: string;
  readonly traitLabel: string;
  readonly chronotype: VillagerChronotype;
  readonly homeBuildingId: string | null;
  readonly homeCottageLabel: string | null;
  readonly workBuildingId: string | null;
  readonly workBuildingLabel: string | null;
  readonly statusKind: VillagerLiveStatusKind;
  readonly statusBadge: string;
  readonly intentLabel: string;
  readonly worldX: number;
  readonly worldY: number;
  readonly worldZ: number;
}

export type VillagerWorkVfxKind =
  | 'wood_chips'
  | 'stone_sparks'
  | 'wheat_chaff'
  | 'wool_tufts'
  | 'water_splash';

export interface VillagerSystemCallbacks {
  readonly onClearingWorkerArrived?: (targetId: string) => void;
  readonly onBuilderArrived?: (buildingId: string) => void;
  readonly onBuildingWorkerArrived?: (buildingId: string) => void;
  readonly onWorkImpact?: (
    kind: VillagerWorkVfxKind,
    x: number,
    y: number,
    z: number,
    dirX?: number,
    dirZ?: number,
  ) => void;
  readonly onWorkFoley?: (
    kind: VillagerWorkVfxKind,
    x: number,
    z: number,
  ) => void;
  readonly onAmbientVfx?: (
    kind: 'meadow_water' | 'nature_spot',
    x: number,
    y: number,
    z: number,
    dirX?: number,
    dirZ?: number,
  ) => void;
  readonly onLivestockFenceGreet?: (buildingId: string, x: number, z: number) => void;
  readonly getSheepPositionsForPasture?: (
    buildingId: string,
  ) => readonly { readonly x: number; readonly z: number }[];
  readonly onShepherdTending?: (buildingId: string, x: number, z: number) => void;
  readonly onSleepZzzEmit?: (
    x: number,
    y: number,
    z: number,
    beat: number,
    seed: number,
  ) => void;
  readonly getMerchantWorldAnchor?: () => {
    readonly x: number;
    readonly y: number;
    readonly z: number;
  } | null;
}

export type WorkerSubstate =
  | 'COMMUTING_TO_POST'
  | 'TO_SOURCE'
  | 'GATHER_WORK'
  | 'PICKUP_CROUCH'
  | 'CARRY_TO_PILE'
  | 'STACK_ON_PILE'
  | 'INSPECT_WIPE_BROW'
  | 'STANDBY_PORCH'
  | 'OFF_DUTY_ROAM';

type PassingGreetingKind = 'NONE' | 'WAVE' | 'NOD';

export type SwappableToolId =
  | 'tool_axe'
  | 'tool_pickaxe'
  | 'tool_shovel'
  | 'tool_watering_can'
  | 'tool_water_bucket'
  | 'tool_fishing_rod'
  | 'tool_hammer';

type IdleStrollStyle = ExtendedStrollStyle;

type AssignmentKind =
  | 'IDLE_ROAM'
  | 'WORK_BUILDING'
  | 'HAULER_STORAGE'
  | 'BUILD_CONSTRUCTION'
  | 'CHOP_TREE'
  | 'CLEAR_OBSTACLE'
  | 'FILL_POND';

interface VillagerAssignment {
  readonly kind: AssignmentKind;
  readonly role: VillagerRole;
  readonly buildingId: string | null;
  readonly buildingSlotSig: string | null;
  readonly workerSlotIndex?: number;
  readonly clearingTargetId: string | null;
  readonly clearingToolId: SwappableToolId | null;
  readonly clearingVfxKind: VillagerWorkVfxKind | null;
  readonly targetCoord: GridCoord | null;
  readonly lookAtX: number;
  readonly lookAtZ: number;
}

interface WorldWaypoint {
  readonly x: number;
  readonly z: number;
}

interface CachedHaulerPolyline {
  readonly key: string;
  readonly points: readonly {
    readonly x: number;
    readonly z: number;
    readonly cumDist: number;
    readonly cumTime: number;
  }[];
  readonly totalDist: number;
  readonly totalTime: number;
  readonly startElapsed: number;
  readonly spanSeconds: number;
  readonly destLookX: number;
  readonly destLookZ: number;
}

interface ObservedHaulerTripSnap {
  readonly phase: 'TO_PRODUCER' | 'TO_DROPOFF';
  readonly targetBuildingId: string;
  readonly legElapsedSeconds: number;
}

interface PendingHaulerPickupHold {
  readonly storageId: string;
  readonly targetBuildingId: string;
  readonly targetMicroRow: number;
  readonly targetMicroCol: number;
  readonly resource: StorableItemId;
  readonly amount: number;
  pickupX: number;
  pickupZ: number;
  crouchRemaining: number;
  maxHoldRemaining: number;
  pickedUp: boolean;
  pathPlannedHash: string;
}

export type IdleBehavior =
  | 'STROLL'
  | 'CHAT'
  | 'SIT_BENCH'
  | 'WARM_HANDS'
  | 'WATCH_POND'
  | 'BROWSE_CART'
  | 'WATCH_WORK'
  | 'FIDGET'
  | 'HOME_PORCH'
  | 'SPOT_NATURE_FIND'
  | 'ADMIRE_WILDLIFE'
  | 'TEND_MEADOW'
  | 'STARGAZE'
  | 'REACT_EVENT';

type FidgetSubKind = ExtendedFidgetKind;

type BenchSubPhase = 'STEP_ON' | 'SEATED' | 'STEP_OFF';

interface InitialIdleAnchor {
  readonly x: number;
  readonly z: number;
  readonly facingY: number;
  readonly category: 'COTTAGE' | 'BENCH' | 'PATH' | 'POND' | 'PLAZA' | 'MEADOW';
  readonly benchKey?: string;
  readonly benchApproach?: GridCoord;
  readonly lookAtX?: number;
  readonly lookAtZ?: number;
}

interface LiveVillagerAgent {
  readonly id: string;
  isMayor: boolean;
  identity: VillagerIdentity;
  role: VillagerRole;
  modelId: string;
  preferredModelId: string;
  modelLoaded: boolean;
  rig: ArticulatedRig;
  poseBlender: PoseBlender;
  shadowDisc: THREE.Mesh;
  carryMesh: THREE.Group | null;
  carryResource: StorableItemId | null;
  carryLoaded: boolean;
  equippedToolMesh: THREE.Group | null;
  equippedToolId: SwappableToolId | null;
  equippedToolLoaded: boolean;
  hasBuiltInHammer: boolean;
  hasBuiltInProp: boolean;
  wantsRoleToolsVisible: boolean;
  personalScale: number;
  strideCadenceFactor: number;
  idleStrollStyle: IdleStrollStyle;
  decisionStep: number;
  memory: VillagerMemory;

  assignment: VillagerAssignment;
  curX: number;
  curZ: number;
  facingY: number;
  curSpeed: number;
  smoothedRoadMult: number;
  yawVelocity: number;
  lookAheadYaw: number;
  prevWalkX: number;
  prevWalkZ: number;
  prevGroundY: number;
  smoothedSlopePitch: number;

  path: GridCoord[];
  waypoints: WorldWaypoint[];
  waypointCursor: number;
  arrivedAtJob: boolean;

  // Strict plot-interior work state for WORK_BUILDING & idle HAULER_STORAGE
  insidePlotLocked: boolean;
  lastPlotPoseKey: string;
  workerSubstate: WorkerSubstate;
  subPhaseTimer: number;
  subPhaseDuration: number;
  inspectAtWorkbench: boolean;
  roleToolsVisible: boolean;
  isSleepingSeated: boolean;
  sleepTimer: number;
  sleepZzzTimer: number;
  sleepZzzBeat: number;
  activeStandbyRemainingSec: number;
  standbyInspectTimer: number;
  standbyInspectAtPile: boolean;
  hadActiveWorkSinceSpawn: boolean;
  haulerAckTimer: number;
  haulerAckLookX: number;
  haulerAckLookZ: number;
  haulerAckBodyPauseSec: number;
  haulerAckPartnerId: string | null;
  offDutyRoaming: boolean;
  dawnWakeDelaySec: number;
  pendingDawnWake: boolean;
  workerCheerTimer: number;
  workerCheerLookX: number;
  workerCheerLookZ: number;
  meadowWaterEmitCooldown: number;
  natureSpotGlintCount: number;
  fenceGreetCooldown: number;
  coworkerLookTimer: number;
  coworkerLookAgentId: string | null;
  stationIndex: number;
  stationDwellTimer: number;
  movingToStation: boolean;
  constructionStation: WorldWorkStation | null;
  dynamicTargetX: number | null;
  dynamicTargetZ: number | null;
  dynamicLookX: number;
  dynamicLookZ: number;
  shepherdNotifyCooldown: number;

  // Authoritative 3D Hauler visual interpolation cache
  haulerPolyline: CachedHaulerPolyline | null;
  haulerLegId: string;
  haulerDistAlong: number;
  haulerVisualElapsed: number;
  haulerNeedsInitialSnap: boolean;
  haulerReturningHome: boolean;
  haulerProducerCrouchSec: number;
  readonlyVisitPhase: 'IDLE' | 'TO_PRODUCER' | 'TO_DROPOFF' | 'TO_APRON';
  readonlyVisitTargetId: string | null;
  readonlyVisitTimer: number;

  // Authoritative Farm Plot water-bucket fetching interpolation state
  waterPolyline: CachedHaulerPolyline | null;
  waterVisualElapsed: number;
  waterBucketFilled: boolean;
  waterWellSplashFired: boolean;
  waterBarrelSplashFired: boolean;
  waterLastPhase: 'NONE' | 'TO_WELL' | 'TO_FARM';

  // Locomotion & multi-beat work choreography state
  walkPhase: number;
  workPhaseClock: number;
  lastImpactBeatIndex: number;
  wanderSeed: number;

  // Continuous zero-GC Head/Eye Attention & Curiosity Tracking
  attentionX: number;
  attentionY: number;
  attentionZ: number;
  hasAttentionTarget: boolean;
  attentionScanTimer: number;
  attentionHoldTimer: number;
  attentionCuriosityTilt: number;

  // Passing villager micro-greeting & courteous road yielding state
  greetingKind: PassingGreetingKind;
  greetingTimer: number;
  greetingDuration: number;
  greetingCooldown: number;
  greetingTargetYaw: number;
  greetingPartnerId: string | null;
  yieldTimer: number;
  yieldCooldown: number;
  yieldLookAgentId: string | null;
  yieldTargetX: number;
  yieldTargetZ: number;

  // Rich idle NPC village life FSM (social circles, 2-seat benches, walk-and-talk, wildlife & events)
  idleBehavior: IdleBehavior;
  behaviorTimer: number;
  behaviorDuration: number;
  fidgetKind: FidgetSubKind;
  pendingIdleGoal: PendingIdleGoal | null;
  reservedBenchKey: string | null;
  reservedBenchSlotKey: string | null;
  benchSubPhase: BenchSubPhase;
  chatPartnerId: string | null;
  chatThirdPartnerId: string | null;
  chatGroupIndex: 0 | 1 | 2;
  lastChatPartnerId: string | null;
  chatCooldown: number;
  chatLead: boolean;
  chatStyle: VillagerChatArchetype;
  chatEncounterId: number;
  chatSpotX: number;
  chatSpotZ: number;
  chatHopPhase: number;
  chatTurnDuration: number;
  walkCompanionId: string | null;
  walkCompanionTimer: number;
  walkCompanionLaneSign: 1 | -1;
  lastReactedEventId: number;
  activeEventKind: WorldEventKind | null;
  eventLookX: number;
  eventLookZ: number;
  wildlifeAdmireKind: WildlifeSampleKind | null;
  wildlifeAdmireX: number;
  wildlifeAdmireZ: number;
  wildlifeAdmireCooldown: number;

  // Two-stage dynamic cursor-hover reaction & contextual dialogue state
  hoverDwellSec: number;
  hoverLingerSec: number;
  hoverWasEngaged: boolean;
  dialogueLineIndex: number;
  dialogueCycleSec: number;
  reactionWaveCycles: number;
}

const CONTACT_SHADOW_VERTEX_SHADER = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const CONTACT_SHADOW_FRAGMENT_SHADER = /* glsl */ `
layout(location = 0) out vec4 outColor;
uniform float uDaylight;
varying vec2 vUv;
void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);
  if (r > 1.0) discard;
  float falloff = 1.0 - smoothstep(0.18, 1.0, r);
  float soft = falloff * falloff;
  // Soft cool woodland shadow (never pure #000)
  vec3 col = mix(vec3(0.08, 0.11, 0.14), vec3(0.11, 0.19, 0.15), uDaylight);
  float alpha = soft * mix(0.24, 0.38, uDaylight);
  outColor = vec4(col, alpha);
}
`;

const PERSONAL_SPACE_RADIUS = 0.58;
const CHAT_PAIR_DIST = 2.15;
const CHAT_COMFORT_SPACING = 1.06;
const MAX_CONCURRENT_CHAT_PAIRS = 3;
const MAX_ACTIVE_CHAT_CUES = 2;
const MAX_ACTIVE_MUSIC_CUES = 1;
const CHAT_PAIR_CHECK_INTERVAL_SEC = 0.35;
const CART_DEPARTING_LEAD_SEC = 40;
const INITIAL_IDLE_MIN_SPACING = 2.2;
const PASSING_GREETING_DIST = 1.4;
const PASSING_GREETING_COOLDOWN_SEC = 18.0;
const PASSING_GREETING_DURATION_SEC = 0.95;
const ROAD_YIELD_TRIGGER_DIST = 1.65;
const ATTENTION_SCAN_RADIUS = 5.2;

const CURSOR_CAPSULE_HEIGHT = 1.55;
const CURSOR_CAPSULE_RADIUS = 0.62;
const CURSOR_STAGE2_DWELL_SEC = 0.65;
const CURSOR_MAX_ENGAGE_DWELL_SEC = 6.8;
const CURSOR_HOVER_LINGER_SEC = 1.8;
const CURSOR_HAULER_PAUSE_DWELL_SEC = 0.25;
const CURSOR_SHOULDER_TURN_RAD = (75 * Math.PI) / 180;

export const IDLE_TOWNSFOLK_MODEL_VARIANTS = [
  'villager_idle',
  'villager_townsfolk_b',
  'villager_townsfolk_c',
  'villager_townsfolk_d',
] as const;

export function resolveIdleTownsfolkModelId(
  wanderSeed: number,
): (typeof IDLE_TOWNSFOLK_MODEL_VARIANTS)[number] {
  const variantIdx = Math.abs(Math.floor(wanderSeed * 9973)) % 4;
  return IDLE_TOWNSFOLK_MODEL_VARIANTS[variantIdx]!;
}

/**
 * Canonical 1:1 specialist villager model ID for each functional building type
 * (excluding active scaffold builders -> `villager_builder` and 4-variant roaming/clearing townsfolk).
 */
export function specialistVillagerModelForBuilding(type: BuildingType): VillagerModelId {
  switch (type) {
    case 'TOWN_HALL':
      return 'villager_mayor';
    case 'LOGGING_CAMP':
      return 'villager_lumberjack';
    case 'STONE_QUARRY':
      return 'villager_miner';
    case 'FARM_PLOT':
      return 'villager_farmer';
    case 'WINDMILL':
      return 'villager_miller';
    case 'BAKERY':
      return 'villager_baker';
    case 'SAWMILL':
      return 'villager_sawyer';
    case 'STONEMASON':
      return 'villager_stonemason';
    case 'DAIRY':
      return 'villager_dairyman';
    case 'SMOKEHOUSE':
      return 'villager_cook';
    case 'LOOM':
      return 'villager_weaver';
    case 'CHICKEN_COOP':
    case 'SHEEP_PASTURE':
      return 'villager_shepherd';
    case 'COW_PASTURE':
    case 'PIG_PEN':
      return 'villager_rancher';
    case 'WOOD_STORAGE':
    case 'STONE_STORAGE':
    case 'GRANARY_BARN':
      return 'villager_hauler';
    case 'COTTAGE':
    default:
      return 'villager_idle';
  }
}

export function classifyCarryHoldStyle(item: StorableItemId): CarryHoldStyle {
  switch (item) {
    case 'WOOD':
    case 'STONE':
      return 'log_shoulder';
    case 'FLOUR':
    case 'ANIMAL_FEED':
    case 'WOOL':
    case 'WHEAT':
      return 'sack';
    case 'EGG':
    case 'FISH':
    case 'CARROT':
    case 'CORN':
    case 'POTATO':
    case 'CABBAGE':
    case 'BREAD':
    case 'CORNBREAD':
    case 'CARROT_CAKE':
    case 'PUMPKIN_PIE':
    case 'SMOKED_FISH':
    case 'ROAST_CHICKEN':
      return 'basket';
    default:
      return 'crate';
  }
}

function rigHasNamedProp(root: THREE.Object3D, propName: string): boolean {
  let found = false;
  root.traverse((obj) => {
    if (!found && obj.name === propName) {
      found = true;
    }
  });
  return found;
}

function rigHasAnyBuiltInProp(root: THREE.Object3D): boolean {
  let found = false;
  root.traverse((obj) => {
    if (!found && obj.name.startsWith('Prop_')) {
      found = true;
    }
  });
  return found;
}

function getActiveBuildingSources(b: PlacedBuilding): readonly WorldWorkStation[] {
  if (b.type === 'FARM_PLOT') {
    return getDynamicFarmStations(b);
  }
  if (isLivestockBuildingType(b.type)) {
    return getDynamicLivestockStations(b);
  }
  return getBuildingYardStations(b).sources;
}

/**
 * Toggles visibility of all built-in role hand props (`Prop_FellingAxe`, `Prop_Pitchfork`,
 * `Prop_BakerPeel`, `Prop_Chisel`, etc.) attached to `rig` while leaving swappable clearing
 * tools (`Tool_Axe`/`Tool_Pickaxe`/`Tool_Shovel`) untouched.
 */
export function setBuiltInRoleToolsVisible(rig: ArticulatedRig, visible: boolean): void {
  rig.root.traverse((obj) => {
    if (obj.name.startsWith('Prop_')) {
      obj.visible = visible;
    }
  });
}

function primaryItemInBag(bag: ItemBag): StorableItemId | null {
  let bestId: StorableItemId | null = null;
  let bestQty = -1;
  for (const [key, qty] of Object.entries(bag)) {
    if (!qty || qty <= 0) continue;
    const id = key as StorableItemId;
    if (qty > bestQty) {
      bestQty = qty;
      bestId = id;
    }
  }
  return bestId;
}

function primaryOutputItemForBuilding(b: PlacedBuilding): StorableItemId | null {
  const fromStored = primaryItemInBag(b.storedItems);
  if (fromStored) return fromStored;
  const blueprintItem = BUILDING_DEFINITIONS[b.type].blueprint.producesItem;
  if (blueprintItem) return blueprintItem;
  const head = b.craftQueue?.[0];
  if (head) return head.outputItem;
  if (b.type === 'FARM_PLOT') {
    return 'WHEAT';
  }
  if (b.type === 'CHICKEN_COOP') return 'EGG';
  if (b.type === 'SHEEP_PASTURE') return 'WOOL';
  if (b.type === 'COW_PASTURE') return 'MILK';
  if (b.type === 'PIG_PEN') return 'PORK';
  if (b.type === 'BAKERY') return 'BREAD';
  if (b.type === 'WINDMILL') return 'FLOUR';
  if (b.type === 'SMOKEHOUSE') return 'SMOKED_FISH';
  if (b.type === 'DAIRY') return 'CHEESE';
  if (b.type === 'LOOM') return 'WOVEN_CLOTH';
  return null;
}

function fallbackCarryModelIdForItem(item: StorableItemId): string {
  const def = ITEM_DEFINITIONS[item];
  if (def.depot === 'WOOD') {
    return item === 'WOOD' ? 'carry_wood' : 'carry_milled_lumber';
  }
  if (def.depot === 'STONE') {
    return item === 'STONE' ? 'carry_stone' : 'carry_cut_stone';
  }
  if (def.category === 'TEXTILE_GOOD' || item === 'WOOL') return 'carry_wool';
  if (def.category === 'BAKERY_GOOD' || def.category === 'SMOKEHOUSE_GOOD' || def.category === 'DAIRY_GOOD') {
    return 'carry_food';
  }
  return 'carry_wheat';
}

function carryModelIdForItem(item: StorableItemId, assets: AssetRegistry): string {
  const preferred = ITEM_DEFINITIONS[item].carryModelId;
  if (assets.hasTemplate(preferred)) return preferred;
  return fallbackCarryModelIdForItem(item);
}

function isWorkerSlotFetchingWater(
  b: PlacedBuilding,
  workerSlotIndex?: number,
): boolean {
  if (b.type !== 'FARM_PLOT' || !isBuildingOperational(b) || !b.waterTrip) {
    return false;
  }
  if (workerSlotIndex === undefined) {
    return true;
  }
  const activeWaterSlot = Math.min(
    Math.max(0, b.assignedWorkers - 1),
    b.waterTrip.workerSlotIndex,
  );
  return workerSlotIndex === activeWaterSlot;
}

function isBuildingWorkerPaused(
  _state: TownState,
  b: PlacedBuilding,
  workerSlotIndex?: number,
): { readonly paused: boolean; readonly pausedByHunger: boolean } {
  if (isWorkerSlotFetchingWater(b, workerSlotIndex)) {
    return { paused: false, pausedByHunger: false };
  }
  const hasPlantedBeds =
    b.type === 'FARM_PLOT' && Boolean(b.cropBeds?.some((bed) => bed.seedId !== null));
  const pausedByHunger = false;
  const livestockIdle =
    isLivestockBuildingType(b.type) &&
    ((b.livestock?.animals.length ?? 0) === 0 || (b.livestock?.troughFeed ?? 0) <= 0);
  const paused =
    !isBuildingOperational(b) ||
    (b.type === 'FARM_PLOT' && !hasPlantedBeds) ||
    (isRawProducerType(b.type) && isBuildingStorageFull(b)) ||
    (isLivestockBuildingType(b.type) && (livestockIdle || isBuildingStorageFull(b))) ||
    (isWorkshopBuildingType(b.type) &&
      ((b.craftQueue?.length ?? 0) === 0 || isBuildingStorageFull(b)));
  return { paused, pausedByHunger };
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function normalizeAngleDiff(diff: number): number {
  let d = ((diff + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

function lerpAngle(a: number, b: number, t: number): number {
  return a + normalizeAngleDiff(b - a) * t;
}

function smoothstep01(t: number): number {
  const u = clamp(t, 0, 1);
  return u * u * (3 - 2 * u);
}

function buildingWorkerRole(type: PlacedBuilding['type']): VillagerRole {
  switch (type) {
    case 'FARM_PLOT':
      return 'FARMER';
    case 'LOGGING_CAMP':
      return 'LUMBERJACK';
    case 'STONE_QUARRY':
      return 'MINER';
    case 'CHICKEN_COOP':
    case 'SHEEP_PASTURE':
      return 'SHEPHERD';
    case 'COW_PASTURE':
    case 'PIG_PEN':
      return 'RANCHER';
    case 'WOOD_STORAGE':
      return 'WOOD_HAULER';
    case 'STONE_STORAGE':
      return 'STONE_HAULER';
    case 'GRANARY_BARN':
      return 'BARN_HAULER';
    case 'WINDMILL':
      return 'MILLER';
    case 'BAKERY':
      return 'BAKER';
    case 'SMOKEHOUSE':
      return 'COOK';
    case 'DAIRY':
      return 'DAIRYMAN';
    case 'LOOM':
      return 'WEAVER';
    case 'SAWMILL':
      return 'SAWYER';
    case 'STONEMASON':
      return 'STONEMASON';
    default:
      return 'IDLE';
  }
}

function plotPoseKeyFor(b: PlacedBuilding): string {
  const tier = buildingTierForLevel(b.level);
  return `${b.id}:${b.microRow}:${b.microCol}:${effectiveBuildingRotated(b) ? 1 : 0}:${tier}`;
}

function parsePathKey(key: string): GridCoord | null {
  const sep = key.indexOf('_');
  if (sep <= 0) return null;
  const row = Number(key.slice(0, sep));
  const col = Number(key.slice(sep + 1));
  if (!Number.isFinite(row) || !Number.isFinite(col)) return null;
  return { row, col };
}

/**
 * Computes bench orientation matching `V2InterimVisualKit.buildPathOrDecor` (`WOOD_BENCH`, `2×1` = `1.0u × 0.5u`),
 * plus a walkable approach cell in front of (or adjacent to) the bench.
 */
function computeBenchGeometry(
  state: TownState,
  mr: number,
  mc: number,
  rotated = false,
): {
  readonly seatX: number;
  readonly seatZ: number;
  readonly seatFacingY: number;
  readonly approachCoord: GridCoord | null;
} {
  const bw = pathFootprintWidth('WOOD_BENCH', rotated);
  const bh = pathFootprintHeight('WOOD_BENCH', rotated);
  const seatFacingY = rotated ? Math.PI * 0.5 : 0;

  let approachCoord: GridCoord | null = null;
  const candidates: readonly [number, number][] = rotated
    ? [
        [0, 1],
        [1, 1],
        [-1, 0],
        [2, 0],
        [0, -1],
        [1, -1],
      ]
    : [
        [1, 0],
        [1, 1],
        [0, -1],
        [0, 2],
        [-1, 0],
        [-1, 1],
      ];
  for (const [dr, dc] of candidates) {
    const r = mr + dr;
    const c = mc + dc;
    if (isWalkableForVillager(state, r, c)) {
      approachCoord = { row: r, col: c };
      break;
    }
  }

  // Sit slightly forward of backrest slats matching bench mesh geometry
  const seatX = (mc + bw * 0.5) * CELL_WORLD_SIZE + Math.sin(seatFacingY) * 0.04;
  const seatZ = (mr + bh * 0.5) * CELL_WORLD_SIZE + Math.cos(seatFacingY) * 0.04;
  return { seatX, seatZ, seatFacingY, approachCoord };
}

/**
 * Converts a micro-grid A* path into corner-rounded world waypoints.
 * Only fillets a corner when the adjacent orthogonal & inner quadrant cells are
 * walkable so villagers NEVER clip fences, walls, ponds, or building corners.
 */
function buildSmoothedWaypoints(
  state: TownState,
  startX: number,
  startZ: number,
  path: readonly GridCoord[],
): WorldWaypoint[] {
  if (path.length === 0) return [];
  const raw: WorldWaypoint[] = [];
  const filletR = 0.3 * CELL_WORLD_SIZE;

  for (let i = 0; i < path.length; i += 1) {
    const B = path[i]!;
    const bx = (B.col + 0.5) * CELL_WORLD_SIZE;
    const bz = (B.row + 0.5) * CELL_WORLD_SIZE;

    if (i > 0 && i < path.length - 1) {
      const A = path[i - 1]!;
      const C = path[i + 1]!;
      const d1c = B.col - A.col;
      const d1r = B.row - A.row;
      const d2c = C.col - B.col;
      const d2r = C.row - B.row;

      if (d1c !== d2c || d1r !== d2r) {
        const innerR = A.row + C.row - B.row;
        const innerC = A.col + C.col - B.col;
        const canFillet =
          isWalkableForVillager(state, innerR, innerC) &&
          isWalkableForVillager(state, B.row, A.col) &&
          isWalkableForVillager(state, A.row, B.col) &&
          isWalkableForVillager(state, B.row, C.col) &&
          isWalkableForVillager(state, C.row, B.col);

        if (canFillet) {
          const len1 = Math.hypot(A.col - B.col, A.row - B.row);
          const len2 = Math.hypot(C.col - B.col, C.row - B.row);
          if (len1 > 1e-4 && len2 > 1e-4) {
            const p0x = bx + ((A.col - B.col) / len1) * filletR;
            const p0z = bz + ((A.row - B.row) / len1) * filletR;
            const p2x = bx + ((C.col - B.col) / len2) * filletR;
            const p2z = bz + ((C.row - B.row) / len2) * filletR;
            const midX = 0.25 * p0x + 0.5 * bx + 0.25 * p2x;
            const midZ = 0.25 * p0z + 0.5 * bz + 0.25 * p2z;
            raw.push({ x: p0x, z: p0z }, { x: midX, z: midZ }, { x: p2x, z: p2z });
            continue;
          }
        }
      }
    }

    raw.push({ x: bx, z: bz });
  }

  // Deduplicate near-coincident points
  const out: WorldWaypoint[] = [];
  for (const pt of raw) {
    const prev = out[out.length - 1];
    if (!prev || Math.hypot(pt.x - prev.x, pt.z - prev.z) > 0.06 * CELL_WORLD_SIZE) {
      out.push(pt);
    }
  }

  // Avoid backtracking onto starting cell center when already near it
  while (
    out.length > 1 &&
    Math.hypot(out[0]!.x - startX, out[0]!.z - startZ) < 0.24 * CELL_WORLD_SIZE
  ) {
    out.shift();
  }
  return out;
}

function buildPolylinePoints(
  state: TownState,
  startX: number,
  startZ: number,
  path: readonly GridCoord[],
  endX: number,
  endZ: number,
  nominalBaseSpeed = HAULER_SPEED_EMPTY,
): {
  readonly points: readonly {
    readonly x: number;
    readonly z: number;
    readonly cumDist: number;
    readonly cumTime: number;
  }[];
  readonly totalDist: number;
  readonly totalTime: number;
} {
  const smoothed = buildSmoothedWaypoints(state, startX, startZ, path);
  const raw: { x: number; z: number }[] = [{ x: startX, z: startZ }];
  for (const pt of smoothed) {
    const prev = raw[raw.length - 1]!;
    if (Math.hypot(pt.x - prev.x, pt.z - prev.z) > 0.08) {
      raw.push({ x: pt.x, z: pt.z });
    }
  }
  const last = raw[raw.length - 1]!;
  if (Math.hypot(endX - last.x, endZ - last.z) > 0.08) {
    raw.push({ x: endX, z: endZ });
  }

  let totalDist = 0;
  let totalTime = 0;
  const points: { x: number; z: number; cumDist: number; cumTime: number }[] = [
    { x: raw[0]!.x, z: raw[0]!.z, cumDist: 0, cumTime: 0 },
  ];
  for (let i = 1; i < raw.length; i += 1) {
    const prev = raw[i - 1]!;
    const curr = raw[i]!;
    const segLen = Math.hypot(curr.x - prev.x, curr.z - prev.z);
    const midX = (prev.x + curr.x) * 0.5;
    const midZ = (prev.z + curr.z) * 0.5;
    const segMult = pathSpeedMultiplierAt(
      state,
      Math.floor(midZ / CELL_WORLD_SIZE),
      Math.floor(midX / CELL_WORLD_SIZE),
    );
    totalDist += segLen;
    totalTime += segLen / Math.max(0.25, nominalBaseSpeed * segMult);
    points.push({ x: curr.x, z: curr.z, cumDist: totalDist, cumTime: totalTime });
  }
  return { points, totalDist, totalTime };
}

function samplePolyline(
  poly: CachedHaulerPolyline,
  timeFraction: number,
): {
  readonly x: number;
  readonly z: number;
  readonly dirX: number;
  readonly dirZ: number;
  readonly distAlong: number;
} {
  const pts = poly.points;
  if (pts.length === 0) return { x: 0, z: 0, dirX: 0, dirZ: 1, distAlong: 0 };
  if (pts.length === 1 || poly.totalDist <= 1e-4 || poly.totalTime <= 1e-4) {
    const p = pts[0]!;
    return {
      x: p.x,
      z: p.z,
      dirX: poly.destLookX - p.x,
      dirZ: poly.destLookZ - p.z,
      distAlong: poly.totalDist,
    };
  }
  const targetTime = clamp(timeFraction, 0, 1) * poly.totalTime;
  for (let i = 1; i < pts.length; i += 1) {
    const a = pts[i - 1]!;
    const b = pts[i]!;
    if (targetTime <= b.cumTime || i === pts.length - 1) {
      const segTime = Math.max(1e-5, b.cumTime - a.cumTime);
      const t = clamp((targetTime - a.cumTime) / segTime, 0, 1);
      return {
        x: a.x + (b.x - a.x) * t,
        z: a.z + (b.z - a.z) * t,
        dirX: b.x - a.x,
        dirZ: b.z - a.z,
        distAlong: a.cumDist + (b.cumDist - a.cumDist) * t,
      };
    }
  }
  const last = pts[pts.length - 1]!;
  return {
    x: last.x,
    z: last.z,
    dirX: poly.destLookX - last.x,
    dirZ: poly.destLookZ - last.z,
    distAlong: poly.totalDist,
  };
}

function computeInitialWaterTripWorldSample(
  state: TownState,
  farm: PlacedBuilding,
  trip: WaterFetchTripState,
): {
  readonly x: number;
  readonly z: number;
  readonly facingY: number;
  readonly bucketFilled: boolean;
} | null {
  const well = getBuildingById(state, trip.wellBuildingId) ?? findTownWell(state);
  if (!well) return null;
  const laden = trip.phase === 'TO_FARM';
  const plan = computeWaterFetchLegPlan(state, farm, well, laden);
  const barrelAnchor = getFarmWaterBarrelWorldAnchor(farm);
  const wellCx = (well.microCol + buildingFootprintWidth(well) * 0.5) * CELL_WORLD_SIZE;
  const wellCz = (well.microRow + buildingFootprintHeight(well) * 0.5) * CELL_WORLD_SIZE;
  const firstWp = plan.waypoints[0];
  const lastWp = plan.waypoints[plan.waypoints.length - 1];
  const startX = laden
    ? firstWp
      ? (firstWp.col + 0.5) * CELL_WORLD_SIZE
      : wellCx
    : barrelAnchor.standX;
  const startZ = laden
    ? firstWp
      ? (firstWp.row + 0.5) * CELL_WORLD_SIZE
      : wellCz
    : barrelAnchor.standZ;
  const endX = laden
    ? barrelAnchor.standX
    : lastWp
      ? (lastWp.col + 0.5) * CELL_WORLD_SIZE
      : wellCx;
  const endZ = laden
    ? barrelAnchor.standZ
    : lastWp
      ? (lastWp.row + 0.5) * CELL_WORLD_SIZE
      : wellCz;
  const nominalSpeed = laden ? FARMER_WATER_SPEED_LADEN : FARMER_WATER_SPEED_EMPTY;
  const built = buildPolylinePoints(
    state,
    startX,
    startZ,
    plan.waypoints,
    endX,
    endZ,
    nominalSpeed,
  );
  const pauseSec = laden ? WATER_BARREL_POUR_PAUSE_SECONDS : WATER_WELL_FILL_PAUSE_SECONDS;
  const walkDur = Math.max(0.25, trip.legTotalSeconds - pauseSec);
  const frac = clamp(trip.legElapsedSeconds / walkDur, 0, 1);
  const destLookX = laden ? barrelAnchor.barrelX : wellCx;
  const destLookZ = laden ? barrelAnchor.barrelZ : wellCz;
  const sample = samplePolyline(
    {
      key: 'init',
      points: built.points,
      totalDist: built.totalDist,
      totalTime: built.totalTime,
      startElapsed: 0,
      spanSeconds: walkDur,
      destLookX,
      destLookZ,
    },
    frac,
  );
  const remSec = Math.max(0, trip.legTotalSeconds - trip.legElapsedSeconds);
  const bucketFilled =
    laden || remSec <= WATER_WELL_FILL_PAUSE_SECONDS * 0.5;
  const facingY =
    Math.hypot(sample.dirX, sample.dirZ) > 1e-4
      ? Math.atan2(sample.dirX, sample.dirZ)
      : Math.atan2(destLookX - sample.x, destLookZ - sample.z);
  return {
    x: sample.x,
    z: sample.z,
    facingY,
    bucketFilled,
  };
}

function routeVillagerMeshToDynamicShadow(root: THREE.Object3D): void {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    if (mesh.layers.isEnabled(SHADOW_CASTER_LAYER)) {
      mesh.layers.disable(SHADOW_CASTER_LAYER);
      mesh.layers.enable(DYNAMIC_SHADOW_LAYER);
    }
  });
}

const DEFERRED_VARIANT_MODEL_SET: ReadonlySet<string> = new Set<string>(VILLAGER_VARIANT_MODEL_IDS);

export class LiveVillagerSystem {
  public readonly group = new THREE.Group();

  private readonly assets: AssetRegistry;
  private readonly sharedUniforms: QuackSharedUniforms;
  private callbacks: VillagerSystemCallbacks = {};
  private readOnly = false;
  private agents: LiveVillagerAgent[] = [];
  private lanternPoints: readonly { readonly x: number; readonly z: number }[] = [];
  private currentBounds: MicroBounds | null = null;
  private nextAgentSerial = 1;
  private hasSyncedOnce = false;
  private hasUpdatedOnce = false;
  private lastSyncedTimestampMs = 0;
  private simSubTickSec = 0;
  private lastPathLayoutHash = '';
  private lastPathsRef: TownState['paths'] | null = null;
  private lastPathRotationsRef: TownState['pathRotations'] | null = null;
  private cachedPathKeyHash = 0;
  private cachedPathKeyCount = 0;
  private lastVillagerSyncSig = '';
  private readonly agentPosBuffer: { x: number; z: number }[] = [];
  private readonly merchantAnchorScratch = { x: 0, y: 0, z: 0 };
  private readonly scratchNeighborIndices: number[] = [];
  private readonly scratchWalkerIndices: number[] = [];
  private readonly scratchGreetedIds = new Set<string>();
  private readonly scratchChatEligibleIndices: number[] = [];
  private readonly scratchChatEligibleSet = new Set<string>();
  private readonly scratchPairedIds = new Set<string>();
  private readonly scratchChatCues: VillagerChatCue[] = [];
  private readonly scratchChatCueCandidates: {
    cue: VillagerChatCue;
    priority: number;
    order: number;
  }[] = [];
  private readonly scratchSocialViews: SocialAgentView[] = [];
  private readonly scratchWatchedBldgs = new Set<string>();
  private readonly scratchSpottedFinds = new Set<string>();
  private readonly scratchOccupiedHearthCells = new Set<string>();
  private readonly scratchClaimedCartCells = new Set<string>();
  private readonly lastCarrierSlotByBuilding = new Map<string, number>();
  private readonly followPosScratch = { x: 0, y: 0, z: 0 };
  private lastObservedDayPhase: DayPhase | null = null;
  private readonly scratchWildlifeHit: NearbyWildlifeHit = {
    found: false,
    x: 0,
    y: 0,
    z: 0,
    dist: 0,
    kind: 'deer',
    calm: true,
  };
  private readonly scratchEventHit: NearbyEventHit = {
    found: false,
    kind: 'CONSTRUCTION_COMPLETE',
    x: 0,
    z: 0,
    dist: 0,
    buildingId: null,
    id: 0,
  };
  private readonly spatialGrid = new VillagerSpatialGrid(2.5);
  private mayorDisplayName = '';
  private prevPantryRations: number | null = null;
  private lastMerchantVisitDaySeen: number | null = null;
  private lastMerchantDepartingDaySeen: number | null = null;
  private chatEncounterCounter = 1;
  private chatPairCheckAccum = 0;

  // Shared grounded contact shadow resources (disposed only in dispose())
  private contactShadowGeo: THREE.PlaneGeometry | null = null;
  private contactShadowMat: THREE.ShaderMaterial | null = null;

  // Live 2-seat bench reservations (`benchSlotKey ("row_col#0" | "row_col#1") -> agentId`)
  private readonly occupiedBenches = new Map<string, string>();
  private readonly occupiedBenchSlotSet = new Set<string>();

  // Physical producer delivery & hauler pickup stockpile synchronization
  private readonly lastObservedStoredByBuilding = new Map<string, number>();
  private readonly pendingWorkerDeliveryByBuilding = new Map<string, number>();
  private readonly lastObservedBakeryQueueLenByBuilding = new Map<string, number>();
  private readonly pendingBakeryCarryByBuilding = new Set<string>();
  private readonly lastObservedHaulerTripByStorage = new Map<
    string,
    ObservedHaulerTripSnap | null
  >();
  private readonly pendingHaulerPickupByStorage = new Map<string, PendingHaulerPickupHold>();
  private lastObservedWorldSeed: number | null = null;
  private visualPileDirty = false;

  // Dynamic cursor-hover & mobile tap-to-greet reaction + contextual dialogue state
  private hoveredVillagerId: string | null = null;
  private exhaustedHoverVillagerId: string | null = null;
  private hoverTimedOutRequireCursorMove = false;
  private tapGreetVillagerId: string | null = null;
  private tapGreetHoldSec = 0;
  private pendingGreetAudioPos: {
    readonly worldX: number;
    readonly worldZ: number;
    readonly pitchMultiplier: number;
  } | null = null;
  private readonly cursorCameraPos = new THREE.Vector3(24, 44, 24);
  private weatherRaining = false;
  private lastUpdatedState: TownState | null = null;
  private lastIsNightOrDusk = false;
  private lastIsRaining = false;
  private latestElapsedSec = 0;

  constructor(
    assets: AssetRegistry,
    sharedUniforms: QuackSharedUniforms,
    _v2Kit: V2InterimVisualKit | null = null,
  ) {
    this.assets = assets;
    this.sharedUniforms = sharedUniforms;
    this.group.name = 'LiveTownVillagers';
  }

  public setCallbacks(callbacks: VillagerSystemCallbacks): void {
    this.callbacks = callbacks;
  }

  public setMayorDisplayName(name: string | null | undefined): void {
    const clean = (name ?? '').trim();
    if (clean === this.mayorDisplayName) return;
    this.mayorDisplayName = clean;
    for (let i = 0; i < this.agents.length; i += 1) {
      const ag = this.agents[i]!;
      if (ag.isMayor) {
        ag.identity = {
          ...ag.identity,
          givenName: clean || 'Mayor',
        };
      }
    }
  }

  /**
   * Feeds live ambient wildlife positions (ducks, deer, rabbits, songbirds) into the zero-GC
   * perception grid so villagers can glance at passing fauna and calmly admire wildlife.
   */
  public setWildlifeSnapshot(
    ducks: readonly { readonly x: number; readonly z: number; readonly state?: string }[],
    deer: readonly { readonly x: number; readonly z: number; readonly state?: string }[],
    rabbits: readonly { readonly x: number; readonly z: number; readonly state?: string }[],
    birds: readonly { readonly x: number; readonly y: number; readonly z: number; readonly state?: string }[],
  ): void {
    this.spatialGrid.clearWildlife();
    for (let i = 0; i < ducks.length; i += 1) {
      const d = ducks[i]!;
      this.spatialGrid.pushWildlife('duck', d.x, 0.2, d.z, true);
    }
    for (let i = 0; i < deer.length; i += 1) {
      const dr = deer[i]!;
      this.spatialGrid.pushWildlife('deer', dr.x, 0.72, dr.z, dr.state !== 'STARTLE_TROT');
    }
    for (let i = 0; i < rabbits.length; i += 1) {
      const rb = rabbits[i]!;
      this.spatialGrid.pushWildlife('rabbit', rb.x, 0.28, rb.z, rb.state !== 'BUSH_BOLT');
    }
    for (let i = 0; i < birds.length; i += 1) {
      const bd = birds[i]!;
      this.spatialGrid.pushWildlife('bird', bd.x, bd.y, bd.z, bd.state === 'GROUND_FORAGE');
    }
  }

  /**
   * Emits a transient world-event pulse (e.g. construction completion, fish catch, pantry restock)
   * so nearby villagers react with applause, cheers, or waves.
   */
  public notifyWorldEvent(
    kind: WorldEventKind,
    x: number,
    z: number,
    buildingId: string | null = null,
    ttlSec = 6.2,
  ): void {
    this.spatialGrid.emitWorldEvent(kind, x, z, buildingId, ttlSec);
    if (kind === 'CART_ARRIVED' && this.lastUpdatedState && this.currentBounds) {
      this.dispatchCartArrivalCrowd(this.lastUpdatedState, this.currentBounds, {
        x,
        y: 0.95,
        z,
      });
    }
  }

  private dispatchCartArrivalCrowd(
    state: TownState,
    bounds: MicroBounds,
    cartAnchor: { readonly x: number; readonly y: number; readonly z: number },
  ): void {
    if (this.lastIsNightOrDusk || !state.travelingMerchant) return;
    const effectiveHoverId = this.getEffectiveHoveredId();
    this.scratchClaimedCartCells.clear();

    let existingBrowsers = 0;
    const candidates: { ag: LiveVillagerAgent; dist: number }[] = [];
    for (let i = 0; i < this.agents.length; i += 1) {
      const ag = this.agents[i]!;
      if (!this.isRoamEligible(ag) || ag.isSleepingSeated || !ag.rig.root.visible) continue;
      if (ag.idleBehavior === 'BROWSE_CART' || ag.pendingIdleGoal?.kind === 'BROWSE_CART') {
        existingBrowsers += 1;
        const tail = ag.path.length > 0 ? ag.path[ag.path.length - 1]! : null;
        const r = tail ? tail.row : Math.floor(ag.curZ / CELL_WORLD_SIZE);
        const c = tail ? tail.col : Math.floor(ag.curX / CELL_WORLD_SIZE);
        this.scratchClaimedCartCells.add(`${r}_${c}`);
        continue;
      }
      if (
        ag.idleBehavior === 'CHAT' ||
        ag.idleBehavior === 'SIT_BENCH' ||
        ag.hoverWasEngaged ||
        ag.id === effectiveHoverId ||
        ag.id === this.tapGreetVillagerId
      ) {
        continue;
      }
      const d = Math.hypot(ag.curX - cartAnchor.x, ag.curZ - cartAnchor.z);
      if (d <= 18.0) {
        candidates.push({ ag, dist: d });
      }
    }

    if (candidates.length === 0 || existingBrowsers >= 4) return;
    candidates.sort((a, b) => a.dist - b.dist || (a.ag.id < b.ag.id ? -1 : 1));
    const maxDispatch = Math.min(3, 4 - existingBrowsers, candidates.length);
    for (let i = 0; i < maxDispatch; i += 1) {
      const ag = candidates[i]!.ag;
      const spot = findBrowseCartSpot(
        state,
        bounds,
        cartAnchor.x,
        cartAnchor.z,
        ag.wanderSeed + (++ag.decisionStep) * 17,
        this.scratchClaimedCartCells,
      );
      if (!spot) continue;
      this.scratchClaimedCartCells.add(`${spot.row}_${spot.col}`);
      this.breakWalkCompanion(ag);
      if (ag.equippedToolId === 'tool_watering_can') {
        this.syncEquippedTool(ag, null);
      }
      ag.idleBehavior = 'STROLL';
      ag.behaviorTimer = 0;
      ag.behaviorDuration = 0;
      ag.chatCooldown = Math.max(ag.chatCooldown, 5.0);
      ag.pendingIdleGoal = {
        kind: 'BROWSE_CART',
        lookAtX: cartAnchor.x,
        lookAtZ: cartAnchor.z,
        poiMemoryKey: 'CART:merchant',
      };
      ag.memory.currentIntentLabel = 'Heading to the traveling cart';
      this.planCommutePath(state, ag, spot);
    }
  }

  public getResidentRosterDebugInfo(): readonly {
    readonly id: string;
    readonly name: string;
    readonly slotKey: string;
    readonly homeBuildingId: string | null;
    readonly temperament: VillagerTemperament;
    readonly traitLabel: string;
    readonly modelId: string;
    readonly preferredModelId: string;
    readonly role: VillagerRole;
    readonly idleBehavior: IdleBehavior;
    readonly isSleepingSeated: boolean;
  }[] {
    return this.agents.map((ag) => ({
      id: ag.id,
      name: ag.identity.givenName,
      slotKey: ag.identity.slotKey,
      homeBuildingId: ag.identity.homeBuildingId,
      temperament: ag.identity.temperament,
      traitLabel: ag.identity.traitDisplayLabel,
      modelId: ag.modelId,
      preferredModelId: ag.preferredModelId,
      role: ag.role,
      idleBehavior: ag.idleBehavior,
      isSleepingSeated: ag.isSleepingSeated,
    }));
  }

  public setReadOnly(readOnly: boolean): void {
    if (this.readOnly === readOnly) return;
    this.readOnly = readOnly;
    const hadAdjustments =
      this.pendingWorkerDeliveryByBuilding.size > 0 ||
      this.pendingHaulerPickupByStorage.size > 0;
    this.clearVisualPileHandoffState(false);
    if (hadAdjustments) {
      this.visualPileDirty = true;
    }
  }

  public getVisualPileAdjustment(buildingId: string): number {
    let adj = 0;
    const pendingDrop = this.pendingWorkerDeliveryByBuilding.get(buildingId) ?? 0;
    adj -= pendingDrop;
    for (const hold of this.pendingHaulerPickupByStorage.values()) {
      if (!hold.pickedUp && hold.targetBuildingId === buildingId) {
        adj += hold.amount;
      }
    }
    return adj;
  }

  public consumeVisualPileDirtyFlag(): boolean {
    if (!this.visualPileDirty) return false;
    this.visualPileDirty = false;
    return true;
  }

  public reset(): void {
    this.clearAll();
  }

  private clearVisualPileHandoffState(resetDirty = true): void {
    this.lastObservedStoredByBuilding.clear();
    this.pendingWorkerDeliveryByBuilding.clear();
    this.lastObservedBakeryQueueLenByBuilding.clear();
    this.pendingBakeryCarryByBuilding.clear();
    this.lastObservedHaulerTripByStorage.clear();
    this.pendingHaulerPickupByStorage.clear();
    this.lastObservedWorldSeed = null;
    if (resetDirty) {
      this.visualPileDirty = false;
    }
  }

  private releasePendingWorkerDelivery(buildingId: string): void {
    const prev = this.pendingWorkerDeliveryByBuilding.get(buildingId) ?? 0;
    this.pendingWorkerDeliveryByBuilding.delete(buildingId);
    if (prev > 0) {
      this.visualPileDirty = true;
    }
  }

  private getUnpickedHaulerHoldForBuilding(buildingId: string): number {
    let sum = 0;
    for (const hold of this.pendingHaulerPickupByStorage.values()) {
      if (!hold.pickedUp && hold.targetBuildingId === buildingId) {
        sum += hold.amount;
      }
    }
    return sum;
  }

  private reconcileVisualPileHandoffs(state: TownState, isInitialLoad: boolean): void {
    let effectiveInitial = isInitialLoad;
    if (this.lastObservedWorldSeed !== null && state.worldSeed !== this.lastObservedWorldSeed) {
      const hadAdjustments =
        this.pendingWorkerDeliveryByBuilding.size > 0 ||
        this.pendingHaulerPickupByStorage.size > 0;
      this.clearVisualPileHandoffState(false);
      if (hadAdjustments) {
        this.visualPileDirty = true;
      }
      effectiveInitial = true;
    }
    this.lastObservedWorldSeed = state.worldSeed;

    const activeBuildings = new Map<string, PlacedBuilding>();
    for (let i = 0; i < state.tiles.length; i += 1) {
      const b = state.tiles[i]!.building;
      if (b) activeBuildings.set(b.id, b);
    }

    // 1. Reconcile Storage Hauler pickup holds FIRST so simultaneous producer->hauler transfers
    // preserve exact physical stock conservation on the producer's yard pile.
    for (const [storageId, hold] of this.pendingHaulerPickupByStorage) {
      const s = activeBuildings.get(storageId);
      if (!s || !isStorageBuildingType(s.type)) {
        if (!hold.pickedUp) this.visualPileDirty = true;
        this.pendingHaulerPickupByStorage.delete(storageId);
      }
    }
    for (const storageId of this.lastObservedHaulerTripByStorage.keys()) {
      const s = activeBuildings.get(storageId);
      if (!s || !isStorageBuildingType(s.type)) {
        this.lastObservedHaulerTripByStorage.delete(storageId);
      }
    }

    for (const b of activeBuildings.values()) {
      if (!isStorageBuildingType(b.type)) continue;
      const trip = b.haulerTrip ?? null;
      const prevSnap = this.lastObservedHaulerTripByStorage.get(b.id);
      const existingHold = this.pendingHaulerPickupByStorage.get(b.id);
      const haulerAg = this.agents.find(
        (ag) =>
          ag.assignment.kind === 'HAULER_STORAGE' &&
          ag.assignment.buildingId === b.id &&
          ag.arrivedAtJob,
      );

      const tripPrimaryItem = trip ? primaryItemInBag(trip.cargo) : null;
      if (existingHold) {
        const target = activeBuildings.get(existingHold.targetBuildingId);
        if (
          this.readOnly ||
          !isBuildingOperational(b) ||
          b.assignedWorkers <= 0 ||
          !haulerAg ||
          !target ||
          target.microRow !== existingHold.targetMicroRow ||
          target.microCol !== existingHold.targetMicroCol ||
          !trip ||
          trip.phase !== 'TO_DROPOFF' ||
          trip.targetBuildingId !== existingHold.targetBuildingId ||
          !tripPrimaryItem ||
          trip.carryUnits <= 0
        ) {
          if (!existingHold.pickedUp) {
            this.visualPileDirty = true;
          }
          this.pendingHaulerPickupByStorage.delete(b.id);
        }
      }

      const isNewLiveToDropoff =
        !effectiveInitial &&
        !this.readOnly &&
        isBuildingOperational(b) &&
        b.assignedWorkers > 0 &&
        trip !== null &&
        trip.phase === 'TO_DROPOFF' &&
        tripPrimaryItem !== null &&
        trip.carryUnits > 0 &&
        trip.legElapsedSeconds < 1.5 &&
        (prevSnap === undefined ||
          prevSnap === null ||
          prevSnap.phase !== 'TO_DROPOFF' ||
          prevSnap.targetBuildingId !== trip.targetBuildingId ||
          trip.legElapsedSeconds + 0.25 < prevSnap.legElapsedSeconds);

      if (isNewLiveToDropoff && haulerAg && trip && tripPrimaryItem) {
        const target = activeBuildings.get(trip.targetBuildingId);
        if (target) {
          const curCell: GridCoord = {
            row: Math.floor(haulerAg.curZ / CELL_WORLD_SIZE),
            col: Math.floor(haulerAg.curX / CELL_WORLD_SIZE),
          };
          const pickupCoord = findBuildingPickupCoord(state, target, curCell);
          const pickupX = (pickupCoord.col + 0.5) * CELL_WORLD_SIZE;
          const pickupZ = (pickupCoord.row + 0.5) * CELL_WORLD_SIZE;
          const distToPickup = Math.hypot(haulerAg.curX - pickupX, haulerAg.curZ - pickupZ);
          const targetHasPendingWorkerDrop =
            (this.pendingWorkerDeliveryByBuilding.get(target.id) ?? 0) > 0;
          const alreadyPickedUpCleanly =
            distToPickup <= 0.45 &&
            haulerAg.haulerProducerCrouchSec >= 0.24 &&
            !targetHasPendingWorkerDrop;

          if (!alreadyPickedUpCleanly) {
            const initialCrouch =
              distToPickup <= 0.22
                ? Math.max(0.18, 0.36 - haulerAg.haulerProducerCrouchSec)
                : 0.36;
            this.pendingHaulerPickupByStorage.set(b.id, {
              storageId: b.id,
              targetBuildingId: target.id,
              targetMicroRow: target.microRow,
              targetMicroCol: target.microCol,
              resource: tripPrimaryItem,
              amount: trip.carryUnits,
              pickupX,
              pickupZ,
              crouchRemaining: initialCrouch,
              maxHoldRemaining: 6.0,
              pickedUp: false,
              pathPlannedHash: '',
            });
            this.visualPileDirty = true;
          }
        }
      }

      this.lastObservedHaulerTripByStorage.set(
        b.id,
        trip
          ? {
              phase: trip.phase,
              targetBuildingId: trip.targetBuildingId,
              legElapsedSeconds: trip.legElapsedSeconds,
            }
          : null,
      );
    }

    // 2. Reconcile Collectible Producer Building worker delivery reservations & Bakery completions
    for (const [bId, pendingAmt] of this.pendingWorkerDeliveryByBuilding) {
      const b = activeBuildings.get(bId);
      if (!b || !isCollectibleBuildingType(b.type)) {
        this.pendingWorkerDeliveryByBuilding.delete(bId);
        if (pendingAmt > 0) this.visualPileDirty = true;
      }
    }
    for (const bId of this.lastObservedStoredByBuilding.keys()) {
      const b = activeBuildings.get(bId);
      if (!b || !isCollectibleBuildingType(b.type)) {
        this.lastObservedStoredByBuilding.delete(bId);
      }
    }
    for (const bId of this.lastObservedBakeryQueueLenByBuilding.keys()) {
      const b = activeBuildings.get(bId);
      if (!b || b.type !== 'BAKERY') {
        this.lastObservedBakeryQueueLenByBuilding.delete(bId);
        this.pendingBakeryCarryByBuilding.delete(bId);
      }
    }

    for (const b of activeBuildings.values()) {
      if (isCollectibleBuildingType(b.type)) {
        const curStoredWt = buildingStoredUnits(b);
        const prevStored = this.lastObservedStoredByBuilding.get(b.id);
        const { pausedByHunger } = isBuildingWorkerPaused(state, b);
        const hasPlotLockedWorker =
          !this.readOnly &&
          isBuildingOperational(b) &&
          b.assignedWorkers > 0 &&
          !pausedByHunger &&
          this.agents.some(
            (ag) =>
              ag.assignment.kind === 'WORK_BUILDING' &&
              ag.assignment.buildingId === b.id &&
              ag.insidePlotLocked,
          );

        if (effectiveInitial || prevStored === undefined) {
          this.lastObservedStoredByBuilding.set(b.id, curStoredWt);
          this.releasePendingWorkerDelivery(b.id);
        } else {
          if (!hasPlotLockedWorker) {
            this.releasePendingWorkerDelivery(b.id);
          } else if (curStoredWt > prevStored) {
            const delta = curStoredWt - prevStored;
            const curPending = this.pendingWorkerDeliveryByBuilding.get(b.id) ?? 0;
            const maxHoldable =
              curStoredWt + this.getUnpickedHaulerHoldForBuilding(b.id);
            const nextPending = Math.min(maxHoldable, curPending + delta);
            if (nextPending !== curPending) {
              if (nextPending > 0) {
                this.pendingWorkerDeliveryByBuilding.set(b.id, nextPending);
              } else {
                this.pendingWorkerDeliveryByBuilding.delete(b.id);
              }
              this.visualPileDirty = true;
            }
          } else if (curStoredWt < prevStored) {
            const curPending = this.pendingWorkerDeliveryByBuilding.get(b.id) ?? 0;
            if (curPending > 0) {
              const maxHoldable =
                curStoredWt + this.getUnpickedHaulerHoldForBuilding(b.id);
              const nextPending = Math.min(curPending, maxHoldable);
              if (nextPending !== curPending) {
                if (nextPending > 0) {
                  this.pendingWorkerDeliveryByBuilding.set(b.id, nextPending);
                } else {
                  this.pendingWorkerDeliveryByBuilding.delete(b.id);
                }
                this.visualPileDirty = true;
              }
            }
          }
          this.lastObservedStoredByBuilding.set(b.id, curStoredWt);
        }
      }
    }
  }

  private validateActiveHandoffAgents(state: TownState): void {
    for (const [bId, pendingAmt] of this.pendingWorkerDeliveryByBuilding) {
      const b = getBuildingById(state, bId);
      const { pausedByHunger } = b
        ? isBuildingWorkerPaused(state, b)
        : { pausedByHunger: true };
      const valid =
        !this.readOnly &&
        Boolean(b && isBuildingOperational(b) && b.assignedWorkers > 0 && !pausedByHunger) &&
        this.agents.some(
          (ag) =>
            ag.assignment.kind === 'WORK_BUILDING' &&
            ag.assignment.buildingId === bId &&
            ag.insidePlotLocked,
        );
      if (!valid) {
        this.pendingWorkerDeliveryByBuilding.delete(bId);
        if (pendingAmt > 0) {
          this.visualPileDirty = true;
        }
      }
    }

    for (const [storageId, hold] of this.pendingHaulerPickupByStorage) {
      const s = getBuildingById(state, storageId);
      const t = getBuildingById(state, hold.targetBuildingId);
      const trip = s?.haulerTrip ?? null;
      const valid =
        !this.readOnly &&
        Boolean(
          s &&
            t &&
            isBuildingOperational(s) &&
            s.assignedWorkers > 0 &&
            trip &&
            trip.phase === 'TO_DROPOFF' &&
            trip.targetBuildingId === hold.targetBuildingId &&
            primaryItemInBag(trip.cargo) !== null &&
            trip.carryUnits > 0 &&
            t.microRow === hold.targetMicroRow &&
            t.microCol === hold.targetMicroCol,
        ) &&
        this.agents.some(
          (ag) =>
            ag.assignment.kind === 'HAULER_STORAGE' &&
            ag.assignment.buildingId === storageId &&
            ag.arrivedAtJob,
        );
      if (!valid) {
        if (!hold.pickedUp) {
          this.visualPileDirty = true;
        }
        this.pendingHaulerPickupByStorage.delete(storageId);
      }
    }
  }

  public setLanternPoints(points: readonly { readonly x: number; readonly z: number }[]): void {
    this.lanternPoints = points;
  }

  private ensureContactShadowResources(): {
    readonly geo: THREE.PlaneGeometry;
    readonly mat: THREE.ShaderMaterial;
  } {
    if (!this.contactShadowGeo) {
      const geo = new THREE.PlaneGeometry(0.66, 0.66);
      geo.rotateX(-Math.PI * 0.5);
      this.contactShadowGeo = geo;
    }
    if (!this.contactShadowMat) {
      this.contactShadowMat = new THREE.ShaderMaterial({
        name: 'VillagerContactShadow',
        glslVersion: THREE.GLSL3,
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
        uniforms: {
          uDaylight: this.sharedUniforms.uDaylight,
        },
        vertexShader: CONTACT_SHADOW_VERTEX_SHADER,
        fragmentShader: CONTACT_SHADOW_FRAGMENT_SHADER,
      });
    }
    return { geo: this.contactShadowGeo, mat: this.contactShadowMat };
  }

  private createContactShadowMesh(): THREE.Mesh {
    const { geo, mat } = this.ensureContactShadowResources();
    const disc = new THREE.Mesh(geo, mat);
    disc.name = 'VillagerContactShadowDisc';
    disc.castShadow = false;
    disc.receiveShadow = false;
    disc.renderOrder = 1;
    // Stay strictly on default layer 0 (never SHADOW_CASTER_LAYER or FOLIAGE_SHADOW_LAYER)
    disc.layers.set(0);
    return disc;
  }

  private findAgentById(id: string | null): LiveVillagerAgent | null {
    if (!id) return null;
    for (let i = 0; i < this.agents.length; i += 1) {
      const cand = this.agents[i]!;
      if (cand.id === id) return cand;
    }
    return null;
  }

  private getEffectiveMerchantAnchor(
    state: TownState,
    bounds: MicroBounds,
  ): { readonly x: number; readonly y: number; readonly z: number } | null {
    if (!state.travelingMerchant) return null;
    if (this.callbacks.getMerchantWorldAnchor) {
      return this.callbacks.getMerchantWorldAnchor();
    }
    if (merchantRemainingDaylightSeconds(state) <= 0) return null;
    const pos = getTravelingMerchantWorldPos(bounds, state.travelingMerchant.gateSide);
    const baseY = evaluateTerrainElevation(state.ponds, pos.x, pos.z, bounds);
    this.merchantAnchorScratch.x = pos.x;
    this.merchantAnchorScratch.y = baseY + 0.95;
    this.merchantAnchorScratch.z = pos.z;
    return this.merchantAnchorScratch;
  }

  private hasRealTemplateApi(): boolean {
    return (
      typeof (this.assets as { hasRealTemplate?: (id: string) => boolean }).hasRealTemplate ===
      'function'
    );
  }

  private resolveModelIdsForAgent(
    role: VillagerRole,
    assignmentKind: AssignmentKind,
    identity: VillagerIdentity,
    workerSlotIndex = 0,
    avoidModelId: string | null = null,
    wanderSeed = 0,
  ): { readonly activeModelId: string; readonly preferredModelId: string } {
    if (identity.isMayor) {
      if (
        !this.assets.hasTemplate('villager_mayor') &&
        this.assets.hasTemplate('villager_idle')
      ) {
        return { activeModelId: 'villager_idle', preferredModelId: 'villager_mayor' };
      }
      return { activeModelId: 'villager_mayor', preferredModelId: 'villager_mayor' };
    }

    const hasRealApi = this.hasRealTemplateApi();
    const resolved = resolveAgentModelIds({
      role,
      kind: assignmentKind,
      identity,
      workerSlotIndex,
      hasRealTemplate: (id) => (hasRealApi ? this.isRealModelLoaded(id) : false),
      avoidModelId,
    });

    let activeModelId = resolved.activeModelId;
    if (!hasRealApi && assignmentKind === 'IDLE_ROAM') {
      activeModelId = resolveIdleTownsfolkModelId(wanderSeed);
    }

    if (
      !this.assets.hasTemplate(activeModelId) &&
      assignmentKind === 'BUILD_CONSTRUCTION' &&
      this.assets.hasTemplate('villager_sawyer')
    ) {
      return { activeModelId: 'villager_sawyer', preferredModelId: resolved.preferredModelId };
    }
    return { activeModelId, preferredModelId: resolved.preferredModelId };
  }

  private resolveAvoidModelForBuildingSibling(
    buildingId: string | null,
    selfId: string | null,
    workerSlotIndex: number,
  ): string | null {
    if (!buildingId || workerSlotIndex <= 0) return null;
    for (let i = 0; i < this.agents.length; i += 1) {
      const other = this.agents[i]!;
      if (
        other.id !== selfId &&
        other.assignment.buildingId === buildingId &&
        (other.assignment.workerSlotIndex ?? 0) !== workerSlotIndex
      ) {
        return other.preferredModelId;
      }
    }
    return null;
  }

  private releaseAgentBench(ag: LiveVillagerAgent): void {
    const slotKey = ag.reservedBenchSlotKey ?? (ag.reservedBenchKey ? `${ag.reservedBenchKey}#0` : null);
    if (slotKey) {
      if (this.occupiedBenches.get(slotKey) === ag.id) {
        this.occupiedBenches.delete(slotKey);
        this.occupiedBenchSlotSet.delete(slotKey);
      }
    }
    if (ag.reservedBenchKey && this.occupiedBenches.get(ag.reservedBenchKey) === ag.id) {
      this.occupiedBenches.delete(ag.reservedBenchKey);
      this.occupiedBenchSlotSet.delete(ag.reservedBenchKey);
    }
    ag.reservedBenchKey = null;
    ag.reservedBenchSlotKey = null;
  }

  private reserveBenchSlot(ag: LiveVillagerAgent, benchKey: string, benchSlotKey: string): void {
    this.releaseAgentBench(ag);
    this.occupiedBenches.set(benchSlotKey, ag.id);
    this.occupiedBenchSlotSet.add(benchSlotKey);
    ag.reservedBenchKey = benchKey;
    ag.reservedBenchSlotKey = benchSlotKey;
  }

  private breakWalkCompanion(ag: LiveVillagerAgent): void {
    if (!ag.walkCompanionId) return;
    const compId = ag.walkCompanionId;
    ag.walkCompanionId = null;
    ag.walkCompanionTimer = 0;
    const comp = this.findAgentById(compId);
    if (comp && comp.walkCompanionId === ag.id) {
      comp.walkCompanionId = null;
      comp.walkCompanionTimer = 0;
    }
  }

  private breakAgentChat(ag: LiveVillagerAgent): void {
    if (!ag.chatPartnerId && !ag.chatThirdPartnerId) return;
    const p1Id = ag.chatPartnerId;
    const p2Id = ag.chatThirdPartnerId;
    ag.chatPartnerId = null;
    ag.chatThirdPartnerId = null;
    ag.chatGroupIndex = 0;

    const p1 = this.findAgentById(p1Id);
    const p2 = this.findAgentById(p2Id);

    // If breaking out of a 3-villager circle where the other two remain, let the remaining pair finish chatting!
    if (
      p1 &&
      p2 &&
      p1.idleBehavior === 'CHAT' &&
      p2.idleBehavior === 'CHAT' &&
      (p1.chatPartnerId === ag.id || p1.chatThirdPartnerId === ag.id) &&
      (p2.chatPartnerId === ag.id || p2.chatThirdPartnerId === ag.id)
    ) {
      p1.chatPartnerId = p2.id;
      p1.chatThirdPartnerId = null;
      p1.chatLead = true;
      p1.chatGroupIndex = 0;
      p2.chatPartnerId = p1.id;
      p2.chatThirdPartnerId = null;
      p2.chatLead = false;
      p2.chatGroupIndex = 1;
      return;
    }

    for (const partner of [p1, p2]) {
      if (!partner) continue;
      if (partner.chatPartnerId === ag.id || partner.chatThirdPartnerId === ag.id) {
        partner.chatPartnerId = null;
        partner.chatThirdPartnerId = null;
        partner.chatGroupIndex = 0;
        if (partner.idleBehavior === 'CHAT') {
          partner.idleBehavior = 'FIDGET';
          partner.fidgetKind = 'LOOK_AROUND';
          partner.behaviorTimer = 1.0;
          partner.behaviorDuration = 1.0;
          partner.chatCooldown = Math.max(partner.chatCooldown, 8);
        }
      }
    }
  }

  private isRoamEligible(ag: LiveVillagerAgent): boolean {
    return ag.assignment.kind === 'IDLE_ROAM' || ag.offDutyRoaming;
  }

  private enterOffDutyRoaming(
    ag: LiveVillagerAgent,
    state: TownState,
    bounds: MicroBounds,
    b: PlacedBuilding,
    isNightOrDusk: boolean,
  ): void {
    if (ag.offDutyRoaming) return;
    if (ag.carryResource !== null) return;
    this.resetSleepState(ag);
    this.resetIdleFsm(ag);
    ag.offDutyRoaming = true;
    ag.workerSubstate = 'OFF_DUTY_ROAM';
    ag.activeStandbyRemainingSec = 0;
    ag.movingToStation = false;
    ag.inspectAtWorkbench = false;
    ag.dynamicTargetX = null;
    ag.dynamicTargetZ = null;
    ag.haulerReturningHome = false;
    ag.haulerNeedsInitialSnap = false;
    ag.haulerPolyline = null;
    ag.haulerLegId = '';
    ag.haulerDistAlong = 0;
    ag.haulerProducerCrouchSec = 0;
    ag.workerCheerTimer = 0;
    ag.haulerAckBodyPauseSec = 0;
    ag.haulerAckPartnerId = null;
    if (ag.assignment.kind === 'WORK_BUILDING') {
      ag.insidePlotLocked = false;
      this.syncWorkerActionTools(ag, false, false);
    } else {
      this.setAgentRoleToolsVisible(ag, false);
      this.syncEquippedTool(ag, null);
    }
    this.clearCarryLoad(ag);
    ag.idleBehavior = 'STROLL';
    ag.behaviorTimer = 0;
    ag.behaviorDuration = 0;
    this.planExitToScenicIdleGoal(state, bounds, ag, b, isNightOrDusk);
  }

  private exitOffDutyRoaming(ag: LiveVillagerAgent): GridCoord | null {
    const benchApproach =
      ag.idleBehavior === 'SIT_BENCH' && ag.benchSubPhase === 'SEATED'
        ? (ag.pendingIdleGoal?.approachCoord ?? null)
        : null;
    this.resetIdleFsm(ag);
    ag.offDutyRoaming = false;
    ag.meadowWaterEmitCooldown = 0;
    ag.natureSpotGlintCount = 0;
    ag.fenceGreetCooldown = 0;
    return benchApproach;
  }

  private resetIdleFsm(ag: LiveVillagerAgent): void {
    this.releaseAgentBench(ag);
    this.breakAgentChat(ag);
    this.breakWalkCompanion(ag);
    if (
      ag.equippedToolId === 'tool_watering_can' ||
      ag.equippedToolId === 'tool_water_bucket'
    ) {
      this.syncEquippedTool(ag, null);
    }
    ag.idleBehavior = 'STROLL';
    ag.behaviorTimer = 0;
    ag.behaviorDuration = 0;
    ag.fidgetKind = 'LOOK_AROUND';
    ag.pendingIdleGoal = null;
    ag.benchSubPhase = 'STEP_ON';
    ag.chatHopPhase = 0;
    ag.yieldTimer = 0;
    ag.yieldLookAgentId = null;
    ag.activeEventKind = null;
    ag.wildlifeAdmireKind = null;
    ag.meadowWaterEmitCooldown = 0;
    ag.natureSpotGlintCount = 0;
    ag.fenceGreetCooldown = 0;
  }

  /**
   * Reconciles live 3D villagers smoothly against authoritative `TownState`:
   * - Already-assigned building workers spawn directly INSIDE their plot (never wandering out).
   * - Newly assigned workers walk cleanly to their plot and lock permanently inside it.
   * - Obstacle clearers wear neutral town laborer attire (`villager_idle`) + swappable tool in
   *   `Tool_Socket` (`tool_axe`, `tool_pickaxe`, `tool_shovel`), detached on return to `IDLE_ROAM`.
   * - Specialist Haulers reflect authoritative `storage.haulerTrip` 1:1 with zero client drift.
   * - On initial load, idle villagers spawn distributed naturally across cottages, benches,
   *   roads, pond shores, plaza perimeter, and open meadow with `>= 2.2u` spacing.
   */
  private computePathsHash(state: TownState): string {
    if (
      state.paths !== this.lastPathsRef ||
      (state.pathRotations ?? null) !== this.lastPathRotationsRef
    ) {
      this.lastPathsRef = state.paths;
      this.lastPathRotationsRef = state.pathRotations ?? null;
      const pathKeys = Object.keys(state.paths).sort();
      let pathHash = 2166136261;
      for (let i = 0; i < pathKeys.length; i += 1) {
        const k = pathKeys[i]!;
        const v = state.paths[k]!;
        for (let j = 0; j < k.length; j += 1) {
          pathHash = Math.imul(pathHash ^ k.charCodeAt(j), 16777619);
        }
        pathHash = Math.imul(pathHash ^ 58, 16777619);
        for (let j = 0; j < v.length; j += 1) {
          pathHash = Math.imul(pathHash ^ v.charCodeAt(j), 16777619);
        }
        pathHash = Math.imul(pathHash ^ (state.pathRotations?.[k] ? 49 : 48), 16777619);
      }
      this.cachedPathKeyCount = pathKeys.length;
      this.cachedPathKeyHash = pathHash >>> 0;
    }

    // Include ALL building footprints (including unstaffed/under-construction buildings)
    // so Hauler A* polylines and clearing/pickup target coords invalidate immediately!
    let bldgHash = 2166136261;
    let bldgCount = 0;
    for (let i = 0; i < state.tiles.length; i += 1) {
      const b = state.tiles[i]!.building;
      if (!b) continue;
      bldgCount += 1;
      for (let j = 0; j < b.id.length; j += 1) {
        bldgHash = Math.imul(bldgHash ^ b.id.charCodeAt(j), 16777619);
      }
      bldgHash = Math.imul(bldgHash ^ (b.microRow & 0xffff), 16777619);
      bldgHash = Math.imul(bldgHash ^ (b.microCol & 0xffff), 16777619);
      bldgHash = Math.imul(bldgHash ^ (effectiveBuildingRotated(b) ? 1 : 0), 16777619);
    }

    return `${state.tiles.length}:${bldgCount}:${bldgHash >>> 0}:${this.cachedPathKeyCount}:${this.cachedPathKeyHash}:${state.wildTrees.length}:${state.groundObstacles.length}:${state.ponds.length}`;
  }

  private computeVillagerSyncSignature(state: TownState): string {
    const parts: string[] = [
      `T:${state.tiles.length}`,
      `R:${calculateTotalResidents(state)}`,
    ];
    for (let i = 0; i < state.wildTrees.length; i += 1) {
      const tr = state.wildTrees[i]!;
      if (tr.clearingJob) parts.push(`WT:${tr.id}`);
    }
    for (let i = 0; i < state.groundObstacles.length; i += 1) {
      const obs = state.groundObstacles[i]!;
      if (obs.clearingJob) parts.push(`WO:${obs.id}`);
    }
    for (let i = 0; i < state.ponds.length; i += 1) {
      const p = state.ponds[i]!;
      if (p.clearingJob) parts.push(`WP:${p.id}`);
    }
    for (let i = 0; i < state.tiles.length; i += 1) {
      const b = state.tiles[i]!.building;
      if (!b) continue;
      if (b.assignedWorkers > 0 || b.isUnderConstruction || b.type === 'TOWN_HALL') {
        parts.push(
          `B:${b.id}:${b.type}:${b.level}:${b.microRow}:${b.microCol}:${effectiveBuildingRotated(b) ? 1 : 0}:${b.assignedWorkers}:${b.isUnderConstruction ? 1 : 0}:${b.isUpgrading ? 1 : 0}`,
        );
      }
    }
    return parts.join('|');
  }

  public syncTownState(
    state: TownState,
    boundsOverride?: MicroBounds,
    forceRebuild = false,
  ): void {
    if (forceRebuild) {
      this.clearAll();
    }
    this.lastUpdatedState = state;

    if (state.lastTrueTimestampMillis !== this.lastSyncedTimestampMs) {
      this.lastSyncedTimestampMs = state.lastTrueTimestampMillis;
      this.simSubTickSec = 0;
    }

    // Keep route-invalidation hash current so active haulers/walkers adapt lazily on next route check
    // without triggering a full 51-villager job rematch on every fence/road/prop click!
    const nextPathLayoutHash = this.computePathsHash(state);
    this.lastPathLayoutHash = nextPathLayoutHash;

    // Always observe `storedResources` & `haulerTrip` transitions before the job-signature early exit!
    this.reconcileVisualPileHandoffs(state, !this.hasSyncedOnce);

    if (!forceRebuild && this.hasSyncedOnce && !boundsOverride) {
      const syncSig = this.computeVillagerSyncSignature(state);
      if (syncSig === this.lastVillagerSyncSig) {
        return;
      }
      this.lastVillagerSyncSig = syncSig;
    } else {
      this.lastVillagerSyncSig = this.computeVillagerSyncSignature(state);
    }

    const bounds = boundsOverride ?? computeMapMicroBounds(state);
    this.currentBounds = bounds;

    const totalResidents = Math.max(1, calculateTotalResidents(state));
    const thBuilding = state.tiles.find((t) => t.building?.type === 'TOWN_HALL')?.building;
    const spawnCoord: GridCoord = thBuilding
      ? findBuildingPickupCoord(state, thBuilding)
      : { row: 25, col: 22 };

    const desired: VillagerAssignment[] = [];

    // 1. Active Tree Chopping Jobs (neutral laborer look + tool_axe)
    for (const tree of state.wildTrees) {
      if (!tree.clearingJob) continue;
      const stand = findAdjacentWalkableCellForTree(state, tree, spawnCoord);
      desired.push({
        kind: 'CHOP_TREE',
        role: 'IDLE',
        buildingId: null,
        buildingSlotSig: null,
        clearingTargetId: tree.id,
        clearingToolId: 'tool_axe',
        clearingVfxKind: 'wood_chips',
        targetCoord: stand ?? spawnCoord,
        lookAtX: (tree.microCol + 1.0) * CELL_WORLD_SIZE,
        lookAtZ: (tree.microRow + 1.0) * CELL_WORLD_SIZE,
      });
    }

    // 1b. Active Ground Obstacle Clearing Jobs (neutral laborer look + axe for brush / pickaxe for rock)
    for (const obs of state.groundObstacles) {
      if (!obs.clearingJob) continue;
      const stand = findAdjacentWalkableCellForObstacle(state, obs, spawnCoord);
      const isRock = obs.kind === 'FIELD_STONE' || obs.kind === 'MOSSY_BOULDER';
      const halfSize = GROUND_OBSTACLE_SPECS[obs.kind].footprintSize * 0.5;
      desired.push({
        kind: 'CLEAR_OBSTACLE',
        role: 'IDLE',
        buildingId: null,
        buildingSlotSig: null,
        clearingTargetId: obs.id,
        clearingToolId: isRock ? 'tool_pickaxe' : 'tool_axe',
        clearingVfxKind: isRock ? 'stone_sparks' : 'wood_chips',
        targetCoord: stand ?? spawnCoord,
        lookAtX: (obs.microCol + halfSize) * CELL_WORLD_SIZE,
        lookAtZ: (obs.microRow + halfSize) * CELL_WORLD_SIZE,
      });
    }

    // 2. Active Pond Filling Jobs (neutral laborer look + tool_shovel)
    for (const pond of state.ponds) {
      if (!pond.clearingJob) continue;
      const stand = findAdjacentWalkableCellForPond(state, pond, spawnCoord);
      let cx = 0;
      let cz = 0;
      for (const c of pond.cells) {
        cx += (c.col + 0.5) * CELL_WORLD_SIZE;
        cz += (c.row + 0.5) * CELL_WORLD_SIZE;
      }
      const n = Math.max(1, pond.cells.length);
      desired.push({
        kind: 'FILL_POND',
        role: 'IDLE',
        buildingId: null,
        buildingSlotSig: null,
        clearingTargetId: pond.id,
        clearingToolId: 'tool_shovel',
        clearingVfxKind: 'water_splash',
        targetCoord: stand ?? spawnCoord,
        lookAtX: cx / n,
        lookAtZ: cz / n,
      });
    }

    // 2b. Active Construction & Upgrade Sites (1 Carpenter Builder per unstaffed site, or all
    // assigned workers when upgrading a staffed 1- or 2-worker building; all builders wear `villager_builder` & hammer)
    for (const tile of state.tiles) {
      const b = tile.building;
      if (!b || !b.isUnderConstruction) continue;
      const perim = getConstructionPerimeterStations(state, b);
      const role = b.assignedWorkers > 0 ? buildingWorkerRole(b.type) : 'IDLE';
      const slotSig = `${b.type}:${b.microRow}:${b.microCol}`;
      const builderCount = Math.max(1, b.assignedWorkers);
      for (let w = 0; w < builderCount; w += 1) {
        const stW = perim.length > 0 ? perim[w % perim.length] : undefined;
        const stand = stW
          ? {
              row: Math.floor(stW.z / CELL_WORLD_SIZE),
              col: Math.floor(stW.x / CELL_WORLD_SIZE),
            }
          : findBuildingPickupCoord(state, b, spawnCoord);
        desired.push({
          kind: 'BUILD_CONSTRUCTION',
          role,
          buildingId: b.id,
          buildingSlotSig: slotSig,
          workerSlotIndex: w,
          clearingTargetId: null,
          clearingToolId: 'tool_hammer',
          clearingVfxKind: 'wood_chips',
          targetCoord: stand,
          lookAtX: stW
            ? stW.lookX
            : (b.microCol + buildingFootprintWidth(b) * 0.5) * CELL_WORLD_SIZE,
          lookAtZ: stW
            ? stW.lookZ
            : (b.microRow + buildingFootprintHeight(b) * 0.5) * CELL_WORLD_SIZE,
        });
      }
    }

    // 3. Assigned Building Workers (strictly plot-bound!) & Specialist Haulers
    for (const tile of state.tiles) {
      const b = tile.building;
      if (!b || b.isUnderConstruction || b.assignedWorkers <= 0) continue;
      const role = buildingWorkerRole(b.type);
      const entry = findBuildingPickupCoord(state, b);
      const stations = getBuildingInteriorStations(b);
      const slotSig = `${b.type}:${b.microRow}:${b.microCol}`;

      for (let w = 0; w < b.assignedWorkers; w += 1) {
        const stW = stations.length > 0 ? stations[w % stations.length] : undefined;
        desired.push({
          kind: isStorageBuildingType(b.type) ? 'HAULER_STORAGE' : 'WORK_BUILDING',
          role,
          buildingId: b.id,
          buildingSlotSig: slotSig,
          workerSlotIndex: w,
          clearingTargetId: null,
          clearingToolId: null,
          clearingVfxKind: null,
          targetCoord: entry,
          lookAtX: stW
            ? stW.lookX
            : (b.microCol + buildingFootprintWidth(b) * 0.5) * CELL_WORLD_SIZE,
          lookAtZ: stW
            ? stW.lookZ
            : (b.microRow + buildingFootprintHeight(b) * 0.5) * CELL_WORLD_SIZE,
        });
      }
    }

    // 4. Fill remaining slots with idle roaming villagers
    while (desired.length < totalResidents) {
      desired.push({
        kind: 'IDLE_ROAM',
        role: 'IDLE',
        buildingId: null,
        buildingSlotSig: null,
        clearingTargetId: null,
        clearingToolId: null,
        clearingVfxKind: null,
        targetCoord: null,
        lookAtX: (spawnCoord.col + 0.5) * CELL_WORLD_SIZE,
        lookAtZ: (spawnCoord.row + 0.5) * CELL_WORLD_SIZE,
      });
    }
    if (desired.length > totalResidents) {
      desired.length = totalResidents;
    }

    // Match existing agents stably to preserve plot lock, walks & hauler state (1:1 with totalResidents; Mayor is included inside totalResidents!)
    const matchedAgents: (LiveVillagerAgent | null)[] = new Array(desired.length).fill(null);
    const usedExisting = new Set<LiveVillagerAgent>();

    const assignmentKey = (a: VillagerAssignment): string =>
      `${a.kind}:${a.buildingId ?? ''}:${a.clearingTargetId ?? ''}:${a.workerSlotIndex ?? 0}`;

    // Pass 1: Exact job/building ID match
    for (let i = 0; i < desired.length; i += 1) {
      const des = desired[i]!;
      if (des.kind === 'IDLE_ROAM') continue;
      const targetKey = assignmentKey(des);
      const found = this.agents.find(
        (ag) => !usedExisting.has(ag) && assignmentKey(ag.assignment) === targetKey,
      );
      if (found) {
        matchedAgents[i] = found;
        usedExisting.add(found);
      }
    }

    // Pass 1b: Secondary stable match by building ID / slot signature so staffed workers
    // smoothly transition WORK_BUILDING/HAULER_STORAGE <-> BUILD_CONSTRUCTION without swapping agents!
    for (let i = 0; i < desired.length; i += 1) {
      if (matchedAgents[i]) continue;
      const des = desired[i]!;
      if (!des.buildingId && !des.buildingSlotSig) continue;
      const found = this.agents.find(
        (ag) =>
          !usedExisting.has(ag) &&
          ((des.buildingId !== null && ag.assignment.buildingId === des.buildingId) ||
            (des.buildingSlotSig !== null &&
              ag.assignment.kind === des.kind &&
              ag.assignment.buildingSlotSig === des.buildingSlotSig)),
      );
      if (found) {
        matchedAgents[i] = found;
        usedExisting.add(found);
      }
    }

    // Pass 1c: Match existing IDLE_ROAM agents 1:1 to remaining IDLE_ROAM slots in stable ag.id order
    const unusedIdleAgents = this.agents
      .filter((ag) => !usedExisting.has(ag) && ag.assignment.kind === 'IDLE_ROAM')
      .sort((a, b) => a.id.localeCompare(b.id, undefined, { numeric: true }));
    let idleCursor = 0;
    for (let i = 0; i < desired.length; i += 1) {
      if (matchedAgents[i] || desired[i]!.kind !== 'IDLE_ROAM') continue;
      const idleAg = unusedIdleAgents[idleCursor];
      if (!idleAg) break;
      idleCursor += 1;
      matchedAgents[i] = idleAg;
      usedExisting.add(idleAg);
    }

    // Pass 2: Reuse nearest free existing agent (preferring IDLE_ROAM agents so assigned workers never get poached!)
    for (let i = 0; i < desired.length; i += 1) {
      if (matchedAgents[i]) continue;
      const des = desired[i]!;
      let best: LiveVillagerAgent | null = null;
      let bestDist = Infinity;
      for (const ag of this.agents) {
        if (usedExisting.has(ag)) continue;
        const useCenter =
          des.kind === 'CHOP_TREE' ||
          des.kind === 'CLEAR_OBSTACLE' ||
          des.kind === 'FILL_POND' ||
          des.kind === 'BUILD_CONSTRUCTION';
        const tx = useCenter
          ? des.lookAtX
          : des.targetCoord
            ? (des.targetCoord.col + 0.5) * CELL_WORLD_SIZE
            : ag.curX;
        const tz = useCenter
          ? des.lookAtZ
          : des.targetCoord
            ? (des.targetCoord.row + 0.5) * CELL_WORLD_SIZE
            : ag.curZ;
        const penalty = ag.assignment.kind === 'IDLE_ROAM' ? 0 : 100;
        const d = Math.hypot(ag.curX - tx, ag.curZ - tz) + penalty;
        if (d < bestDist) {
          bestDist = d;
          best = ag;
        }
      }
      if (best) {
        matchedAgents[i] = best;
        usedExisting.add(best);
      }
    }

    // If population shrank and the Mayor agent was among the surplus removed, transfer Mayor status to one remaining matched agent
    let mayorAlreadyMatched = matchedAgents.some((a) => Boolean(a?.isMayor));
    if (!mayorAlreadyMatched) {
      const fallbackMatched =
        matchedAgents.find((a, idx) => a !== null && desired[idx]?.kind === 'IDLE_ROAM') ??
        matchedAgents.find((a) => a !== null) ??
        null;
      if (fallbackMatched) {
        fallbackMatched.isMayor = true;
        mayorAlreadyMatched = true;
      }
    }
    let mayorSpawnIndex = -1;
    if (!mayorAlreadyMatched) {
      mayorSpawnIndex = desired.findIndex(
        (d, idx) => !matchedAgents[idx] && d.kind === 'IDLE_ROAM',
      );
      if (mayorSpawnIndex < 0) {
        mayorSpawnIndex = desired.findIndex((_d, idx) => !matchedAgents[idx]);
      }
    }

    // Remove surplus agents if population shrunk
    for (const ag of this.agents) {
      if (!usedExisting.has(ag)) {
        this.releaseAgentBench(ag);
        this.breakAgentChat(ag);
        this.group.remove(ag.rig.root);
        this.group.remove(ag.shadowDisc);
      }
    }

    // Build deterministic persistent resident identities keyed by (worldSeed, homeCottageId, slot)
    const roster = buildDeterministicResidentRoster(state, this.mayorDisplayName || undefined);
    const rosterBySlotKey = new Map<string, VillagerIdentity>();
    for (let r = 0; r < roster.length; r += 1) {
      rosterBySlotKey.set(roster[r]!.slotKey, roster[r]!);
    }
    const usedIdentitySlots = new Set<string>();

    // Preserve existing identities stably across moves/upgrades/job changes
    for (let i = 0; i < matchedAgents.length; i += 1) {
      const m = matchedAgents[i];
      if (!m) continue;
      if (m.isMayor && rosterBySlotKey.has('mayor') && !usedIdentitySlots.has('mayor')) {
        m.identity = rosterBySlotKey.get('mayor')!;
        usedIdentitySlots.add('mayor');
      } else if (
        !m.isMayor &&
        rosterBySlotKey.has(m.identity.slotKey) &&
        !usedIdentitySlots.has(m.identity.slotKey)
      ) {
        m.identity = rosterBySlotKey.get(m.identity.slotKey)!;
        usedIdentitySlots.add(m.identity.slotKey);
      }
    }

    const freeIdentities: VillagerIdentity[] = [];
    for (let r = 0; r < roster.length; r += 1) {
      const idn = roster[r]!;
      if (!usedIdentitySlots.has(idn.slotKey) && !idn.isMayor) {
        freeIdentities.push(idn);
      }
    }
    let freeIdentityCursor = 0;
    const takeFreeIdentity = (isMayorSlot: boolean, fallbackSeed: number): VillagerIdentity => {
      if (isMayorSlot) {
        const mayorIdn = rosterBySlotKey.get('mayor');
        if (mayorIdn) {
          usedIdentitySlots.add('mayor');
          return mayorIdn;
        }
      }
      const next = freeIdentities[freeIdentityCursor];
      if (next) {
        freeIdentityCursor += 1;
        usedIdentitySlots.add(next.slotKey);
        return next;
      }
      return createFallbackIdentity(fallbackSeed, isMayorSlot);
    };

    // Reassign any matched agent whose old cottage was demolished
    for (let i = 0; i < matchedAgents.length; i += 1) {
      const m = matchedAgents[i];
      if (!m) continue;
      if (!usedIdentitySlots.has(m.identity.slotKey)) {
        m.identity = takeFreeIdentity(m.isMayor, m.wanderSeed);
      }
    }

    const isInitialLoad = !this.hasSyncedOnce;
    this.hasSyncedOnce = true;

    const clockSnap = evaluateWorldClock(state.worldClockSeconds, state.dayNumber);
    const isNightOrDuskNow = clockSnap.phase === 'DUSK' || clockSnap.phase === 'NIGHT';
    if (isInitialLoad || !this.hasUpdatedOnce) {
      this.lastIsNightOrDusk = isNightOrDuskNow;
    }

    // Precompute rich scenic distributed spawn anchors whenever any new IDLE_ROAM villagers spawn
    const hasNewIdleToSpawn = desired.some(
      (des, idx) => !matchedAgents[idx] && des.kind === 'IDLE_ROAM',
    );
    const initialIdleAnchors = hasNewIdleToSpawn
      ? this.collectInitialIdleAnchors(state, bounds, thBuilding ?? undefined)
      : [];
    const placedInitialIdlePositions: { x: number; z: number }[] = [];
    if (hasNewIdleToSpawn) {
      for (const existing of matchedAgents) {
        if (existing) {
          placedInitialIdlePositions.push({ x: existing.curX, z: existing.curZ });
        }
      }
    }
    let initialIdleCounter = 0;

    // Track preferred model IDs per multi-worker building so Lv.5+ co-workers NEVER spawn as twins!
    const preferredModelByBuilding = new Map<string, string>();
    const nextAgents: LiveVillagerAgent[] = [];
    for (let i = 0; i < desired.length; i += 1) {
      const des = desired[i]!;
      let ag = matchedAgents[i];
      const assignedBuilding = des.buildingId ? getBuildingById(state, des.buildingId) : undefined;
      const avoidModelId =
        des.buildingId && (des.workerSlotIndex ?? 0) > 0
          ? (preferredModelByBuilding.get(des.buildingId) ?? null)
          : null;

      if (!ag) {
        let sx: number;
        let sz: number;
        let facingY = 0;
        let startInsidePlot = false;
        let startArrived = false;
        let poseKey = '';
        let startSubstate: WorkerSubstate = 'COMMUTING_TO_POST';
        let startToolsVisible = false;
        let startSleeping = false;
        let startActiveStandbySec = 0;
        let startStandbyInspectTimer = 0;
        let startStandbyInspectAtPile = false;
        let chosenAnchor: InitialIdleAnchor | null = null;
        let startConstructionStation: WorldWorkStation | null = null;

        const isMayor = i === mayorSpawnIndex;
        if (isMayor && des.kind === 'IDLE_ROAM') {
          startToolsVisible = true;
        }

        let startStationIdx = des.workerSlotIndex ?? 0;

        if (
          assignedBuilding &&
          (des.kind === 'WORK_BUILDING' || des.kind === 'HAULER_STORAGE') &&
          assignedBuilding.workerArrived !== false
        ) {
          const slotIdx = des.workerSlotIndex ?? 0;
          const activeWaterSample =
            des.kind === 'WORK_BUILDING' &&
            isWorkerSlotFetchingWater(assignedBuilding, slotIdx) &&
            assignedBuilding.waterTrip
              ? computeInitialWaterTripWorldSample(
                  state,
                  assignedBuilding,
                  assignedBuilding.waterTrip,
                )
              : null;
          if (activeWaterSample) {
            sx = activeWaterSample.x;
            sz = activeWaterSample.z;
            facingY = activeWaterSample.facingY;
            startInsidePlot = false;
            startArrived = true;
            poseKey = plotPoseKeyFor(assignedBuilding);
            startSubstate = 'GATHER_WORK';
            startToolsVisible = false;
          } else {
          const yard = getBuildingYardStations(assignedBuilding);
          const sources = getActiveBuildingSources(assignedBuilding);
          const operational = isBuildingOperational(assignedBuilding);
          const { paused, pausedByHunger } = isBuildingWorkerPaused(
            state,
            assignedBuilding,
            slotIdx,
          );
          const haulerIdleAtHome =
            des.kind === 'HAULER_STORAGE' &&
            !assignedBuilding.haulerTrip &&
            (!this.readOnly || !operational);
          const spawnSeed = i * 137 + 19 + this.nextAgentSerial * 6;
          const workerDaytimeStandby =
            des.kind === 'WORK_BUILDING' &&
            paused &&
            !isNightOrDuskNow &&
            !pausedByHunger &&
            operational;
          const haulerDaytimeStandby =
            haulerIdleAtHome && !isNightOrDuskNow && operational;
          if (workerDaytimeStandby) {
            const det = deterministicUnit(spawnSeed, 1, 821);
            startActiveStandbySec = 22 + det * 12;
            startStandbyInspectTimer = 6.5 + det * 3.0;
            startStandbyInspectAtPile = buildingStoredUnits(assignedBuilding) > 0;
          } else if (haulerDaytimeStandby) {
            const det = deterministicUnit(spawnSeed, 1, 829);
            startActiveStandbySec = 22 + det * 12;
            startStandbyInspectAtPile = true;
          }
          startSleeping =
            (des.kind === 'WORK_BUILDING' && paused && !workerDaytimeStandby) ||
            (haulerIdleAtHome && !haulerDaytimeStandby);
          startStationIdx = sources.length > 0 ? slotIdx % sources.length : 0;
          const baseSt = startSleeping
            ? yard.standbyPorch
            : workerDaytimeStandby
              ? startStandbyInspectAtPile
                ? yard.pile
                : yard.standbyPorch
              : haulerDaytimeStandby
                ? yard.sources[0]!
                : (sources[startStationIdx] ?? yard.sources[0]!);
          let spotX = baseSt.x;
          let spotZ = baseSt.z;
          if ((startSleeping || workerDaytimeStandby) && slotIdx > 0) {
            const altX = isWorldPointInsideBuildingPlot(
              assignedBuilding,
              baseSt.x + 0.44,
              baseSt.z,
              0.2,
            )
              ? baseSt.x + 0.44
              : isWorldPointInsideBuildingPlot(assignedBuilding, baseSt.x - 0.44, baseSt.z, 0.2)
                ? baseSt.x - 0.44
                : baseSt.x;
            spotX = altX;
          }
          sx = spotX;
          sz = spotZ;
          facingY = Math.atan2(baseSt.lookX - sx, baseSt.lookZ - sz);
          startInsidePlot = des.kind === 'WORK_BUILDING';
          startArrived = true;
          poseKey = plotPoseKeyFor(assignedBuilding);
          if (des.kind === 'WORK_BUILDING') {
            startSubstate = paused ? 'STANDBY_PORCH' : 'GATHER_WORK';
            startToolsVisible = !paused;
          } else if (haulerIdleAtHome) {
            startSubstate = 'STANDBY_PORCH';
          }
          }
        } else if (
          des.kind === 'BUILD_CONSTRUCTION' &&
          assignedBuilding &&
          assignedBuilding.builderArrived !== false
        ) {
          const perim = getConstructionPerimeterStations(state, assignedBuilding);
          const slotIdx = des.workerSlotIndex ?? 0;
          startStationIdx = perim.length > 0 ? slotIdx % perim.length : 0;
          const st0 = perim[startStationIdx] ?? perim[0]!;
          startConstructionStation = st0;
          sx = st0.x;
          sz = st0.z;
          facingY = Math.atan2(st0.lookX - sx, st0.lookZ - sz);
          startArrived = true;
          poseKey = plotPoseKeyFor(assignedBuilding);
        } else if (
          des.kind === 'BUILD_CONSTRUCTION' &&
          !assignedBuilding &&
          des.targetCoord
        ) {
          sx = (des.targetCoord.col + 0.5) * CELL_WORLD_SIZE;
          sz = (des.targetCoord.row + 0.5) * CELL_WORLD_SIZE;
          facingY = Math.atan2(des.lookAtX - sx, des.lookAtZ - sz);
          startArrived = true;
        } else if (des.kind === 'IDLE_ROAM' && initialIdleAnchors.length > 0) {
          chosenAnchor = this.selectSpacedInitialAnchor(
            initialIdleAnchors,
            placedInitialIdlePositions,
          );
          if (chosenAnchor) {
            sx = chosenAnchor.x;
            sz = chosenAnchor.z;
            facingY = chosenAnchor.facingY;
            placedInitialIdlePositions.push({ x: sx, z: sz });
          } else {
            const angle = (initialIdleCounter * 2.39996) % (Math.PI * 2);
            const r = 2.6 + (initialIdleCounter % 3) * 0.65;
            sx = (spawnCoord.col + 0.5) * CELL_WORLD_SIZE + Math.cos(angle) * r;
            sz = (spawnCoord.row + 0.5) * CELL_WORLD_SIZE + Math.sin(angle) * r;
            facingY = angle;
            placedInitialIdlePositions.push({ x: sx, z: sz });
          }
        } else {
          // Fallback if no distributed anchors exist
          const jitterX = (deterministicUnit(this.nextAgentSerial, i, 71) - 0.5) * 1.1;
          const jitterZ = (deterministicUnit(i, this.nextAgentSerial, 83) - 0.5) * 1.1;
          sx = (spawnCoord.col + 0.5) * CELL_WORLD_SIZE + jitterX;
          sz = (spawnCoord.row + 0.5) * CELL_WORLD_SIZE + jitterZ;
          facingY = deterministicUnit(this.nextAgentSerial, i, 97) * Math.PI * 2;
        }

        const serial = this.nextAgentSerial++;
        const agentId = `v_${serial}`;
        const seed = i * 137 + 19 + serial * 6;
        const identity = takeFreeIdentity(isMayor, seed);
        const personalScale = identity.heightScale;
        const strideCadenceFactor = identity.strideCadenceFactor;
        const strollRoll = deterministicUnit(identity.seed, 53, 953);
        const idleStrollStyle: IdleStrollStyle =
          identity.temperament === 'BRISK' && strollRoll < 0.42
            ? 'JAUNTY_SWING'
            : identity.temperament === 'COZY' && strollRoll < 0.36
              ? 'COZY_WRIST_TUCK'
              : strollRoll < 0.16
                ? 'CLASPS_BACK'
                : strollRoll < 0.30
                  ? 'BELT_HOOK'
                  : 'NORMAL';

        const resolvedModels = this.resolveModelIdsForAgent(
          des.role,
          des.kind,
          identity,
          des.workerSlotIndex ?? 0,
          avoidModelId,
          seed,
        );
        const modelId = resolvedModels.activeModelId;
        const preferredModelId = resolvedModels.preferredModelId;
        if (des.buildingId && (des.workerSlotIndex ?? 0) === 0) {
          preferredModelByBuilding.set(des.buildingId, preferredModelId);
        }
        const modelLoaded = this.isRealModelLoaded(modelId);
        const mesh = this.assets.instantiate(modelId);
        mesh.scale.setScalar(personalScale);
        routeVillagerMeshToDynamicShadow(mesh);
        const rig = captureArticulatedRig(mesh);
        const hasBuiltInHammer = rigHasNamedProp(mesh, 'Prop_Hammer');
        const hasBuiltInProp = rigHasAnyBuiltInProp(mesh);
        const poseBlender = createPoseBlender(rig);
        const shadowDisc = this.createContactShadowMesh();
        this.group.add(mesh);
        this.group.add(shadowDisc);
        const initGroundY = evaluateTerrainElevation(state.ponds, sx, sz, bounds);
        const slotIdxOffset = (des.workerSlotIndex ?? 0) > 0 ? 0.55 : 0;

        ag = {
          id: agentId,
          isMayor,
          identity,
          role: des.role,
          modelId,
          preferredModelId,
          modelLoaded,
          rig,
          poseBlender,
          shadowDisc,
          carryMesh: null,
          carryResource: null,
          carryLoaded: false,
          equippedToolMesh: null,
          equippedToolId: null,
          equippedToolLoaded: false,
          hasBuiltInHammer,
          hasBuiltInProp,
          wantsRoleToolsVisible: startToolsVisible,
          personalScale,
          strideCadenceFactor,
          idleStrollStyle,
          decisionStep: 0,
          memory: createVillagerMemory(),
          assignment: des,
          curX: sx,
          curZ: sz,
          facingY,
          curSpeed: 0,
          smoothedRoadMult: 1.0,
          yawVelocity: 0,
          lookAheadYaw: 0,
          prevWalkX: sx,
          prevWalkZ: sz,
          prevGroundY: initGroundY,
          smoothedSlopePitch: 0,
          path: [],
          waypoints: [],
          waypointCursor: 0,
          arrivedAtJob: startArrived,
          insidePlotLocked: startInsidePlot,
          lastPlotPoseKey: poseKey,
          workerSubstate: startSubstate,
          subPhaseTimer: 0,
          subPhaseDuration: 0,
          inspectAtWorkbench: false,
          roleToolsVisible: startToolsVisible,
          isSleepingSeated: startSleeping,
          sleepTimer: startSleeping ? 2.0 : 0,
          sleepZzzTimer: (i % 3) * 0.22,
          sleepZzzBeat: i % 3,
          activeStandbyRemainingSec: startActiveStandbySec,
          standbyInspectTimer: startStandbyInspectTimer,
          standbyInspectAtPile: startStandbyInspectAtPile,
          hadActiveWorkSinceSpawn:
            !startSleeping &&
            startActiveStandbySec <= 0 &&
            (des.kind === 'WORK_BUILDING' || des.kind === 'HAULER_STORAGE'),
          haulerAckTimer: 0,
          haulerAckLookX: sx,
          haulerAckLookZ: sz + 1,
          haulerAckBodyPauseSec: 0,
          haulerAckPartnerId: null,
          offDutyRoaming: false,
          dawnWakeDelaySec: 0,
          pendingDawnWake: false,
          workerCheerTimer: 0,
          workerCheerLookX: sx,
          workerCheerLookZ: sz + 1,
          meadowWaterEmitCooldown: 0,
          natureSpotGlintCount: 0,
          fenceGreetCooldown: 0,
          coworkerLookTimer: 0,
          coworkerLookAgentId: null,
          stationIndex: startStationIdx,
          stationDwellTimer:
            des.kind === 'BUILD_CONSTRUCTION'
              ? 5.4 + deterministicUnit(seed, 0, 577) * 2.1
              : 3.5 + (i % 4) * 1.1,
          movingToStation: false,
          constructionStation: startConstructionStation,
          dynamicTargetX: null,
          dynamicTargetZ: null,
          dynamicLookX: sx,
          dynamicLookZ: sz + 1,
          shepherdNotifyCooldown: 0,
          haulerPolyline: null,
          haulerLegId: '',
          haulerDistAlong: 0,
          haulerVisualElapsed: 0,
          haulerNeedsInitialSnap: isInitialLoad && des.kind === 'HAULER_STORAGE',
          haulerReturningHome: false,
          haulerProducerCrouchSec: 0,
          readonlyVisitPhase: 'IDLE',
          readonlyVisitTargetId: null,
          readonlyVisitTimer: 1.5,
          waterPolyline: null,
          waterVisualElapsed: 0,
          waterBucketFilled: false,
          waterWellSplashFired: false,
          waterBarrelSplashFired: false,
          waterLastPhase: 'NONE',
          walkPhase: deterministicUnit(seed, i, 41) * Math.PI * 2,
          workPhaseClock: (i % 5) * 0.37 + slotIdxOffset,
          lastImpactBeatIndex: -1,
          wanderSeed: seed,
          attentionX: sx,
          attentionY: initGroundY + 1.18,
          attentionZ: sz + 1,
          hasAttentionTarget: false,
          attentionScanTimer: 0.08 + (i % 6) * 0.06,
          attentionHoldTimer: 0,
          attentionCuriosityTilt: 0,
          greetingKind: 'NONE',
          greetingTimer: 0,
          greetingDuration: PASSING_GREETING_DURATION_SEC,
          greetingCooldown: 2 + (i % 5) * 1.6,
          greetingTargetYaw: 0,
          greetingPartnerId: null,
          yieldTimer: 0,
          yieldCooldown: 0,
          yieldLookAgentId: null,
          yieldTargetX: sx,
          yieldTargetZ: sz,
          idleBehavior: des.kind === 'IDLE_ROAM' ? 'FIDGET' : 'STROLL',
          behaviorTimer: des.kind === 'IDLE_ROAM' ? 0.9 + (i % 4) * 0.75 : 0,
          behaviorDuration: des.kind === 'IDLE_ROAM' ? 2.5 : 0,
          fidgetKind:
            des.kind === 'IDLE_ROAM'
              ? pickPersonalityFidget(identity.temperament, seed)
              : 'LOOK_AROUND',
          pendingIdleGoal: null,
          reservedBenchKey: null,
          reservedBenchSlotKey: null,
          benchSubPhase: 'STEP_ON',
          chatPartnerId: null,
          chatThirdPartnerId: null,
          chatGroupIndex: 0,
          lastChatPartnerId: null,
          chatCooldown: 4 + (i % 5) * 2.2,
          chatLead: false,
          chatStyle: 'casual',
          chatEncounterId: 0,
          chatSpotX: sx,
          chatSpotZ: sz,
          chatHopPhase: 0,
          chatTurnDuration: 3.0,
          walkCompanionId: null,
          walkCompanionTimer: 0,
          walkCompanionLaneSign: 1,
          lastReactedEventId: 0,
          activeEventKind: null,
          eventLookX: sx,
          eventLookZ: sz + 1,
          wildlifeAdmireKind: null,
          wildlifeAdmireX: sx,
          wildlifeAdmireZ: sz + 1,
          wildlifeAdmireCooldown: 4 + (i % 4) * 2.5,
          hoverDwellSec: 0,
          hoverLingerSec: 0,
          hoverWasEngaged: false,
          dialogueLineIndex: seed % 12,
          dialogueCycleSec: 0,
          reactionWaveCycles: 0,
        };

        if (des.kind === 'BUILD_CONSTRUCTION') {
          if (assignedBuilding && !startArrived) {
            ag.assignment = this.resolveNearestJobApproach(state, ag, des, assignedBuilding);
          }
          this.syncBuilderTools(ag);
        } else if (
          des.kind === 'CHOP_TREE' ||
          des.kind === 'CLEAR_OBSTACLE' ||
          des.kind === 'FILL_POND'
        ) {
          ag.assignment = this.resolveNearestJobApproach(state, ag, des, undefined);
          this.setAgentRoleToolsVisible(ag, startToolsVisible);
          this.syncEquippedTool(ag, des.clearingToolId);
        } else if (des.kind === 'WORK_BUILDING') {
          if (
            assignedBuilding &&
            assignedBuilding.workerArrived !== false &&
            isWorkerSlotFetchingWater(assignedBuilding, des.workerSlotIndex ?? 0) &&
            assignedBuilding.waterTrip
          ) {
            const filled =
              assignedBuilding.waterTrip.phase === 'TO_FARM' ||
              assignedBuilding.waterTrip.legTotalSeconds -
                assignedBuilding.waterTrip.legElapsedSeconds <=
                WATER_WELL_FILL_PAUSE_SECONDS * 0.5;
            this.setAgentRoleToolsVisible(ag, false);
            this.syncEquippedTool(ag, 'tool_water_bucket');
            ag.waterBucketFilled = filled;
            this.setBucketWaterFillVisible(ag, filled);
          } else {
            this.syncWorkerActionTools(ag, false, startToolsVisible);
          }
        } else {
          this.setAgentRoleToolsVisible(ag, des.kind === 'IDLE_ROAM' ? ag.isMayor : startToolsVisible);
          this.syncEquippedTool(ag, des.clearingToolId);
        }

        // Stagger initial idle villager states so frame 1 looks naturally alive with zero clump!
        if (des.kind === 'IDLE_ROAM') {
          this.initializeStaggeredIdleState(
            ag,
            state,
            bounds,
            chosenAnchor,
            initialIdleCounter,
          );
          initialIdleCounter += 1;
        } else if (startSleeping) {
          this.writeSleepSeatedPose(ag.poseBlender.target, 0, ag);
          snapPoseToTarget(ag.poseBlender);
        } else if (startActiveStandbySec > 0) {
          writeActiveStandbyTidyPose(
            ag.poseBlender.target,
            0,
            ag.wanderSeed,
            startStandbyInspectAtPile,
          );
          snapPoseToTarget(ag.poseBlender);
        } else {
          this.writeCalmIdlePose(ag.poseBlender.target, 0, ag, false);
          snapPoseToTarget(ag.poseBlender);
        }

        this.updateAgentGrounding(
          ag,
          state,
          bounds,
          0,
          startSleeping
            ? 1.24
            : ag.assignment.kind === 'IDLE_ROAM' &&
                ag.idleBehavior === 'SIT_BENCH' &&
                ag.benchSubPhase === 'SEATED'
              ? 1.06
              : 1,
        );
      } else {
        const prevAssignment = ag.assignment;
        const prevKind = prevAssignment.kind;
        const prevBuildingId = prevAssignment.buildingId;
        const prevClearingId = prevAssignment.clearingTargetId;
        const sameJob =
          prevKind === des.kind &&
          (des.kind === 'IDLE_ROAM' ||
            (des.buildingId !== null &&
              (prevBuildingId === des.buildingId ||
                prevAssignment.buildingSlotSig === des.buildingSlotSig)) ||
            (des.clearingTargetId !== null && prevClearingId === des.clearingTargetId));

        const desiredModels = this.resolveModelIdsForAgent(
          des.role,
          des.kind,
          ag.identity,
          des.workerSlotIndex ?? 0,
          avoidModelId,
          ag.wanderSeed,
        );
        ag.preferredModelId = desiredModels.preferredModelId;
        if (des.buildingId && (des.workerSlotIndex ?? 0) === 0) {
          preferredModelByBuilding.set(des.buildingId, desiredModels.preferredModelId);
        }
        if (ag.role !== des.role || ag.modelId !== desiredModels.activeModelId) {
          this.swapAgentModel(
            ag,
            des.role,
            des.kind,
            des.workerSlotIndex ?? 0,
            avoidModelId,
          );
        }

        if (!sameJob) {
          // Cleanly release bench or chat state if leaving IDLE_ROAM or off-duty roaming
          let leavingBenchApproach: GridCoord | null = null;
          if (ag.offDutyRoaming) {
            leavingBenchApproach = this.exitOffDutyRoaming(ag);
          } else if (prevKind === 'IDLE_ROAM' && des.kind !== 'IDLE_ROAM') {
            if (ag.idleBehavior === 'SIT_BENCH' && ag.benchSubPhase === 'SEATED') {
              leavingBenchApproach = ag.pendingIdleGoal?.approachCoord ?? null;
            }
            this.resetIdleFsm(ag);
          }
          ag.path = [];
          ag.waypoints = [];
          ag.waypointCursor = 0;
          ag.arrivedAtJob = false;
          ag.insidePlotLocked = false;
          ag.movingToStation = false;
          ag.constructionStation = null;
          ag.workerSubstate = 'COMMUTING_TO_POST';
          ag.subPhaseTimer = 0;
          ag.subPhaseDuration = 0;
          ag.inspectAtWorkbench = false;
          ag.workerCheerTimer = 0;
          ag.haulerAckBodyPauseSec = 0;
          ag.haulerAckPartnerId = null;
          ag.dawnWakeDelaySec = 0;
          this.resetSleepState(ag);
          ag.stationIndex = des.workerSlotIndex ?? 0;
          ag.stationDwellTimer =
            des.kind === 'BUILD_CONSTRUCTION'
              ? 5.4 + deterministicUnit(ag.wanderSeed, 0, 577) * 2.1
              : 4.5;
          ag.dynamicTargetX = null;
          ag.dynamicTargetZ = null;
          ag.workPhaseClock = 0;
          ag.lastImpactBeatIndex = -1;
          ag.haulerPolyline = null;
          ag.haulerLegId = '';
          ag.haulerDistAlong = 0;
          ag.haulerNeedsInitialSnap = false;
          ag.haulerReturningHome = false;
          ag.haulerProducerCrouchSec = 0;
          ag.waterPolyline = null;
          ag.waterVisualElapsed = 0;
          ag.waterBucketFilled = false;
          ag.waterWellSplashFired = false;
          ag.waterBarrelSplashFired = false;
          ag.waterLastPhase = 'NONE';

          const resolvedDes = this.resolveNearestJobApproach(state, ag, des, assignedBuilding);
          ag.assignment = resolvedDes;

          if (resolvedDes.kind !== 'HAULER_STORAGE') {
            this.clearCarryLoad(ag);
          }

          if (resolvedDes.kind === 'BUILD_CONSTRUCTION') {
            this.syncBuilderTools(ag);
          } else {
            // Hide built-in role hand props while commuting (keep Mayor scroll only when strolling idle)
            this.setAgentRoleToolsVisible(ag, resolvedDes.kind === 'IDLE_ROAM' ? ag.isMayor : false);
            this.syncEquippedTool(ag, resolvedDes.clearingToolId);
          }

          if (resolvedDes.kind === 'IDLE_ROAM') {
            this.resetIdleFsm(ag);
            ag.idleBehavior = 'STROLL';
            ag.behaviorTimer = 0;
            if (!isInitialLoad) {
              const prevB = prevBuildingId ? getBuildingById(state, prevBuildingId) : undefined;
              this.planExitToScenicIdleGoal(state, bounds, ag, prevB, isNightOrDuskNow);
            }
          } else if (
            !isInitialLoad &&
            (resolvedDes.kind === 'WORK_BUILDING' ||
              resolvedDes.kind === 'BUILD_CONSTRUCTION' ||
              resolvedDes.kind === 'CHOP_TREE' ||
              resolvedDes.kind === 'CLEAR_OBSTACLE' ||
              resolvedDes.kind === 'FILL_POND') &&
            resolvedDes.targetCoord
          ) {
            const prevB = prevBuildingId ? getBuildingById(state, prevBuildingId) : undefined;
            this.planCommutePath(state, ag, resolvedDes.targetCoord, prevB);
            if (leavingBenchApproach) {
              ag.waypoints.unshift({
                x: (leavingBenchApproach.col + 0.5) * CELL_WORLD_SIZE,
                z: (leavingBenchApproach.row + 0.5) * CELL_WORLD_SIZE,
              });
            }
          }

          // On initial town sync/switch, snap already-arrived assigned workers straight into their plot
          if (
            isInitialLoad &&
            assignedBuilding &&
            des.kind === 'WORK_BUILDING' &&
            assignedBuilding.workerArrived !== false
          ) {
            const slotIdx = des.workerSlotIndex ?? 0;
            const activeWaterSample =
              isWorkerSlotFetchingWater(assignedBuilding, slotIdx) && assignedBuilding.waterTrip
                ? computeInitialWaterTripWorldSample(
                    state,
                    assignedBuilding,
                    assignedBuilding.waterTrip,
                  )
                : null;
            if (activeWaterSample) {
              this.resetSleepState(ag);
              ag.curX = activeWaterSample.x;
              ag.curZ = activeWaterSample.z;
              ag.prevWalkX = activeWaterSample.x;
              ag.prevWalkZ = activeWaterSample.z;
              ag.facingY = activeWaterSample.facingY;
              ag.insidePlotLocked = false;
              ag.arrivedAtJob = true;
              ag.lastPlotPoseKey = plotPoseKeyFor(assignedBuilding);
              ag.workerSubstate = 'GATHER_WORK';
              this.setAgentRoleToolsVisible(ag, false);
              this.syncEquippedTool(ag, 'tool_water_bucket');
              ag.waterBucketFilled = activeWaterSample.bucketFilled;
              this.setBucketWaterFillVisible(ag, activeWaterSample.bucketFilled);
              this.updateAgentGrounding(ag, state, bounds, 0);
            } else {
            const yard = getBuildingYardStations(assignedBuilding);
            const sources = getActiveBuildingSources(assignedBuilding);
            const { paused, pausedByHunger } = isBuildingWorkerPaused(
              state,
              assignedBuilding,
              slotIdx,
            );
            const daytimeStandby =
              paused &&
              !isNightOrDuskNow &&
              !pausedByHunger &&
              isBuildingOperational(assignedBuilding);
            if (daytimeStandby) {
              this.resetSleepState(ag);
              this.seedWorkerDaytimeStandby(ag, assignedBuilding, pausedByHunger, isNightOrDuskNow);
              const stStandby = ag.standbyInspectAtPile ? yard.pile : yard.standbyPorch;
              ag.curX = stStandby.x;
              ag.curZ = stStandby.z;
              ag.facingY = Math.atan2(stStandby.lookX - stStandby.x, stStandby.lookZ - stStandby.z);
              ag.insidePlotLocked = true;
              ag.arrivedAtJob = true;
              ag.lastPlotPoseKey = plotPoseKeyFor(assignedBuilding);
              ag.workerSubstate = 'STANDBY_PORCH';
              this.syncWorkerActionTools(ag, false, false);
              writeActiveStandbyTidyPose(
                ag.poseBlender.target,
                0,
                ag.wanderSeed,
                ag.standbyInspectAtPile,
              );
              snapPoseToTarget(ag.poseBlender);
              this.updateAgentGrounding(ag, state, bounds, 0);
            } else {
              const st0 = paused ? yard.standbyPorch : (sources[0] ?? yard.sources[0]!);
              ag.curX = st0.x;
              ag.curZ = st0.z;
              ag.facingY = Math.atan2(st0.lookX - st0.x, st0.lookZ - st0.z);
              ag.insidePlotLocked = true;
              ag.arrivedAtJob = true;
              ag.lastPlotPoseKey = plotPoseKeyFor(assignedBuilding);
              ag.workerSubstate = paused ? 'STANDBY_PORCH' : 'GATHER_WORK';
              this.syncWorkerActionTools(ag, false, !paused);
              if (paused) {
                ag.activeStandbyRemainingSec = 0;
                ag.isSleepingSeated = true;
                ag.sleepTimer = 2.0;
                ag.sleepZzzTimer = 0.25 + deterministicUnit(ag.wanderSeed, i, 617) * 0.8;
                this.writeSleepSeatedPose(ag.poseBlender.target, 0, ag);
                snapPoseToTarget(ag.poseBlender);
                this.updateAgentGrounding(ag, state, bounds, 0, 1.24);
              } else {
                ag.activeStandbyRemainingSec = 0;
                this.resetSleepState(ag);
                this.updateAgentGrounding(ag, state, bounds, 0);
              }
            }
            }
          } else if (
            isInitialLoad &&
            assignedBuilding &&
            des.kind === 'HAULER_STORAGE' &&
            assignedBuilding.workerArrived !== false
          ) {
            ag.arrivedAtJob = true;
            ag.haulerNeedsInitialSnap = true;
            ag.lastPlotPoseKey = plotPoseKeyFor(assignedBuilding);
            const operational = isBuildingOperational(assignedBuilding);
            const haulerIdleAtHome =
              !assignedBuilding.haulerTrip && (!this.readOnly || !operational);
            if (haulerIdleAtHome) {
              const yard = getBuildingYardStations(assignedBuilding);
              if (!isNightOrDuskNow && operational) {
                this.resetSleepState(ag);
                this.seedHaulerDaytimeStandby(ag, assignedBuilding, false, isNightOrDuskNow);
                const apronSpot = yard.sources[0]!;
                ag.curX = apronSpot.x;
                ag.curZ = apronSpot.z;
                ag.facingY = Math.atan2(
                  apronSpot.lookX - apronSpot.x,
                  apronSpot.lookZ - apronSpot.z,
                );
                ag.workerSubstate = 'STANDBY_PORCH';
                writeActiveStandbyTidyPose(ag.poseBlender.target, 0, ag.wanderSeed, true);
                snapPoseToTarget(ag.poseBlender);
                this.updateAgentGrounding(ag, state, bounds, 0);
              } else {
                const sleepSpot = yard.standbyPorch;
                ag.curX = sleepSpot.x;
                ag.curZ = sleepSpot.z;
                ag.facingY = Math.atan2(
                  sleepSpot.lookX - sleepSpot.x,
                  sleepSpot.lookZ - sleepSpot.z,
                );
                ag.workerSubstate = 'STANDBY_PORCH';
                ag.activeStandbyRemainingSec = 0;
                ag.isSleepingSeated = true;
                ag.sleepTimer = 2.0;
                ag.sleepZzzTimer = 0.25 + deterministicUnit(ag.wanderSeed, i, 619) * 0.8;
                this.writeSleepSeatedPose(ag.poseBlender.target, 0, ag);
                snapPoseToTarget(ag.poseBlender);
                this.updateAgentGrounding(ag, state, bounds, 0, 1.24);
              }
            }
          } else if (
            isInitialLoad &&
            (ag.assignment.kind === 'WORK_BUILDING' ||
              ag.assignment.kind === 'BUILD_CONSTRUCTION') &&
            ag.assignment.targetCoord
          ) {
            this.planCommutePath(state, ag, ag.assignment.targetCoord);
          }
        } else if (assignedBuilding && des.kind === 'WORK_BUILDING') {
          ag.assignment = des;
          // If the player moved or upgraded/rotated this worker's building:
          // walk smoothly inside the plot if still within bounds, or release plot lock to walk over!
          const nextPoseKey = plotPoseKeyFor(assignedBuilding);
          if (ag.offDutyRoaming) {
            // Preserve off-duty roam position with zero teleport; clear cached plot pose so clock-in walks to new plot
            if (ag.lastPlotPoseKey !== nextPoseKey) {
              ag.lastPlotPoseKey = '';
            }
          } else if (ag.insidePlotLocked && ag.lastPlotPoseKey !== nextPoseKey) {
            const { paused } = isBuildingWorkerPaused(
              state,
              assignedBuilding,
              des.workerSlotIndex ?? 0,
            );
            this.resetSleepState(ag);
            if (isWorldPointInsideBuildingPlot(assignedBuilding, ag.curX, ag.curZ, 0.2)) {
              ag.stationIndex = des.workerSlotIndex ?? 0;
              ag.movingToStation = true;
              ag.subPhaseTimer = 0;
              ag.subPhaseDuration = 0;
              ag.inspectAtWorkbench = false;
              ag.workerSubstate = paused ? 'STANDBY_PORCH' : 'TO_SOURCE';
              this.syncWorkerActionTools(ag, false, !paused);
              this.clearCarryLoad(ag);
              ag.dynamicTargetX = null;
              ag.dynamicTargetZ = null;
              ag.lastPlotPoseKey = nextPoseKey;
            } else {
              ag.insidePlotLocked = false;
              ag.arrivedAtJob = false;
              ag.waypoints = [];
              ag.path = [];
              ag.waypointCursor = 0;
              ag.movingToStation = false;
              ag.subPhaseTimer = 0;
              ag.subPhaseDuration = 0;
              ag.inspectAtWorkbench = false;
              ag.workerSubstate = 'COMMUTING_TO_POST';
              this.setAgentRoleToolsVisible(ag, false);
              this.clearCarryLoad(ag);
              ag.dynamicTargetX = null;
              ag.dynamicTargetZ = null;
              ag.lastPlotPoseKey = '';
            }
          } else if (ag.workerSubstate === 'COMMUTING_TO_POST' && !ag.insidePlotLocked) {
            this.setAgentRoleToolsVisible(ag, false);
          }
        } else if (des.kind === 'BUILD_CONSTRUCTION') {
          this.syncBuilderTools(ag);
          if (assignedBuilding) {
            const nextPoseKey = plotPoseKeyFor(assignedBuilding);
            const movedOrReset =
              assignedBuilding.builderArrived === false &&
              ag.arrivedAtJob &&
              ag.lastPlotPoseKey !== nextPoseKey;
            const curSt = ag.constructionStation;
            const curStillValid =
              curSt !== null &&
              !movedOrReset &&
              (ag.lastPlotPoseKey === '' || ag.lastPlotPoseKey === nextPoseKey) &&
              isWalkableForVillager(
                state,
                Math.floor(curSt.z / CELL_WORLD_SIZE),
                Math.floor(curSt.x / CELL_WORLD_SIZE),
              );
            if (curStillValid && curSt) {
              ag.assignment = {
                ...des,
                targetCoord: {
                  row: Math.floor(curSt.z / CELL_WORLD_SIZE),
                  col: Math.floor(curSt.x / CELL_WORLD_SIZE),
                },
                lookAtX: curSt.lookX,
                lookAtZ: curSt.lookZ,
              };
            } else {
              if (movedOrReset) {
                ag.arrivedAtJob = false;
                ag.movingToStation = false;
                ag.lastPlotPoseKey = '';
              }
              ag.waypoints = [];
              ag.path = [];
              ag.waypointCursor = 0;
              ag.assignment = this.resolveNearestJobApproach(state, ag, des, assignedBuilding);
            }
          } else {
            ag.assignment = des;
          }
        } else if (
          des.kind === 'CHOP_TREE' ||
          des.kind === 'CLEAR_OBSTACLE' ||
          des.kind === 'FILL_POND'
        ) {
          const prevTarget = prevAssignment.targetCoord;
          const prevStillWalkable =
            prevTarget !== null && isWalkableForVillager(state, prevTarget.row, prevTarget.col);
          if (prevStillWalkable && prevTarget) {
            ag.assignment = {
              ...des,
              targetCoord: prevTarget,
            };
          } else {
            ag.waypoints = [];
            ag.path = [];
            ag.waypointCursor = 0;
            ag.assignment = this.resolveNearestJobApproach(state, ag, des, undefined);
          }
          this.syncEquippedTool(ag, des.clearingToolId);
        } else if (des.kind !== 'WORK_BUILDING') {
          ag.assignment = des;
          if (
            des.kind === 'HAULER_STORAGE' &&
            assignedBuilding &&
            assignedBuilding.workerArrived === false &&
            ag.arrivedAtJob &&
            ag.lastPlotPoseKey !== plotPoseKeyFor(assignedBuilding)
          ) {
            if (ag.offDutyRoaming) {
              this.exitOffDutyRoaming(ag);
            }
            ag.arrivedAtJob = false;
            ag.waypoints = [];
            ag.path = [];
            ag.waypointCursor = 0;
            ag.lastPlotPoseKey = '';
          }
          if (des.kind === 'IDLE_ROAM' && ag.isMayor) {
            this.setAgentRoleToolsVisible(ag, true);
          }
          if (!ag.offDutyRoaming) {
            this.syncEquippedTool(ag, des.clearingToolId);
          }
        }
      }
      nextAgents.push(ag);
    }

    this.agents = nextAgents;
    this.validateActiveHandoffAgents(state);
  }

  private collectInitialIdleAnchors(
    state: TownState,
    bounds: MicroBounds,
    thBuilding: PlacedBuilding | undefined,
  ): InitialIdleAnchor[] {
    const buckets: Record<InitialIdleAnchor['category'], InitialIdleAnchor[]> = {
      COTTAGE: [],
      BENCH: [],
      PATH: [],
      POND: [],
      PLAZA: [],
      MEADOW: [],
    };
    const seenCells = new Set<string>();
    const addCellOnce = (
      cat: InitialIdleAnchor['category'],
      r: number,
      c: number,
      facingY: number,
      extra?: Partial<InitialIdleAnchor>,
    ): void => {
      const k = `${r}_${c}`;
      if (seenCells.has(k)) return;
      seenCells.add(k);
      buckets[cat].push({
        x: extra?.x ?? (c + 0.5) * CELL_WORLD_SIZE,
        z: extra?.z ?? (r + 0.5) * CELL_WORLD_SIZE,
        facingY,
        category: cat,
        benchKey: extra?.benchKey,
        benchApproach: extra?.benchApproach,
        lookAtX: extra?.lookAtX,
        lookAtZ: extra?.lookAtZ,
      });
    };

    // 1. Cottage front yards
    for (const tile of state.tiles) {
      const b = tile.building;
      if (!b || b.type !== 'COTTAGE') continue;
      const front = findBuildingPickupCoord(state, b);
      const bCx = (b.microCol + buildingFootprintWidth(b) * 0.5) * CELL_WORLD_SIZE;
      const bCz = (b.microRow + buildingFootprintHeight(b) * 0.5) * CELL_WORLD_SIZE;
      if (isWalkableForVillager(state, front.row, front.col)) {
        const yaw = Math.atan2(
          (front.col + 0.5) * CELL_WORLD_SIZE - bCx,
          (front.row + 0.5) * CELL_WORLD_SIZE - bCz,
        );
        addCellOnce('COTTAGE', front.row, front.col, yaw);
      }
    }

    // 2. Placed WOOD_BENCH seats (anchor keys only — never double-counts 2nd subunit cell)
    for (const [key, pType] of Object.entries(state.paths)) {
      if (pType !== 'WOOD_BENCH') continue;
      const coord = parsePathKey(key);
      if (!coord) continue;
      const resolved = getResolvedPathAt(state, coord.row, coord.col);
      if (!resolved || resolved.anchorRow !== coord.row || resolved.anchorCol !== coord.col) {
        continue;
      }
      const geom = computeBenchGeometry(state, coord.row, coord.col, resolved.rotated);
      if (!geom.approachCoord) continue;
      buckets.BENCH.push({
        x: geom.seatX,
        z: geom.seatZ,
        facingY: geom.seatFacingY,
        category: 'BENCH',
        benchKey: key,
        benchApproach: geom.approachCoord,
      });
    }

    // 3. Player-laid DIRT_PATH & COBBLE_PATH tiles
    const roadKeys = Object.keys(state.paths).filter(
      (k) => state.paths[k] === 'DIRT_PATH' || state.paths[k] === 'COBBLE_PATH',
    );
    const roadStep = Math.max(1, Math.floor(roadKeys.length / 18));
    for (let idx = 0; idx < roadKeys.length; idx += roadStep) {
      const coord = parsePathKey(roadKeys[idx]!);
      if (!coord || !isWalkableForVillager(state, coord.row, coord.col)) continue;
      const yaw = deterministicUnit(coord.col, coord.row, 131) * Math.PI * 2;
      addCellOnce('PATH', coord.row, coord.col, yaw);
    }

    // 4. Pond shoreline cells
    for (const pond of state.ponds) {
      if (pond.clearingJob || pond.cells.length === 0) continue;
      let pcx = 0;
      let pcz = 0;
      for (const c of pond.cells) {
        pcx += (c.col + 0.5) * CELL_WORLD_SIZE;
        pcz += (c.row + 0.5) * CELL_WORLD_SIZE;
      }
      pcx /= pond.cells.length;
      pcz /= pond.cells.length;

      const pondSet = new Set(pond.cells.map((c) => `${c.row}_${c.col}`));
      let addedForPond = 0;
      for (const c of pond.cells) {
        for (const [dr, dc] of [
          [1, 0],
          [0, 1],
          [-1, 0],
          [0, -1],
        ] as const) {
          const r = c.row + dr;
          const col = c.col + dc;
          if (pondSet.has(`${r}_${col}`)) continue;
          if (!isWalkableForVillager(state, r, col)) continue;
          const yaw = Math.atan2(
            pcx - (col + 0.5) * CELL_WORLD_SIZE,
            pcz - (r + 0.5) * CELL_WORLD_SIZE,
          );
          addCellOnce('POND', r, col, yaw, { lookAtX: pcx, lookAtZ: pcz });
          addedForPond += 1;
          if (addedForPond >= 4) break;
        }
        if (addedForPond >= 4) break;
      }
    }

    // 5. Town Hall plaza perimeter (radius 2.7..4.5u — NOT stacked on one doorstep!)
    const thCx = thBuilding
      ? (thBuilding.microCol + buildingFootprintWidth(thBuilding) * 0.5) * CELL_WORLD_SIZE
      : ((bounds.grassMinMicroCol + bounds.grassMaxMicroCol + 1) * 0.5) * CELL_WORLD_SIZE;
    const thCz = thBuilding
      ? (thBuilding.microRow + buildingFootprintHeight(thBuilding) * 0.5) * CELL_WORLD_SIZE
      : ((bounds.grassMinMicroRow + bounds.grassMaxMicroRow + 1) * 0.5) * CELL_WORLD_SIZE;

    for (let step = 0; step < 24; step += 1) {
      const ang = (step / 24) * Math.PI * 2 + 0.25;
      const rad = 2.7 + (step % 3) * 0.75;
      const c = Math.floor((thCx + Math.cos(ang) * rad) / CELL_WORLD_SIZE);
      const r = Math.floor((thCz + Math.sin(ang) * rad) / CELL_WORLD_SIZE);
      if (!isWalkableForVillager(state, r, c)) continue;
      const dist = Math.hypot(
        (c + 0.5) * CELL_WORLD_SIZE - thCx,
        (r + 0.5) * CELL_WORLD_SIZE - thCz,
      );
      if (dist < 2.5 || dist > 4.6) continue;
      addCellOnce('PLAZA', r, c, ang + Math.PI * 0.5);
    }

    // 6. Walkable open meadow spots around the town (step-2 aligned 1.0u spacing)
    const spanR = Math.max(1, Math.floor((bounds.grassMaxMicroRow - bounds.grassMinMicroRow) / 2) + 1);
    const spanC = Math.max(1, Math.floor((bounds.grassMaxMicroCol - bounds.grassMinMicroCol) / 2) + 1);
    for (let tries = 0; tries < 42; tries += 1) {
      const r =
        bounds.grassMinMicroRow +
        Math.floor(deterministicUnit(tries, 17, 709) * spanR) * 2;
      const c =
        bounds.grassMinMicroCol +
        Math.floor(deterministicUnit(29, tries, 823) * spanC) * 2;
      if (!isWalkableForVillager(state, r, c)) continue;
      const yaw = deterministicUnit(c, r, 911) * Math.PI * 2;
      addCellOnce('MEADOW', r, c, yaw);
    }

    // Interleave categories so villages feel inhabited everywhere rather than in one bucket
    const order: readonly InitialIdleAnchor['category'][] = [
      'COTTAGE',
      'BENCH',
      'PATH',
      'POND',
      'PLAZA',
      'MEADOW',
    ];
    const interleaved: InitialIdleAnchor[] = [];
    const maxLen = Math.max(...order.map((cat) => buckets[cat].length));
    for (let k = 0; k < maxLen; k += 1) {
      for (const cat of order) {
        const item = buckets[cat][k];
        if (item) interleaved.push(item);
      }
    }
    return interleaved;
  }

  private selectSpacedInitialAnchor(
    anchors: readonly InitialIdleAnchor[],
    placed: readonly { readonly x: number; readonly z: number }[],
  ): InitialIdleAnchor | null {
    for (const minSpacing of [INITIAL_IDLE_MIN_SPACING, 1.55, 0.95, 0]) {
      for (const a of anchors) {
        if (a.category === 'BENCH' && a.benchKey && this.occupiedBenches.has(a.benchKey)) {
          continue;
        }
        let ok = true;
        for (const p of placed) {
          if (Math.hypot(a.x - p.x, a.z - p.z) < minSpacing) {
            ok = false;
            break;
          }
        }
        if (ok) return a;
      }
    }
    return null;
  }

  private initializeStaggeredIdleState(
    ag: LiveVillagerAgent,
    state: TownState,
    bounds: MicroBounds,
    anchor: InitialIdleAnchor | null,
    idleIndex: number,
  ): void {
    const det = deterministicUnit(ag.wanderSeed, idleIndex, 353);

    if (
      anchor?.category === 'BENCH' &&
      anchor.benchKey &&
      anchor.benchApproach &&
      !this.occupiedBenches.has(`${anchor.benchKey}#0`)
    ) {
      const benchCoord = parsePathKey(anchor.benchKey);
      const resolvedBench = benchCoord
        ? getResolvedPathAt(state, benchCoord.row, benchCoord.col)
        : null;
      const seatGeom = benchCoord
        ? computeSharedBenchSeatGeometry(
            state,
            benchCoord.row,
            benchCoord.col,
            resolvedBench?.rotated ?? false,
            0,
          )
        : null;
      const slotKey = `${anchor.benchKey}#0`;
      this.reserveBenchSlot(ag, anchor.benchKey, slotKey);
      ag.idleBehavior = 'SIT_BENCH';
      ag.benchSubPhase = 'SEATED';
      ag.behaviorDuration = 7.5 + det * 6.5;
      ag.behaviorTimer = ag.behaviorDuration;
      ag.curX = seatGeom?.seatX ?? anchor.x;
      ag.curZ = seatGeom?.seatZ ?? anchor.z;
      ag.facingY = seatGeom?.seatFacingY ?? anchor.facingY;
      ag.pendingIdleGoal = {
        kind: 'BENCH',
        benchKey: anchor.benchKey,
        benchSlotKey: slotKey,
        benchSeatIndex: 0,
        seatX: ag.curX,
        seatZ: ag.curZ,
        seatFacingY: ag.facingY,
        approachCoord: seatGeom?.approachCoord ?? anchor.benchApproach,
      };
      this.writeBenchSitPose(ag.poseBlender.target, 0, ag);
      snapPoseToTarget(ag.poseBlender);
      return;
    }

    if (
      anchor?.category === 'POND' &&
      anchor.lookAtX !== undefined &&
      anchor.lookAtZ !== undefined &&
      idleIndex % 3 === 0
    ) {
      ag.idleBehavior = 'WATCH_POND';
      ag.behaviorDuration = 4.0 + det * 3.0;
      ag.behaviorTimer = ag.behaviorDuration;
      ag.pendingIdleGoal = {
        kind: 'POND',
        lookAtX: anchor.lookAtX,
        lookAtZ: anchor.lookAtZ,
      };
      this.writeWatchPondPose(ag.poseBlender.target, 0, ag);
      snapPoseToTarget(ag.poseBlender);
      return;
    }

    // Half of remaining idle villagers begin immediately mid-stroll; the rest pause/fidget!
    if (idleIndex % 2 === 0) {
      ag.idleBehavior = 'STROLL';
      ag.behaviorTimer = 0;
      const goal = this.pickScenicIdleGoal(state, bounds, ag, false);
      if (goal) {
        ag.pendingIdleGoal = goal.goal;
        this.planPathTo(state, ag, goal.destCoord);
        if (ag.waypoints.length > 0) {
          const wp = ag.waypoints[0]!;
          ag.facingY = Math.atan2(wp.x - ag.curX, wp.z - ag.curZ);
          ag.curSpeed = 1.05;
          this.writeLocomotionPose(ag.poseBlender.target, ag, 1.30);
          snapPoseToTarget(ag.poseBlender);
          return;
        }
      }
    }

    ag.idleBehavior = 'FIDGET';
    ag.fidgetKind = pickPersonalityFidget(ag.identity.temperament, ag.wanderSeed + idleIndex * 11);
    ag.behaviorDuration = 1.4 + det * 3.2;
    ag.behaviorTimer = ag.behaviorDuration;
    this.writeFidgetPose(ag.poseBlender.target, 0, ag);
    snapPoseToTarget(ag.poseBlender);
  }

  /**
   * Enforces zero double-tool overlap & zero tool-through-crate clipping:
   * - Built-in `Prop_*` role tools (`Tool_Socket` + `Forearm_L` `Prop_Chisel`) are visible ONLY
   *   when `ag.wantsRoleToolsVisible` is true AND neither a `Carry_Socket` load nor a dynamic
   *   `Tool_Socket` override (`tool_axe`, `tool_watering_can`, etc.) is active.
   * - Dynamic `Tool_Socket` overrides are also hidden whenever carrying a `Carry_Socket` load,
   *   and automatically restore when the carry load is cleared.
   */
  private refreshAgentPropHygiene(ag: LiveVillagerAgent): void {
    const hasCarry = ag.carryMesh !== null || ag.carryResource !== null;
    const hasDynamicTool = ag.equippedToolMesh !== null || ag.equippedToolId !== null;
    if (ag.equippedToolMesh) {
      ag.equippedToolMesh.visible = !hasCarry;
    }
    const effectiveBuiltInVisible = ag.wantsRoleToolsVisible && !hasCarry && !hasDynamicTool;
    ag.roleToolsVisible = effectiveBuiltInVisible;
    setBuiltInRoleToolsVisible(ag.rig, effectiveBuiltInVisible);
  }

  private setAgentRoleToolsVisible(ag: LiveVillagerAgent, visible: boolean): void {
    ag.wantsRoleToolsVisible = visible;
    this.refreshAgentPropHygiene(ag);
  }

  private syncBuilderTools(ag: LiveVillagerAgent): void {
    if (ag.hasBuiltInHammer) {
      this.setAgentRoleToolsVisible(ag, true);
      this.syncEquippedTool(ag, null);
    } else {
      // Hide built-in Prop_Handsaw / Prop_* on fallback rig and equip tool_hammer
      this.setAgentRoleToolsVisible(ag, false);
      this.syncEquippedTool(ag, 'tool_hammer');
    }
  }

  private isRealModelLoaded(modelId: string): boolean {
    const fn = (this.assets as { hasRealTemplate?: (id: string) => boolean }).hasRealTemplate;
    if (typeof fn === 'function') {
      return fn.call(this.assets, modelId);
    }
    return !DEFERRED_VARIANT_MODEL_SET.has(modelId);
  }

  private swapAgentModel(
    ag: LiveVillagerAgent,
    nextRole: VillagerRole,
    nextKind: AssignmentKind = ag.assignment.kind,
    workerSlotIndex: number = ag.assignment.workerSlotIndex ?? 0,
    avoidModelId: string | null = null,
  ): void {
    const resolvedAvoid =
      avoidModelId ??
      this.resolveAvoidModelForBuildingSibling(ag.assignment.buildingId, ag.id, workerSlotIndex);
    const resolved = this.resolveModelIdsForAgent(
      nextRole,
      nextKind,
      ag.identity,
      workerSlotIndex,
      resolvedAvoid,
      ag.wanderSeed,
    );
    const nextModelId = resolved.activeModelId;
    const prevPos = ag.rig.root.position.clone();
    const prevRotY = ag.rig.root.rotation.y;
    this.group.remove(ag.rig.root);

    const mesh = this.assets.instantiate(nextModelId);
    mesh.scale.setScalar(ag.personalScale);
    routeVillagerMeshToDynamicShadow(mesh);
    mesh.position.copy(prevPos);
    mesh.rotation.y = prevRotY;
    this.group.add(mesh);

    ag.role = nextRole;
    ag.modelId = nextModelId;
    ag.preferredModelId = resolved.preferredModelId;
    ag.modelLoaded = this.isRealModelLoaded(nextModelId);
    ag.rig = captureArticulatedRig(mesh);
    ag.hasBuiltInHammer = rigHasNamedProp(mesh, 'Prop_Hammer');
    ag.hasBuiltInProp = rigHasAnyBuiltInProp(mesh);
    rebindPoseBlenderRig(ag.poseBlender, ag.rig);

    if (ag.carryResource) {
      const res = ag.carryResource;
      ag.carryMesh = null;
      ag.carryLoaded = false;
      this.attachCarryLoad(ag, res);
    }
    if (ag.equippedToolId) {
      const toolId = ag.equippedToolId;
      ag.equippedToolMesh = null;
      ag.equippedToolId = null;
      ag.equippedToolLoaded = false;
      this.syncEquippedTool(ag, toolId);
      if (toolId === 'tool_water_bucket') {
        this.setBucketWaterFillVisible(ag, ag.waterBucketFilled);
      }
    }
    this.refreshAgentPropHygiene(ag);
  }

  /**
   * Upgrades any villager body, deferred multi-character variant, equipped tool, or carry prop
   * once its real `.glb` finishes streaming. Preserves exact world position, heading, and animation
   * state (zero teleport).
   */
  public refreshFallbackModels(): number {
    let upgraded = 0;
    for (let i = 0; i < this.agents.length; i += 1) {
      const ag = this.agents[i]!;
      const needsVariantPromote =
        ag.modelId !== ag.preferredModelId && this.isRealModelLoaded(ag.preferredModelId);
      if ((!ag.modelLoaded && this.isRealModelLoaded(ag.modelId)) || needsVariantPromote) {
        this.swapAgentModel(ag, ag.role, ag.assignment.kind);
        upgraded += 1;
        continue;
      }
      if (
        ag.equippedToolId &&
        !ag.equippedToolLoaded &&
        this.isRealModelLoaded(ag.equippedToolId)
      ) {
        const toolId = ag.equippedToolId;
        ag.equippedToolId = null;
        this.syncEquippedTool(ag, toolId);
        if (toolId === 'tool_water_bucket') {
          this.setBucketWaterFillVisible(ag, ag.waterBucketFilled);
        }
        upgraded += 1;
      }
      if (ag.carryResource && !ag.carryLoaded) {
        const carryModelId = carryModelIdForItem(ag.carryResource, this.assets);
        if (this.isRealModelLoaded(carryModelId)) {
          const res = ag.carryResource;
          ag.carryResource = null;
          this.attachCarryLoad(ag, res);
          upgraded += 1;
        }
      }
    }
    return upgraded;
  }

  private syncEquippedTool(
    ag: LiveVillagerAgent,
    desiredToolId: SwappableToolId | null,
  ): void {
    if (ag.equippedToolId === desiredToolId && (desiredToolId === null || ag.equippedToolMesh !== null)) {
      this.refreshAgentPropHygiene(ag);
      return;
    }
    if (ag.equippedToolMesh && ag.equippedToolMesh.parent) {
      ag.equippedToolMesh.parent.remove(ag.equippedToolMesh);
    }
    ag.equippedToolMesh = null;
    ag.equippedToolId = null;
    ag.equippedToolLoaded = false;

    if (!desiredToolId) {
      this.refreshAgentPropHygiene(ag);
      return;
    }

    const toolMesh = this.assets.instantiate(desiredToolId);
    routeVillagerMeshToDynamicShadow(toolMesh);
    if (ag.rig.toolSocket) {
      toolMesh.position.set(0, 0, 0);
      toolMesh.rotation.set(0, 0, 0);
      ag.rig.toolSocket.add(toolMesh);
    } else if (ag.rig.forearmR) {
      toolMesh.position.set(0, -0.18, 0.02);
      ag.rig.forearmR.obj.add(toolMesh);
    } else if (ag.rig.armR) {
      toolMesh.position.set(0, -0.35, 0.02);
      ag.rig.armR.obj.add(toolMesh);
    } else {
      ag.rig.root.add(toolMesh);
    }
    ag.equippedToolMesh = toolMesh;
    ag.equippedToolId = desiredToolId;
    ag.equippedToolLoaded = this.isRealModelLoaded(desiredToolId);
    this.refreshAgentPropHygiene(ag);
  }

  private setBucketWaterFillVisible(ag: LiveVillagerAgent, filled: boolean): void {
    ag.waterBucketFilled = filled;
    if (!ag.equippedToolMesh) return;
    ag.equippedToolMesh.traverse((obj) => {
      if (obj.name === 'Bucket_WaterFill') {
        obj.visible = filled;
      }
    });
  }

  private isAgentActivelyFetchingWater(
    ag: LiveVillagerAgent,
    state: TownState | null,
  ): boolean {
    if (!state || ag.assignment.kind !== 'WORK_BUILDING' || !ag.assignment.buildingId) {
      return false;
    }
    if (!ag.arrivedAtJob) return false;
    const b = getBuildingById(state, ag.assignment.buildingId);
    if (!b) return false;
    return isWorkerSlotFetchingWater(b, ag.assignment.workerSlotIndex ?? 0);
  }

  private clearWaterTripState(ag: LiveVillagerAgent, farm?: PlacedBuilding): void {
    const hadWaterState =
      ag.waterPolyline !== null ||
      ag.waterLastPhase !== 'NONE' ||
      ag.equippedToolId === 'tool_water_bucket';
    ag.waterPolyline = null;
    ag.waterVisualElapsed = 0;
    ag.waterBucketFilled = false;
    ag.waterWellSplashFired = false;
    ag.waterBarrelSplashFired = false;
    ag.waterLastPhase = 'NONE';
    if (ag.equippedToolId === 'tool_water_bucket') {
      this.syncEquippedTool(ag, null);
    }
    if (
      hadWaterState &&
      farm &&
      !ag.insidePlotLocked &&
      !isWorldPointInsideBuildingPlot(farm, ag.curX, ag.curZ, 0.2)
    ) {
      ag.arrivedAtJob = false;
      ag.path = [];
      ag.waypoints = [];
      ag.waypointCursor = 0;
    }
  }

  private attachCarryLoad(ag: LiveVillagerAgent, item: StorableItemId): void {
    if (ag.carryResource === item && ag.carryMesh) {
      this.refreshAgentPropHygiene(ag);
      return;
    }
    this.clearCarryLoad(ag);
    const modelId = carryModelIdForItem(item, this.assets);
    const prop = this.assets.instantiate(modelId);
    routeVillagerMeshToDynamicShadow(prop);
    prop.rotation.set(0, 0, 0);
    if (ag.rig.carrySocket) {
      prop.position.set(0, 0, 0);
      ag.rig.carrySocket.add(prop);
    } else if (ag.rig.body) {
      prop.position.set(0, 0.25, 0.29);
      ag.rig.body.obj.add(prop);
    } else {
      prop.position.set(0, 0.73, 0.29);
      ag.rig.root.add(prop);
    }
    ag.carryMesh = prop;
    ag.carryResource = item;
    ag.carryLoaded = this.isRealModelLoaded(modelId);
    this.refreshAgentPropHygiene(ag);
  }

  private clearCarryLoad(ag: LiveVillagerAgent): void {
    if (ag.carryMesh && ag.carryMesh.parent) {
      ag.carryMesh.parent.remove(ag.carryMesh);
    }
    ag.carryMesh = null;
    ag.carryResource = null;
    ag.carryLoaded = false;
    this.refreshAgentPropHygiene(ag);
  }

  /** Live world XZ positions of every villager (used by wildlife startle checks, zero per-frame allocs). */
  public getAgentPositions(): readonly { readonly x: number; readonly z: number }[] {
    const n = this.agents.length;
    while (this.agentPosBuffer.length < n) {
      this.agentPosBuffer.push({ x: 0, z: 0 });
    }
    this.agentPosBuffer.length = n;
    for (let i = 0; i < n; i += 1) {
      const ag = this.agents[i]!;
      const slot = this.agentPosBuffer[i]!;
      slot.x = ag.curX;
      slot.z = ag.curZ;
    }
    return this.agentPosBuffer;
  }

  /**
   * Fast zero-allocation cursor hit-test against every visible villager:
   * checks BOTH 3D ray-to-vertical-capsule (`y` in `[elev, elev + 1.55]`, radius `0.62u`)
   * AND 2D screen-space distance (`<= maxRadiusPx` to torso/head anchor), returning the
   * closest hovered villager's `id` (`null` if none).
   */
  public pickVillagerAtCursor(
    rayOrigin: THREE.Vector3,
    rayDir: THREE.Vector3,
    projectToScreen: (
      wx: number,
      wy: number,
      wz: number,
    ) => { x: number; y: number; visible: boolean },
    localX: number,
    localY: number,
    maxRadiusPx = 28,
    includeSleeping = false,
  ): string | null {
    const dx = rayDir.x;
    const dy = rayDir.y;
    const dz = rayDir.z;
    const dd = dx * dx + dy * dy + dz * dz;
    if (dd <= 1e-12) return null;

    const horizDd = dx * dx + dz * dz;
    const radiusSq = CURSOR_CAPSULE_RADIUS * CURSOR_CAPSULE_RADIUS;

    let bestId: string | null = null;
    let bestScreenDist = Infinity;
    let bestRayT = Infinity;

    for (let i = 0; i < this.agents.length; i += 1) {
      const ag = this.agents[i]!;
      if (!ag.rig.root.visible || (!includeSleeping && ag.isSleepingSeated)) continue;

      const vx = ag.curX;
      const vz = ag.curZ;
      const elev = ag.rig.root.position.y;
      const scale = ag.personalScale;
      const yMin = elev;
      const yMax = elev + CURSOR_CAPSULE_HEIGHT * scale;

      const ox = rayOrigin.x - vx;
      const oy = rayOrigin.y;
      const oz = rayOrigin.z - vz;

      const tHoriz = horizDd > 1e-9 ? Math.max(0, -(ox * dx + oz * dz) / horizDd) : 0;
      const tBot = Math.max(0, -(ox * dx + (oy - yMin) * dy + oz * dz) / dd);
      const tTop = Math.max(0, -(ox * dx + (oy - yMax) * dy + oz * dz) / dd);

      let minDistSq = Infinity;
      let candRayT = 0;

      // Convex piecewise-quadratic ray-to-vertical-segment evaluation at all 4 critical t points
      for (let c = 0; c < 4; c += 1) {
        const t = c === 0 ? 0 : c === 1 ? tHoriz : c === 2 ? tBot : tTop;
        const rx = ox + dx * t;
        const ry = oy + dy * t;
        const rz = oz + dz * t;
        const cy = ry < yMin ? yMin : ry > yMax ? yMax : ry;
        const vy = ry - cy;
        const dSq = rx * rx + rz * rz + vy * vy;
        if (dSq < minDistSq) {
          minDistSq = dSq;
          candRayT = t;
        }
      }

      if (minDistSq > radiusSq) continue;

      const isSeated =
        ag.isSleepingSeated ||
        (this.isRoamEligible(ag) &&
          ag.idleBehavior === 'SIT_BENCH' &&
          ag.benchSubPhase === 'SEATED');
      const torsoY = elev + (isSeated ? 0.54 : 0.78) * scale;
      const headY = elev + (isSeated ? 0.94 : 1.22) * scale;

      const pTorso = projectToScreen(vx, torsoY, vz);
      const pHead = projectToScreen(vx, headY, vz);
      const dTorso = pTorso.visible ? Math.hypot(pTorso.x - localX, pTorso.y - localY) : Infinity;
      const dHead = pHead.visible ? Math.hypot(pHead.x - localX, pHead.y - localY) : Infinity;
      const screenDist = Math.min(dTorso, dHead);
      if (screenDist > maxRadiusPx) continue;

      const nearTie = Math.abs(screenDist - bestScreenDist) <= 2.5;
      if (
        bestId === null ||
        (nearTie ? candRayT < bestRayT : screenDist < bestScreenDist)
      ) {
        bestId = ag.id;
        bestScreenDist = screenDist;
        bestRayT = candRayT;
      }
    }

    return bestId;
  }

  private getEffectiveHoveredId(): string | null {
    let cursorId: string | null =
      this.hoveredVillagerId !== null &&
      !this.hoverTimedOutRequireCursorMove &&
      this.hoveredVillagerId !== this.exhaustedHoverVillagerId
        ? this.hoveredVillagerId
        : null;
    if (cursorId !== null) {
      const cursorAg = this.findAgentById(cursorId);
      if (!cursorAg || !cursorAg.rig.root.visible || cursorAg.isSleepingSeated) {
        cursorId = null;
      }
    }
    return cursorId ?? (this.tapGreetHoldSec > 0 ? this.tapGreetVillagerId : null);
  }

  /**
   * Updates the currently cursor-hovered villager (`null` when cursor leaves all villagers)
   * and records the elevated isometric camera's 3D world position for upward gaze tracking.
   * When `cursorMoved` is false (stationary cursor), an auto-expired hover will not re-trigger
   * until the cursor actually moves again.
   * Sleeping villagers (`isSleepingSeated`) are ignored on hover so they stay asleep.
   */
  public setCursorHover(
    villagerId: string | null,
    cameraWorldPos?: THREE.Vector3,
    cursorMoved = true,
  ): void {
    const targetId =
      villagerId !== null && this.findAgentById(villagerId)?.isSleepingSeated
        ? null
        : villagerId;
    if (cursorMoved) {
      this.hoverTimedOutRequireCursorMove = false;
    }
    if (targetId === null) {
      this.exhaustedHoverVillagerId = null;
    } else if (cursorMoved && targetId !== this.exhaustedHoverVillagerId) {
      this.exhaustedHoverVillagerId = null;
    }
    this.hoveredVillagerId = targetId;
    if (
      targetId !== null &&
      targetId !== this.tapGreetVillagerId &&
      !this.hoverTimedOutRequireCursorMove &&
      targetId !== this.exhaustedHoverVillagerId
    ) {
      this.tapGreetVillagerId = null;
      this.tapGreetHoldSec = 0;
    }
    if (cameraWorldPos) {
      this.cursorCameraPos.copy(cameraWorldPos);
    }
  }

  public getHoveredVillagerId(): string | null {
    return this.getEffectiveHoveredId();
  }

  /**
   * Mobile / touch (and open-ground click) Tap-to-Greet: immediately enters Stage 2
   * (`lookPitch < 0` + overhead wave / nod + contextual dialogue bubble) for `holdSeconds`
   * (`5.4s`), rotating to the next dialogue line if tapped again while already engaged.
   */
  public triggerVillagerTapGreeting(
    villagerId: string,
    cameraWorldPos?: THREE.Vector3,
    holdSeconds = 5.4,
  ): {
    readonly worldX: number;
    readonly worldZ: number;
    readonly pitchMultiplier: number;
    readonly isTourGuide: boolean;
  } | null {
    const ag = this.findAgentById(villagerId);
    if (!ag || !ag.rig.root.visible) return null;
    if (cameraWorldPos) {
      this.cursorCameraPos.copy(cameraWorldPos);
    }
    if (ag.isSleepingSeated) {
      this.resetSleepState(ag);
    }
    if (
      (this.tapGreetVillagerId === villagerId && this.tapGreetHoldSec > 0) ||
      ag.hoverWasEngaged
    ) {
      ag.dialogueLineIndex += 1;
      ag.reactionWaveCycles += 1;
    }
    for (let i = 0; i < this.agents.length; i += 1) {
      const other = this.agents[i]!;
      if (other.id !== villagerId && other.id !== this.hoveredVillagerId) {
        other.hoverLingerSec = 0;
        other.hoverDwellSec = 0;
        other.hoverWasEngaged = false;
      }
    }
    this.tapGreetVillagerId = villagerId;
    this.tapGreetHoldSec = Math.max(0.8, holdSeconds);
    ag.hoverDwellSec = Math.max(ag.hoverDwellSec, CURSOR_STAGE2_DWELL_SEC + 0.12);
    ag.hoverLingerSec = CURSOR_HOVER_LINGER_SEC;
    ag.hoverWasEngaged = true;
    const pitchMultiplier = clamp(Math.pow(2, ag.identity.greetPitchSemitones / 12), 0.84, 1.2);
    return {
      worldX: ag.curX,
      worldZ: ag.curZ,
      pitchMultiplier,
      isTourGuide: ag.identity.isTourGuide,
    };
  }

  public clearVillagerTapGreeting(): void {
    this.tapGreetVillagerId = null;
    this.tapGreetHoldSec = 0;
  }

  /** Returns once per newly-entered desktop hover greeting so `main.ts` can play a soft spatial chirp. */
  public consumePendingGreetAudioPos(): {
    readonly worldX: number;
    readonly worldZ: number;
    readonly pitchMultiplier: number;
  } | null {
    const pos = this.pendingGreetAudioPos;
    this.pendingGreetAudioPos = null;
    return pos;
  }

  public setWeatherRaining(isRaining: boolean): void {
    this.weatherRaining = isRaining;
    this.lastIsRaining = isRaining;
  }

  /**
   * Returns the active contextual villager dialogue box once sustained hover reaches
   * Stage 2 (`hoverDwellSec >= 0.65s`), remaining visible across the `0.45s` post-hover
   * linger window so tiny cursor micro-slips never flicker the bubble.
   */
  public getActiveVillagerDialogue(): VillagerDialogueBubble | null {
    const state = this.lastUpdatedState;
    if (!state) return null;

    let activeAg: LiveVillagerAgent | null = null;
    const effectiveHoverId = this.getEffectiveHoveredId();
    if (effectiveHoverId) {
      const hovered = this.findAgentById(effectiveHoverId);
      if (
        hovered &&
        hovered.rig.root.visible &&
        !hovered.isSleepingSeated &&
        (hovered.hoverDwellSec >= CURSOR_STAGE2_DWELL_SEC || hovered.hoverWasEngaged)
      ) {
        activeAg = hovered;
      }
    }

    if (!activeAg) {
      let bestLinger = 0;
      for (let i = 0; i < this.agents.length; i += 1) {
        const cand = this.agents[i]!;
        if (
          cand.rig.root.visible &&
          !cand.isSleepingSeated &&
          cand.hoverWasEngaged &&
          cand.hoverLingerSec > bestLinger
        ) {
          bestLinger = cand.hoverLingerSec;
          activeAg = cand;
        }
      }
    }

    if (!activeAg) return null;

    const resolved = this.resolveContextualDialogue(
      activeAg,
      state,
      this.lastIsNightOrDusk,
      this.lastIsRaining,
    );
    const lines = resolved.lines;
    const lineIdx =
      ((activeAg.dialogueLineIndex % lines.length) + lines.length) % lines.length;
    const groundY = activeAg.rig.root.position.y;

    return {
      villagerId: activeAg.id,
      lineIndex: activeAg.dialogueLineIndex,
      speakerTitle: activeAg.isMayor ? 'Mayor' : resolved.speakerTitle,
      speakerName: resolved.speakerName,
      traitLabel: resolved.traitLabel,
      text: lines[lineIdx]!,
      mood: resolved.mood,
      intentLabel: this.resolveLiveIntentLabel(activeAg, state),
      worldX: activeAg.curX,
      worldY: groundY + 1.95 * activeAg.personalScale,
      worldZ: activeAg.curZ,
    };
  }

  /** Zero-GC world position lookup for 60fps smooth camera follow tracking. */
  public getVillagerWorldPosition(
    villagerId: string,
  ): { readonly x: number; readonly y: number; readonly z: number } | null {
    const ag = this.findAgentById(villagerId);
    if (!ag || !ag.rig.root.visible) return null;
    this.followPosScratch.x = ag.curX;
    this.followPosScratch.y = ag.rig.root.position.y;
    this.followPosScratch.z = ag.curZ;
    return this.followPosScratch;
  }

  private resolveRoamIntentLabel(ag: LiveVillagerAgent, state: TownState): string {
    if (ag.idleBehavior === 'CHAT' && ag.chatPartnerId) {
      const p1 = this.findAgentById(ag.chatPartnerId)?.identity.givenName ?? null;
      const p2 = ag.chatThirdPartnerId
        ? (this.findAgentById(ag.chatThirdPartnerId)?.identity.givenName ?? null)
        : null;
      if (p1 && p2) return `Chatting with ${p1} & ${p2}`;
      if (p1) return `Chatting with ${p1}`;
      return 'Chatting with a neighbor';
    }
    if (ag.idleBehavior === 'SIT_BENCH') {
      if (ag.benchSubPhase === 'SEATED' && ag.reservedBenchKey) {
        const mate = this.agents.find(
          (other) =>
            other.id !== ag.id &&
            this.isRoamEligible(other) &&
            !other.isSleepingSeated &&
            other.idleBehavior === 'SIT_BENCH' &&
            other.benchSubPhase === 'SEATED' &&
            other.reservedBenchKey === ag.reservedBenchKey,
        );
        if (mate) return `Sharing a bench with ${mate.identity.givenName}`;
      }
      return 'Resting on a wooden bench';
    }
    if (ag.idleBehavior === 'WARM_HANDS') return 'Warming up by the fire';
    if (ag.idleBehavior === 'WATCH_POND') return 'Watching ducks at the pond';
    if (ag.idleBehavior === 'BROWSE_CART') return 'Browsing the traveling cart';
    if (ag.idleBehavior === 'WATCH_WORK') {
      const wb = ag.pendingIdleGoal?.watchBuildingId
        ? getBuildingById(state, ag.pendingIdleGoal.watchBuildingId)
        : undefined;
      if (wb) {
        const name = wb.customName || BUILDING_DEFINITIONS[wb.type].displayName;
        return isLivestockBuildingType(wb.type)
          ? `Greeting animals at ${name}`
          : `Watching work at ${name}`;
      }
      return 'Watching the town at work';
    }
    if (ag.idleBehavior === 'HOME_PORCH') {
      const hb = ag.identity.homeBuildingId
        ? getBuildingById(state, ag.identity.homeBuildingId)
        : undefined;
      const label = hb ? hb.customName || BUILDING_DEFINITIONS[hb.type].displayName : 'home';
      return `Relaxing by ${label}`;
    }
    if (ag.idleBehavior === 'SPOT_NATURE_FIND') {
      const find = ag.pendingIdleGoal?.natureFindId
        ? (state.natureFinds ?? []).find((f) => f.id === ag.pendingIdleGoal?.natureFindId)
        : undefined;
      if (find?.kind === 'WILD_SEEDS') return 'Spotting wild seeds';
      if (find?.kind === 'FALLEN_BRANCH') return 'Spotting fallen timber';
      if (find?.kind === 'LOOSE_PEBBLES') return 'Spotting loose fieldstone';
      return 'Spotting a wild meadow find';
    }
    if (ag.idleBehavior === 'ADMIRE_WILDLIFE') {
      if (ag.wildlifeAdmireKind === 'deer') return 'Admiring a forest deer';
      if (ag.wildlifeAdmireKind === 'rabbit') return 'Watching a meadow rabbit';
      if (ag.wildlifeAdmireKind === 'duck') return 'Watching pond ducks';
      if (ag.wildlifeAdmireKind === 'bird') return 'Watching a songbird';
      return 'Admiring nearby wildlife';
    }
    if (ag.idleBehavior === 'TEND_MEADOW') return 'Watering meadow flowers';
    if (ag.idleBehavior === 'STARGAZE') return 'Stargazing under the night sky';
    if (ag.idleBehavior === 'REACT_EVENT') {
      return ag.activeEventKind === 'CART_DEPARTING'
        ? 'Waving farewell to the cart'
        : 'Cheering a town milestone!';
    }
    if (ag.idleBehavior === 'STROLL' && ag.walkCompanionId) {
      const comp = this.findAgentById(ag.walkCompanionId)?.identity.givenName ?? null;
      if (comp) return `Walking with ${comp}`;
    }
    if (ag.idleBehavior === 'STROLL') {
      return ag.memory.currentIntentLabel || 'Strolling through town';
    }
    return 'Taking in the frontier breeze';
  }

  private resolveLiveIntentLabel(ag: LiveVillagerAgent, state: TownState): string {
    if (ag.isSleepingSeated) {
      return 'Resting for the night';
    }
    if (ag.assignment.kind === 'BUILD_CONSTRUCTION') {
      const b = ag.assignment.buildingId ? getBuildingById(state, ag.assignment.buildingId) : undefined;
      const bName = b ? b.customName || BUILDING_DEFINITIONS[b.type].displayName : 'a building';
      return ag.arrivedAtJob ? `Building ${bName}` : `Walking to ${bName} site`;
    }
    if (ag.assignment.kind === 'CHOP_TREE') return 'Chopping a wild tree';
    if (ag.assignment.kind === 'CLEAR_OBSTACLE') return 'Clearing brush & boulders';
    if (ag.assignment.kind === 'FILL_POND') return 'Filling in a pond';

    if (ag.assignment.kind === 'HAULER_STORAGE') {
      const storage = ag.assignment.buildingId
        ? getBuildingById(state, ag.assignment.buildingId)
        : undefined;
      const storageName = storage
        ? storage.customName || BUILDING_DEFINITIONS[storage.type].displayName
        : 'Storage';
      if (ag.offDutyRoaming) {
        return `Off-duty · ${this.resolveRoamIntentLabel(ag, state)}`;
      }
      const trip = storage?.haulerTrip ?? null;
      if (trip) {
        const target = getBuildingById(state, trip.targetBuildingId);
        const targetName = target
          ? target.customName || BUILDING_DEFINITIONS[target.type].displayName
          : 'a producer';
        const cargoItem = primaryItemInBag(trip.cargo);
        const itemLabel = cargoItem ? ITEM_DEFINITIONS[cargoItem].displayName : 'goods';
        if (trip.phase === 'TO_DROPOFF') {
          return `Hauling ${itemLabel} to ${storageName}`;
        }
        return `Fetching ${itemLabel} from ${targetName}`;
      }
      if (!ag.arrivedAtJob) return `Heading to ${storageName}`;
      return `Tallying stock at ${storageName}`;
    }

    if (ag.assignment.kind === 'WORK_BUILDING') {
      const b = ag.assignment.buildingId ? getBuildingById(state, ag.assignment.buildingId) : undefined;
      const bName = b ? b.customName || BUILDING_DEFINITIONS[b.type].displayName : 'workplace';
      if (b && this.isAgentActivelyFetchingWater(ag, state) && b.waterTrip) {
        return b.waterTrip.phase === 'TO_WELL'
          ? 'Fetching water from Town Well'
          : 'Carrying water back to Farm Plot';
      }
      if (ag.offDutyRoaming) {
        return `Off-duty · ${this.resolveRoamIntentLabel(ag, state)}`;
      }
      if (ag.workerCheerTimer > 0) return 'Celebrating a town milestone!';
      if (ag.haulerAckBodyPauseSec > 0) return 'Greeting the arriving Hauler';
      if (ag.workerSubstate === 'COMMUTING_TO_POST') return `Heading to ${bName}`;
      if (ag.workerSubstate === 'STANDBY_PORCH') return `Tidying up at ${bName}`;
      if (ag.workerSubstate === 'CARRY_TO_PILE' || ag.workerSubstate === 'STACK_ON_PILE') {
        const res = ag.carryResource ?? (b ? primaryOutputItemForBuilding(b) : null);
        const resLabel = res ? ITEM_DEFINITIONS[res].displayName : 'goods';
        return `Stacking ${resLabel} at ${bName}`;
      }
      if (b) {
        if (b.type === 'BAKERY') return `Baking at ${bName}`;
        if (b.type === 'WINDMILL') return `Milling grain at ${bName}`;
        if (b.type === 'FARM_PLOT') return `Tending crops at ${bName}`;
        if (isLivestockBuildingType(b.type)) return `Tending animals at ${bName}`;
        if (b.type === 'LOGGING_CAMP') return `Chopping timber at ${bName}`;
        if (b.type === 'STONE_QUARRY') return `Quarrying stone at ${bName}`;
        if (b.type === 'SAWMILL') return `Sawing lumber at ${bName}`;
        if (b.type === 'STONEMASON') return `Carving cut stone at ${bName}`;
        if (b.type === 'DAIRY') return `Churning dairy at ${bName}`;
        if (b.type === 'SMOKEHOUSE') return `Smoking provisions at ${bName}`;
        if (b.type === 'LOOM') return `Weaving cloth at ${bName}`;
      }
      return `Working at ${bName}`;
    }

    return this.resolveRoamIntentLabel(ag, state);
  }

  private buildVillagerLiveSummary(ag: LiveVillagerAgent, state: TownState): VillagerLiveSummary {
    const homeBuilding = ag.identity.homeBuildingId
      ? getBuildingById(state, ag.identity.homeBuildingId)
      : undefined;
    const homeCottageLabel = homeBuilding
      ? homeBuilding.customName || BUILDING_DEFINITIONS[homeBuilding.type].displayName
      : null;

    const workBuilding = ag.assignment.buildingId
      ? getBuildingById(state, ag.assignment.buildingId)
      : undefined;
    const workBuildingLabel = workBuilding
      ? workBuilding.customName || BUILDING_DEFINITIONS[workBuilding.type].displayName
      : null;

    const resolved = this.resolveContextualDialogue(
      ag,
      state,
      this.lastIsNightOrDusk,
      this.lastIsRaining,
    );
    const roleTitle = ag.isMayor ? 'Mayor' : resolved.speakerTitle;

    let statusKind: VillagerLiveStatusKind;
    let statusBadge: string;
    if (ag.isSleepingSeated) {
      statusKind = 'SLEEPING';
      statusBadge = 'Resting';
    } else if (ag.offDutyRoaming) {
      statusKind = 'OFF_DUTY';
      statusBadge = 'Off-Duty';
    } else if (ag.assignment.kind === 'BUILD_CONSTRUCTION') {
      statusKind = 'BUILDING';
      statusBadge = 'Building';
    } else if (
      ag.assignment.kind === 'CHOP_TREE' ||
      ag.assignment.kind === 'CLEAR_OBSTACLE' ||
      ag.assignment.kind === 'FILL_POND'
    ) {
      statusKind = 'CLEARING';
      statusBadge = 'Clearing';
    } else if (ag.assignment.kind === 'HAULER_STORAGE') {
      if (workBuilding?.haulerTrip) {
        statusKind = 'HAULING';
        statusBadge = 'Hauling';
      } else {
        statusKind = 'STANDBY';
        statusBadge = 'Standby';
      }
    } else if (ag.assignment.kind === 'WORK_BUILDING') {
      if (this.isAgentActivelyFetchingWater(ag, state)) {
        statusKind = 'WORKING';
        statusBadge = 'Working';
      } else if (ag.workerSubstate === 'STANDBY_PORCH') {
        statusKind = 'STANDBY';
        statusBadge = 'Standby';
      } else {
        statusKind = 'WORKING';
        statusBadge = 'Working';
      }
    } else {
      statusKind = 'ROAMING';
      statusBadge = 'Townsfolk';
    }

    return {
      id: ag.id,
      givenName: ag.identity.givenName,
      roleTitle,
      traitLabel: ag.identity.traitDisplayLabel,
      chronotype: ag.identity.chronotype,
      homeBuildingId: ag.identity.homeBuildingId,
      homeCottageLabel,
      workBuildingId: ag.assignment.buildingId,
      workBuildingLabel,
      statusKind,
      statusBadge,
      intentLabel: this.resolveLiveIntentLabel(ag, state),
      worldX: ag.curX,
      worldY: ag.rig.root.position.y,
      worldZ: ag.curZ,
    };
  }

  public getVillagerLiveSummary(villagerId: string): VillagerLiveSummary | null {
    const state = this.lastUpdatedState;
    if (!state) return null;
    const ag = this.findAgentById(villagerId);
    if (!ag || !ag.rig.root.visible) return null;
    return this.buildVillagerLiveSummary(ag, state);
  }

  public getAllVillagerLiveSummaries(): readonly VillagerLiveSummary[] {
    const state = this.lastUpdatedState;
    if (!state) return [];
    const out: VillagerLiveSummary[] = [];
    for (let i = 0; i < this.agents.length; i += 1) {
      const ag = this.agents[i]!;
      if (!ag.rig.root.visible) continue;
      out.push(this.buildVillagerLiveSummary(ag, state));
    }
    return out;
  }

  private buildSocialAgentViews(): readonly SocialAgentView[] {
    const views = this.scratchSocialViews;
    views.length = 0;
    for (let i = 0; i < this.agents.length; i += 1) {
      const ag = this.agents[i]!;
      views.push({
        id: ag.id,
        wanderSeed: ag.wanderSeed,
        homeBuildingId: ag.identity.homeBuildingId,
        temperament: ag.identity.temperament,
        assignmentKind:
          this.isRoamEligible(ag) && !ag.isSleepingSeated ? 'IDLE_ROAM' : ag.assignment.kind,
        curX: ag.curX,
        curZ: ag.curZ,
        facingY: ag.facingY,
        curSpeed: ag.curSpeed,
        idleBehavior: ag.idleBehavior,
        behaviorTimer: ag.behaviorTimer,
        behaviorDuration: ag.behaviorDuration,
        chatPartnerId: ag.chatPartnerId,
        chatThirdPartnerId: ag.chatThirdPartnerId,
        chatGroupIndex: ag.chatGroupIndex,
        lastChatPartnerId: ag.lastChatPartnerId,
        chatCooldown: ag.chatCooldown,
        chatLead: ag.chatLead,
        chatStyle: ag.chatStyle,
        chatEncounterId: ag.chatEncounterId,
        chatSpotX: ag.chatSpotX,
        chatSpotZ: ag.chatSpotZ,
        chatHopPhase: ag.chatHopPhase,
        chatTurnDuration: ag.chatTurnDuration,
        walkCompanionId: ag.walkCompanionId,
        walkCompanionTimer: ag.walkCompanionTimer,
        walkCompanionLaneSign: ag.walkCompanionLaneSign,
        reservedBenchKey: ag.reservedBenchKey,
        benchSubPhase: ag.benchSubPhase,
        yieldTimer: ag.yieldTimer,
        hoverWasEngaged: ag.hoverWasEngaged,
        visible: ag.rig.root.visible,
        rootY: ag.rig.root.position.y,
        personalScale: ag.personalScale,
      });
    }
    return views;
  }

  private syncSocialViewBack(ag: LiveVillagerAgent, view: SocialAgentView): void {
    ag.idleBehavior = view.idleBehavior as IdleBehavior;
    ag.behaviorTimer = view.behaviorTimer;
    ag.behaviorDuration = view.behaviorDuration;
    ag.chatPartnerId = view.chatPartnerId;
    ag.chatThirdPartnerId = view.chatThirdPartnerId;
    ag.chatGroupIndex = view.chatGroupIndex;
    ag.lastChatPartnerId = view.lastChatPartnerId;
    ag.chatCooldown = view.chatCooldown;
    ag.chatLead = view.chatLead;
    ag.chatStyle = view.chatStyle;
    ag.chatEncounterId = view.chatEncounterId;
    ag.chatSpotX = view.chatSpotX;
    ag.chatSpotZ = view.chatSpotZ;
    ag.chatHopPhase = view.chatHopPhase;
    ag.chatTurnDuration = view.chatTurnDuration;
    ag.walkCompanionId = view.walkCompanionId;
    ag.walkCompanionTimer = view.walkCompanionTimer;
    ag.walkCompanionLaneSign = view.walkCompanionLaneSign;
  }

  /**
   * Returns tiny text-free ambient speech cues for villager-on-villager conversations
   * (2-person chats, 3-villager social circles, shared 2-seat bench chats, and walk-and-talk).
   * Strictly limited to awake `IDLE_ROAM` villagers, enforces a town-wide ambient cap
   * (`<= 2` cues total, `<= 1` `'music'` cue), and yields whenever a participant is greeting
   * the player or during the final parting wave.
   */
  public getActiveVillagerChatCues(): readonly VillagerChatCue[] {
    const cues = this.scratchChatCues;
    cues.length = 0;
    const candidates = this.scratchChatCueCandidates;
    candidates.length = 0;

    const effectiveHoverId = this.getEffectiveHoveredId();
    const views = this.buildSocialAgentViews();
    const viewById = new Map<string, SocialAgentView>();
    for (let i = 0; i < views.length; i += 1) {
      viewById.set(views[i]!.id, views[i]!);
    }

    for (let i = 0; i < this.agents.length; i += 1) {
      const ag = this.agents[i]!;
      if (
        ag.isSleepingSeated ||
        !ag.rig.root.visible ||
        ag.hoverWasEngaged ||
        ag.id === effectiveHoverId ||
        ag.id === this.tapGreetVillagerId
      ) {
        continue;
      }

      // Active worker milestone cheer / Hauler↔Worker handoff / Lv.5+ co-worker breather micro-cues
      if (!this.isRoamEligible(ag)) {
        if (ag.assignment.kind === 'WORK_BUILDING' && ag.insidePlotLocked) {
          if (ag.workerCheerTimer > 0.25 && ag.activeEventKind) {
            const cheerKind: VillagerChatCueKind =
              ag.activeEventKind === 'PANTRY_RESTOCKED' ? 'heart' : 'exclaim';
            candidates.push({
              priority: 1,
              order: candidates.length,
              cue: {
                villagerId: ag.id,
                partnerId: ag.assignment.buildingId ?? ag.id,
                kind: cheerKind,
                turnKey: `wcheer_${ag.id}_${ag.lastReactedEventId}_${cheerKind}`,
                worldX: ag.curX,
                worldY: ag.rig.root.position.y + 1.88 * ag.personalScale,
                worldZ: ag.curZ,
              },
            });
          } else if (ag.haulerAckBodyPauseSec > 0.25 && ag.haulerAckPartnerId) {
            candidates.push({
              priority: 1,
              order: candidates.length,
              cue: {
                villagerId: ag.id,
                partnerId: ag.haulerAckPartnerId,
                kind: 'dots',
                turnKey: `handoff_${ag.id}_${ag.haulerAckPartnerId}`,
                worldX: ag.curX,
                worldY: ag.rig.root.position.y + 1.86 * ag.personalScale,
                worldZ: ag.curZ,
              },
            });
          } else if (
            ag.workerSubstate === 'INSPECT_WIPE_BROW' &&
            ag.coworkerLookTimer > 0.25 &&
            ag.coworkerLookAgentId
          ) {
            const peer = this.findAgentById(ag.coworkerLookAgentId);
            if (
              peer &&
              peer.assignment.kind === 'WORK_BUILDING' &&
              peer.assignment.buildingId === ag.assignment.buildingId
            ) {
              candidates.push({
                priority: 2,
                order: candidates.length,
                cue: {
                  villagerId: ag.id,
                  partnerId: peer.id,
                  kind: 'dots',
                  turnKey: `cowork_${ag.id}_${peer.id}_${Math.floor(this.latestElapsedSec / 6)}`,
                  worldX: ag.curX,
                  worldY: ag.rig.root.position.y + 1.86 * ag.personalScale,
                  worldZ: ag.curZ,
                },
              });
            }
          }
        }
        continue;
      }

      // 1. Standing 2-person CHAT or 3-villager social circle (priority 0)
      if (ag.idleBehavior === 'CHAT' && ag.chatPartnerId) {
        const partner = this.findAgentById(ag.chatPartnerId);
        const third = ag.chatThirdPartnerId ? this.findAgentById(ag.chatThirdPartnerId) : null;
        if (
          !partner ||
          !this.isRoamEligible(partner) ||
          partner.isSleepingSeated ||
          !partner.rig.root.visible ||
          partner.idleBehavior !== 'CHAT' ||
          (partner.chatPartnerId !== ag.id && partner.chatThirdPartnerId !== ag.id) ||
          partner.hoverWasEngaged ||
          partner.id === effectiveHoverId ||
          partner.id === this.tapGreetVillagerId
        ) {
          continue;
        }
        if (
          third &&
          (!this.isRoamEligible(third) ||
            third.isSleepingSeated ||
            !third.rig.root.visible ||
            third.idleBehavior !== 'CHAT' ||
            third.hoverWasEngaged ||
            third.id === effectiveHoverId ||
            third.id === this.tapGreetVillagerId)
        ) {
          continue;
        }

        const remaining = ag.behaviorTimer;
        if (remaining <= 0.85) continue;

        const dSpot = Math.hypot(ag.chatSpotX - ag.curX, ag.chatSpotZ - ag.curZ);
        if (dSpot > 0.48) continue;

        const elapsedInChat = Math.max(0, ag.behaviorDuration - ag.behaviorTimer);
        if (elapsedInChat < 0.16) continue;

        const vAg = viewById.get(ag.id)!;
        const vPartner = viewById.get(partner.id)!;
        const vThird = third ? (viewById.get(third.id) ?? null) : null;
        const turnInfo = resolveActiveCircleSpeakerId(vAg, vPartner, vThird);
        const turnIdx = turnInfo.turnIdx;
        const turnProgress = turnInfo.turnProgress;
        const isActiveSpeaker = turnInfo.isAgSpeaking;
        const style: VillagerChatArchetype = ag.chatStyle || 'casual';

        let kind: VillagerChatCueKind | null = null;
        if (style === 'laugh' && remaining <= 2.05) {
          if (ag.chatLead || ag.chatGroupIndex === 0 || remaining <= 1.91) {
            kind = ag.chatEncounterId % 2 === 0 ? 'heart' : 'music';
          }
        } else if (isActiveSpeaker) {
          if (style === 'curious') {
            if (turnIdx === 0) {
              kind = 'question';
            } else {
              kind = turnProgress >= 0.68 ? 'exclaim' : 'dots';
            }
          } else if (style === 'lively') {
            kind = turnProgress >= 0.36 && turnProgress <= 0.68 ? 'exclaim' : 'dots';
          } else if (style === 'quick') {
            kind = turnIdx >= 1 && ag.chatEncounterId % 3 === 0 ? 'music' : 'dots';
          } else {
            kind = 'dots';
          }
        }

        if (kind) {
          candidates.push({
            priority: 0,
            order: candidates.length,
            cue: {
              villagerId: ag.id,
              partnerId: partner.id,
              kind,
              turnKey: `${ag.chatEncounterId}_${turnIdx}_${kind}`,
              worldX: ag.curX,
              worldY: ag.rig.root.position.y + 1.86 * ag.personalScale,
              worldZ: ag.curZ,
            },
          });
        }
        continue;
      }

      // 2. Two friends sharing the same 2-seat WOOD_BENCH (priority 1)
      if (ag.idleBehavior === 'SIT_BENCH' && ag.benchSubPhase === 'SEATED' && ag.reservedBenchKey) {
        const vAg = viewById.get(ag.id)!;
        const benchmate = findSeatedBenchmate(vAg, views);
        const mateAg = benchmate ? this.findAgentById(benchmate.id) : null;
        if (
          benchmate &&
          mateAg &&
          this.isRoamEligible(mateAg) &&
          !mateAg.isSleepingSeated &&
          !benchmate.hoverWasEngaged &&
          benchmate.id !== effectiveHoverId &&
          benchmate.id !== this.tapGreetVillagerId
        ) {
          const benchCue = resolveBenchChatCue(vAg, benchmate, this.latestElapsedSec);
          if (benchCue) {
            candidates.push({
              priority: 1,
              order: candidates.length,
              cue: {
                villagerId: ag.id,
                partnerId: benchmate.id,
                kind: benchCue.kind,
                turnKey: benchCue.turnKey,
                worldX: ag.curX,
                worldY: ag.rig.root.position.y + 1.72 * ag.personalScale,
                worldZ: ag.curZ,
              },
            });
          }
        }
        continue;
      }

      // 2b. SPOT_NATURE_FIND helpful `!` tell during first 1.8s so players notice uncollected finds
      if (ag.idleBehavior === 'SPOT_NATURE_FIND' && ag.pendingIdleGoal?.natureFindId) {
        const elapsedInSpot = Math.max(0, ag.behaviorDuration - ag.behaviorTimer);
        if (elapsedInSpot <= 1.8) {
          candidates.push({
            priority: 1,
            order: candidates.length,
            cue: {
              villagerId: ag.id,
              partnerId: ag.pendingIdleGoal.natureFindId,
              kind: 'exclaim',
              turnKey: `spot_${ag.id}_${ag.pendingIdleGoal.natureFindId}`,
              worldX: ag.curX,
              worldY: ag.rig.root.position.y + 1.82 * ag.personalScale,
              worldZ: ag.curZ,
            },
          });
        }
        continue;
      }

      // 3. Side-by-side Walk-and-Talk road companions (priority 2)
      if (ag.idleBehavior === 'STROLL' && ag.walkCompanionId && ag.walkCompanionTimer > 0.8) {
        const comp = this.findAgentById(ag.walkCompanionId);
        if (
          comp &&
          this.isRoamEligible(comp) &&
          !comp.isSleepingSeated &&
          comp.rig.root.visible &&
          comp.idleBehavior === 'STROLL' &&
          comp.walkCompanionId === ag.id &&
          !comp.hoverWasEngaged &&
          comp.id !== effectiveHoverId &&
          comp.id !== this.tapGreetVillagerId
        ) {
          const pairHash = ag.wanderSeed ^ comp.wanderSeed;
          const phaseIdx = Math.floor(this.latestElapsedSec / 2.2);
          const isLeadTurn = (phaseIdx % 2 === 0) === (ag.id < comp.id);
          const inWindow = (this.latestElapsedSec % 2.2) < 1.35;
          if (isLeadTurn && inWindow) {
            const wKind: VillagerChatCueKind = pairHash % 4 === 0 ? 'music' : 'dots';
            candidates.push({
              priority: 2,
              order: candidates.length,
              cue: {
                villagerId: ag.id,
                partnerId: comp.id,
                kind: wKind,
                turnKey: `wt_${pairHash}_${phaseIdx}_${wKind}`,
                worldX: ag.curX,
                worldY: ag.rig.root.position.y + 1.86 * ag.personalScale,
                worldZ: ag.curZ,
              },
            });
          }
        }
        continue;
      }

      // 4. Dusk/Night Fireside warmth cues between 2+ villagers warming hands within 2.4u (priority 2)
      if (ag.idleBehavior === 'WARM_HANDS' && ag.behaviorTimer > 0.8) {
        let hearthMate: LiveVillagerAgent | null = null;
        for (let j = 0; j < this.agents.length; j += 1) {
          const other = this.agents[j]!;
          if (
            other.id === ag.id ||
            !this.isRoamEligible(other) ||
            other.isSleepingSeated ||
            !other.rig.root.visible ||
            other.idleBehavior !== 'WARM_HANDS' ||
            other.hoverWasEngaged ||
            other.id === effectiveHoverId ||
            other.id === this.tapGreetVillagerId
          ) {
            continue;
          }
          if (Math.hypot(other.curX - ag.curX, other.curZ - ag.curZ) <= 2.4) {
            hearthMate = other;
            break;
          }
        }
        if (hearthMate) {
          const slotDur = 3.8;
          const slotIdx = Math.floor(this.latestElapsedSec / slotDur);
          const slotProgress = (this.latestElapsedSec - slotIdx * slotDur) / slotDur;
          const isTurn = (slotIdx % 2 === 0) === (ag.id < hearthMate.id);
          if (isTurn && slotProgress >= 0.18 && slotProgress <= 0.68) {
            const fKind: VillagerChatCueKind =
              ((ag.wanderSeed ^ hearthMate.wanderSeed) + slotIdx) % 3 === 0 ? 'heart' : 'dots';
            candidates.push({
              priority: 2,
              order: candidates.length,
              cue: {
                villagerId: ag.id,
                partnerId: hearthMate.id,
                kind: fKind,
                turnKey: `hearth_${slotIdx}_${ag.id}_${fKind}`,
                worldX: ag.curX,
                worldY: ag.rig.root.position.y + 1.86 * ag.personalScale,
                worldZ: ag.curZ,
              },
            });
          }
        }
        continue;
      }
    }

    if (candidates.length > 1) {
      candidates.sort((a, b) => a.priority - b.priority || a.order - b.order);
    }

    let musicCount = 0;
    const limit = Math.min(candidates.length, MAX_ACTIVE_CHAT_CUES);
    for (let i = 0; i < limit; i += 1) {
      let cue = candidates[i]!.cue;
      if (cue.kind === 'music') {
        if (musicCount >= MAX_ACTIVE_MUSIC_CUES) {
          const downgradedKey = cue.turnKey.endsWith('_music')
            ? `${cue.turnKey.slice(0, -6)}_dots`
            : `${cue.turnKey}_dots`;
          cue = {
            ...cue,
            kind: 'dots',
            turnKey: downgradedKey,
          };
        } else {
          musicCount += 1;
        }
      }
      cues.push(cue);
    }

    return cues;
  }

  private resolveContextualDialogue(
    ag: LiveVillagerAgent,
    state: TownState,
    isNightOrDusk: boolean,
    isRaining: boolean,
  ): {
    readonly speakerTitle: string;
    readonly speakerName: string;
    readonly traitLabel: string;
    readonly mood: VillagerDialogueMood;
    readonly lines: readonly string[];
  } {
    let partnerName: string | null = null;
    if (this.isRoamEligible(ag)) {
      if (ag.idleBehavior === 'CHAT' && ag.chatPartnerId) {
        partnerName = this.findAgentById(ag.chatPartnerId)?.identity.givenName ?? null;
      } else if (ag.idleBehavior === 'STROLL' && ag.walkCompanionId) {
        partnerName = this.findAgentById(ag.walkCompanionId)?.identity.givenName ?? null;
      } else if (ag.idleBehavior === 'SIT_BENCH' && ag.reservedBenchKey) {
        const bm = this.agents.find(
          (other) =>
            other.id !== ag.id &&
            this.isRoamEligible(other) &&
            !other.isSleepingSeated &&
            other.idleBehavior === 'SIT_BENCH' &&
            other.benchSubPhase === 'SEATED' &&
            other.reservedBenchKey === ag.reservedBenchKey,
        );
        partnerName = bm?.identity.givenName ?? null;
      }
    }

    let coworkerName: string | null = null;
    if (ag.assignment.buildingId && ag.assignment.kind === 'WORK_BUILDING') {
      const sibling = this.agents.find(
        (other) =>
          other.id !== ag.id &&
          other.assignment.kind === 'WORK_BUILDING' &&
          other.assignment.buildingId === ag.assignment.buildingId,
      );
      coworkerName = sibling?.identity.givenName ?? null;
    }

    let natureFindDisplayName: string | null = null;
    if (
      this.isRoamEligible(ag) &&
      ag.idleBehavior === 'SPOT_NATURE_FIND' &&
      ag.pendingIdleGoal?.natureFindId
    ) {
      const find = (state.natureFinds ?? []).find(
        (f) => f.id === ag.pendingIdleGoal?.natureFindId,
      );
      if (find) {
        natureFindDisplayName =
          find.kind === 'WILD_SEEDS'
            ? 'Wild Grain Pouch'
            : find.kind === 'FALLEN_BRANCH'
              ? 'Fallen Timber'
              : 'Loose Fieldstone';
      }
    }

    const homeBuilding = ag.identity.homeBuildingId
      ? getBuildingById(state, ag.identity.homeBuildingId)
      : undefined;
    const homeCottageLabel = homeBuilding
      ? homeBuilding.customName || BUILDING_DEFINITIONS[homeBuilding.type].displayName
      : null;
    const assignedWorkBuilding = ag.assignment.buildingId
      ? getBuildingById(state, ag.assignment.buildingId)
      : undefined;

    return resolvePersonalizedDialogue({
      state,
      role: ag.role,
      assignmentKind: ag.assignment.kind,
      buildingId: ag.assignment.buildingId,
      clearingToolId: ag.assignment.clearingToolId,
      carryResource: ag.carryResource,
      isMayor: ag.isMayor,
      isTourGuide: ag.identity.isTourGuide,
      speakerName: ag.identity.givenName,
      temperament: ag.identity.temperament,
      traitLabel: ag.identity.traitDisplayLabel,
      idleBehavior: this.isRoamEligible(ag)
        ? ag.idleBehavior === 'STROLL' && ag.walkCompanionId
          ? 'WALK_CHAT'
          : ag.idleBehavior
        : 'STROLL',
      isNightOrDusk,
      isRaining,
      partnerName,
      coworkerName,
      homeCottageLabel,
      activeEventKind: ag.activeEventKind,
      wildlifeKind: ag.wildlifeAdmireKind,
      natureFindDisplayName,
      offDutyRoaming: ag.offDutyRoaming,
      waterFetchPhase:
        this.isAgentActivelyFetchingWater(ag, state) && assignedWorkBuilding?.waterTrip
          ? assignedWorkBuilding.waterTrip.phase
          : null,
      activeStandby:
        (ag.assignment.kind === 'WORK_BUILDING' || ag.assignment.kind === 'HAULER_STORAGE') &&
        !ag.offDutyRoaming &&
        ag.workerSubstate === 'STANDBY_PORCH' &&
        !ag.isSleepingSeated &&
        ag.activeStandbyRemainingSec > 0,
    });
  }

  private resolveAgentHandMode(ag: LiveVillagerAgent): CursorReactionHandMode {
    if (ag.carryMesh !== null || ag.carryResource !== null) {
      return 'two_hand_carry';
    }
    if (
      (ag.equippedToolMesh !== null && ag.equippedToolMesh.visible) ||
      (ag.roleToolsVisible && ag.hasBuiltInProp)
    ) {
      return 'right_hand_tool';
    }
    return 'unencumbered';
  }

  private updateCursorHoverTimers(dt: number): void {
    if (this.tapGreetHoldSec > 0) {
      this.tapGreetHoldSec = Math.max(0, this.tapGreetHoldSec - dt);
      if (this.tapGreetHoldSec <= 0) {
        const prevTapId = this.tapGreetVillagerId;
        this.tapGreetVillagerId = null;
        const tappedAg = this.findAgentById(prevTapId);
        if (tappedAg && this.getEffectiveHoveredId() !== tappedAg.id) {
          if (tappedAg.hoverWasEngaged) {
            tappedAg.dialogueLineIndex += 1;
          }
          tappedAg.hoverDwellSec = 0;
          tappedAg.hoverWasEngaged = false;
          tappedAg.hoverLingerSec = CURSOR_HOVER_LINGER_SEC;
          tappedAg.dialogueCycleSec = 0;
          tappedAg.reactionWaveCycles = 0;
        }
      }
    }
    const effectiveHoverId = this.getEffectiveHoveredId();
    for (let i = 0; i < this.agents.length; i += 1) {
      const ag = this.agents[i]!;
      // Sleeping villagers never wake up or react to cursor hover
      if (ag.isSleepingSeated) {
        ag.hoverDwellSec = 0;
        ag.hoverLingerSec = 0;
        ag.hoverWasEngaged = false;
        ag.dialogueCycleSec = 0;
        ag.reactionWaveCycles = 0;
        continue;
      }
      const isHovered = effectiveHoverId === ag.id && ag.rig.root.visible;

      if (isHovered) {
        if (ag.hoverDwellSec === 0 && !ag.hoverWasEngaged) {
          ag.dialogueCycleSec = 0;
          ag.reactionWaveCycles = 0;
        }
        const wasEngagedBefore = ag.hoverWasEngaged;
        ag.hoverDwellSec += dt;

        // Auto-expire cursor hover after a few seconds (`CURSOR_MAX_ENGAGE_DWELL_SEC`)
        // so the villager only opens ONE dialogue box and goes back to what they were doing!
        if (
          this.hoveredVillagerId === ag.id &&
          ag.hoverDwellSec >= CURSOR_MAX_ENGAGE_DWELL_SEC
        ) {
          this.exhaustedHoverVillagerId = ag.id;
          this.hoverTimedOutRequireCursorMove = true;
          if (wasEngagedBefore) {
            ag.dialogueLineIndex += 1;
          }
          ag.hoverDwellSec = 0;
          ag.hoverWasEngaged = false;
          ag.hoverLingerSec = 0;
          ag.dialogueCycleSec = 0;
          ag.reactionWaveCycles = 0;
          continue;
        }

        ag.hoverLingerSec = CURSOR_HOVER_LINGER_SEC;

        if (ag.hoverDwellSec >= CURSOR_STAGE2_DWELL_SEC) {
          ag.hoverWasEngaged = true;
          if (!wasEngagedBefore) {
            for (let j = 0; j < this.agents.length; j += 1) {
              const other = this.agents[j]!;
              if (other.id !== ag.id && other.hoverWasEngaged) {
                other.dialogueLineIndex += 1;
                other.hoverDwellSec = 0;
                other.hoverLingerSec = 0;
                other.hoverWasEngaged = false;
                other.dialogueCycleSec = 0;
                other.reactionWaveCycles = 0;
              }
            }
            if (this.hoveredVillagerId === ag.id) {
              const pitchMultiplier = clamp(
                Math.pow(2, ag.identity.greetPitchSemitones / 12),
                0.84,
                1.2,
              );
              this.pendingGreetAudioPos = {
                worldX: ag.curX,
                worldZ: ag.curZ,
                pitchMultiplier,
              };
            }
          }
          ag.dialogueCycleSec = ag.hoverDwellSec - CURSOR_STAGE2_DWELL_SEC;
        }
      } else if (ag.hoverLingerSec > 0) {
        ag.hoverLingerSec = Math.max(0, ag.hoverLingerSec - dt);
        if (ag.hoverLingerSec <= 0) {
          if (ag.hoverWasEngaged) {
            ag.dialogueLineIndex += 1;
          }
          ag.hoverDwellSec = 0;
          ag.hoverWasEngaged = false;
          ag.dialogueCycleSec = 0;
          ag.reactionWaveCycles = 0;
        }
      } else {
        ag.hoverDwellSec = 0;
        ag.hoverWasEngaged = false;
        ag.dialogueCycleSec = 0;
      }
    }
  }

  private writeHoveredWorkerBasePose(
    target: PoseChannels,
    elapsedSec: number,
    ag: LiveVillagerAgent,
    hungry: boolean,
  ): void {
    if (ag.carryMesh !== null || ag.carryResource !== null) {
      this.writeCalmIdlePose(target, elapsedSec, ag, false);
      return;
    }
    resetPoseTarget(target);
    const breath = Math.sin(elapsedSec * (hungry ? 1.3 : 2.0) + ag.wanderSeed) * 0.02;
    target.hipsY = hungry ? -0.02 : -0.008;
    target.bodyPitch = (hungry ? 0.06 : 0.01) + breath;
    target.armLPitch = -0.10;
    target.armLRoll = 0.22;
    target.forearmLPitch = -0.68;
    target.armRPitch = -0.22;
    target.armRRoll = -0.14;
    target.forearmRPitch = -0.52;
    target.legLPitch = -0.05;
    target.shinLPitch = 0.08;
    target.legRPitch = 0.05;
    target.shinRPitch = 0.08;
  }

  private updateHoveredVillagerReaction(
    ag: LiveVillagerAgent,
    dt: number,
    elapsedSec: number,
    state: TownState,
    bounds: MicroBounds,
  ): void {
    const camX = this.cursorCameraPos.x;
    const camZ = this.cursorCameraPos.z;
    const camBearing = Math.atan2(camX - ag.curX, camZ - ag.curZ);
    const hungry = isTownHungry(state);

    if (this.isAgentActivelyFetchingWater(ag, state)) {
      const farm = ag.assignment.buildingId
        ? getBuildingById(state, ag.assignment.buildingId)
        : undefined;
      const trip = farm?.waterTrip ?? null;
      if (farm && trip) {
        if (ag.hoverDwellSec < CURSOR_HAULER_PAUSE_DWELL_SEC) {
          const slowDt = dt * 0.45;
          this.updateFarmWaterTripVillager(ag, farm, trip, slowDt, elapsedSec, state, bounds);
          this.updateYawSmooth(ag, camBearing, dt, 4.8);
          ag.rig.root.rotation.y = ag.facingY;
          if (dt > slowDt) {
            this.stepAgentPose(ag, dt - slowDt, state, bounds, 'attentive');
          }
          return;
        }
        this.clearCarryLoad(ag);
        this.setAgentRoleToolsVisible(ag, false);
        this.syncEquippedTool(ag, 'tool_water_bucket');
        const filled = ag.waterBucketFilled || trip.phase === 'TO_FARM';
        this.setBucketWaterFillVisible(ag, filled);

        this.decayLocomotionSpeed(ag, dt);
        this.updateYawSmooth(ag, camBearing, dt, 9.5);
        this.updateAgentGrounding(ag, state, bounds, 0);
        this.writeHoveredWorkerBasePose(ag.poseBlender.target, elapsedSec, ag, false);
        if (filled) {
          ag.poseBlender.target.bodyRoll = 0.05;
          ag.poseBlender.target.armRPitch = -0.06;
          ag.poseBlender.target.armRRoll = -0.18;
          ag.poseBlender.target.forearmRPitch = -0.08;
        }
        this.stepAgentPose(ag, dt, state, bounds, 'attentive');
        return;
      }
    }

    if (ag.assignment.kind === 'HAULER_STORAGE' && !ag.offDutyRoaming) {
      if (ag.hoverDwellSec < CURSOR_HAULER_PAUSE_DWELL_SEC) {
        const slowDt = dt * 0.45;
        this.updateHaulerVillager(ag, slowDt, elapsedSec, state, bounds);
        this.updateYawSmooth(ag, camBearing, dt, 4.8);
        ag.rig.root.rotation.y = ag.facingY;
        if (dt > slowDt) {
          this.stepAgentPose(ag, dt - slowDt, state, bounds, 'attentive');
        }
        return;
      }

      // Hover >= 0.25s: pause politely & face camera while supporting carried load with both hands
      const storage = ag.assignment.buildingId
        ? getBuildingById(state, ag.assignment.buildingId)
        : undefined;
      const trip = storage?.haulerTrip ?? null;
      const hold = storage ? this.pendingHaulerPickupByStorage.get(storage.id) : undefined;
      if (trip && trip.phase === 'TO_DROPOFF' && trip.carryUnits > 0 && (!hold || hold.pickedUp)) {
        const primary = primaryItemInBag(trip.cargo);
        if (primary) {
          this.attachCarryLoad(ag, primary);
        }
      }

      this.decayLocomotionSpeed(ag, dt);
      this.updateYawSmooth(ag, camBearing, dt, 9.5);
      this.updateAgentGrounding(ag, state, bounds, 0);
      this.writeCalmIdlePose(ag.poseBlender.target, elapsedSec, ag, false);
      this.stepAgentPose(ag, dt, state, bounds, 'attentive');
      return;
    }

    if (this.isRoamEligible(ag)) {
      if (ag.isMayor && ag.idleBehavior !== 'WATCH_POND') {
        this.clearCarryLoad(ag);
        this.syncEquippedTool(ag, null);
        this.setAgentRoleToolsVisible(ag, true);
      }
      this.decayLocomotionSpeed(ag, dt);
      const onBench =
        ag.idleBehavior === 'SIT_BENCH' &&
        ag.benchSubPhase === 'SEATED';

      if (onBench) {
        this.updateYawSmooth(ag, ag.pendingIdleGoal?.seatFacingY ?? ag.facingY, dt, 8.0);
        this.updateAgentGrounding(ag, state, bounds, 0, 1.06);
        this.writeBenchSitPose(ag.poseBlender.target, elapsedSec, ag);
      } else {
        this.updateYawSmooth(ag, camBearing, dt, 9.5);
        this.updateAgentGrounding(ag, state, bounds, 0);
        this.writeCalmIdlePose(ag.poseBlender.target, elapsedSec, ag, hungry);
      }
      this.stepAgentPose(ag, dt, state, bounds, 'attentive');
      return;
    }

    // Working / Building / Clearing specialist: sync active tool cleanly & pause heavy strike beat
    if (ag.assignment.kind === 'BUILD_CONSTRUCTION') {
      this.clearCarryLoad(ag);
      this.syncBuilderTools(ag);
    } else if (
      ag.assignment.kind === 'CHOP_TREE' ||
      ag.assignment.kind === 'CLEAR_OBSTACLE' ||
      ag.assignment.kind === 'FILL_POND'
    ) {
      this.clearCarryLoad(ag);
      this.setAgentRoleToolsVisible(ag, false);
      this.syncEquippedTool(ag, ag.assignment.clearingToolId);
    } else if (ag.assignment.kind === 'WORK_BUILDING') {
      const b = ag.assignment.buildingId
        ? getBuildingById(state, ag.assignment.buildingId)
        : undefined;
      if (b && ag.insidePlotLocked && ag.carryMesh === null && ag.carryResource === null) {
        const { paused } = isBuildingWorkerPaused(
          state,
          b,
          ag.assignment.workerSlotIndex ?? 0,
        );
        if (paused) {
          this.syncWorkerActionTools(ag, false, false);
        } else {
          const sources = getActiveBuildingSources(b);
          const curSrc = sources[ag.stationIndex % sources.length];
          const isWatering = b.type === 'FARM_PLOT' && curSrc?.action === 'water_crops';
          const handsOnMachine = curSrc?.action === 'power_sawmill';
          this.syncWorkerActionTools(ag, isWatering, !handsOnMachine);
        }
      }
    }

    this.decayLocomotionSpeed(ag, dt);
    const yawDiff = normalizeAngleDiff(camBearing - ag.facingY);
    const turnRate =
      !ag.arrivedAtJob || ag.movingToStation || Math.abs(yawDiff) > CURSOR_SHOULDER_TURN_RAD
        ? 9.0
        : 4.2;
    this.updateYawSmooth(ag, camBearing, dt, turnRate);
    this.updateAgentGrounding(ag, state, bounds, 0);
    this.writeHoveredWorkerBasePose(ag.poseBlender.target, elapsedSec, ag, hungry);
    this.stepAgentPose(ag, dt, state, bounds, 'attentive');
  }

  /**
   * Returns Storage Depot IDs whose Hauler is currently paused chatting with the player's cursor,
   * so the authoritative local simulation tick pauses `haulerTrip.legElapsedSeconds` in lockstep.
   */
  public getDistractedHaulerStorageIds(): ReadonlySet<string> {
    const out = new Set<string>();
    const effectiveHoverId = this.getEffectiveHoveredId();
    if (!effectiveHoverId) return out;
    for (const ag of this.agents) {
      if (
        ag.id === effectiveHoverId &&
        ag.rig.root.visible &&
        !ag.isSleepingSeated &&
        !ag.offDutyRoaming &&
        ag.assignment.kind === 'HAULER_STORAGE' &&
        ag.assignment.buildingId &&
        ag.hoverDwellSec >= CURSOR_HAULER_PAUSE_DWELL_SEC
      ) {
        out.add(ag.assignment.buildingId);
      }
    }
    return out;
  }

  /**
   * Returns Farm Plot IDs whose active water-fetching Farmer is currently paused chatting
   * with the player's cursor (`hoverDwellSec >= CURSOR_HAULER_PAUSE_DWELL_SEC`), so the
   * authoritative local simulation tick pauses `waterTrip.legElapsedSeconds` in lockstep.
   */
  public getDistractedWaterFarmIds(): ReadonlySet<string> {
    const out = new Set<string>();
    const effectiveHoverId = this.getEffectiveHoveredId();
    if (!effectiveHoverId || !this.lastUpdatedState) return out;
    for (const ag of this.agents) {
      if (
        ag.id === effectiveHoverId &&
        ag.rig.root.visible &&
        !ag.isSleepingSeated &&
        !ag.offDutyRoaming &&
        ag.assignment.buildingId &&
        ag.hoverDwellSec >= CURSOR_HAULER_PAUSE_DWELL_SEC &&
        this.isAgentActivelyFetchingWater(ag, this.lastUpdatedState)
      ) {
        out.add(ag.assignment.buildingId);
      }
    }
    return out;
  }

  public update(
    dtSeconds: number,
    elapsedSec: number,
    state: TownState,
    isNightOrDusk: boolean,
    isRaining = false,
  ): void {
    const dt = Math.min(0.1, Math.max(0, dtSeconds));
    const bounds = this.currentBounds ?? computeMapMicroBounds(state);
    this.simSubTickSec = Math.min(1.25, this.simSubTickSec + dt);
    this.lastUpdatedState = state;
    this.hasUpdatedOnce = true;
    this.lastIsNightOrDusk = isNightOrDusk;
    this.lastIsRaining = isRaining || this.weatherRaining;
    this.latestElapsedSec = elapsedSec;

    // Daily rhythm phase transition detection (DAWN / DAY / DUSK / NIGHT)
    const clock = evaluateWorldClock(state.worldClockSeconds);
    if (
      (this.lastObservedDayPhase === 'NIGHT' || this.lastObservedDayPhase === 'DUSK') &&
      (clock.phase === 'DAWN' || clock.phase === 'DAY')
    ) {
      for (let i = 0; i < this.agents.length; i += 1) {
        const ag = this.agents[i]!;
        const det = deterministicUnit(ag.wanderSeed, state.dayNumber + i, 911);
        if (
          ag.isSleepingSeated &&
          (ag.assignment.kind === 'WORK_BUILDING' || ag.assignment.kind === 'HAULER_STORAGE')
        ) {
          ag.dawnWakeDelaySec = 1.0 + det * 4.0;
          ag.pendingDawnWake = true;
        } else if (
          this.isRoamEligible(ag) &&
          (ag.idleBehavior === 'STARGAZE' || ag.idleBehavior === 'WARM_HANDS')
        ) {
          ag.behaviorTimer = Math.min(ag.behaviorTimer, 0.8 + det * 1.5);
        }
      }
    }
    this.lastObservedDayPhase = clock.phase;

    if (this.hasSyncedOnce) {
      this.reconcileVisualPileHandoffs(state, false);
    }

    // Populate zero-GC 2D spatial grid & auto-detect ambient town events (Pantry restock, Cart arrival)
    this.spatialGrid.beginFrame(
      dt,
      bounds.minMicroCol * CELL_WORLD_SIZE - 4,
      (bounds.maxMicroCol + 1) * CELL_WORLD_SIZE + 4,
      bounds.minMicroRow * CELL_WORLD_SIZE - 4,
      (bounds.maxMicroRow + 1) * CELL_WORLD_SIZE + 4,
      this.agents.length,
    );
    for (let i = 0; i < this.agents.length; i += 1) {
      const ag = this.agents[i]!;
      this.spatialGrid.insertAgent(i, ag.curX, ag.curZ);
      ag.wildlifeAdmireCooldown = Math.max(0, ag.wildlifeAdmireCooldown - dt);
      ag.haulerAckTimer = Math.max(0, ag.haulerAckTimer - dt);
      if (ag.dawnWakeDelaySec > 0) {
        ag.dawnWakeDelaySec = Math.max(0, ag.dawnWakeDelaySec - dt);
      }
      if (ag.coworkerLookTimer > 0) {
        ag.coworkerLookTimer = Math.max(0, ag.coworkerLookTimer - dt);
        if (ag.coworkerLookTimer <= 0) {
          ag.coworkerLookAgentId = null;
        }
      }
      if (this.isRoamEligible(ag)) {
        ag.memory.timeSinceHomeVisit += dt;
      }
      if (ag.walkCompanionId !== null) {
        ag.walkCompanionTimer -= dt;
        if (
          ag.walkCompanionTimer <= 0 ||
          !this.isRoamEligible(ag) ||
          ag.idleBehavior !== 'STROLL'
        ) {
          this.breakWalkCompanion(ag);
        }
      }
    }

    // Pantry recovery celebration pulse when town exits hunger
    if (this.prevPantryRations !== null && this.prevPantryRations <= 0 && state.pantryRations > 0) {
      const th = state.tiles.find((t) => t.building?.type === 'TOWN_HALL')?.building;
      if (th) {
        const cx = (th.microCol + buildingFootprintWidth(th) * 0.5) * CELL_WORLD_SIZE;
        const cz = (th.microRow + buildingFootprintHeight(th) * 0.5) * CELL_WORLD_SIZE;
        this.spatialGrid.emitWorldEvent('PANTRY_RESTOCKED', cx, cz, th.id, 6.5);
      }
    }
    this.prevPantryRations = state.pantryRations;

    // Traveling Cart arrival & pre-dusk departure pulses
    const merchant = state.travelingMerchant ?? null;
    if (merchant) {
      if (
        this.lastMerchantVisitDaySeen !== null &&
        merchant.visitDayNumber !== this.lastMerchantVisitDaySeen
      ) {
        const cartAnchor = this.getEffectiveMerchantAnchor(state, bounds);
        if (cartAnchor) {
          this.spatialGrid.emitWorldEvent('CART_ARRIVED', cartAnchor.x, cartAnchor.z, null, 7.0);
          this.dispatchCartArrivalCrowd(state, bounds, cartAnchor);
        }
      }
      this.lastMerchantVisitDaySeen = merchant.visitDayNumber;

      const remainingDaylight = merchantRemainingDaylightSeconds(state);
      if (
        remainingDaylight > 0 &&
        remainingDaylight <= CART_DEPARTING_LEAD_SEC &&
        this.lastMerchantDepartingDaySeen !== merchant.visitDayNumber
      ) {
        const cartAnchor = this.getEffectiveMerchantAnchor(state, bounds);
        if (cartAnchor) {
          this.spatialGrid.emitWorldEvent('CART_DEPARTING', cartAnchor.x, cartAnchor.z, null, 7.5);
          this.lastMerchantDepartingDaySeen = merchant.visitDayNumber;
        }
      }
    } else if (this.lastMerchantVisitDaySeen === null) {
      this.lastMerchantVisitDaySeen = 0;
    }

    this.updateCursorHoverTimers(dt);

    // Social chat pairing, passing micro-greetings, courteous road yielding & personal-space separation
    this.tryPairChattingIdleVillagers(state, dt, elapsedSec);
    this.updatePassingGreetings(dt, elapsedSec);
    this.updateRoadYielding(dt, state);
    this.applyIdlePersonalSpaceSeparation(dt, state);

    let strongestImpact = 0;
    let impactX = -999;
    let impactZ = -999;

    const effectiveHoverId = this.getEffectiveHoveredId();
    for (const ag of this.agents) {
      if (effectiveHoverId === ag.id && ag.rig.root.visible && !ag.isSleepingSeated) {
        this.updateHoveredVillagerReaction(ag, dt, elapsedSec, state, bounds);
        continue;
      }
      if (ag.assignment.kind === 'BUILD_CONSTRUCTION') {
        this.updateBuilderVillager(ag, dt, elapsedSec, state, bounds);
      } else if (
        ag.assignment.kind === 'CHOP_TREE' ||
        ag.assignment.kind === 'CLEAR_OBSTACLE' ||
        ag.assignment.kind === 'FILL_POND'
      ) {
        const hit = this.updateClearingVillager(ag, dt, elapsedSec, state, bounds);
        if (hit > strongestImpact) {
          strongestImpact = hit;
          impactX = ag.assignment.lookAtX;
          impactZ = ag.assignment.lookAtZ;
        }
      } else if (ag.assignment.kind === 'HAULER_STORAGE') {
        this.updateHaulerVillager(ag, dt, elapsedSec, state, bounds);
      } else if (ag.assignment.kind === 'WORK_BUILDING') {
        this.updateBuildingWorker(ag, dt, elapsedSec, state, bounds);
      } else {
        this.updateRoamingVillager(ag, dt, elapsedSec, state, bounds, isNightOrDusk);
      }
    }

    if (this.hasSyncedOnce) {
      this.validateActiveHandoffAgents(state);
    }

    this.sharedUniforms.uChopImpact.value.set(impactX, impactZ, strongestImpact);
  }

  /**
   * Positions villager root cleanly on terrain (+ optional airborne hop) while keeping the
   * grounded contact shadow disc anchored at `groundY + 0.025` hugging subtle terrain slope.
   */
  private updateAgentGrounding(
    ag: LiveVillagerAgent,
    state: TownState,
    bounds: MicroBounds,
    hopY = 0,
    shadowScaleMult = 1,
  ): number {
    const groundY = evaluateTerrainElevation(state.ponds, ag.curX, ag.curZ, bounds);
    ag.rig.root.position.set(ag.curX, groundY + hopY, ag.curZ);
    ag.rig.root.rotation.y = ag.facingY;

    const eps = 0.20;
    const dhdx =
      (evaluateTerrainElevation(state.ponds, ag.curX + eps, ag.curZ, bounds) -
        evaluateTerrainElevation(state.ponds, ag.curX - eps, ag.curZ, bounds)) /
      (eps * 2);
    const dhdz =
      (evaluateTerrainElevation(state.ponds, ag.curX, ag.curZ + eps, bounds) -
        evaluateTerrainElevation(state.ponds, ag.curX, ag.curZ - eps, bounds)) /
      (eps * 2);
    const tiltZ = Math.atan(clamp(dhdx, -0.42, 0.42));
    const tiltX = -Math.atan(clamp(dhdz, -0.42, 0.42));

    ag.shadowDisc.position.set(ag.curX, groundY + 0.025, ag.curZ);
    ag.shadowDisc.rotation.set(tiltX, 0, tiltZ);
    const s =
      Math.max(0.72, (1 - Math.max(0, hopY) * 1.45) * shadowScaleMult) * ag.personalScale;
    ag.shadowDisc.scale.set(s, 1, s);
    return groundY;
  }

  /**
   * Zero-GC contextual Head/Eye attention & peripheral curiosity scanner.
   * Evaluates immediate social partners, active work/spectator/cart targets, peripheral POIs
   * within `5.2u` (`0.30–0.45s` staggered scan), and upcoming turn waypoints, feeding
   * `lookYaw`, `lookPitch`, and `lookRoll` right before `stepPoseBlender`.
   */
  private scanPeripheralPointOfInterest(
    ag: LiveVillagerAgent,
    state: TownState,
    bounds: MicroBounds,
    eyeY: number,
  ): void {
    const groundY = ag.rig.root.position.y;
    let bestScore = 0;
    let bestX = ag.curX;
    let bestY = eyeY;
    let bestZ = ag.curZ;
    let bestTilt = 0;

    // 1. Daytime Traveling Cart
    const cart = this.getEffectiveMerchantAnchor(state, bounds);
    if (cart) {
      const dist = Math.hypot(cart.x - ag.curX, cart.z - ag.curZ);
      if (dist >= 0.4 && dist <= ATTENTION_SCAN_RADIUS) {
        const ang = computeRelativeLookAngles(
          ag.curX,
          ag.curZ,
          ag.facingY,
          eyeY,
          cart.x,
          cart.y,
          cart.z,
        );
        if (ang.inFrontCone) {
          const score = 3.25 - dist * 0.34;
          if (score > bestScore) {
            bestScore = score;
            bestX = cart.x;
            bestY = cart.y;
            bestZ = cart.z;
            bestTilt = 0.08;
          }
        }
      }
    }

    // 2. Nearby constructing scaffolds, grazing livestock & busy workshops
    for (let i = 0; i < state.tiles.length; i += 1) {
      const b = state.tiles[i]!.building;
      if (!b || b.id === ag.assignment.buildingId) continue;
      const fw = buildingFootprintWidth(b);
      const fh = buildingFootprintHeight(b);
      const cx = (b.microCol + fw * 0.5) * CELL_WORLD_SIZE;
      const cz = (b.microRow + fh * 0.5) * CELL_WORLD_SIZE;
      const centerDist = Math.hypot(cx - ag.curX, cz - ag.curZ);
      if (centerDist > ATTENTION_SCAN_RADIUS + 3.2) continue;

      if (b.isUnderConstruction && centerDist <= ATTENTION_SCAN_RADIUS) {
        const ty = groundY + 1.25;
        const ang = computeRelativeLookAngles(ag.curX, ag.curZ, ag.facingY, eyeY, cx, ty, cz);
        if (ang.inFrontCone) {
          const score = 2.85 - centerDist * 0.32;
          if (score > bestScore) {
            bestScore = score;
            bestX = cx;
            bestY = ty;
            bestZ = cz;
            bestTilt = -0.07;
          }
        }
        continue;
      }

      if (isLivestockBuildingType(b.type) && (b.livestock?.animals.length ?? 0) > 0) {
        const animals = this.callbacks.getSheepPositionsForPasture?.(b.id);
        if (animals && animals.length > 0) {
          for (let k = 0; k < animals.length; k += 1) {
            const an = animals[k]!;
            const ad = Math.hypot(an.x - ag.curX, an.z - ag.curZ);
            if (ad < 0.3 || ad > ATTENTION_SCAN_RADIUS) continue;
            const ay = groundY + 0.44;
            const ang = computeRelativeLookAngles(
              ag.curX,
              ag.curZ,
              ag.facingY,
              eyeY,
              an.x,
              ay,
              an.z,
            );
            if (ang.inFrontCone) {
              const score = 2.6 - ad * 0.30;
              if (score > bestScore) {
                bestScore = score;
                bestX = an.x;
                bestY = ay;
                bestZ = an.z;
                bestTilt = 0.09;
              }
            }
          }
          continue;
        }
        if (centerDist <= ATTENTION_SCAN_RADIUS) {
          const ay = groundY + 0.46;
          const ang = computeRelativeLookAngles(ag.curX, ag.curZ, ag.facingY, eyeY, cx, ay, cz);
          if (ang.inFrontCone) {
            const score = 2.2 - centerDist * 0.30;
            if (score > bestScore) {
              bestScore = score;
              bestX = cx;
              bestY = ay;
              bestZ = cz;
              bestTilt = 0.08;
            }
          }
        }
        continue;
      }

      if (b.assignedWorkers > 0 && isBuildingOperational(b) && centerDist <= ATTENTION_SCAN_RADIUS) {
        const ty = groundY + 0.96;
        const ang = computeRelativeLookAngles(ag.curX, ag.curZ, ag.facingY, eyeY, cx, ty, cz);
        if (ang.inFrontCone) {
          const score = 1.95 - centerDist * 0.28;
          if (score > bestScore) {
            bestScore = score;
            bestX = cx;
            bestY = ty;
            bestZ = cz;
            bestTilt = 0.04;
          }
        }
      }
    }

    // 3. Nearby passing villager (< 2.4u) via zero-GC spatial grid lookup
    const nearbyAgentCount = this.spatialGrid.queryNearbyAgents(
      ag.curX,
      ag.curZ,
      2.4,
      this.scratchNeighborIndices,
    );
    for (let k = 0; k < nearbyAgentCount; k += 1) {
      const other = this.agents[this.scratchNeighborIndices[k]!]!;
      if (other.id === ag.id) continue;
      const dist = Math.hypot(other.curX - ag.curX, other.curZ - ag.curZ);
      if (dist < 0.28 || dist >= 2.4) continue;
      const oy = other.rig.root.position.y + 1.18 * other.personalScale;
      const ang = computeRelativeLookAngles(
        ag.curX,
        ag.curZ,
        ag.facingY,
        eyeY,
        other.curX,
        oy,
        other.curZ,
      );
      if (ang.inFrontCone) {
        const score = 2.65 - dist * 0.48;
        if (score > bestScore) {
          bestScore = score;
          bestX = other.curX;
          bestY = oy;
          bestZ = other.curZ;
          bestTilt = 0.04;
        }
      }
    }

    // 4. Live ambient wildlife (ducks, deer, rabbits, ground-foraging songbirds)
    if (
      this.spatialGrid.findNearestWildlife(
        ag.curX,
        ag.curZ,
        0.35,
        ATTENTION_SCAN_RADIUS,
        false,
        this.scratchWildlifeHit,
      )
    ) {
      const hit = this.scratchWildlifeHit;
      const isHighFlyingBird = hit.kind === 'bird' && hit.y > groundY + 2.8;
      if (!isHighFlyingBird) {
        const wy = Math.max(groundY + 0.22, hit.y);
        const ang = computeRelativeLookAngles(ag.curX, ag.curZ, ag.facingY, eyeY, hit.x, wy, hit.z);
        if (ang.inFrontCone) {
          const natureBoost = ag.identity.temperament === 'NATURE_LOVER' ? 0.55 : 0;
          const score = 2.45 + natureBoost - hit.dist * 0.32;
          if (score > bestScore) {
            bestScore = score;
            bestX = hit.x;
            bestY = wy;
            bestZ = hit.z;
            bestTilt = 0.09;
          }
        }
      }
    }

    if (bestScore > 0) {
      ag.attentionX = bestX;
      ag.attentionY = bestY;
      ag.attentionZ = bestZ;
      ag.hasAttentionTarget = true;
      ag.attentionHoldTimer = 0.88;
      ag.attentionCuriosityTilt = bestTilt * (ag.wanderSeed % 2 === 0 ? 1 : -1);
    } else {
      ag.hasAttentionTarget = false;
      ag.attentionCuriosityTilt = 0;
    }
  }

  private updateAgentAttention(
    ag: LiveVillagerAgent,
    dt: number,
    state: TownState,
    bounds: MicroBounds,
  ): void {
    const target = ag.poseBlender.target;
    if (ag.isSleepingSeated) {
      ag.hasAttentionTarget = false;
      ag.attentionCuriosityTilt = 0;
      return;
    }

    // Respect explicit look channels written directly by choreography (e.g. carpenter roof inspection)
    if (
      Math.abs(target.lookPitch) > 1e-4 ||
      Math.abs(target.lookYaw) > 1e-4 ||
      Math.abs(target.lookRoll) > 1e-4
    ) {
      return;
    }

    const groundY = ag.rig.root.position.y;
    const eyeY = groundY + 1.18 * ag.personalScale;

    // 1. Immediate social contact: CHAT partner / 3-person circle speaker, worker being yielded to, or passing greeting
    if (this.isRoamEligible(ag) && ag.idleBehavior === 'CHAT' && ag.chatPartnerId) {
      const rawPartner = this.findAgentById(ag.chatPartnerId);
      const partner =
        rawPartner && this.isRoamEligible(rawPartner) && !rawPartner.isSleepingSeated
          ? rawPartner
          : null;
      const rawThird = ag.chatThirdPartnerId ? this.findAgentById(ag.chatThirdPartnerId) : null;
      const third =
        rawThird && this.isRoamEligible(rawThird) && !rawThird.isSleepingSeated
          ? rawThird
          : null;
      let focusTarget: LiveVillagerAgent | null = partner;
      if (partner && third) {
        const elapsedInChat = Math.max(0, ag.behaviorDuration - ag.behaviorTimer);
        const turnDur = clamp(ag.chatTurnDuration || 3.0, 1.4, 3.6);
        const turnIdx = Math.floor(elapsedInChat / turnDur);
        const activeSlot = turnIdx % 3;
        if (partner.chatGroupIndex === activeSlot) {
          focusTarget = partner;
        } else if (third.chatGroupIndex === activeSlot) {
          focusTarget = third;
        } else {
          // When ag is speaking in a 3-person circle, glance back and forth between both listeners
          focusTarget = Math.sin(this.latestElapsedSec * 1.4 + ag.wanderSeed) >= 0 ? partner : third;
        }
      }
      if (focusTarget) {
        ag.attentionX = focusTarget.curX;
        ag.attentionY = focusTarget.rig.root.position.y + 1.18 * focusTarget.personalScale;
        ag.attentionZ = focusTarget.curZ;
        ag.hasAttentionTarget = true;
        const ang = computeRelativeLookAngles(
          ag.curX,
          ag.curZ,
          ag.facingY,
          eyeY,
          ag.attentionX,
          ag.attentionY,
          ag.attentionZ,
        );
        target.lookYaw = ang.yaw;
        target.lookPitch = ang.pitch;
        target.lookRoll = ag.attentionCuriosityTilt;
        return;
      }
    }

    if (this.isRoamEligible(ag) && ag.yieldTimer > 0 && ag.yieldLookAgentId) {
      const worker = this.findAgentById(ag.yieldLookAgentId);
      if (worker) {
        ag.attentionX = worker.curX;
        ag.attentionY = worker.rig.root.position.y + 1.18 * worker.personalScale;
        ag.attentionZ = worker.curZ;
        ag.hasAttentionTarget = true;
        ag.attentionCuriosityTilt = (ag.wanderSeed % 2 === 0 ? 1 : -1) * 0.05;
        const ang = computeRelativeLookAngles(
          ag.curX,
          ag.curZ,
          ag.facingY,
          eyeY,
          ag.attentionX,
          ag.attentionY,
          ag.attentionZ,
        );
        target.lookYaw = ang.yaw;
        target.lookPitch = ang.pitch;
        target.lookRoll = ag.attentionCuriosityTilt;
        return;
      }
    }

    if (ag.greetingTimer > 0 && ag.greetingPartnerId) {
      const passer = this.findAgentById(ag.greetingPartnerId);
      if (passer) {
        ag.attentionX = passer.curX;
        ag.attentionY = passer.rig.root.position.y + 1.18 * passer.personalScale;
        ag.attentionZ = passer.curZ;
        ag.hasAttentionTarget = true;
        const ang = computeRelativeLookAngles(
          ag.curX,
          ag.curZ,
          ag.facingY,
          eyeY,
          ag.attentionX,
          ag.attentionY,
          ag.attentionZ,
        );
        target.lookYaw = ang.yaw;
        target.lookPitch = ang.pitch;
        target.lookRoll = 0.04;
        return;
      }
    }

    // 2. Active stationary focus: BROWSE_CART, WATCH_WORK, WATCH_POND, WARM_HANDS, or active work target
    if (ag.curSpeed <= 0.16) {
      if (this.isRoamEligible(ag)) {
        const goal = ag.pendingIdleGoal;
        if (ag.idleBehavior === 'BROWSE_CART') {
          const cart = this.getEffectiveMerchantAnchor(state, bounds);
          if (cart) {
            ag.attentionX = cart.x;
            ag.attentionY = cart.y;
            ag.attentionZ = cart.z;
            ag.hasAttentionTarget = true;
            const ang = computeRelativeLookAngles(
              ag.curX,
              ag.curZ,
              ag.facingY,
              eyeY,
              ag.attentionX,
              ag.attentionY,
              ag.attentionZ,
            );
            target.lookYaw = ang.yaw;
            target.lookPitch = ang.pitch;
            target.lookRoll = (ag.wanderSeed % 2 === 0 ? 1 : -1) * 0.07;
            return;
          }
        }

        if (ag.idleBehavior === 'WATCH_WORK') {
          let tx = goal?.lookAtX ?? ag.curX + Math.sin(ag.facingY);
          let ty = groundY + 0.96;
          let tz = goal?.lookAtZ ?? ag.curZ + Math.cos(ag.facingY);
          const watchId = goal?.watchBuildingId;
          if (watchId) {
            let foundWorker = false;
            for (let i = 0; i < this.agents.length; i += 1) {
              const other = this.agents[i]!;
              if (
                other.id !== ag.id &&
                other.assignment.buildingId === watchId &&
                !other.offDutyRoaming
              ) {
                tx = other.curX;
                ty = other.rig.root.position.y + 1.05 * other.personalScale;
                tz = other.curZ;
                foundWorker = true;
                break;
              }
            }
            if (!foundWorker) {
              const animals = this.callbacks.getSheepPositionsForPasture?.(watchId);
              if (animals && animals.length > 0) {
                const an = animals[ag.wanderSeed % animals.length]!;
                tx = an.x;
                ty = groundY + 0.44;
                tz = an.z;
              }
            }
          }
          ag.attentionX = tx;
          ag.attentionY = ty;
          ag.attentionZ = tz;
          ag.hasAttentionTarget = true;
          const ang = computeRelativeLookAngles(ag.curX, ag.curZ, ag.facingY, eyeY, tx, ty, tz);
          target.lookYaw = ang.yaw;
          target.lookPitch = ang.pitch;
          target.lookRoll = (ag.wanderSeed % 2 === 0 ? 1 : -1) * 0.06;
          return;
        }

        if (
          (ag.idleBehavior === 'WATCH_POND' || ag.idleBehavior === 'WARM_HANDS') &&
          goal?.lookAtX !== undefined &&
          goal.lookAtZ !== undefined
        ) {
          ag.attentionX = goal.lookAtX;
          ag.attentionY = ag.idleBehavior === 'WATCH_POND' ? groundY - 0.08 : groundY + 0.85;
          ag.attentionZ = goal.lookAtZ;
          ag.hasAttentionTarget = true;
          const ang = computeRelativeLookAngles(
            ag.curX,
            ag.curZ,
            ag.facingY,
            eyeY,
            ag.attentionX,
            ag.attentionY,
            ag.attentionZ,
          );
          target.lookYaw = ang.yaw;
          target.lookPitch = ang.pitch;
          target.lookRoll = 0.03;
          return;
        }

        if (ag.idleBehavior === 'REACT_EVENT') {
          ag.attentionX = ag.eventLookX;
          ag.attentionY = groundY + 1.15;
          ag.attentionZ = ag.eventLookZ;
          ag.hasAttentionTarget = true;
          const ang = computeRelativeLookAngles(
            ag.curX,
            ag.curZ,
            ag.facingY,
            eyeY,
            ag.attentionX,
            ag.attentionY,
            ag.attentionZ,
          );
          target.lookYaw = ang.yaw;
          target.lookPitch = ang.pitch;
          target.lookRoll = 0.04;
          return;
        }

        if (ag.idleBehavior === 'ADMIRE_WILDLIFE') {
          ag.attentionX = ag.wildlifeAdmireX;
          ag.attentionY = groundY + (ag.wildlifeAdmireKind === 'deer' ? 0.72 : 0.32);
          ag.attentionZ = ag.wildlifeAdmireZ;
          ag.hasAttentionTarget = true;
          const ang = computeRelativeLookAngles(
            ag.curX,
            ag.curZ,
            ag.facingY,
            eyeY,
            ag.attentionX,
            ag.attentionY,
            ag.attentionZ,
          );
          target.lookYaw = ang.yaw;
          target.lookPitch = ang.pitch;
          target.lookRoll = (ag.wanderSeed % 2 === 0 ? 1 : -1) * 0.08;
          return;
        }

        if (
          (ag.idleBehavior === 'SPOT_NATURE_FIND' || ag.idleBehavior === 'HOME_PORCH') &&
          goal?.lookAtX !== undefined &&
          goal.lookAtZ !== undefined
        ) {
          ag.attentionX = goal.lookAtX;
          ag.attentionY =
            ag.idleBehavior === 'SPOT_NATURE_FIND' ? groundY + 0.16 : groundY + 1.05;
          ag.attentionZ = goal.lookAtZ;
          ag.hasAttentionTarget = true;
          const ang = computeRelativeLookAngles(
            ag.curX,
            ag.curZ,
            ag.facingY,
            eyeY,
            ag.attentionX,
            ag.attentionY,
            ag.attentionZ,
          );
          target.lookYaw = ang.yaw;
          target.lookPitch = ang.pitch;
          target.lookRoll = 0.04;
          return;
        }

        if (ag.idleBehavior === 'SIT_BENCH' && ag.benchSubPhase === 'SEATED') {
          // Periodically glance over at a shared benchmate when sitting together
          if (ag.reservedBenchKey && Math.sin(this.latestElapsedSec * 0.55 + ag.wanderSeed) > 0.35) {
            for (let i = 0; i < this.agents.length; i += 1) {
              const mate = this.agents[i]!;
              if (
                mate.id !== ag.id &&
                this.isRoamEligible(mate) &&
                !mate.isSleepingSeated &&
                mate.rig.root.visible &&
                mate.idleBehavior === 'SIT_BENCH' &&
                mate.benchSubPhase === 'SEATED' &&
                mate.reservedBenchKey === ag.reservedBenchKey
              ) {
                ag.attentionX = mate.curX;
                ag.attentionY = mate.rig.root.position.y + 1.02 * mate.personalScale;
                ag.attentionZ = mate.curZ;
                ag.hasAttentionTarget = true;
                const ang = computeRelativeLookAngles(
                  ag.curX,
                  ag.curZ,
                  ag.facingY,
                  eyeY,
                  ag.attentionX,
                  ag.attentionY,
                  ag.attentionZ,
                );
                target.lookYaw = ang.yaw;
                target.lookPitch = ang.pitch;
                target.lookRoll = (ag.wanderSeed % 2 === 0 ? 1 : -1) * 0.06;
                return;
              }
            }
          }
          ag.attentionScanTimer -= dt;
          ag.attentionHoldTimer = Math.max(0, ag.attentionHoldTimer - dt);
          if (ag.attentionScanTimer <= 0) {
            ag.attentionScanTimer =
              0.32 + deterministicUnit(ag.wanderSeed, ++ag.decisionStep, 883) * 0.13;
            if (ag.attentionHoldTimer <= 0) {
              this.scanPeripheralPointOfInterest(ag, state, bounds, eyeY);
            }
          }
          if (ag.hasAttentionTarget) {
            const ang = computeRelativeLookAngles(
              ag.curX,
              ag.curZ,
              ag.facingY,
              eyeY,
              ag.attentionX,
              ag.attentionY,
              ag.attentionZ,
            );
            if (ang.inFrontCone) {
              target.lookYaw = ang.yaw;
              target.lookPitch = ang.pitch;
              target.lookRoll = ag.attentionCuriosityTilt;
            } else {
              ag.hasAttentionTarget = false;
            }
          }
          return;
        }
        return;
      }

      // Active stationary worker / clearer / builder: acknowledge arriving Hauler or co-worker first, then work target
      if (ag.assignment.kind === 'WORK_BUILDING' && ag.haulerAckTimer > 0) {
        ag.attentionX = ag.haulerAckLookX;
        ag.attentionY = groundY + 1.16 * ag.personalScale;
        ag.attentionZ = ag.haulerAckLookZ;
        ag.hasAttentionTarget = true;
        const ang = computeRelativeLookAngles(
          ag.curX,
          ag.curZ,
          ag.facingY,
          eyeY,
          ag.attentionX,
          ag.attentionY,
          ag.attentionZ,
        );
        target.lookYaw = ang.yaw;
        target.lookPitch = ang.pitch;
        target.lookRoll = 0.05;
        return;
      }

      if (
        ag.assignment.kind === 'WORK_BUILDING' &&
        ag.coworkerLookTimer > 0 &&
        ag.coworkerLookAgentId
      ) {
        const peer = this.findAgentById(ag.coworkerLookAgentId);
        if (peer && peer.rig.root.visible) {
          ag.attentionX = peer.curX;
          ag.attentionY = peer.rig.root.position.y + 1.16 * peer.personalScale;
          ag.attentionZ = peer.curZ;
          ag.hasAttentionTarget = true;
          const ang = computeRelativeLookAngles(
            ag.curX,
            ag.curZ,
            ag.facingY,
            eyeY,
            ag.attentionX,
            ag.attentionY,
            ag.attentionZ,
          );
          target.lookYaw = ang.yaw;
          target.lookPitch = ang.pitch;
          target.lookRoll = 0.05;
          return;
        }
      }

      if (ag.arrivedAtJob && !ag.movingToStation) {
        const workY =
          ag.assignment.kind === 'FILL_POND'
            ? groundY + 0.14
            : ag.assignment.kind === 'BUILD_CONSTRUCTION'
              ? groundY + 0.98
              : groundY + 0.72;
        ag.attentionX = ag.dynamicLookX;
        ag.attentionY = workY;
        ag.attentionZ = ag.dynamicLookZ;
        ag.hasAttentionTarget = true;
        const ang = computeRelativeLookAngles(
          ag.curX,
          ag.curZ,
          ag.facingY,
          eyeY,
          ag.attentionX,
          ag.attentionY,
          ag.attentionZ,
        );
        target.lookYaw = ang.yaw;
        target.lookPitch = ang.pitch;
      }
      return;
    }

    // 2b. Walk-and-Talk road companion glances while strolling side-by-side
    if (
      this.isRoamEligible(ag) &&
      ag.idleBehavior === 'STROLL' &&
      ag.walkCompanionId &&
      Math.sin(this.latestElapsedSec * 0.85 + ag.wanderSeed) > 0.35
    ) {
      const comp = this.findAgentById(ag.walkCompanionId);
      if (comp && comp.rig.root.visible) {
        ag.attentionX = comp.curX;
        ag.attentionY = comp.rig.root.position.y + 1.18 * comp.personalScale;
        ag.attentionZ = comp.curZ;
        ag.hasAttentionTarget = true;
        const ang = computeRelativeLookAngles(
          ag.curX,
          ag.curZ,
          ag.facingY,
          eyeY,
          ag.attentionX,
          ag.attentionY,
          ag.attentionZ,
        );
        target.lookYaw = ang.yaw;
        target.lookPitch = ang.pitch;
        target.lookRoll = 0.04;
        return;
      }
    }

    // 3. Walking / commuting / hauling: staggered 0.30-0.45s peripheral curiosity scan + upcoming turn anticipation
    ag.attentionScanTimer -= dt;
    ag.attentionHoldTimer = Math.max(0, ag.attentionHoldTimer - dt);

    if (ag.hasAttentionTarget) {
      const dist = Math.hypot(ag.attentionX - ag.curX, ag.attentionZ - ag.curZ);
      if (dist > ATTENTION_SCAN_RADIUS + 0.6) {
        ag.hasAttentionTarget = false;
        ag.attentionHoldTimer = 0;
      } else {
        const check = computeRelativeLookAngles(
          ag.curX,
          ag.curZ,
          ag.facingY,
          eyeY,
          ag.attentionX,
          ag.attentionY,
          ag.attentionZ,
        );
        if (!check.inFrontCone) {
          ag.hasAttentionTarget = false;
          ag.attentionHoldTimer = 0;
        }
      }
    }

    if (ag.attentionScanTimer <= 0) {
      ag.attentionScanTimer =
        0.30 + deterministicUnit(ag.wanderSeed, ++ag.decisionStep, 887) * 0.15;
      if (ag.attentionHoldTimer <= 0) {
        this.scanPeripheralPointOfInterest(ag, state, bounds, eyeY);
      }
    }

    if (ag.hasAttentionTarget) {
      const ang = computeRelativeLookAngles(
        ag.curX,
        ag.curZ,
        ag.facingY,
        eyeY,
        ag.attentionX,
        ag.attentionY,
        ag.attentionZ,
      );
      target.lookYaw = ang.yaw;
      target.lookPitch = ang.pitch;
      target.lookRoll = ag.attentionCuriosityTilt;
      return;
    }

    // Anticipatory cornering: Head glances into upcoming turn waypoint (`waypointCursor + 1`) before Hips rotate
    if (ag.waypointCursor + 1 < ag.waypoints.length) {
      const curWp = ag.waypoints[ag.waypointCursor]!;
      const nextWp = ag.waypoints[ag.waypointCursor + 1]!;
      if (Math.hypot(curWp.x - ag.curX, curWp.z - ag.curZ) < 1.35) {
        const ang = computeRelativeLookAngles(
          ag.curX,
          ag.curZ,
          ag.facingY,
          eyeY,
          nextWp.x,
          eyeY - 0.04,
          nextWp.z,
        );
        target.lookYaw = ang.yaw * 0.65;
        target.lookPitch = ang.pitch * 0.5;
      }
    }
  }

  private stepAgentPose(
    ag: LiveVillagerAgent,
    dt: number,
    state: TownState,
    bounds: MicroBounds,
    baseStiffness: PoseStiffnessProfile = 'normal',
  ): void {
    const isHovered = this.getEffectiveHoveredId() === ag.id && ag.rig.root.visible;
    const hasCursorReaction = isHovered || ag.hoverLingerSec > 0;
    if (!hasCursorReaction) {
      this.updateAgentAttention(ag, dt, state, bounds);
      const resolvedStiffness: PoseStiffnessProfile =
        baseStiffness === 'normal' && ag.hasAttentionTarget && ag.carryMesh === null
          ? 'attentive'
          : baseStiffness;
      stepPoseBlender(ag.poseBlender, dt, resolvedStiffness);
      return;
    }

    const noticeWeight = isHovered
      ? 1.0
      : smoothstep01(ag.hoverLingerSec / CURSOR_HOVER_LINGER_SEC);
    if (noticeWeight < 0.999) {
      this.updateAgentAttention(ag, dt, state, bounds);
    } else {
      ag.hasAttentionTarget = true;
    }

    const rawEngage =
      ag.hoverDwellSec >= CURSOR_STAGE2_DWELL_SEC
        ? smoothstep01((ag.hoverDwellSec - CURSOR_STAGE2_DWELL_SEC) / 0.08)
        : ag.hoverWasEngaged
          ? 1.0
          : 0.0;
    const engageWeight = rawEngage * noticeWeight;

    const groundY = ag.rig.root.position.y;
    const eyeY = groundY + 1.18 * ag.personalScale;
    const camX = this.cursorCameraPos.x;
    const camY = this.cursorCameraPos.y;
    const camZ = this.cursorCameraPos.z;
    const camBearing = Math.atan2(camX - ag.curX, camZ - ag.curZ);
    const relativeCameraYaw = normalizeAngleDiff(camBearing - ag.facingY);
    const cameraLookPitch = computeCameraLookUpPitch(
      ag.curX,
      eyeY,
      ag.curZ,
      camX,
      camY,
      camZ,
    );
    const onBench =
      this.isRoamEligible(ag) &&
      ag.idleBehavior === 'SIT_BENCH' &&
      ag.benchSubPhase === 'SEATED';

    applyCursorReactionPose(ag.poseBlender.target, {
      noticeWeight,
      engageWeight,
      relativeCameraYaw,
      cameraLookPitch,
      elapsedSec: this.latestElapsedSec,
      seed: ag.wanderSeed,
      handMode: this.resolveAgentHandMode(ag),
      cycleIndex: ag.reactionWaveCycles,
      cycleElapsedSec: ag.dialogueCycleSec,
      isSeatedOnBench: onBench,
    });

    stepPoseBlender(ag.poseBlender, dt, 'attentive');
  }

  private updateYawSmooth(
    ag: LiveVillagerAgent,
    desiredYaw: number,
    dt: number,
    rate = 10,
  ): void {
    const prevYaw = ag.facingY;
    const alpha = 1 - Math.exp(-rate * dt);
    ag.facingY = lerpAngle(ag.facingY, desiredYaw, alpha);
    const rawVel = dt > 1e-4 ? normalizeAngleDiff(ag.facingY - prevYaw) / dt : 0;
    const velAlpha = 1 - Math.exp(-10 * dt);
    ag.yawVelocity += (clamp(rawVel, -4.5, 4.5) - ag.yawVelocity) * velAlpha;
  }

  private decayLocomotionSpeed(ag: LiveVillagerAgent, dt: number): void {
    const alpha = 1 - Math.exp(-10 * dt);
    ag.curSpeed *= 1 - alpha;
    if (ag.curSpeed < 0.01) ag.curSpeed = 0;
    ag.yawVelocity *= 1 - Math.min(1, dt * 10);
    ag.lookAheadYaw *= 1 - Math.min(1, dt * 8);
  }

  /**
   * Writes full 12-node walking / weighted-hauling locomotion channels into `target`.
   * Scales stride cleanly by `curSpeed / maxSpeed`, adds knee & elbow articulation,
   * double-bounce pelvis bob, turn banking (`hipsRoll`), and look-ahead head anticipation.
   */
  private writeLocomotionPose(
    target: PoseChannels,
    ag: LiveVillagerAgent,
    referenceMaxSpeed: number,
  ): void {
    this.writeBaseLocomotionPose(target, ag, referenceMaxSpeed);
    if (ag.greetingTimer > 0 && ag.greetingKind !== 'NONE') {
      this.applyPassingGreetingOverlay(target, ag);
    }
  }

  private applyPassingGreetingOverlay(target: PoseChannels, ag: LiveVillagerAgent): void {
    const dur = Math.max(0.1, ag.greetingDuration);
    const prog = clamp(1 - ag.greetingTimer / dur, 0, 1);
    const env = Math.sin(prog * Math.PI);
    target.headYaw += (ag.greetingTargetYaw - target.headYaw) * 0.72 * env;

    if (ag.greetingKind === 'WAVE' && !ag.carryResource) {
      const waveOsc = Math.sin(prog * dur * 14.0 + ag.wanderSeed);
      target.bodyPitch += (-0.02 - target.bodyPitch) * 0.55 * env;
      target.headRoll += 0.08 * waveOsc * env;
      target.armRPitch += (-1.48 - target.armRPitch) * env;
      target.armRRoll += (-0.32 + waveOsc * 0.14 - target.armRRoll) * env;
      target.forearmRPitch += (-0.58 + waveOsc * 0.36 - target.forearmRPitch) * env;
      return;
    }

    // Friendly head nod + subtle torso bow (safe even when carrying a load)
    const nodBeat = Math.sin(clamp(prog * 2.0, 0, 1) * Math.PI);
    target.headPitch += 0.28 * nodBeat * env;
    target.bodyPitch += 0.06 * nodBeat * env;
  }

  private writeBaseLocomotionPose(
    target: PoseChannels,
    ag: LiveVillagerAgent,
    referenceMaxSpeed: number,
  ): void {
    resetPoseTarget(target);
    const strideRatio = clamp(ag.curSpeed / Math.max(0.5, referenceMaxSpeed), 0, 1.25);
    const phase = ag.walkPhase;
    const sinP = Math.sin(phase);
    const cosP = Math.cos(phase);
    const stride = sinP * strideRatio;
    const doubleBounce = (Math.abs(cosP) - 0.5) * 2; // [-1, +1] twice per stride

    // Banking into turns (turning left -> yawVelocity > 0 -> lean left -> negative roll)
    const turnBank = clamp(-ag.yawVelocity * 0.032, -0.095, 0.095) * Math.min(1, strideRatio);
    const slopeLean = ag.smoothedSlopePitch;

    if (ag.carryMesh !== null) {
      const carryStyle = classifyCarryHoldStyle(ag.carryResource ?? 'WOOD');
      const legAmp =
        carryStyle === 'sack' || carryStyle === 'log_shoulder'
          ? 0.43
          : carryStyle === 'crate'
            ? 0.46
            : 0.49;

      target.hipsY = doubleBounce * 0.012 * strideRatio;
      target.hipsYaw = stride * 0.06;
      target.hipsRoll = turnBank * 0.78;

      target.bodyPitch = slopeLean;
      target.bodyYaw = -stride * 0.08;
      target.bodyRoll = turnBank * 0.36;

      target.headYaw = clamp(ag.lookAheadYaw * 0.75 - stride * 0.04, -0.36, 0.36);

      target.legLPitch = stride * legAmp;
      target.legRPitch = -stride * legAmp;
      target.shinLPitch = (0.08 + Math.max(0, -cosP) * 0.45) * strideRatio;
      target.shinRPitch = (0.08 + Math.max(0, cosP) * 0.45) * strideRatio;

      applyTwoHandCarryOverlay(target, carryStyle, phase, strideRatio);
      applyPersonalityLocomotionNuance(target, phase, strideRatio, true, {
        postureLean: ag.identity.postureLean,
        armSwingScale: ag.identity.armSwingScale,
        bounceScale: ag.identity.bounceScale,
        strollStyle: 'NORMAL',
      });
      return;
    }

    if (ag.equippedToolId === 'tool_water_bucket') {
      if (ag.waterBucketFilled) {
        // Laden water-bucket carry gait: subtle torso counter-lean (+0.06), left arm counter-poised
        // outward, damped right-arm swing so the brimming bucket hangs level without spilling.
        target.hipsY = doubleBounce * 0.015 * strideRatio;
        target.hipsYaw = stride * 0.065;
        target.hipsRoll = turnBank * 0.72 + 0.02;

        target.bodyPitch = 0.04 * strideRatio + slopeLean;
        target.bodyYaw = -stride * 0.075;
        target.bodyRoll = 0.06 + turnBank * 0.36;

        target.headPitch = -0.02;
        target.headYaw = clamp(ag.lookAheadYaw * 0.8 - stride * 0.04, -0.36, 0.36);
        target.headRoll = -0.03 - turnBank * 0.25;

        target.legLPitch = stride * 0.48;
        target.legRPitch = -stride * 0.48;
        target.shinLPitch = (0.08 + Math.max(0, -cosP) * 0.46) * strideRatio;
        target.shinRPitch = (0.08 + Math.max(0, cosP) * 0.46) * strideRatio;

        target.armLPitch = -stride * 0.26 - 0.10;
        target.armLRoll = 0.34;
        target.forearmLPitch = -0.36;

        target.armRPitch = stride * 0.08 - 0.04;
        target.armRRoll = -0.18;
        target.forearmRPitch = -0.04 - stride * 0.05;
        return;
      }

      // Empty water-bucket brisk walk to Town Well
      target.hipsY = doubleBounce * 0.024 * strideRatio;
      target.hipsYaw = stride * 0.09;
      target.hipsRoll = turnBank;

      target.bodyPitch = 0.075 * strideRatio + slopeLean;
      target.bodyYaw = -stride * 0.11;
      target.bodyRoll = turnBank * 0.45;

      target.headPitch = -0.025 + Math.abs(cosP) * 0.02 * strideRatio;
      target.headYaw = clamp(ag.lookAheadYaw - stride * 0.05, -0.42, 0.42);
      target.headRoll = -turnBank * 0.32;

      target.legLPitch = stride * 0.54;
      target.legRPitch = -stride * 0.54;
      target.shinLPitch = (0.08 + Math.max(0, -cosP) * 0.52) * strideRatio;
      target.shinRPitch = (0.08 + Math.max(0, cosP) * 0.52) * strideRatio;

      target.armLPitch = -stride * 0.46;
      target.armLRoll = 0.08;
      target.forearmLPitch = -(0.18 + (0.24 + Math.max(0, stride) * 0.32) * strideRatio);

      target.armRPitch = stride * 0.24 - 0.05;
      target.armRRoll = -0.14;
      target.forearmRPitch = -0.14 - Math.max(0, -stride) * 0.12 * strideRatio;
      return;
    }

    const isIdleStroll = this.isRoamEligible(ag);

    if (!isIdleStroll) {
      // Purposeful Commute / Empty Hauler: crisp forward lean, energetic arm swing & brisk stride
      target.hipsY = doubleBounce * 0.026 * strideRatio;
      target.hipsYaw = stride * 0.095;
      target.hipsRoll = turnBank;

      target.bodyPitch = 0.085 * strideRatio + slopeLean;
      target.bodyYaw = -stride * 0.13;
      target.bodyRoll = turnBank * 0.48;

      target.headPitch = -0.03 + Math.abs(cosP) * 0.025 * strideRatio;
      target.headYaw = clamp(ag.lookAheadYaw - stride * 0.055, -0.42, 0.42);
      target.headRoll = -turnBank * 0.35;

      target.legLPitch = stride * 0.56;
      target.legRPitch = -stride * 0.56;
      target.shinLPitch = (0.08 + Math.max(0, -cosP) * 0.55) * strideRatio;
      target.shinRPitch = (0.08 + Math.max(0, cosP) * 0.55) * strideRatio;

      target.armLPitch = -stride * 0.52;
      target.armLRoll = 0.07;
      target.forearmLPitch = -(0.20 + (0.28 + Math.max(0, stride) * 0.38) * strideRatio);

      target.armRPitch = stride * 0.52;
      target.armRRoll = -0.07;
      target.forearmRPitch = -(0.20 + (0.28 + Math.max(0, -stride) * 0.38) * strideRatio);
      applyPersonalityLocomotionNuance(target, phase, strideRatio, false, {
        postureLean: ag.identity.postureLean,
        armSwingScale: ag.identity.armSwingScale,
        bounceScale: ag.identity.bounceScale,
        strollStyle: 'NORMAL',
      });
      return;
    }

    // Relaxed Townsfolk Stroll: unhurried stride + personality arm carriage
    target.hipsY = doubleBounce * 0.019 * strideRatio;
    target.hipsYaw = stride * 0.072;
    target.hipsRoll = turnBank + cosP * 0.018 * strideRatio;

    target.bodyPitch = 0.030 * strideRatio + slopeLean;
    target.bodyYaw = -stride * 0.085;
    target.bodyRoll = turnBank * 0.40;

    target.headPitch = -0.015 + Math.abs(cosP) * 0.020 * strideRatio;
    target.headYaw = clamp(ag.lookAheadYaw - stride * 0.045, -0.40, 0.40);
    target.headRoll = -turnBank * 0.30;

    target.legLPitch = stride * 0.46;
    target.legRPitch = -stride * 0.46;
    target.shinLPitch = (0.06 + Math.max(0, -cosP) * 0.46) * strideRatio;
    target.shinRPitch = (0.06 + Math.max(0, cosP) * 0.46) * strideRatio;

    if (ag.idleStrollStyle === 'CLASPS_BACK' && ag.greetingTimer <= 0) {
      // Cozy hands clasped neatly behind lower back
      target.bodyPitch = 0.014 * strideRatio + slopeLean;
      target.bodyYaw = -stride * 0.045;
      target.armLPitch = 0.50;
      target.armLYaw = -1.12;
      target.armLRoll = -0.10;
      target.forearmLPitch = -0.84;

      target.armRPitch = 0.50;
      target.armRYaw = 1.12;
      target.armRRoll = 0.10;
      target.forearmRPitch = -0.84;
      applyPersonalityLocomotionNuance(target, phase, strideRatio, false, {
        postureLean: ag.identity.postureLean,
        armSwingScale: ag.identity.armSwingScale,
        bounceScale: ag.identity.bounceScale,
        strollStyle: 'CLASPS_BACK',
      });
      return;
    }

    if (ag.idleStrollStyle === 'BELT_HOOK' && ag.greetingTimer <= 0) {
      // Left thumb hooked comfortably in belt while right arm swings gently
      target.armLPitch = -0.10;
      target.armLYaw = -0.24;
      target.armLRoll = 0.30;
      target.forearmLPitch = -1.12;

      target.armRPitch = stride * 0.32;
      target.armRRoll = -0.06;
      target.forearmRPitch = -(0.15 + (0.20 + Math.max(0, -stride) * 0.28) * strideRatio);
      applyPersonalityLocomotionNuance(target, phase, strideRatio, false, {
        postureLean: ag.identity.postureLean,
        armSwingScale: ag.identity.armSwingScale,
        bounceScale: ag.identity.bounceScale,
        strollStyle: 'BELT_HOOK',
      });
      return;
    }

    target.armLPitch = -stride * 0.32;
    target.armLRoll = 0.06;
    target.forearmLPitch = -(0.14 + (0.20 + Math.max(0, stride) * 0.28) * strideRatio);

    target.armRPitch = stride * 0.32;
    target.armRRoll = -0.06;
    target.forearmRPitch = -(0.14 + (0.20 + Math.max(0, -stride) * 0.28) * strideRatio);
    applyPersonalityLocomotionNuance(target, phase, strideRatio, false, {
      postureLean: ag.identity.postureLean,
      armSwingScale: ag.identity.armSwingScale,
      bounceScale: ag.identity.bounceScale,
      strollStyle: ag.greetingTimer > 0 ? 'NORMAL' : ag.idleStrollStyle,
    });
  }

  private applyWalkStep(
    ag: LiveVillagerAgent,
    dt: number,
    referenceMaxSpeed: number,
    state: TownState,
    bounds: MicroBounds,
  ): void {
    const cadenceMult =
      (ag.carryResource === 'STONE' || ag.carryResource === 'CUT_STONE' ? 4.35 : 4.85) *
      ag.strideCadenceFactor;
    ag.walkPhase += dt * ag.curSpeed * cadenceMult;

    const stepDist = Math.hypot(ag.curX - ag.prevWalkX, ag.curZ - ag.prevWalkZ);
    const nextGroundY = this.updateAgentGrounding(ag, state, bounds, 0);
    if (stepDist > 1e-4) {
      const rawSlopePitch =
        clamp((nextGroundY - ag.prevGroundY) / Math.max(0.05, stepDist), -0.35, 0.35) * 0.28;
      const slopeAlpha = 1 - Math.exp(-8 * dt);
      ag.smoothedSlopePitch += (rawSlopePitch - ag.smoothedSlopePitch) * slopeAlpha;
    } else {
      ag.smoothedSlopePitch *= 1 - Math.min(1, dt * 8);
    }
    ag.prevWalkX = ag.curX;
    ag.prevWalkZ = ag.curZ;
    ag.prevGroundY = nextGroundY;

    this.writeLocomotionPose(ag.poseBlender.target, ag, referenceMaxSpeed);
    const walkStiffness: PoseStiffnessProfile =
      ag.carryMesh !== null ||
      (ag.equippedToolId === 'tool_water_bucket' && ag.waterBucketFilled)
        ? 'heavy_carry'
        : 'normal';
    this.stepAgentPose(ag, dt, state, bounds, walkStiffness);
  }

  private stepAlongWaypoints(
    ag: LiveVillagerAgent,
    dt: number,
    state: TownState,
    bounds: MicroBounds,
    baseSpeed: number,
  ): boolean {
    if (ag.waypointCursor >= ag.waypoints.length) return true;

    const curRow = Math.floor(ag.curZ / CELL_WORLD_SIZE);
    const curCol = Math.floor(ag.curX / CELL_WORLD_SIZE);
    const roadMult = pathSpeedMultiplierAt(state, curRow, curCol);
    // Gently blend road speed transitions over ~0.3s so stepping on/off paths feels natural
    const roadAlpha = 1 - Math.exp(-3.5 * dt);
    ag.smoothedRoadMult += (roadMult - ag.smoothedRoadMult) * roadAlpha;
    const maxSpeed = baseSpeed * ag.smoothedRoadMult;

    // Gentle deceleration only in the final ~0.32u of the path (no slow crawl over a full tile)
    const lastWp = ag.waypoints[ag.waypoints.length - 1]!;
    const distToEnd = Math.hypot(lastWp.x - ag.curX, lastWp.z - ag.curZ);
    const isNearFinal =
      ag.waypointCursor >= ag.waypoints.length - 2 && distToEnd < 0.34;
    let targetSpeed = maxSpeed;
    if (isNearFinal) {
      targetSpeed = Math.max(maxSpeed * 0.72, maxSpeed * (distToEnd / 0.34));
    }

    const rampK = targetSpeed > ag.curSpeed ? 5.5 : 7.5;
    ag.curSpeed += (targetSpeed - ag.curSpeed) * (1 - Math.exp(-rampK * dt));
    let remainingStep = ag.curSpeed * dt;

    // Exact arc-length traversal across micro-waypoints (zero snapping speed spikes at corners!)
    let moveDirX = 0;
    let moveDirZ = 0;
    let guard = 0;
    while (remainingStep > 1e-5 && ag.waypointCursor < ag.waypoints.length && guard < 12) {
      guard += 1;
      const wp = ag.waypoints[ag.waypointCursor]!;
      const dx = wp.x - ag.curX;
      const dz = wp.z - ag.curZ;
      const dist = Math.hypot(dx, dz);
      if (dist <= 1e-4) {
        ag.curX = wp.x;
        ag.curZ = wp.z;
        ag.waypointCursor += 1;
        continue;
      }
      moveDirX = dx / dist;
      moveDirZ = dz / dist;
      if (remainingStep >= dist) {
        ag.curX = wp.x;
        ag.curZ = wp.z;
        remainingStep -= dist;
        ag.waypointCursor += 1;
      } else {
        ag.curX += moveDirX * remainingStep;
        ag.curZ += moveDirZ * remainingStep;
        remainingStep = 0;
      }
    }

    if (moveDirX !== 0 || moveDirZ !== 0) {
      const desiredYaw = Math.atan2(moveDirX, moveDirZ);
      this.updateYawSmooth(ag, desiredYaw, dt, 9.5);
    }

    // Look ahead gently toward upcoming waypoint to anticipate corners
    const curWp = ag.waypoints[ag.waypointCursor];
    const nextWp = ag.waypoints[ag.waypointCursor + 1];
    if (curWp && nextWp && Math.hypot(curWp.x - ag.curX, curWp.z - ag.curZ) < 0.75) {
      const nextYaw = Math.atan2(nextWp.x - ag.curX, nextWp.z - ag.curZ);
      const aheadDiff = clamp(normalizeAngleDiff(nextYaw - ag.facingY), -0.34, 0.34);
      ag.lookAheadYaw += (aheadDiff - ag.lookAheadYaw) * (1 - Math.exp(-6.5 * dt));
    } else {
      ag.lookAheadYaw *= 1 - Math.min(1, dt * 6.5);
    }

    // Pass fixed `baseSpeed` as referenceMaxSpeed so stepping on/off paths smoothly lengthens
    // stride slightly instead of inverting strideRatio on cell boundaries!
    this.applyWalkStep(ag, dt, baseSpeed, state, bounds);
    return ag.waypointCursor >= ag.waypoints.length;
  }

  private stepDirectToWorldPoint(
    ag: LiveVillagerAgent,
    targetX: number,
    targetZ: number,
    dt: number,
    state: TownState,
    bounds: MicroBounds,
    maxSpeed: number,
    clampBuilding?: PlacedBuilding,
  ): boolean {
    const dx = targetX - ag.curX;
    const dz = targetZ - ag.curZ;
    const dist = Math.hypot(dx, dz);

    const targetSpeed =
      dist < 0.34 ? Math.max(maxSpeed * 0.72, maxSpeed * (dist / 0.34)) : maxSpeed;
    const rampK = targetSpeed > ag.curSpeed ? 5.5 : 7.5;
    ag.curSpeed += (targetSpeed - ag.curSpeed) * (1 - Math.exp(-rampK * dt));
    const step = ag.curSpeed * dt;

    if (dist <= step + 0.015) {
      ag.curX = targetX;
      ag.curZ = targetZ;
    } else {
      ag.curX += (dx / dist) * step;
      ag.curZ += (dz / dist) * step;
      const desiredYaw = Math.atan2(dx, dz);
      this.updateYawSmooth(ag, desiredYaw, dt, 9.5);
    }

    if (clampBuilding) {
      const fw = buildingFootprintWidth(clampBuilding);
      const fh = buildingFootprintHeight(clampBuilding);
      ag.curX = clamp(
        ag.curX,
        clampBuilding.microCol * CELL_WORLD_SIZE + 0.28,
        (clampBuilding.microCol + fw) * CELL_WORLD_SIZE - 0.28,
      );
      ag.curZ = clamp(
        ag.curZ,
        clampBuilding.microRow * CELL_WORLD_SIZE + 0.28,
        (clampBuilding.microRow + fh) * CELL_WORLD_SIZE - 0.28,
      );
    }

    ag.lookAheadYaw *= 1 - Math.min(1, dt * 7);
    this.applyWalkStep(ag, dt, maxSpeed, state, bounds);
    return Math.hypot(targetX - ag.curX, targetZ - ag.curZ) <= 0.04;
  }

  private writeCalmIdlePose(
    target: PoseChannels,
    elapsedSec: number,
    ag: LiveVillagerAgent,
    hungry: boolean,
  ): void {
    resetPoseTarget(target);
    const breathFreq = hungry ? 1.25 : 2.15;
    const breath = Math.sin(elapsedSec * breathFreq + ag.wanderSeed) * 0.025;

    if (hungry) {
      // Visibly tired slumped shoulders, bowed head, hand near brow/stomach, slower breathing
      const sigh = Math.sin(elapsedSec * 0.85 + ag.wanderSeed);
      target.hipsY = -0.028 + breath * 0.25;
      target.bodyPitch = 0.18 + breath * 0.9;
      target.bodyRoll = sigh * 0.025;
      target.headPitch = 0.24 + breath * 0.5;
      target.headYaw = Math.sin(elapsedSec * 0.5 + ag.wanderSeed) * 0.12;

      target.armLPitch = 0.06;
      target.armLRoll = 0.08;
      target.forearmLPitch = -0.48;

      // Right hand softly near stomach / occasionally lifted toward brow
      const browWave = smoothstep01((Math.sin(elapsedSec * 0.45 + ag.wanderSeed) - 0.35) / 0.65);
      target.armRPitch = -0.35 - browWave * 0.85;
      target.armRYaw = -0.22 - browWave * 0.12;
      target.armRRoll = -0.06;
      target.forearmRPitch = -0.95 - browWave * 0.38;

      target.legLPitch = -0.08;
      target.shinLPitch = 0.14;
      target.legRPitch = -0.06;
      target.shinRPitch = 0.12;
      return;
    }

    if (ag.carryMesh !== null || ag.carryResource !== null) {
      target.bodyPitch = breath;
      target.headYaw = Math.sin(elapsedSec * 0.9 + ag.wanderSeed) * 0.16;
      applyTwoHandCarryOverlay(
        target,
        classifyCarryHoldStyle(ag.carryResource ?? 'WOOD'),
        0,
        0,
      );
      return;
    }

    // Relaxed paused worker: hands on hips + periodic arm stretch + calm survey
    const cycle = (elapsedSec * 0.11 + ag.wanderSeed * 0.13) % 1;
    if (cycle > 0.82) {
      const stretch = Math.sin(((cycle - 0.82) / 0.18) * Math.PI);
      target.bodyPitch = -0.08 * stretch;
      target.headPitch = -0.14 * stretch;
      target.armLPitch = -2.15 * stretch;
      target.armLRoll = 0.18 * stretch + 0.06;
      target.forearmLPitch = -0.32 * stretch - 0.15;
      target.armRPitch = -2.15 * stretch;
      target.armRRoll = -0.18 * stretch - 0.06;
      target.forearmRPitch = -0.32 * stretch - 0.15;
      return;
    }

    target.hipsRoll = Math.sin(elapsedSec * 0.6 + ag.wanderSeed) * 0.035;
    target.bodyPitch = 0.02 + breath;
    target.headYaw = Math.sin(elapsedSec * 0.95 + ag.wanderSeed) * 0.28;
    target.headPitch = 0.02 + breath * 0.5;
    target.armLPitch = -0.10;
    target.armLRoll = 0.34;
    target.forearmLPitch = -1.12;
    target.armRPitch = -0.10;
    target.armRRoll = -0.34;
    target.forearmRPitch = -1.12;
  }

  private poseIdle(
    ag: LiveVillagerAgent,
    dt: number,
    elapsedSec: number,
    state: TownState,
    bounds: MicroBounds,
    tired = false,
  ): void {
    this.decayLocomotionSpeed(ag, dt);
    const gY = this.updateAgentGrounding(ag, state, bounds, 0);
    ag.prevWalkX = ag.curX;
    ag.prevWalkZ = ag.curZ;
    ag.prevGroundY = gY;
    ag.smoothedSlopePitch *= 1 - Math.min(1, dt * 8);
    this.writeCalmIdlePose(ag.poseBlender.target, elapsedSec, ag, tired);
    this.stepAgentPose(
      ag,
      dt,
      state,
      bounds,
      ag.carryMesh !== null ? 'heavy_carry' : 'relaxed',
    );
  }

  private resetSleepState(ag: LiveVillagerAgent): void {
    ag.isSleepingSeated = false;
    ag.sleepTimer = 0;
    ag.sleepZzzBeat = 0;
    ag.sleepZzzTimer = 0.28;
    ag.pendingDawnWake = false;
    ag.dawnWakeDelaySec = 0;
  }

  private seedWorkerDaytimeStandby(
    ag: LiveVillagerAgent,
    b: PlacedBuilding,
    pausedByHunger: boolean,
    isNightOrDusk: boolean,
  ): boolean {
    if (!isNightOrDusk && !pausedByHunger && isBuildingOperational(b)) {
      const det = deterministicUnit(ag.wanderSeed, ++ag.decisionStep, 821);
      ag.activeStandbyRemainingSec = 22 + det * 12;
      ag.standbyInspectTimer = 6.5 + det * 3.0;
      ag.standbyInspectAtPile = buildingStoredUnits(b) > 0;
      return true;
    }
    ag.activeStandbyRemainingSec = 0;
    ag.standbyInspectTimer = 0;
    ag.standbyInspectAtPile = false;
    return false;
  }

  private seedHaulerDaytimeStandby(
    ag: LiveVillagerAgent,
    storage: PlacedBuilding,
    hungry: boolean,
    isNightOrDusk: boolean,
  ): boolean {
    if (!isNightOrDusk && !hungry && isBuildingOperational(storage)) {
      const det = deterministicUnit(ag.wanderSeed, ++ag.decisionStep, 829);
      ag.activeStandbyRemainingSec = 22 + det * 12;
      ag.standbyInspectAtPile = true;
      return true;
    }
    ag.activeStandbyRemainingSec = 0;
    ag.standbyInspectAtPile = false;
    return false;
  }

  /**
   * Ground-seated sleeping pose for idle assigned workers inside their plot:
   * - Hips lowered cleanly onto grass (`hipsY = -0.43`, seat rests at `y ≈ 0.04u`)
   * - Knees propped up comfortably & slightly splayed with boot soles flat on grass (`y ≈ 0.00u`)
   * - Torso gently slumped forward with slow, cozy breathing rhythm (~3.8s/cycle)
   * - Head drooped heavily forward & tilted to one shoulder with occasional sleepy bob
   * - Arms draped loosely over knees/lap
   */
  private writeSleepSeatedPose(
    target: PoseChannels,
    elapsedSec: number,
    ag: LiveVillagerAgent,
  ): void {
    resetPoseTarget(target);
    const leanSide = ag.wanderSeed % 2 === 0 ? 1 : -1;
    const breathPhase = elapsedSec * 1.65 + ag.wanderSeed * 0.61;
    const breath = Math.sin(breathPhase); // [-1, +1] slow sleepy breathing
    const slowSway = Math.sin(elapsedSec * 0.48 + ag.wanderSeed * 0.37);

    // Occasional gentle sleepy head-nod drift (~every 7.5s)
    const bobCycle = (elapsedSec * 0.133 + ag.wanderSeed * 0.19) % 1;
    const headBob =
      bobCycle > 0.72 ? Math.sin(((bobCycle - 0.72) / 0.28) * Math.PI) * 0.14 : 0;

    target.hipsY = -0.43 + breath * 0.006;
    target.hipsPitch = -0.06;
    target.hipsRoll = leanSide * 0.03;

    target.bodyPitch = 0.28 + breath * 0.055;
    target.bodyYaw = leanSide * 0.04;
    target.bodyRoll = leanSide * 0.055 + slowSway * 0.025;

    target.headPitch = 0.46 + breath * 0.06 + headBob;
    target.headYaw = leanSide * 0.09;
    target.headRoll = leanSide * 0.17 + slowSway * 0.04;

    // Sitting on the ground with knees comfortably bent up and boots resting on grass
    target.legLPitch = -1.92;
    target.legLRoll = 0.20;
    target.shinLPitch = 1.28;

    target.legRPitch = -1.86;
    target.legRRoll = -0.20;
    target.shinRPitch = 1.22;

    // Relaxed arms resting softly over bent knees / lap
    target.armLPitch = -0.78 + breath * 0.03;
    target.armLYaw = 0.20;
    target.armLRoll = 0.10;
    target.forearmLPitch = -0.68;

    target.armRPitch = -0.74 + breath * 0.03;
    target.armRYaw = -0.20;
    target.armRRoll = -0.10;
    target.forearmRPitch = -0.64;
  }

  /**
   * Blends a settled idle worker cleanly into their ground-seated nap pose inside the plot
   * and emits rhythmic 3-beat `z ... z ... Z` sleep glyphs from above their drooping head.
   */
  private poseSleepSeated(
    ag: LiveVillagerAgent,
    dt: number,
    elapsedSec: number,
    state: TownState,
    bounds: MicroBounds,
  ): void {
    this.decayLocomotionSpeed(ag, dt);
    const groundY = this.updateAgentGrounding(ag, state, bounds, 0, 1.24);
    this.writeSleepSeatedPose(ag.poseBlender.target, elapsedSec, ag);
    stepPoseBlender(ag.poseBlender, dt, 'relaxed');

    ag.isSleepingSeated = true;
    ag.sleepTimer += dt;

    if (ag.sleepTimer >= 0.45) {
      ag.sleepZzzTimer -= dt;
      if (ag.sleepZzzTimer <= 0) {
        if (!this.readOnly && ag.rig.root.visible && this.callbacks.onSleepZzzEmit) {
          const headX = ag.curX + Math.sin(ag.facingY) * 0.16;
          const headZ = ag.curZ + Math.cos(ag.facingY) * 0.16;
          this.callbacks.onSleepZzzEmit(headX, groundY + 1.02, headZ, ag.sleepZzzBeat, ag.wanderSeed);
        }
        ag.sleepZzzBeat = (ag.sleepZzzBeat + 1) % 3;
        ag.sleepZzzTimer = ag.sleepZzzBeat === 0 ? 1.25 : 0.62;
      }
    }
  }

  private findWalkableExitNear(
    state: TownState,
    origin: GridCoord,
    prevBuilding?: PlacedBuilding,
  ): GridCoord {
    if (isWalkableForVillager(state, origin.row, origin.col)) {
      return origin;
    }
    if (prevBuilding) {
      const pickup = findBuildingPickupCoord(state, prevBuilding, origin);
      if (isWalkableForVillager(state, pickup.row, pickup.col)) {
        return pickup;
      }
    }
    for (let rad = 1; rad <= 6; rad += 1) {
      for (let dr = -rad; dr <= rad; dr += 1) {
        for (let dc = -rad; dc <= rad; dc += 1) {
          if (Math.abs(dr) !== rad && Math.abs(dc) !== rad) continue;
          const r = origin.row + dr;
          const c = origin.col + dc;
          if (isWalkableForVillager(state, r, c)) {
            return { row: r, col: c };
          }
        }
      }
    }
    return origin;
  }

  private planPathTo(
    state: TownState,
    ag: LiveVillagerAgent,
    goal: GridCoord,
    isHauler = false,
  ): void {
    const start: GridCoord = {
      row: Math.floor(ag.curZ / CELL_WORLD_SIZE),
      col: Math.floor(ag.curX / CELL_WORLD_SIZE),
    };
    const path = findMicroPath(state, start, goal, { isHauler });
    ag.path = path.length > 0 ? path : [goal];
    ag.waypoints = buildSmoothedWaypoints(state, ag.curX, ag.curZ, ag.path);
    ag.waypointCursor = 0;
  }

  private planCommutePath(
    state: TownState,
    ag: LiveVillagerAgent,
    goal: GridCoord,
    prevBuilding?: PlacedBuilding,
  ): void {
    const curCell: GridCoord = {
      row: Math.floor(ag.curZ / CELL_WORLD_SIZE),
      col: Math.floor(ag.curX / CELL_WORLD_SIZE),
    };
    if (isWalkableForVillager(state, curCell.row, curCell.col)) {
      this.planPathTo(state, ag, goal);
      return;
    }
    const exitCoord = this.findWalkableExitNear(state, curCell, prevBuilding);
    const exitX = (exitCoord.col + 0.5) * CELL_WORLD_SIZE;
    const exitZ = (exitCoord.row + 0.5) * CELL_WORLD_SIZE;
    const tailPath = findMicroPath(state, exitCoord, goal);
    ag.path = tailPath.length > 0 ? [exitCoord, ...tailPath] : [exitCoord, goal];
    ag.waypoints = [
      { x: exitX, z: exitZ },
      ...buildSmoothedWaypoints(state, exitX, exitZ, tailPath),
    ];
    ag.waypointCursor = 0;
  }

  private planExitToScenicIdleGoal(
    state: TownState,
    bounds: MicroBounds,
    ag: LiveVillagerAgent,
    prevBuilding?: PlacedBuilding,
    isNightOrDusk = false,
  ): void {
    const goal = this.pickScenicIdleGoal(state, bounds, ag, isNightOrDusk);
    const curCell: GridCoord = {
      row: Math.floor(ag.curZ / CELL_WORLD_SIZE),
      col: Math.floor(ag.curX / CELL_WORLD_SIZE),
    };
    if (!goal) {
      if (!isWalkableForVillager(state, curCell.row, curCell.col)) {
        const exitCoord = this.findWalkableExitNear(state, curCell, prevBuilding);
        ag.path = [exitCoord];
        ag.waypoints = [
          {
            x: (exitCoord.col + 0.5) * CELL_WORLD_SIZE,
            z: (exitCoord.row + 0.5) * CELL_WORLD_SIZE,
          },
        ];
        ag.waypointCursor = 0;
      }
      return;
    }
    ag.pendingIdleGoal = goal.goal;
    this.planCommutePath(state, ag, goal.destCoord, prevBuilding);
  }

  // =========================================================================
  // CLEARING JOBS (`CHOP_TREE`, `CLEAR_OBSTACLE`, `FILL_POND`) & CARPENTER BUILDER
  // =========================================================================

  /**
   * Resolves the optimal nearest unobstructed side for a specific villager (`ag.curX, ag.curZ`)
   * approaching a building under construction/upgrade, tree, obstacle, or pond — so they
   * operate naturally from whichever reachable side they approach from instead of looping around.
   */
  private resolveNearestJobApproach(
    state: TownState,
    ag: LiveVillagerAgent,
    des: VillagerAssignment,
    assignedBuilding?: PlacedBuilding,
  ): VillagerAssignment {
    if (des.kind === 'BUILD_CONSTRUCTION' && assignedBuilding) {
      const bestSt = findNearestConstructionApproachStation(
        state,
        assignedBuilding,
        ag.curX,
        ag.curZ,
      );
      ag.constructionStation = bestSt;
      const perim = getConstructionPerimeterStations(state, assignedBuilding);
      let nearestIdx = 0;
      let nearestDist = Number.POSITIVE_INFINITY;
      for (let i = 0; i < perim.length; i += 1) {
        const st = perim[i]!;
        const d = Math.hypot(st.x - bestSt.x, st.z - bestSt.z);
        if (d < nearestDist) {
          nearestDist = d;
          nearestIdx = i;
        }
      }
      ag.stationIndex = nearestIdx;
      return {
        ...des,
        targetCoord: {
          row: Math.floor(bestSt.z / CELL_WORLD_SIZE),
          col: Math.floor(bestSt.x / CELL_WORLD_SIZE),
        },
        lookAtX: bestSt.lookX,
        lookAtZ: bestSt.lookZ,
      };
    }

    const agCell: GridCoord = {
      row: Math.floor(ag.curZ / CELL_WORLD_SIZE),
      col: Math.floor(ag.curX / CELL_WORLD_SIZE),
    };

    if (des.kind === 'CHOP_TREE' && des.clearingTargetId) {
      const tree = state.wildTrees.find((t) => t.id === des.clearingTargetId);
      if (tree) {
        const stand = findAdjacentWalkableCellForTree(state, tree, agCell);
        if (stand) return { ...des, targetCoord: stand };
      }
    } else if (des.kind === 'CLEAR_OBSTACLE' && des.clearingTargetId) {
      const obs = state.groundObstacles.find((o) => o.id === des.clearingTargetId);
      if (obs) {
        const stand = findAdjacentWalkableCellForObstacle(state, obs, agCell);
        if (stand) return { ...des, targetCoord: stand };
      }
    } else if (des.kind === 'FILL_POND' && des.clearingTargetId) {
      const pond = state.ponds.find((p) => p.id === des.clearingTargetId);
      if (pond) {
        const stand = findAdjacentWalkableCellForPond(state, pond, agCell);
        if (stand) return { ...des, targetCoord: stand };
      }
    }

    return des;
  }

  private updateClearingVillager(
    ag: LiveVillagerAgent,
    dt: number,
    elapsedSec: number,
    state: TownState,
    bounds: MicroBounds,
  ): number {
    const target = ag.assignment.targetCoord;
    if (!target) {
      this.poseIdle(ag, dt, elapsedSec, state, bounds);
      return 0;
    }

    if (!ag.arrivedAtJob) {
      if (ag.waypoints.length === 0) {
        this.planPathTo(state, ag, target);
      }
      const reached = this.stepAlongWaypoints(ag, dt, state, bounds, 1.68);
      if (reached) {
        ag.arrivedAtJob = true;
        ag.workPhaseClock = 0;
        ag.lastImpactBeatIndex = -1;
        if (!this.readOnly && ag.assignment.clearingTargetId) {
          this.callbacks.onClearingWorkerArrived?.(ag.assignment.clearingTargetId);
        }
      }
      return 0;
    }

    if (!this.readOnly && ag.assignment.clearingTargetId && this.callbacks.onClearingWorkerArrived) {
      const tid = ag.assignment.clearingTargetId;
      const pendingClear =
        state.wildTrees.some((t) => t.id === tid && t.clearingJob?.workerArrived === false) ||
        state.groundObstacles.some(
          (o) => o.id === tid && o.clearingJob?.workerArrived === false,
        ) ||
        state.ponds.some((p) => p.id === tid && p.clearingJob?.workerArrived === false);
      if (pendingClear) {
        this.callbacks.onClearingWorkerArrived(tid);
      }
    }

    this.decayLocomotionSpeed(ag, dt);
    ag.dynamicLookX = ag.assignment.lookAtX;
    ag.dynamicLookZ = ag.assignment.lookAtZ;
    const desiredYaw = Math.atan2(
      ag.assignment.lookAtX - ag.curX,
      ag.assignment.lookAtZ - ag.curZ,
    );
    this.updateYawSmooth(ag, desiredYaw, dt, 10);
    const groundY = this.updateAgentGrounding(ag, state, bounds, 0);

    if (ag.assignment.kind === 'FILL_POND') {
      this.animatePondShovel(ag, dt, groundY, state, bounds);
      return 0;
    }

    if (ag.assignment.clearingToolId === 'tool_pickaxe') {
      this.animateRockPickaxeWork(ag, dt, groundY, state, bounds);
      return 0;
    }

    // Tree chopping or brush clearing with axe (drives uChopImpact + wood_chips VFX)
    return this.animateAxeChopWork(ag, dt, groundY, state, bounds, 1.24);
  }

  /**
   * Dedicated Carpenter Builder routine (`BUILD_CONSTRUCTION`):
   * - Wears `'villager_builder'` model with built-in `Prop_Hammer` or swappable `'tool_hammer'`.
   * - Cycles around up to 4 walkable scaffold perimeter stations (`getConstructionPerimeterStations`)
   *   every `5.0–7.5s`, walking cleanly around scaffold corners via micro-grid waypoints.
   * - Executes 4 weighted `asymmetricStrikeWave` framing-hammer beats + 1 carpenter roof-framing
   *   inspection beat (`lookPitch = -0.28`, brow shade / hip rest, approving nod).
   */
  private updateBuilderVillager(
    ag: LiveVillagerAgent,
    dt: number,
    elapsedSec: number,
    state: TownState,
    bounds: MicroBounds,
  ): void {
    const b = ag.assignment.buildingId
      ? getBuildingById(state, ag.assignment.buildingId)
      : undefined;
    if (!b) {
      this.poseIdle(ag, dt, elapsedSec, state, bounds);
      return;
    }

    this.syncBuilderTools(ag);
    const stations = getConstructionPerimeterStations(state, b);
    let curStation = ag.constructionStation ?? stations[ag.stationIndex % stations.length]!;
    if (!ag.constructionStation) {
      ag.constructionStation = curStation;
    }

    // If a player places an obstacle onto the builder's chosen spot mid-build, smoothly re-pick the nearest open side
    const curCellR = Math.floor(curStation.z / CELL_WORLD_SIZE);
    const curCellC = Math.floor(curStation.x / CELL_WORLD_SIZE);
    if (
      !isWalkableForVillager(state, curCellR, curCellC) &&
      stations.some((st) =>
        isWalkableForVillager(
          state,
          Math.floor(st.z / CELL_WORLD_SIZE),
          Math.floor(st.x / CELL_WORLD_SIZE),
        ),
      )
    ) {
      curStation = findNearestConstructionApproachStation(state, b, ag.curX, ag.curZ);
      ag.constructionStation = curStation;
      ag.waypoints = [];
      ag.path = [];
      ag.waypointCursor = 0;
      if (ag.arrivedAtJob) {
        ag.movingToStation = true;
      }
    }

    if (!ag.arrivedAtJob) {
      const stationCell: GridCoord = {
        row: Math.floor(curStation.z / CELL_WORLD_SIZE),
        col: Math.floor(curStation.x / CELL_WORLD_SIZE),
      };
      if (
        ag.waypoints.length === 0 &&
        Math.hypot(curStation.x - ag.curX, curStation.z - ag.curZ) > 0.48
      ) {
        this.planCommutePath(state, ag, stationCell, b);
      }
      if (ag.waypoints.length > 0 && ag.waypointCursor < ag.waypoints.length) {
        this.stepAlongWaypoints(ag, dt, state, bounds, 1.65);
        return;
      }
      const reachedSpot = this.stepDirectToWorldPoint(
        ag,
        curStation.x,
        curStation.z,
        dt,
        state,
        bounds,
        1.48,
      );
      if (reachedSpot) {
        ag.arrivedAtJob = true;
        ag.lastPlotPoseKey = plotPoseKeyFor(b);
        ag.movingToStation = false;
        ag.workPhaseClock = 0;
        ag.lastImpactBeatIndex = -1;
        ag.stationDwellTimer =
          5.4 + deterministicUnit(ag.wanderSeed, ag.stationIndex, 577) * 2.1;
        if (!this.readOnly && b.builderArrived === false) {
          this.callbacks.onBuilderArrived?.(b.id);
        }
      }
      return;
    }

    if (!this.readOnly && b.builderArrived === false) {
      this.callbacks.onBuilderArrived?.(b.id);
    }

    if (ag.movingToStation) {
      if (ag.waypoints.length > 0 && ag.waypointCursor < ag.waypoints.length) {
        this.stepAlongWaypoints(ag, dt, state, bounds, 1.48);
        return;
      }
      const reachedSide = this.stepDirectToWorldPoint(
        ag,
        curStation.x,
        curStation.z,
        dt,
        state,
        bounds,
        1.38,
      );
      if (reachedSide) {
        ag.movingToStation = false;
        ag.workPhaseClock = 0;
        ag.lastImpactBeatIndex = -1;
        ag.stationDwellTimer =
          5.4 +
          deterministicUnit(ag.wanderSeed, ag.stationIndex + ++ag.decisionStep, 577) * 2.1;
      }
      return;
    }

    this.decayLocomotionSpeed(ag, dt);
    ag.dynamicLookX = curStation.lookX;
    ag.dynamicLookZ = curStation.lookZ;
    const desiredYaw = Math.atan2(curStation.lookX - ag.curX, curStation.lookZ - ag.curZ);
    this.updateYawSmooth(ag, desiredYaw, dt, 9.5);
    const groundY = this.updateAgentGrounding(ag, state, bounds, 0);

    this.animateBuilderConstructWork(ag, dt, groundY, state, bounds);

    ag.stationDwellTimer -= dt;
    if (ag.stationDwellTimer <= 0) {
      if (stations.length > 1) {
        let nextIdx = (ag.stationIndex + 1) % stations.length;
        for (let step = 1; step <= stations.length; step += 1) {
          const candIdx = (ag.stationIndex + step) % stations.length;
          const candSt = stations[candIdx]!;
          if (Math.hypot(candSt.x - curStation.x, candSt.z - curStation.z) >= 0.7) {
            nextIdx = candIdx;
            break;
          }
        }
        ag.stationIndex = nextIdx;
        const nextSt = stations[nextIdx]!;
        ag.constructionStation = nextSt;
        ag.movingToStation = true;
        const nextCell: GridCoord = {
          row: Math.floor(nextSt.z / CELL_WORLD_SIZE),
          col: Math.floor(nextSt.x / CELL_WORLD_SIZE),
        };
        this.planCommutePath(state, ag, nextCell, b);
      } else {
        ag.stationDwellTimer =
          5.4 + deterministicUnit(ag.wanderSeed, ++ag.decisionStep, 577) * 2.1;
      }
    }
  }

  private choreoAg: LiveVillagerAgent | null = null;
  private choreoState: TownState | null = null;
  private choreoBounds: MicroBounds | null = null;
  private readonly boundWorkChoreoCallbacks: WorkChoreoCallbacks = {
    emitWorkImpact: (kind, x, y, z, dirX = 0, dirZ = 1) => {
      this.callbacks.onWorkImpact?.(kind, x, y, z, dirX, dirZ);
    },
    stepPose: (dt, stiffness) => {
      if (this.choreoAg && this.choreoState && this.choreoBounds) {
        this.stepAgentPose(this.choreoAg, dt, this.choreoState, this.choreoBounds, stiffness);
      }
    },
  };

  private bindWorkChoreo(
    ag: LiveVillagerAgent,
    state: TownState,
    bounds: MicroBounds,
  ): WorkChoreoCallbacks {
    this.choreoAg = ag;
    this.choreoState = state;
    this.choreoBounds = bounds;
    return this.boundWorkChoreoCallbacks;
  }

  private animatePondShovel(
    ag: LiveVillagerAgent,
    dt: number,
    groundY: number,
    state: TownState,
    bounds: MicroBounds,
  ): void {
    choreoAnimatePondShovel(ag, dt, groundY, this.bindWorkChoreo(ag, state, bounds));
  }

  private animateRockPickaxeWork(
    ag: LiveVillagerAgent,
    dt: number,
    groundY: number,
    state: TownState,
    bounds: MicroBounds,
  ): void {
    choreoAnimateRockPickaxeWork(ag, dt, groundY, this.bindWorkChoreo(ag, state, bounds));
  }

  private animateAxeChopWork(
    ag: LiveVillagerAgent,
    dt: number,
    groundY: number,
    state: TownState,
    bounds: MicroBounds,
    swingDur = 1.28,
  ): number {
    return choreoAnimateAxeChopWork(
      ag,
      dt,
      groundY,
      this.bindWorkChoreo(ag, state, bounds),
      swingDur,
    );
  }

  private animateBuilderConstructWork(
    ag: LiveVillagerAgent,
    dt: number,
    groundY: number,
    state: TownState,
    bounds: MicroBounds,
  ): void {
    choreoAnimateBuilderConstructWork(ag, dt, groundY, this.bindWorkChoreo(ag, state, bounds));
  }

  private animateStationAction(
    ag: LiveVillagerAgent,
    action: StationWorkAction,
    workDt: number,
    groundY: number,
    hungrySlow: boolean,
    state: TownState,
    bounds: MicroBounds,
    isSheepPasture = false,
  ): void {
    choreoAnimateStationAction(
      ag,
      action,
      workDt,
      groundY,
      hungrySlow,
      this.bindWorkChoreo(ag, state, bounds),
      isSheepPasture,
    );
  }

  private animateCrouchTransfer(
    ag: LiveVillagerAgent,
    dt: number,
    elapsed: number,
    duration: number,
    state: TownState,
    bounds: MicroBounds,
  ): void {
    choreoAnimateCrouchTransfer(ag, dt, elapsed, duration, this.bindWorkChoreo(ag, state, bounds));
  }

  private animateWipeBrowPause(
    ag: LiveVillagerAgent,
    dt: number,
    elapsed: number,
    duration: number,
    state: TownState,
    bounds: MicroBounds,
    hasNearbyPartnerOrSpectator = false,
  ): void {
    choreoAnimateWipeBrowPause(
      ag,
      dt,
      elapsed,
      duration,
      this.bindWorkChoreo(ag, state, bounds),
      hasNearbyPartnerOrSpectator,
    );
  }

  private syncWorkerActionTools(
    ag: LiveVillagerAgent,
    isActiveWatering: boolean,
    defaultRoleToolsVisible: boolean,
  ): void {
    if (ag.isMayor) {
      // Never swing Prop_MayorScroll as a farm/camp tool; equip appropriate swappable tool instead!
      this.setAgentRoleToolsVisible(ag, false);
      if (!defaultRoleToolsVisible) {
        this.syncEquippedTool(ag, null);
        return;
      }
      if (isActiveWatering) {
        this.syncEquippedTool(ag, 'tool_watering_can');
        return;
      }
      const mayorWorkTool: SwappableToolId | null =
        ag.role === 'LUMBERJACK' || ag.role === 'SAWYER'
          ? 'tool_axe'
          : ag.role === 'MINER' || ag.role === 'STONEMASON'
            ? 'tool_pickaxe'
            : ag.role === 'FARMER'
              ? 'tool_shovel'
              : null;
      this.syncEquippedTool(ag, mayorWorkTool);
      return;
    }
    this.setAgentRoleToolsVisible(ag, defaultRoleToolsVisible);
    if (isActiveWatering) {
      this.syncEquippedTool(ag, 'tool_watering_can');
      return;
    }
    if (
      ag.equippedToolId === 'tool_watering_can' ||
      ag.equippedToolId === 'tool_water_bucket'
    ) {
      this.syncEquippedTool(ag, null);
    }
  }

  /**
   * Strict plot-bound building worker update (Milestone 1 invariant preserved 100%):
   * - Commutes via A* roads on fresh assignment (`COMMUTING_TO_POST`) with role tools stowed,
   *   then locks permanently INSIDE the plot.
   * - Uses `getDynamicFarmStations` for `FARM_PLOT` (with `'water_crops'` equipping
   *   `'tool_watering_can'` & stowing `Prop_Pitchfork`) and `getDynamicLivestockStations`
   *   for livestock pens.
   * - Executes the readable 6-beat choreography (`TO_SOURCE -> GATHER_WORK -> PICKUP_CROUCH ->
   *   CARRY_TO_PILE -> STACK_ON_PILE -> INSPECT_WIPE_BROW`).
   * - Transitions to `STANDBY_PORCH` with tools stowed whenever the building is paused.
   */
  private tryTriggerWorkerMilestoneCheer(ag: LiveVillagerAgent): boolean {
    if (
      !this.spatialGrid.findNearestWorldEvent(
        ag.curX,
        ag.curZ,
        8.5,
        this.scratchEventHit,
        ag.lastReactedEventId,
      )
    ) {
      return false;
    }
    const hit = this.scratchEventHit;
    if (
      hit.kind !== 'CONSTRUCTION_COMPLETE' &&
      hit.kind !== 'FISH_CAUGHT' &&
      hit.kind !== 'PANTRY_RESTOCKED'
    ) {
      return false;
    }
    ag.lastReactedEventId = hit.id;
    ag.activeEventKind = hit.kind;
    ag.workerCheerLookX = hit.x;
    ag.workerCheerLookZ = hit.z;
    const det = deterministicUnit(ag.wanderSeed, hit.id, 919);
    ag.workerCheerTimer = 1.8 + det * 0.5;
    return true;
  }

  private writeWorkerHaulerHandoffPose(
    target: PoseChannels,
    elapsedSec: number,
    ag: LiveVillagerAgent,
  ): void {
    resetPoseTarget(target);
    const wave = Math.sin(elapsedSec * 12.0 + ag.wanderSeed);
    const nod = Math.sin(clamp(ag.haulerAckBodyPauseSec / 1.15, 0, 1) * Math.PI);
    const rightHandBusy =
      (ag.equippedToolMesh !== null && ag.equippedToolMesh.visible) ||
      (ag.roleToolsVisible && ag.hasBuiltInProp);

    target.bodyPitch = 0.05 * nod;
    target.headPitch = 0.16 * nod;
    target.headRoll = 0.06 * wave;

    if (rightHandBusy) {
      // Friendly left-hand wave while holding workplace tool comfortably in right hand
      target.armLPitch = -1.48;
      target.armLRoll = 0.32 + wave * 0.14;
      target.forearmLPitch = -0.58 + wave * 0.34;
      target.armRPitch = -0.22;
      target.armRRoll = -0.14;
      target.forearmRPitch = -0.56;
    } else {
      target.armRPitch = -1.52;
      target.armRRoll = -0.34 + wave * 0.14;
      target.forearmRPitch = -0.56 + wave * 0.34;
      target.armLPitch = -0.14;
      target.armLRoll = 0.18;
      target.forearmLPitch = -0.52;
    }
  }

  private updateBuildingWorker(
    ag: LiveVillagerAgent,
    dt: number,
    elapsedSec: number,
    state: TownState,
    bounds: MicroBounds,
  ): void {
    const b = ag.assignment.buildingId
      ? getBuildingById(state, ag.assignment.buildingId)
      : undefined;
    if (!b) {
      if (ag.offDutyRoaming) {
        this.exitOffDutyRoaming(ag);
      }
      if (ag.assignment.buildingId) {
        this.releasePendingWorkerDelivery(ag.assignment.buildingId);
        this.pendingBakeryCarryByBuilding.delete(ag.assignment.buildingId);
      }
      this.clearWaterTripState(ag);
      this.clearCarryLoad(ag);
      this.syncWorkerActionTools(ag, false, false);
      this.poseIdle(ag, dt, elapsedSec, state, bounds);
      return;
    }

    const slotIdx = ag.assignment.workerSlotIndex ?? 0;
    if (
      isWorkerSlotFetchingWater(b, slotIdx) &&
      b.waterTrip &&
      (ag.arrivedAtJob || ag.insidePlotLocked || ag.offDutyRoaming || b.workerArrived !== false)
    ) {
      this.updateFarmWaterTripVillager(ag, b, b.waterTrip, dt, elapsedSec, state, bounds);
      return;
    }
    this.clearWaterTripState(ag, b);

    const yard = getBuildingYardStations(b);
    const activeSources = getActiveBuildingSources(b);
    const initialStationIdx = activeSources.length > 0 ? slotIdx % activeSources.length : 0;
    const st0 = activeSources[initialStationIdx] ?? yard.sources[0]!;
    const porchSpot =
      slotIdx > 0
        ? {
            ...yard.standbyPorch,
            x: isWorldPointInsideBuildingPlot(
              b,
              yard.standbyPorch.x + 0.44,
              yard.standbyPorch.z,
              0.2,
            )
              ? yard.standbyPorch.x + 0.44
              : isWorldPointInsideBuildingPlot(
                    b,
                    yard.standbyPorch.x - 0.44,
                    yard.standbyPorch.z,
                    0.2,
                  )
                ? yard.standbyPorch.x - 0.44
                : yard.standbyPorch.x,
          }
        : yard.standbyPorch;
    const { paused: isBlockedPaused, pausedByHunger } = isBuildingWorkerPaused(
      state,
      b,
      slotIdx,
    );
    const producedRes = primaryOutputItemForBuilding(b);
    const isCollectible = isCollectibleBuildingType(b.type);
    const pendingWorkerDrop = isCollectible
      ? (this.pendingWorkerDeliveryByBuilding.get(b.id) ?? 0)
      : 0;
    const siblingWorker =
      b.assignedWorkers > 1
        ? (this.agents.find(
            (other) =>
              other !== ag &&
              other.assignment.kind === 'WORK_BUILDING' &&
              other.assignment.buildingId === b.id,
          ) ?? null)
        : null;
    const siblingCarrying =
      siblingWorker !== null &&
      (siblingWorker.workerSubstate === 'PICKUP_CROUCH' ||
        siblingWorker.workerSubstate === 'CARRY_TO_PILE' ||
        siblingWorker.workerSubstate === 'STACK_ON_PILE');
    const hasRealDeliveryQueued = pendingWorkerDrop > 0 && !siblingCarrying;
    const inCarrySequence =
      ag.workerSubstate === 'PICKUP_CROUCH' ||
      ag.workerSubstate === 'CARRY_TO_PILE' ||
      ag.workerSubstate === 'STACK_ON_PILE';
    const completingFinalDelivery =
      ag.insidePlotLocked &&
      isBuildingOperational(b) &&
      b.assignedWorkers > 0 &&
      !pausedByHunger &&
      !this.readOnly &&
      Boolean(producedRes) &&
      (hasRealDeliveryQueued || inCarrySequence);
    const effectivePaused = isBlockedPaused && !completingFinalDelivery;

    // Off-duty worker mingling freely in village life while workplace is paused (zero economy impact)
    if (ag.offDutyRoaming) {
      const clockPhase = this.lastObservedDayPhase ?? evaluateWorldClock(state.worldClockSeconds).phase;
      const canStayOutAtNight =
        clockPhase !== 'NIGHT' ||
        ag.identity.chronotype === 'NIGHT_OWL' ||
        ag.identity.temperament === 'SOCIAL';
      const shouldStayOffDuty =
        effectivePaused &&
        !pausedByHunger &&
        isBuildingOperational(b) &&
        canStayOutAtNight;
      if (shouldStayOffDuty) {
        this.updateRoamingVillager(ag, dt, elapsedSec, state, bounds, this.lastIsNightOrDusk);
        return;
      }
      // Instant clock-in: release bench/chat cleanly and commute back to post via roads
      const benchApproach = this.exitOffDutyRoaming(ag);
      ag.insidePlotLocked = false;
      ag.arrivedAtJob = false;
      ag.movingToStation = false;
      ag.workerSubstate = 'COMMUTING_TO_POST';
      const curCell: GridCoord = {
        row: Math.floor(ag.curZ / CELL_WORLD_SIZE),
        col: Math.floor(ag.curX / CELL_WORLD_SIZE),
      };
      const entry = findBuildingPickupCoord(state, b, curCell);
      this.planCommutePath(state, ag, entry);
      if (benchApproach) {
        ag.waypoints.unshift({
          x: (benchApproach.col + 0.5) * CELL_WORLD_SIZE,
          z: (benchApproach.row + 0.5) * CELL_WORLD_SIZE,
        });
      }
    }

    // Phase 1: Freshly assigned villager commuting from town via roads into plot entrance
    if (!ag.insidePlotLocked) {
      ag.workerSubstate = 'COMMUTING_TO_POST';
      ag.inspectAtWorkbench = false;
      this.syncWorkerActionTools(ag, false, false);
      this.clearCarryLoad(ag);

      if (isWorldPointInsideBuildingPlot(b, ag.curX, ag.curZ, 0.2)) {
        ag.insidePlotLocked = true;
        ag.arrivedAtJob = true;
        ag.lastPlotPoseKey = plotPoseKeyFor(b);
        ag.stationIndex = initialStationIdx;
        ag.movingToStation = true;
        ag.dynamicTargetX = null;
        ag.dynamicTargetZ = null;
        if (isBlockedPaused) {
          ag.workerSubstate = 'STANDBY_PORCH';
          this.resetSleepState(ag);
          this.seedWorkerDaytimeStandby(ag, b, pausedByHunger, this.lastIsNightOrDusk);
          this.syncWorkerActionTools(ag, false, false);
        } else {
          ag.workerSubstate = 'TO_SOURCE';
          this.syncWorkerActionTools(ag, false, true);
        }
      } else if (!ag.arrivedAtJob) {
        const curCell: GridCoord = {
          row: Math.floor(ag.curZ / CELL_WORLD_SIZE),
          col: Math.floor(ag.curX / CELL_WORLD_SIZE),
        };
        const entry = ag.assignment.targetCoord ?? findBuildingPickupCoord(state, b, curCell);
        if (ag.waypoints.length === 0) {
          this.planCommutePath(state, ag, entry);
        }
        const reachedEntry = this.stepAlongWaypoints(ag, dt, state, bounds, 1.65);
        if (reachedEntry) {
          ag.arrivedAtJob = true;
        }
        return;
      } else {
        const entryDest = isBlockedPaused ? porchSpot : st0;
        const reachedInterior = this.stepDirectToWorldPoint(
          ag,
          entryDest.x,
          entryDest.z,
          dt,
          state,
          bounds,
          1.45,
        );
        if (reachedInterior || isWorldPointInsideBuildingPlot(b, ag.curX, ag.curZ, 0.25)) {
          ag.insidePlotLocked = true;
          ag.lastPlotPoseKey = plotPoseKeyFor(b);
          ag.stationIndex = initialStationIdx;
          ag.workPhaseClock = 0;
          ag.lastImpactBeatIndex = -1;
          if (!this.readOnly && b.workerArrived === false) {
            this.callbacks.onBuildingWorkerArrived?.(b.id);
          }
          if (isBlockedPaused) {
            ag.workerSubstate = 'STANDBY_PORCH';
            this.resetSleepState(ag);
            this.seedWorkerDaytimeStandby(ag, b, pausedByHunger, this.lastIsNightOrDusk);
            ag.movingToStation =
              Math.hypot(porchSpot.x - ag.curX, porchSpot.z - ag.curZ) > 0.08;
            this.syncWorkerActionTools(ag, false, false);
          } else {
            ag.workerSubstate = reachedInterior ? 'GATHER_WORK' : 'TO_SOURCE';
            ag.movingToStation = !reachedInterior;
            ag.stationDwellTimer = st0.dwellMinSec;
            this.syncWorkerActionTools(ag, false, true);
          }
        }
        return;
      }
    }

    if (!this.readOnly && ag.insidePlotLocked && b.workerArrived === false) {
      this.callbacks.onBuildingWorkerArrived?.(b.id);
    }

    // Hard safety guard: never allow an inside-plot worker to drift outside its own plot!
    if (!isWorldPointInsideBuildingPlot(b, ag.curX, ag.curZ, 0.18)) {
      const safeSpot = effectivePaused ? porchSpot : st0;
      ag.curX = safeSpot.x;
      ag.curZ = safeSpot.z;
      ag.stationIndex = initialStationIdx;
      ag.movingToStation = false;
      ag.inspectAtWorkbench = false;
      ag.dynamicTargetX = null;
      ag.dynamicTargetZ = null;
      ag.lastPlotPoseKey = plotPoseKeyFor(b);
      ag.workerSubstate = effectivePaused ? 'STANDBY_PORCH' : 'TO_SOURCE';
      if (effectivePaused) {
        this.resetSleepState(ag);
        this.seedWorkerDaytimeStandby(ag, b, pausedByHunger, this.lastIsNightOrDusk);
      }
      this.clearCarryLoad(ag);
      this.syncWorkerActionTools(ag, false, !effectivePaused);
    }

    // Paused / idle assigned worker:
    // - During daytime (when fed & operational), spend 22–34s in awake Active Daytime Standby
    //   (alternating pile inventory check & porch watch), then clock out into village life (`OFF_DUTY_ROAM`)!
    // - At dusk/night or when hungry, walk to interior rest spot & sleep with zZz (stagger-waking at Dawn).
    if (effectivePaused) {
      this.releasePendingWorkerDelivery(b.id);
      this.pendingBakeryCarryByBuilding.delete(b.id);
      if (ag.workerSubstate !== 'STANDBY_PORCH') {
        ag.workerSubstate = 'STANDBY_PORCH';
        ag.movingToStation = true;
        ag.inspectAtWorkbench = false;
        ag.dynamicTargetX = null;
        ag.dynamicTargetZ = null;
        this.resetSleepState(ag);
        this.seedWorkerDaytimeStandby(ag, b, pausedByHunger, this.lastIsNightOrDusk);
      }
      this.clearCarryLoad(ag);
      this.syncWorkerActionTools(ag, false, false);

      // Dawn stagger-wake: wake nighttime sleepers smoothly over 1–5s once daylight returns
      if (
        ag.isSleepingSeated &&
        ag.pendingDawnWake &&
        !this.lastIsNightOrDusk &&
        !pausedByHunger &&
        isBuildingOperational(b) &&
        ag.dawnWakeDelaySec <= 0
      ) {
        this.resetSleepState(ag);
        this.seedWorkerDaytimeStandby(ag, b, pausedByHunger, this.lastIsNightOrDusk);
      }

      const allowActiveStandby =
        !this.lastIsNightOrDusk &&
        !pausedByHunger &&
        isBuildingOperational(b) &&
        !ag.isSleepingSeated &&
        ag.activeStandbyRemainingSec > 0;

      if (allowActiveStandby) {
        ag.activeStandbyRemainingSec = Math.max(0, ag.activeStandbyRemainingSec - dt);
        if (
          ag.activeStandbyRemainingSec <= 0 &&
          pendingWorkerDrop <= 0 &&
          !inCarrySequence &&
          ag.carryResource === null
        ) {
          this.enterOffDutyRoaming(ag, state, bounds, b, this.lastIsNightOrDusk);
          return;
        }
        ag.standbyInspectTimer -= dt;
        if (ag.standbyInspectTimer <= 0) {
          const det = deterministicUnit(ag.wanderSeed, ++ag.decisionStep, 823);
          ag.standbyInspectAtPile =
            buildingStoredUnits(b) > 0 ? !ag.standbyInspectAtPile : false;
          ag.standbyInspectTimer = 6.5 + det * 3.5;
        }
        const standbySpot = ag.standbyInspectAtPile ? yard.pile : porchSpot;
        const distStandby = Math.hypot(standbySpot.x - ag.curX, standbySpot.z - ag.curZ);
        if (distStandby > 0.10) {
          ag.movingToStation = true;
          const arrivedSpot = this.stepDirectToWorldPoint(
            ag,
            standbySpot.x,
            standbySpot.z,
            dt,
            state,
            bounds,
            1.22,
            b,
          );
          if (arrivedSpot) {
            ag.movingToStation = false;
          }
          return;
        }
        ag.movingToStation = false;
        this.decayLocomotionSpeed(ag, dt);
        ag.dynamicLookX = standbySpot.lookX;
        ag.dynamicLookZ = standbySpot.lookZ;
        const standbyYaw = Math.atan2(standbySpot.lookX - ag.curX, standbySpot.lookZ - ag.curZ);
        this.updateYawSmooth(ag, standbyYaw, dt, 7.5);
        this.updateAgentGrounding(ag, state, bounds, 0);
        writeActiveStandbyTidyPose(
          ag.poseBlender.target,
          elapsedSec,
          ag.wanderSeed,
          ag.standbyInspectAtPile,
        );
        this.stepAgentPose(ag, dt, state, bounds, 'relaxed');
        return;
      }

      // Daytime standby already complete -> clock out smoothly into town life
      if (
        !this.lastIsNightOrDusk &&
        !pausedByHunger &&
        isBuildingOperational(b) &&
        !ag.isSleepingSeated &&
        ag.activeStandbyRemainingSec <= 0 &&
        pendingWorkerDrop <= 0 &&
        !inCarrySequence &&
        ag.carryResource === null
      ) {
        this.enterOffDutyRoaming(ag, state, bounds, b, this.lastIsNightOrDusk);
        return;
      }

      const distPorch = Math.hypot(porchSpot.x - ag.curX, porchSpot.z - ag.curZ);
      if (distPorch > 0.08) {
        ag.movingToStation = true;
        this.resetSleepState(ag);
        const arrivedPorch = this.stepDirectToWorldPoint(
          ag,
          porchSpot.x,
          porchSpot.z,
          dt,
          state,
          bounds,
          1.28,
          b,
        );
        if (arrivedPorch) {
          ag.movingToStation = false;
        }
        return;
      }

      ag.movingToStation = false;
      const porchYaw = Math.atan2(
        porchSpot.lookX - ag.curX,
        porchSpot.lookZ - ag.curZ,
      );
      this.updateYawSmooth(ag, porchYaw, dt, 8.0);
      this.poseSleepSeated(ag, dt, elapsedSec, state, bounds);
      return;
    }

    // Resume from STANDBY_PORCH / COMMUTING_TO_POST back to active 6-beat choreography
    if (ag.workerSubstate === 'STANDBY_PORCH' || ag.workerSubstate === 'COMMUTING_TO_POST') {
      ag.workerSubstate = 'TO_SOURCE';
      ag.movingToStation = true;
      ag.inspectAtWorkbench = false;
      ag.activeStandbyRemainingSec = 0;
      this.resetSleepState(ag);
      this.syncWorkerActionTools(ag, false, true);
    }
    ag.hadActiveWorkSinceSpawn = true;

    // Appetite-scaled work cadence: smoothly slows down to 50% swing rhythm when Starving (never naps during work!)
    const hungerMult = hungerProductionMultiplier(state);
    const hungrySlow = hungerMult < 0.85;
    const workDt = dt * hungerMult;
    const rawSource: WorldWorkStation =
      activeSources[ag.stationIndex % activeSources.length] ?? st0;
    let currentSource: WorldWorkStation = rawSource;
    if (activeSources.length === 1 && slotIdx > 0) {
      const dx = rawSource.lookX - rawSource.x;
      const dz = rawSource.lookZ - rawSource.z;
      const len = Math.hypot(dx, dz) || 1;
      const perpX = (-dz / len) * 0.44;
      const perpZ = (dx / len) * 0.44;
      if (isWorldPointInsideBuildingPlot(b, rawSource.x + perpX, rawSource.z + perpZ, 0.2)) {
        currentSource = { ...rawSource, x: rawSource.x + perpX, z: rawSource.z + perpZ };
      } else if (
        isWorldPointInsideBuildingPlot(b, rawSource.x - perpX, rawSource.z - perpZ, 0.2)
      ) {
        currentSource = { ...rawSource, x: rawSource.x - perpX, z: rawSource.z - perpZ };
      }
    }

    if (ag.workerSubstate === 'TO_SOURCE') {
      ag.inspectAtWorkbench = false;
      this.clearCarryLoad(ag);
      this.syncWorkerActionTools(ag, false, true);
      if (
        isLivestockBuildingType(b.type) &&
        currentSource.action === 'tend' &&
        ag.dynamicTargetX === null
      ) {
        this.pickShepherdSheepTarget(ag, b);
      }
      const targetX = ag.dynamicTargetX ?? currentSource.x;
      const targetZ = ag.dynamicTargetZ ?? currentSource.z;
      ag.movingToStation = true;
      const arrived = this.stepDirectToWorldPoint(
        ag,
        targetX,
        targetZ,
        dt,
        state,
        bounds,
        1.28,
        b,
      );
      if (arrived) {
        ag.movingToStation = false;
        ag.workerSubstate = 'GATHER_WORK';
        ag.workPhaseClock = 0;
        ag.lastImpactBeatIndex = -1;
        ag.shepherdNotifyCooldown = 0;
        const span = Math.max(0.4, currentSource.dwellMaxSec - currentSource.dwellMinSec);
        ag.stationDwellTimer =
          currentSource.dwellMinSec +
          deterministicUnit(ag.wanderSeed, ag.stationIndex + ag.decisionStep, 521) * span;
      }
      return;
    }

    if (ag.workerSubstate === 'GATHER_WORK') {
      ag.movingToStation = false;
      ag.inspectAtWorkbench = false;
      this.clearCarryLoad(ag);

      // Active-worker milestone cheer (CONSTRUCTION_COMPLETE / FISH_CAUGHT / PANTRY_RESTOCKED within 8.5u)
      if (ag.workerCheerTimer <= 0 && ag.haulerAckBodyPauseSec <= 0) {
        this.tryTriggerWorkerMilestoneCheer(ag);
      }
      if (ag.workerCheerTimer > 0) {
        ag.workerCheerTimer = Math.max(0, ag.workerCheerTimer - dt);
        this.syncWorkerActionTools(ag, false, false);
        this.decayLocomotionSpeed(ag, dt);
        ag.dynamicLookX = ag.workerCheerLookX;
        ag.dynamicLookZ = ag.workerCheerLookZ;
        const cheerYaw = Math.atan2(ag.workerCheerLookX - ag.curX, ag.workerCheerLookZ - ag.curZ);
        this.updateYawSmooth(ag, cheerYaw, dt, 10.0);
        const hopY = writeApplaudCheerPose(ag.poseBlender.target, elapsedSec, ag.wanderSeed);
        this.updateAgentGrounding(ag, state, bounds, hopY);
        this.stepAgentPose(ag, dt, state, bounds, 'snappy');
        if (ag.workerCheerTimer <= 0) {
          ag.activeEventKind = null;
        }
        return;
      }

      // Synchronized Hauler↔Worker full-body handoff acknowledgement (1.15s wave/nod)
      if (ag.haulerAckBodyPauseSec > 0) {
        ag.haulerAckBodyPauseSec = Math.max(0, ag.haulerAckBodyPauseSec - dt);
        const isWateringCrops =
          b.type === 'FARM_PLOT' && currentSource.action === 'water_crops';
        this.syncWorkerActionTools(ag, isWateringCrops, true);
        this.decayLocomotionSpeed(ag, dt);
        ag.dynamicLookX = ag.haulerAckLookX;
        ag.dynamicLookZ = ag.haulerAckLookZ;
        const ackYaw = Math.atan2(ag.haulerAckLookX - ag.curX, ag.haulerAckLookZ - ag.curZ);
        this.updateYawSmooth(ag, ackYaw, dt, 10.0);
        this.updateAgentGrounding(ag, state, bounds, 0);
        this.writeWorkerHaulerHandoffPose(ag.poseBlender.target, elapsedSec, ag);
        this.stepAgentPose(ag, dt, state, bounds, 'attentive');
        if (ag.haulerAckBodyPauseSec <= 0) {
          ag.haulerAckPartnerId = null;
        }
        return;
      }

      const isWateringCrops =
        b.type === 'FARM_PLOT' && currentSource.action === 'water_crops';
      const handsOnMachine = currentSource.action === 'power_sawmill';
      this.syncWorkerActionTools(ag, isWateringCrops, !handsOnMachine);

      const lookX = ag.dynamicTargetX !== null ? ag.dynamicLookX : currentSource.lookX;
      const lookZ = ag.dynamicTargetZ !== null ? ag.dynamicLookZ : currentSource.lookZ;
      ag.dynamicLookX = lookX;
      ag.dynamicLookZ = lookZ;
      this.decayLocomotionSpeed(ag, dt);
      const desiredYaw = Math.atan2(lookX - ag.curX, lookZ - ag.curZ);
      this.updateYawSmooth(ag, desiredYaw, dt, 8.5);
      const groundY = this.updateAgentGrounding(ag, state, bounds, 0);

      if (isLivestockBuildingType(b.type) && currentSource.action === 'tend') {
        ag.shepherdNotifyCooldown -= dt;
        if (ag.shepherdNotifyCooldown <= 0) {
          ag.shepherdNotifyCooldown = 0.6;
          this.callbacks.onShepherdTending?.(b.id, ag.curX, ag.curZ);
        }
      }

      this.animateStationAction(
        ag,
        currentSource.action,
        workDt,
        groundY,
        hungrySlow,
        state,
        bounds,
        b.type === 'SHEEP_PASTURE',
      );
      ag.stationDwellTimer -= workDt;

      // Immediately deliver newly produced resources once >= 0.45s into the work cycle (avoiding awkward mid-swing cuts),
      // alternating delivery priority between slot 0 & slot 1 on Lv.5+ dual-worker plots!
      const lastCarrierSlot = this.lastCarrierSlotByBuilding.get(b.id);
      const siblingReadyToRelay =
        siblingWorker !== null &&
        !siblingWorker.offDutyRoaming &&
        siblingWorker.insidePlotLocked &&
        siblingWorker.workerSubstate === 'GATHER_WORK' &&
        lastCarrierSlot === slotIdx;
      const deliveryThresholdSec = siblingReadyToRelay ? 1.15 : 0.45;
      const readyForImmediateDelivery =
        !this.readOnly && hasRealDeliveryQueued && ag.workPhaseClock >= deliveryThresholdSec;

      if (readyForImmediateDelivery || ag.stationDwellTimer <= 0) {
        const readOnlyVisualCarry =
          this.readOnly &&
          ag.stationDwellTimer <= 0 &&
          isCollectible &&
          buildingStoredUnits(b) > 0;
        const shouldCarryToPile =
          Boolean(producedRes) && (hasRealDeliveryQueued || readOnlyVisualCarry);

        // Lv.5+ dual-worker distinct-station de-duplication: skip sibling's active station index
        const sourceCount = Math.max(1, activeSources.length);
        let nextStationIdx: number;
        if (b.assignedWorkers > 1 && sourceCount === 2) {
          nextStationIdx = initialStationIdx;
        } else {
          nextStationIdx = (ag.stationIndex + 1) % sourceCount;
          if (
            b.assignedWorkers > 1 &&
            sourceCount >= 2 &&
            siblingWorker &&
            !siblingWorker.offDutyRoaming &&
            nextStationIdx === siblingWorker.stationIndex % sourceCount
          ) {
            nextStationIdx = (nextStationIdx + 1) % sourceCount;
          }
        }

        if (shouldCarryToPile) {
          this.lastCarrierSlotByBuilding.set(b.id, slotIdx);
          ag.stationIndex = nextStationIdx;
          ag.decisionStep += 1;
          ag.dynamicTargetX = null;
          ag.dynamicTargetZ = null;
          ag.workerSubstate = 'PICKUP_CROUCH';
          ag.subPhaseDuration = 0.46;
          ag.subPhaseTimer = 0.46;
          this.syncWorkerActionTools(ag, false, false);
        } else if (ag.stationDwellTimer <= 0) {
          // No resource produced yet — NEVER fake-carry an imaginary prop over to `yard.pile`!
          ag.decisionStep += 1;
          ag.dynamicTargetX = null;
          ag.dynamicTargetZ = null;
          if (
            (activeSources.length > 1 && !(b.assignedWorkers > 1 && activeSources.length === 2)) ||
            isLivestockBuildingType(b.type)
          ) {
            ag.stationIndex = nextStationIdx;
            ag.workerSubstate = 'TO_SOURCE';
            ag.movingToStation = true;
          } else {
            // Single-station or dedicated 2-station dual-worker bench: brief 1.1s breath with empty hands
            ag.workerSubstate = 'INSPECT_WIPE_BROW';
            ag.inspectAtWorkbench = true;
            ag.subPhaseDuration = 1.1;
            ag.subPhaseTimer = 1.1;
            this.syncWorkerActionTools(ag, false, false);
          }
        }
      }
      return;
    }

    if (ag.workerSubstate === 'PICKUP_CROUCH') {
      if (
        !this.readOnly &&
        isCollectible &&
        pendingWorkerDrop <= 0 &&
        buildingStoredUnits(b) <= 0 &&
        this.getUnpickedHaulerHoldForBuilding(b.id) <= 0
      ) {
        this.clearCarryLoad(ag);
        ag.workerSubstate = 'TO_SOURCE';
        ag.movingToStation = true;
        this.syncWorkerActionTools(ag, false, true);
        return;
      }
      ag.movingToStation = false;
      ag.inspectAtWorkbench = false;
      this.syncWorkerActionTools(ag, false, false);
      this.decayLocomotionSpeed(ag, dt);
      const lookX = ag.dynamicTargetX !== null ? ag.dynamicLookX : currentSource.lookX;
      const lookZ = ag.dynamicTargetZ !== null ? ag.dynamicLookZ : currentSource.lookZ;
      ag.dynamicLookX = lookX;
      ag.dynamicLookZ = lookZ;
      this.updateYawSmooth(ag, Math.atan2(lookX - ag.curX, lookZ - ag.curZ), dt, 9.0);
      this.updateAgentGrounding(ag, state, bounds, 0);
      const dur = ag.subPhaseDuration > 0 ? ag.subPhaseDuration : 0.46;
      this.animateCrouchTransfer(ag, dt, dur - ag.subPhaseTimer, dur, state, bounds);
      ag.subPhaseTimer -= dt;
      if (ag.subPhaseTimer <= 0.22 && producedRes && !ag.carryResource) {
        this.attachCarryLoad(ag, producedRes);
      }
      if (ag.subPhaseTimer <= 0) {
        if (producedRes) {
          this.attachCarryLoad(ag, producedRes);
        }
        ag.workerSubstate = 'CARRY_TO_PILE';
        ag.movingToStation = true;
      }
      return;
    }

    if (ag.workerSubstate === 'CARRY_TO_PILE') {
      if (
        !this.readOnly &&
        isCollectible &&
        pendingWorkerDrop <= 0 &&
        buildingStoredUnits(b) <= 0 &&
        this.getUnpickedHaulerHoldForBuilding(b.id) <= 0
      ) {
        this.clearCarryLoad(ag);
        ag.workerSubstate = 'TO_SOURCE';
        ag.movingToStation = true;
        this.syncWorkerActionTools(ag, false, true);
        return;
      }
      ag.inspectAtWorkbench = false;
      this.syncWorkerActionTools(ag, false, false);
      if (producedRes && !ag.carryResource) {
        this.attachCarryLoad(ag, producedRes);
      }
      ag.movingToStation = true;
      const arrivedPile = this.stepDirectToWorldPoint(
        ag,
        yard.pile.x,
        yard.pile.z,
        dt,
        state,
        bounds,
        1.18,
        b,
      );
      if (arrivedPile) {
        ag.movingToStation = false;
        ag.workerSubstate = 'STACK_ON_PILE';
        ag.subPhaseDuration = 0.46;
        ag.subPhaseTimer = 0.46;
      }
      return;
    }

    if (ag.workerSubstate === 'STACK_ON_PILE') {
      ag.movingToStation = false;
      ag.inspectAtWorkbench = false;
      this.syncWorkerActionTools(ag, false, false);
      this.decayLocomotionSpeed(ag, dt);
      ag.dynamicLookX = yard.pile.lookX;
      ag.dynamicLookZ = yard.pile.lookZ;
      this.updateYawSmooth(
        ag,
        Math.atan2(yard.pile.lookX - ag.curX, yard.pile.lookZ - ag.curZ),
        dt,
        9.5,
      );
      this.updateAgentGrounding(ag, state, bounds, 0);
      const dur = ag.subPhaseDuration > 0 ? ag.subPhaseDuration : 0.46;
      this.animateCrouchTransfer(ag, dt, dur - ag.subPhaseTimer, dur, state, bounds);
      ag.subPhaseTimer -= dt;
      if (ag.subPhaseTimer <= 0.20) {
        if (ag.carryResource) {
          this.clearCarryLoad(ag);
        }
        // Release the pending delivery hold at the exact crouch-release moment so `Stock_Primary_*`
        // spawns right under the worker's hands!
        this.releasePendingWorkerDelivery(b.id);
        this.pendingBakeryCarryByBuilding.delete(b.id);
      }
      if (ag.subPhaseTimer <= 0) {
        this.clearCarryLoad(ag);
        this.releasePendingWorkerDelivery(b.id);
        this.pendingBakeryCarryByBuilding.delete(b.id);
        ag.workerSubstate = 'INSPECT_WIPE_BROW';
        ag.inspectAtWorkbench = false;
        ag.subPhaseDuration = 1.65;
        ag.subPhaseTimer = 1.65;
      }
      return;
    }

    // INSPECT_WIPE_BROW: calm pause/breath either at workbench (1.1s) or after stacking on pile (1.65s)
    ag.movingToStation = false;
    this.clearCarryLoad(ag);
    this.syncWorkerActionTools(ag, false, false);
    this.decayLocomotionSpeed(ag, dt);

    if (ag.inspectAtWorkbench && !this.readOnly && hasRealDeliveryQueued && producedRes) {
      ag.inspectAtWorkbench = false;
      ag.workerSubstate = 'PICKUP_CROUCH';
      ag.subPhaseDuration = 0.46;
      ag.subPhaseTimer = 0.46;
      return;
    }

    const wipeLookX = ag.inspectAtWorkbench ? currentSource.lookX : yard.pile.lookX;
    const wipeLookZ = ag.inspectAtWorkbench ? currentSource.lookZ : yard.pile.lookZ;
    ag.dynamicLookX = wipeLookX;
    ag.dynamicLookZ = wipeLookZ;
    this.updateYawSmooth(
      ag,
      Math.atan2(wipeLookX - ag.curX, wipeLookZ - ag.curZ),
      dt,
      7.5,
    );
    this.updateAgentGrounding(ag, state, bounds, 0);
    const wipeDur = ag.subPhaseDuration > 0 ? ag.subPhaseDuration : 1.65;
    let nearbyPeerId: string | null = null;
    for (let i = 0; i < this.agents.length; i += 1) {
      const other = this.agents[i]!;
      if (other.id === ag.id || !other.rig.root.visible) continue;
      if (
        (other.assignment.kind === 'WORK_BUILDING' &&
          other.assignment.buildingId === b.id &&
          !other.isSleepingSeated &&
          !other.offDutyRoaming) ||
        (this.isRoamEligible(other) &&
          other.idleBehavior === 'WATCH_WORK' &&
          other.pendingIdleGoal?.watchBuildingId === b.id)
      ) {
        nearbyPeerId = other.id;
        break;
      }
    }
    if (nearbyPeerId && ag.subPhaseTimer <= wipeDur * 0.45 && ag.coworkerLookTimer <= 0) {
      ag.coworkerLookAgentId = nearbyPeerId;
      ag.coworkerLookTimer = 0.85;
    }
    this.animateWipeBrowPause(
      ag,
      dt,
      wipeDur - ag.subPhaseTimer,
      wipeDur,
      state,
      bounds,
      nearbyPeerId !== null,
    );
    ag.subPhaseTimer -= dt;
    if (ag.subPhaseTimer <= 0) {
      const wasAtWorkbench = ag.inspectAtWorkbench;
      ag.inspectAtWorkbench = false;
      if (
        wasAtWorkbench &&
        Math.hypot(currentSource.x - ag.curX, currentSource.z - ag.curZ) <= 0.08
      ) {
        ag.workerSubstate = 'GATHER_WORK';
        ag.movingToStation = false;
        ag.workPhaseClock = 0;
        ag.lastImpactBeatIndex = -1;
        const isWateringNext =
          b.type === 'FARM_PLOT' && currentSource.action === 'water_crops';
        this.syncWorkerActionTools(ag, isWateringNext, true);
        const span = Math.max(0.4, currentSource.dwellMaxSec - currentSource.dwellMinSec);
        ag.stationDwellTimer =
          currentSource.dwellMinSec +
          deterministicUnit(ag.wanderSeed, ag.stationIndex + ag.decisionStep, 521) * span;
      } else {
        this.syncWorkerActionTools(ag, false, true);
        ag.workerSubstate = 'TO_SOURCE';
        ag.movingToStation = true;
      }
    }
  }

  private pickShepherdSheepTarget(ag: LiveVillagerAgent, pasture: PlacedBuilding): void {
    const sheep = this.callbacks.getSheepPositionsForPasture?.(pasture.id);
    if (!sheep || sheep.length === 0) return;

    const chosen = sheep[(ag.stationIndex + ag.wanderSeed) % sheep.length]!;
    const fw = buildingFootprintWidth(pasture);
    const fh = buildingFootprintHeight(pasture);
    const cx = (pasture.microCol + fw * 0.5) * CELL_WORLD_SIZE;
    const cz = (pasture.microRow + fh * 0.5) * CELL_WORLD_SIZE;

    let dx = ag.curX - chosen.x;
    let dz = ag.curZ - chosen.z;
    let d = Math.hypot(dx, dz);
    if (d < 0.08) {
      dx = cx - chosen.x;
      dz = cz - chosen.z;
      d = Math.hypot(dx, dz);
    }
    if (d < 0.08) {
      dx = 0;
      dz = 1;
      d = 1;
    }

    const rawX = chosen.x + (dx / d) * 0.62;
    const rawZ = chosen.z + (dz / d) * 0.62;
    // Strictly clamp inside pasture plot bounds!
    const clampedX = clamp(
      rawX,
      pasture.microCol * CELL_WORLD_SIZE + 0.34,
      (pasture.microCol + fw) * CELL_WORLD_SIZE - 0.34,
    );
    const clampedZ = clamp(
      rawZ,
      pasture.microRow * CELL_WORLD_SIZE + 0.34,
      (pasture.microRow + fh) * CELL_WORLD_SIZE - 0.34,
    );

    if (isWorldPointInsideBuildingPlot(pasture, clampedX, clampedZ, 0.28)) {
      ag.dynamicTargetX = clampedX;
      ag.dynamicTargetZ = clampedZ;
      ag.dynamicLookX = chosen.x;
      ag.dynamicLookZ = chosen.z;
      if (Math.hypot(clampedX - ag.curX, clampedZ - ag.curZ) > 0.25) {
        ag.movingToStation = true;
      }
    }
  }

  // =========================================================================
  // AUTHORITATIVE 3D SPECIALIST HAULER (1:1 WITH `storage.haulerTrip`)
  // =========================================================================

  /**
   * Authoritative 3D Specialist Hauler visualization:
   * - Synchronizes 1:1 with `storage.haulerTrip` from pure `TownState` (ZERO client-side
   *   resource mutations or double-credits!).
   * - Interpolates smoothly at 60fps along the exact same A* road polyline (`computeHaulerLegPlan`)
   *   with safe corner-rounding, weighted carry gaits, and knee-bent pickup/dropoff crouches.
   * - Freezes cleanly in place if `Food === 0` (`hungry`).
   * - When idle (`haulerTrip === null`), walks smoothly back to its Storage loading apron and tidies.
   */
  private notifyProducerWorkersOfHaulerPickup(
    haulerAg: LiveVillagerAgent,
    targetBuildingId: string,
  ): void {
    let nearestWorker: LiveVillagerAgent | null = null;
    let nearestDist = Infinity;
    for (let wIdx = 0; wIdx < this.agents.length; wIdx += 1) {
      const wAg = this.agents[wIdx]!;
      if (
        wAg.assignment.kind === 'WORK_BUILDING' &&
        wAg.assignment.buildingId === targetBuildingId &&
        wAg.insidePlotLocked &&
        !wAg.isSleepingSeated &&
        !wAg.offDutyRoaming
      ) {
        wAg.haulerAckTimer = 1.3;
        wAg.haulerAckLookX = haulerAg.curX;
        wAg.haulerAckLookZ = haulerAg.curZ;
        if (
          wAg.carryResource === null &&
          (wAg.workerSubstate === 'GATHER_WORK' || wAg.workerSubstate === 'STANDBY_PORCH')
        ) {
          const d = Math.hypot(wAg.curX - haulerAg.curX, wAg.curZ - haulerAg.curZ);
          if (d < nearestDist) {
            nearestDist = d;
            nearestWorker = wAg;
          }
        }
      }
    }
    if (
      nearestWorker &&
      (nearestWorker.haulerAckPartnerId !== haulerAg.id || nearestWorker.haulerAckBodyPauseSec <= 0)
    ) {
      nearestWorker.haulerAckBodyPauseSec = 1.15;
      nearestWorker.haulerAckPartnerId = haulerAg.id;
      nearestWorker.haulerAckLookX = haulerAg.curX;
      nearestWorker.haulerAckLookZ = haulerAg.curZ;
    }
  }

  private updateFarmWaterTripVillager(
    ag: LiveVillagerAgent,
    farm: PlacedBuilding,
    trip: WaterFetchTripState,
    dt: number,
    _elapsedSec: number,
    state: TownState,
    bounds: MicroBounds,
  ): void {
    let exitedBenchApproach: GridCoord | null = null;
    if (ag.offDutyRoaming) {
      exitedBenchApproach = this.exitOffDutyRoaming(ag);
    }
    ag.arrivedAtJob = true;
    ag.insidePlotLocked = false;
    ag.hadActiveWorkSinceSpawn = true;
    ag.activeStandbyRemainingSec = 0;
    ag.workerSubstate = trip.phase === 'TO_FARM' ? 'CARRY_TO_PILE' : 'GATHER_WORK';
    this.clearCarryLoad(ag);
    this.setAgentRoleToolsVisible(ag, false);
    this.syncEquippedTool(ag, 'tool_water_bucket');
    this.resetSleepState(ag);

    if (!this.readOnly && farm.workerArrived === false) {
      this.callbacks.onBuildingWorkerArrived?.(farm.id);
    }

    if (ag.waterLastPhase !== trip.phase) {
      if (trip.phase === 'TO_WELL') {
        ag.waterWellSplashFired = false;
        ag.waterBarrelSplashFired = false;
      } else {
        ag.waterBarrelSplashFired = false;
      }
      ag.waterLastPhase = trip.phase;
    }

    const well = getBuildingById(state, trip.wellBuildingId) ?? findTownWell(state);
    const barrelAnchor = getFarmWaterBarrelWorldAnchor(farm);
    if (!well) {
      this.setBucketWaterFillVisible(ag, trip.phase === 'TO_FARM');
      this.stepDirectToWorldPoint(
        ag,
        barrelAnchor.standX,
        barrelAnchor.standZ,
        dt,
        state,
        bounds,
        FARMER_WATER_SPEED_EMPTY,
      );
      return;
    }

    const laden = trip.phase === 'TO_FARM';
    const nominalBaseSpeed = laden ? FARMER_WATER_SPEED_LADEN : FARMER_WATER_SPEED_EMPTY;
    const pauseSec = laden ? WATER_BARREL_POUR_PAUSE_SECONDS : WATER_WELL_FILL_PAUSE_SECONDS;
    const effElapsed = Math.min(
      trip.legTotalSeconds,
      trip.legElapsedSeconds + this.simSubTickSec,
    );
    const remSec = Math.max(0, trip.legTotalSeconds - effElapsed);
    const walkDuration = Math.max(0.25, trip.legTotalSeconds - pauseSec);

    const wellCenterX = (well.microCol + buildingFootprintWidth(well) * 0.5) * CELL_WORLD_SIZE;
    const wellCenterZ = (well.microRow + buildingFootprintHeight(well) * 0.5) * CELL_WORLD_SIZE;
    const farmRotBit = effectiveBuildingRotated(farm) ? 1 : 0;
    const polyKey = `${trip.phase}:${farm.microRow}_${farm.microCol}:${farmRotBit}:${well.microRow}_${well.microCol}|${this.lastPathLayoutHash}`;

    const isNewLeg = !ag.waterPolyline || !ag.waterPolyline.key.startsWith(`${trip.phase}:`);
    let needsReplan = !ag.waterPolyline || ag.waterPolyline.key !== polyKey;
    if (!needsReplan && ag.waterPolyline) {
      const curFrac = clamp(
        (ag.waterVisualElapsed - ag.waterPolyline.startElapsed) /
          Math.max(0.25, ag.waterPolyline.spanSeconds),
        0,
        1,
      );
      const curSample = samplePolyline(ag.waterPolyline, curFrac);
      if (Math.hypot(ag.curX - curSample.x, ag.curZ - curSample.z) > 0.45) {
        needsReplan = true;
      }
    }

    if (needsReplan) {
      const plan = computeWaterFetchLegPlan(state, farm, well, laden);
      const currentCoord: GridCoord = {
        row: Math.floor(ag.curZ / CELL_WORLD_SIZE),
        col: Math.floor(ag.curX / CELL_WORLD_SIZE),
      };
      const planLast = plan.waypoints[plan.waypoints.length - 1];
      let destCoord: GridCoord;
      if (laden) {
        const standHint: GridCoord = {
          row: Math.floor(barrelAnchor.standZ / CELL_WORLD_SIZE),
          col: Math.floor(barrelAnchor.standX / CELL_WORLD_SIZE),
        };
        destCoord = planLast ?? findBuildingPickupCoord(state, farm, standHint);
      } else {
        destCoord = findBuildingPickupCoord(state, well, currentCoord);
      }

      let path: GridCoord[];
      if (isWalkableForVillager(state, currentCoord.row, currentCoord.col)) {
        path = findMicroPath(state, currentCoord, destCoord, { isHauler: true });
      } else {
        const insideOwnFarm = isWorldPointInsideBuildingPlot(farm, ag.curX, ag.curZ, 0.05);
        const exitCoord =
          exitedBenchApproach ??
          (insideOwnFarm
            ? findBuildingPickupCoord(state, farm, currentCoord)
            : this.findWalkableExitNear(state, currentCoord));
        const tailPath = findMicroPath(state, exitCoord, destCoord, { isHauler: true });
        path = tailPath.length > 0 ? [exitCoord, ...tailPath] : [exitCoord, destCoord];
      }

      const endX = laden ? barrelAnchor.standX : (destCoord.col + 0.5) * CELL_WORLD_SIZE;
      const endZ = laden ? barrelAnchor.standZ : (destCoord.row + 0.5) * CELL_WORLD_SIZE;
      const built = buildPolylinePoints(
        state,
        ag.curX,
        ag.curZ,
        path,
        endX,
        endZ,
        nominalBaseSpeed,
      );
      const replanStartElapsed = isNewLeg
        ? clamp(effElapsed, 0, Math.max(0, walkDuration - 0.25))
        : clamp(ag.waterVisualElapsed, 0, Math.max(0, walkDuration - 0.25));
      const remainingSimSec = Math.max(0.25, walkDuration - replanStartElapsed);
      const spanSeconds = Math.max(remainingSimSec, built.totalTime / 1.3);
      ag.waterPolyline = {
        key: polyKey,
        points: built.points,
        totalDist: built.totalDist,
        totalTime: built.totalTime,
        startElapsed: replanStartElapsed,
        spanSeconds,
        destLookX: laden ? barrelAnchor.barrelX : wellCenterX,
        destLookZ: laden ? barrelAnchor.barrelZ : wellCenterZ,
      };
      ag.waterVisualElapsed = replanStartElapsed;
    }

    const poly = ag.waterPolyline!;
    const roadMult = pathSpeedMultiplierAt(
      state,
      Math.floor(ag.curZ / CELL_WORLD_SIZE),
      Math.floor(ag.curX / CELL_WORLD_SIZE),
    );
    ag.smoothedRoadMult += (roadMult - ag.smoothedRoadMult) * (1 - Math.exp(-3.5 * dt));

    const maxEndElapsed = poly.startElapsed + poly.spanSeconds;
    const clockError = effElapsed - ag.waterVisualElapsed;
    const maxRate = clockError > 1.5 ? 1.24 : 1.08;
    const rate = clamp(1.0 + clockError * 0.45, 0.92, maxRate);
    ag.waterVisualElapsed = Math.min(maxEndElapsed, ag.waterVisualElapsed + dt * rate);

    const polySpan = Math.max(0.25, poly.spanSeconds);
    const timeFrac = clamp((ag.waterVisualElapsed - poly.startElapsed) / polySpan, 0, 1);
    const sample = samplePolyline(poly, timeFrac);

    const prevX = ag.curX;
    const prevZ = ag.curZ;
    let nextX = sample.x;
    let nextZ = sample.z;
    if (dt > 0) {
      const dx = nextX - prevX;
      const dz = nextZ - prevZ;
      const moveDist = Math.hypot(dx, dz);
      const maxFrameDist = 3.15 * dt;
      if (moveDist > maxFrameDist && moveDist > 1e-6) {
        const sc = maxFrameDist / moveDist;
        nextX = prevX + dx * sc;
        nextZ = prevZ + dz * sc;
      }
    }
    ag.curX = nextX;
    ag.curZ = nextZ;

    const polyEnd = poly.points[poly.points.length - 1]!;
    const distToEndpoint = Math.hypot(polyEnd.x - ag.curX, polyEnd.z - ag.curZ);
    const inPauseWindow = remSec <= pauseSec && distToEndpoint <= 0.26;

    if (!laden) {
      if (!inPauseWindow) {
        this.setBucketWaterFillVisible(ag, false);
        const stepDx = ag.curX - prevX;
        const stepDz = ag.curZ - prevZ;
        const dirX = Math.hypot(stepDx, stepDz) > 1e-4 ? stepDx : sample.dirX;
        const dirZ = Math.hypot(stepDx, stepDz) > 1e-4 ? stepDz : sample.dirZ;
        if (Math.hypot(dirX, dirZ) > 1e-4) {
          this.updateYawSmooth(ag, Math.atan2(dirX, dirZ), dt, 10);
        }
        const ahead = samplePolyline(poly, Math.min(1, timeFrac + 0.04));
        if (Math.hypot(ahead.dirX, ahead.dirZ) > 1e-4) {
          const aheadYaw = Math.atan2(ahead.dirX, ahead.dirZ);
          const diff = clamp(normalizeAngleDiff(aheadYaw - ag.facingY), -0.35, 0.35);
          ag.lookAheadYaw += (diff - ag.lookAheadYaw) * (1 - Math.exp(-7 * dt));
        }
        const speedScale = clamp(poly.totalTime / polySpan, 0.75, 1.3);
        const smoothTargetSpeed = nominalBaseSpeed * ag.smoothedRoadMult * rate * speedScale;
        const rampK = smoothTargetSpeed > ag.curSpeed ? 5.5 : 7.5;
        ag.curSpeed += (smoothTargetSpeed - ag.curSpeed) * (1 - Math.exp(-rampK * dt));
        this.applyWalkStep(ag, dt, nominalBaseSpeed, state, bounds);
        return;
      }

      // Well fill pause (`<= WATER_WELL_FILL_PAUSE_SECONDS`): two-beat windlass crank / bucket dip
      this.decayLocomotionSpeed(ag, dt);
      const lookYaw = Math.atan2(wellCenterX - ag.curX, wellCenterZ - ag.curZ);
      this.updateYawSmooth(ag, lookYaw, dt, 11.5);
      this.updateAgentGrounding(ag, state, bounds, 0);

      const fillProgress = clamp(
        (WATER_WELL_FILL_PAUSE_SECONDS - remSec) / Math.max(0.1, WATER_WELL_FILL_PAUSE_SECONDS),
        0,
        1,
      );
      const bucketNowFull = fillProgress >= 0.5;
      this.setBucketWaterFillVisible(ag, bucketNowFull);

      if (bucketNowFull && !ag.waterWellSplashFired) {
        ag.waterWellSplashFired = true;
        const wellGroundY = evaluateTerrainElevation(state.ponds, wellCenterX, wellCenterZ, bounds);
        this.callbacks.onWorkImpact?.('water_splash', wellCenterX, wellGroundY + 0.56, wellCenterZ);
        this.callbacks.onWorkFoley?.('water_splash', wellCenterX, wellCenterZ);
      }

      const crankAngle = fillProgress * Math.PI * 4.0;
      const crankSin = Math.sin(crankAngle);
      const crankCos = Math.cos(crankAngle);
      const p = ag.poseBlender.target;
      resetPoseTarget(p);
      if (fillProgress < 0.5) {
        // Beat 1: Dip bucket & start turning windlass crank
        const dipEnv = Math.sin(fillProgress * 2.0 * Math.PI);
        p.hipsY = -0.08 * dipEnv - 0.02;
        p.bodyPitch = 0.22 + 0.08 * dipEnv;
        p.headPitch = 0.16;
        p.armLPitch = -0.96 + crankSin * 0.28;
        p.armLRoll = 0.14;
        p.forearmLPitch = -0.78 + crankCos * 0.24;
        p.armRPitch = -0.84 - 0.18 * dipEnv;
        p.armRRoll = -0.10;
        p.forearmRPitch = -0.46;
      } else {
        // Beat 2: Crank windlass briskly & lift brimming bucket from curb
        const liftP = (fillProgress - 0.5) * 2.0;
        p.hipsY = -0.05 * (1 - liftP);
        p.bodyPitch = 0.16 * (1 - liftP * 0.5);
        p.bodyRoll = 0.05 * liftP;
        p.headPitch = 0.10;
        p.armLPitch = -1.04 + crankSin * 0.30;
        p.armLRoll = 0.16;
        p.forearmLPitch = -0.82 + crankCos * 0.26;
        p.armRPitch = -0.68 + 0.56 * liftP;
        p.armRRoll = -0.16;
        p.forearmRPitch = -0.52 + 0.42 * liftP;
      }
      ag.dynamicLookX = wellCenterX;
      ag.dynamicLookZ = wellCenterZ;
      this.stepAgentPose(ag, dt, state, bounds, 'normal');
      return;
    }

    // TO_FARM: bucket stays filled throughout walk & barrel pour
    this.setBucketWaterFillVisible(ag, true);
    if (!inPauseWindow) {
      const stepDx = ag.curX - prevX;
      const stepDz = ag.curZ - prevZ;
      const dirX = Math.hypot(stepDx, stepDz) > 1e-4 ? stepDx : sample.dirX;
      const dirZ = Math.hypot(stepDx, stepDz) > 1e-4 ? stepDz : sample.dirZ;
      if (Math.hypot(dirX, dirZ) > 1e-4) {
        this.updateYawSmooth(ag, Math.atan2(dirX, dirZ), dt, 9.5);
      }
      const ahead = samplePolyline(poly, Math.min(1, timeFrac + 0.04));
      if (Math.hypot(ahead.dirX, ahead.dirZ) > 1e-4) {
        const aheadYaw = Math.atan2(ahead.dirX, ahead.dirZ);
        const diff = clamp(normalizeAngleDiff(aheadYaw - ag.facingY), -0.32, 0.32);
        ag.lookAheadYaw += (diff - ag.lookAheadYaw) * (1 - Math.exp(-6.5 * dt));
      }
      const speedScale = clamp(poly.totalTime / polySpan, 0.75, 1.3);
      const smoothTargetSpeed = nominalBaseSpeed * ag.smoothedRoadMult * rate * speedScale;
      const rampK = smoothTargetSpeed > ag.curSpeed ? 5.0 : 7.0;
      ag.curSpeed += (smoothTargetSpeed - ag.curSpeed) * (1 - Math.exp(-rampK * dt));
      this.applyWalkStep(ag, dt, nominalBaseSpeed, state, bounds);
      return;
    }

    // Barrel pour pause (`<= WATER_BARREL_POUR_PAUSE_SECONDS`): step to standX/Z facing barrelX/Z & pour
    const dStand = Math.hypot(barrelAnchor.standX - ag.curX, barrelAnchor.standZ - ag.curZ);
    if (dStand > 1e-4 && dt > 0) {
      const stepStand = Math.min(dStand, 1.45 * dt);
      ag.curX += ((barrelAnchor.standX - ag.curX) / dStand) * stepStand;
      ag.curZ += ((barrelAnchor.standZ - ag.curZ) / dStand) * stepStand;
    }
    this.decayLocomotionSpeed(ag, dt);
    const pourYaw = Math.atan2(barrelAnchor.barrelX - ag.curX, barrelAnchor.barrelZ - ag.curZ);
    this.updateYawSmooth(ag, pourYaw, dt, 12.0);
    this.updateAgentGrounding(ag, state, bounds, 0);

    const pourProgress = clamp(
      (WATER_BARREL_POUR_PAUSE_SECONDS - remSec) / Math.max(0.1, WATER_BARREL_POUR_PAUSE_SECONDS),
      0,
      1,
    );
    if (pourProgress >= 0.25 && !ag.waterBarrelSplashFired) {
      ag.waterBarrelSplashFired = true;
      const barrelGroundY = evaluateTerrainElevation(
        state.ponds,
        barrelAnchor.barrelX,
        barrelAnchor.barrelZ,
        bounds,
      );
      this.callbacks.onWorkImpact?.(
        'water_splash',
        barrelAnchor.barrelX,
        barrelGroundY + 0.44,
        barrelAnchor.barrelZ,
      );
      this.callbacks.onWorkFoley?.('water_splash', barrelAnchor.barrelX, barrelAnchor.barrelZ);
    }

    const pourEnv = Math.sin(pourProgress * Math.PI);
    const p = ag.poseBlender.target;
    resetPoseTarget(p);
    p.hipsY = -0.04 * pourEnv;
    p.bodyPitch = 0.18 * pourEnv;
    p.bodyRoll = 0.04 * (1 - pourEnv);
    p.headPitch = 0.18 * pourEnv;
    p.armLPitch = -0.34 * pourEnv - 0.10;
    p.armLRoll = 0.22;
    p.forearmLPitch = -0.68;
    p.armRPitch = -0.82 - 0.34 * pourEnv;
    p.armRRoll = -0.10;
    p.forearmRPitch = -0.74 - 0.42 * pourEnv;
    p.legLPitch = -0.10 * pourEnv;
    p.shinLPitch = 0.14 * pourEnv;
    p.legRPitch = 0.06 * pourEnv;
    p.shinRPitch = 0.10 * pourEnv;
    ag.dynamicLookX = barrelAnchor.barrelX;
    ag.dynamicLookZ = barrelAnchor.barrelZ;
    this.stepAgentPose(ag, dt, state, bounds, 'normal');
  }

  private updateHaulerVillager(
    ag: LiveVillagerAgent,
    dt: number,
    elapsedSec: number,
    state: TownState,
    bounds: MicroBounds,
  ): void {
    const storage = ag.assignment.buildingId
      ? getBuildingById(state, ag.assignment.buildingId)
      : undefined;
    if (!storage) {
      if (ag.offDutyRoaming) {
        this.exitOffDutyRoaming(ag);
      }
      if (ag.assignment.buildingId) {
        const staleHold = this.pendingHaulerPickupByStorage.get(ag.assignment.buildingId);
        if (staleHold && !staleHold.pickedUp) {
          this.visualPileDirty = true;
        }
        this.pendingHaulerPickupByStorage.delete(ag.assignment.buildingId);
      }
      this.clearCarryLoad(ag);
      ag.haulerProducerCrouchSec = 0;
      this.poseIdle(ag, dt, elapsedSec, state, bounds);
      return;
    }

    const yard = getBuildingYardStations(storage);
    const homeApron = yard.sources[0]!;
    const sleepSpot = yard.standbyPorch;

    // Newly assigned Haulers walk A* along roads to Storage pickup apron before syncing haulerTrip!
    if (!ag.arrivedAtJob) {
      const staleHold = this.pendingHaulerPickupByStorage.get(storage.id);
      if (staleHold) {
        if (!staleHold.pickedUp) this.visualPileDirty = true;
        this.pendingHaulerPickupByStorage.delete(storage.id);
      }
      this.clearCarryLoad(ag);
      ag.haulerPolyline = null;
      ag.haulerLegId = '';
      ag.haulerDistAlong = 0;
      ag.haulerNeedsInitialSnap = false;
      ag.haulerProducerCrouchSec = 0;
      const currentCell: GridCoord = {
        row: Math.floor(ag.curZ / CELL_WORLD_SIZE),
        col: Math.floor(ag.curX / CELL_WORLD_SIZE),
      };
      const pickup = findBuildingPickupCoord(state, storage, currentCell);
      const distToPickup = Math.hypot(
        (pickup.col + 0.5) * CELL_WORLD_SIZE - ag.curX,
        (pickup.row + 0.5) * CELL_WORLD_SIZE - ag.curZ,
      );
      if (distToPickup <= 0.45) {
        ag.arrivedAtJob = true;
        ag.lastPlotPoseKey = plotPoseKeyFor(storage);
        ag.path = [];
        ag.waypoints = [];
        ag.waypointCursor = 0;
        if (!this.readOnly && storage.workerArrived === false) {
          this.callbacks.onBuildingWorkerArrived?.(storage.id);
        }
      } else {
        if (ag.waypoints.length === 0 || ag.waypointCursor >= ag.waypoints.length) {
          this.planPathTo(state, ag, pickup, true);
        }
        const reached = this.stepAlongWaypoints(ag, dt, state, bounds, HAULER_SPEED_EMPTY);
        const distAfter = Math.hypot(
          (pickup.col + 0.5) * CELL_WORLD_SIZE - ag.curX,
          (pickup.row + 0.5) * CELL_WORLD_SIZE - ag.curZ,
        );
        if (reached || distAfter <= 0.45) {
          ag.arrivedAtJob = true;
          ag.lastPlotPoseKey = plotPoseKeyFor(storage);
          ag.path = [];
          ag.waypoints = [];
          ag.waypointCursor = 0;
          if (!this.readOnly && storage.workerArrived === false) {
            this.callbacks.onBuildingWorkerArrived?.(storage.id);
          }
        }
        return;
      }
    }

    if (!this.readOnly && ag.arrivedAtJob && storage.workerArrived === false) {
      this.callbacks.onBuildingWorkerArrived?.(storage.id);
    }

    // Read-only friend visiting mode: if visited save has no active trip, visually stroll roads
    const trip = storage.haulerTrip ?? null;
    const storageOperational = isBuildingOperational(storage);

    // Off-duty Hauler roaming freely near depot (10u soft tether) until a trip starts or night/hunger falls
    let exitedBenchApproach: GridCoord | null = null;
    if (ag.offDutyRoaming) {
      const clockPhase = this.lastObservedDayPhase ?? evaluateWorldClock(state.worldClockSeconds).phase;
      const canStayOutAtNight =
        clockPhase !== 'NIGHT' ||
        ag.identity.chronotype === 'NIGHT_OWL' ||
        ag.identity.temperament === 'SOCIAL';
      const shouldStayOffDuty =
        !trip &&
        !this.readOnly &&
        storageOperational &&
        canStayOutAtNight;
      if (shouldStayOffDuty) {
        this.updateRoamingVillager(ag, dt, elapsedSec, state, bounds, this.lastIsNightOrDusk);
        return;
      }
      exitedBenchApproach = this.exitOffDutyRoaming(ag);
      ag.arrivedAtJob = true;
      ag.haulerNeedsInitialSnap = false;
      ag.haulerPolyline = null;
      ag.haulerLegId = '';
      ag.haulerReturningHome = false;
      ag.workerSubstate = trip ? 'GATHER_WORK' : 'STANDBY_PORCH';
    }

    if (!trip && this.readOnly && storageOperational) {
      ag.haulerNeedsInitialSnap = false;
      ag.haulerProducerCrouchSec = 0;
      this.updateReadOnlyVisualHauler(ag, dt, elapsedSec, state, bounds, storage, homeApron, sleepSpot);
      return;
    }

    // Active authoritative trip in TownState
    if (trip && storageOperational) {
      ag.haulerReturningHome = false;
      ag.hadActiveWorkSinceSpawn = true;
      ag.activeStandbyRemainingSec = 0;
      ag.workerSubstate = trip.phase === 'TO_DROPOFF' ? 'CARRY_TO_PILE' : 'GATHER_WORK';
      this.resetSleepState(ag);
      const target = getBuildingById(state, trip.targetBuildingId);

      // Physical pickup synchronization: keep Hauler hands empty & `Stock_Primary_*` visible on `target`
      // until the visual Hauler physically reaches `target`'s pickup point and hits the bottom of their crouch!
      const existingHold = this.pendingHaulerPickupByStorage.get(storage.id);
      const tripPrimaryItem = primaryItemInBag(trip.cargo);
      if (
        existingHold &&
        (!target ||
          trip.phase !== 'TO_DROPOFF' ||
          trip.targetBuildingId !== existingHold.targetBuildingId ||
          !tripPrimaryItem ||
          trip.carryUnits <= 0 ||
          target.microRow !== existingHold.targetMicroRow ||
          target.microCol !== existingHold.targetMicroCol)
      ) {
        if (!existingHold.pickedUp) {
          this.visualPileDirty = true;
        }
        this.pendingHaulerPickupByStorage.delete(storage.id);
      }

      const activeHold = this.pendingHaulerPickupByStorage.get(storage.id);
      if (activeHold && target && trip.phase === 'TO_DROPOFF') {
        ag.haulerPolyline = null;
        ag.haulerLegId = '';
        ag.haulerDistAlong = 0;
        ag.haulerNeedsInitialSnap = false;
        ag.haulerProducerCrouchSec = 0;

        if (!activeHold.pickedUp) {
          this.clearCarryLoad(ag);
        } else {
          this.attachCarryLoad(ag, activeHold.resource);
        }

        activeHold.maxHoldRemaining -= dt;
        if (activeHold.maxHoldRemaining <= 0) {
          if (!activeHold.pickedUp) {
            activeHold.pickedUp = true;
            this.visualPileDirty = true;
          }
          this.attachCarryLoad(ag, activeHold.resource);
          this.pendingHaulerPickupByStorage.delete(storage.id);
          ag.path = [];
          ag.waypoints = [];
          ag.waypointCursor = 0;
        } else {
          if (activeHold.pathPlannedHash !== this.lastPathLayoutHash) {
            const curCell: GridCoord = {
              row: Math.floor(ag.curZ / CELL_WORLD_SIZE),
              col: Math.floor(ag.curX / CELL_WORLD_SIZE),
            };
            const pickupCoord = findBuildingPickupCoord(state, target, curCell);
            activeHold.pickupX = (pickupCoord.col + 0.5) * CELL_WORLD_SIZE;
            activeHold.pickupZ = (pickupCoord.row + 0.5) * CELL_WORLD_SIZE;
            activeHold.pathPlannedHash = this.lastPathLayoutHash;
            if (Math.hypot(activeHold.pickupX - ag.curX, activeHold.pickupZ - ag.curZ) > 0.22) {
              this.planPathTo(state, ag, pickupCoord, true);
            } else {
              ag.path = [];
              ag.waypoints = [];
              ag.waypointCursor = 0;
            }
          }

          const distToPickup = Math.hypot(
            activeHold.pickupX - ag.curX,
            activeHold.pickupZ - ag.curZ,
          );
          if (!activeHold.pickedUp && distToPickup > 0.22) {
            const catchupBaseSpeed = HAULER_SPEED_EMPTY * 1.15;
            if (ag.waypoints.length > 0 && ag.waypointCursor < ag.waypoints.length) {
              this.stepAlongWaypoints(ag, dt, state, bounds, catchupBaseSpeed);
            } else {
              this.stepDirectToWorldPoint(
                ag,
                activeHold.pickupX,
                activeHold.pickupZ,
                dt,
                state,
                bounds,
                catchupBaseSpeed,
              );
            }
            return;
          }

          // Within <= 0.22u of target's pickup point: face target's stockpile & play 0.36s knee-bent crouch!
          ag.path = [];
          ag.waypoints = [];
          ag.waypointCursor = 0;
          this.decayLocomotionSpeed(ag, dt);
          const targetYard = getBuildingYardStations(target);
          ag.dynamicLookX = targetYard.pile.lookX;
          ag.dynamicLookZ = targetYard.pile.lookZ;
          const lookYaw = Math.atan2(
            targetYard.pile.lookX - ag.curX,
            targetYard.pile.lookZ - ag.curZ,
          );
          this.updateYawSmooth(ag, lookYaw, dt, 12);
          this.updateAgentGrounding(ag, state, bounds, 0);

          const waitingForProducerSetDown =
            !activeHold.pickedUp &&
            (this.pendingWorkerDeliveryByBuilding.get(target.id) ?? 0) > 0 &&
            activeHold.maxHoldRemaining > 3.5;
          if (!waitingForProducerSetDown) {
            activeHold.crouchRemaining -= dt;
          }
          const crouchElapsed = clamp(0.36 - activeHold.crouchRemaining, 0, 0.36);
          this.animateCrouchTransfer(ag, dt, crouchElapsed, 0.36, state, bounds);
          // Notify inside-plot workers at `target` so they exchange a full-body wave/nod handoff
          this.notifyProducerWorkersOfHaulerPickup(ag, target.id);

          if (!activeHold.pickedUp && activeHold.crouchRemaining <= 0.16) {
            activeHold.pickedUp = true;
            this.visualPileDirty = true;
            this.attachCarryLoad(ag, activeHold.resource);
          }
          if (activeHold.crouchRemaining <= 0) {
            this.pendingHaulerPickupByStorage.delete(storage.id);
          }
          return;
        }
      }

      if (trip.phase === 'TO_DROPOFF' && tripPrimaryItem && trip.carryUnits > 0) {
        this.attachCarryLoad(ag, tripPrimaryItem);
      } else {
        this.clearCarryLoad(ag);
      }

      if (target) {
        const legId = `${storage.id}|${target.id}|${trip.phase}|${storage.microRow}_${storage.microCol}|${target.microRow}_${target.microCol}`;
        const polyKey = `${legId}|${this.lastPathLayoutHash}`;
        const carryingLoad = trip.phase === 'TO_DROPOFF';
        const nominalBaseSpeed = carryingLoad ? HAULER_SPEED_LADEN : HAULER_SPEED_EMPTY;

        const effElapsed = Math.min(
          trip.legTotalSeconds,
          trip.legElapsedSeconds + this.simSubTickSec,
        );
        const walkDuration = Math.max(
          0.35,
          trip.legTotalSeconds - HAULER_ACTION_PAUSE_SECONDS * 0.65,
        );
        const walkFrac = clamp(effElapsed / walkDuration, 0, 1);

        if (ag.haulerNeedsInitialSnap) {
          const fromB = trip.phase === 'TO_PRODUCER' ? storage : target;
          const toB = trip.phase === 'TO_PRODUCER' ? target : storage;
          const plan = computeHaulerLegPlan(state, fromB, toB, carryingLoad);
          const startX =
            trip.phase === 'TO_PRODUCER' ? homeApron.x : (plan.startCoord.col + 0.5) * CELL_WORLD_SIZE;
          const startZ =
            trip.phase === 'TO_PRODUCER' ? homeApron.z : (plan.startCoord.row + 0.5) * CELL_WORLD_SIZE;
          const endX =
            trip.phase === 'TO_DROPOFF' ? homeApron.x : (plan.destCoord.col + 0.5) * CELL_WORLD_SIZE;
          const endZ =
            trip.phase === 'TO_DROPOFF' ? homeApron.z : (plan.destCoord.row + 0.5) * CELL_WORLD_SIZE;
          const built = buildPolylinePoints(
            state,
            startX,
            startZ,
            plan.path,
            endX,
            endZ,
            nominalBaseSpeed,
          );
          const toLookYard =
            trip.phase === 'TO_PRODUCER' ? getBuildingYardStations(toB) : null;
          ag.haulerPolyline = {
            key: polyKey,
            points: built.points,
            totalDist: built.totalDist,
            totalTime: built.totalTime,
            startElapsed: 0,
            spanSeconds: Math.max(0.25, walkDuration),
            destLookX: toLookYard
              ? toLookYard.pile.lookX
              : (toB.microCol + buildingFootprintWidth(toB) * 0.5) * CELL_WORLD_SIZE,
            destLookZ: toLookYard
              ? toLookYard.pile.lookZ
              : (toB.microRow + buildingFootprintHeight(toB) * 0.5) * CELL_WORLD_SIZE,
          };
          ag.haulerLegId = legId;
          ag.haulerVisualElapsed = Math.min(walkDuration, effElapsed);
          ag.haulerNeedsInitialSnap = false;
          ag.haulerProducerCrouchSec = 0;
          const initSample = samplePolyline(ag.haulerPolyline, walkFrac);
          ag.haulerDistAlong = initSample.distAlong;
          ag.curX = initSample.x;
          ag.curZ = initSample.z;
          this.updateAgentGrounding(ag, state, bounds, 0);
        } else {
          const isNewLeg = !ag.haulerPolyline || ag.haulerLegId !== legId;
          let needsReplan = isNewLeg || ag.haulerPolyline!.key !== polyKey;
          if (!needsReplan && ag.haulerPolyline) {
            const curFrac = clamp(
              (ag.haulerVisualElapsed - ag.haulerPolyline.startElapsed) /
                Math.max(0.25, ag.haulerPolyline.spanSeconds),
              0,
              1,
            );
            const curSample = samplePolyline(ag.haulerPolyline, curFrac);
            if (Math.hypot(ag.curX - curSample.x, ag.curZ - curSample.z) > 0.35) {
              needsReplan = true;
            }
          }
          if (needsReplan) {
            const destBuilding = trip.phase === 'TO_PRODUCER' ? target : storage;
            const currentCoord: GridCoord = {
              row: Math.floor(ag.curZ / CELL_WORLD_SIZE),
              col: Math.floor(ag.curX / CELL_WORLD_SIZE),
            };
            const destCoord = findBuildingPickupCoord(state, destBuilding, currentCoord);
            let path: GridCoord[];
            if (isWalkableForVillager(state, currentCoord.row, currentCoord.col)) {
              path = findMicroPath(state, currentCoord, destCoord, { isHauler: true });
            } else {
              const exitCoord =
                exitedBenchApproach ?? this.findWalkableExitNear(state, currentCoord);
              const tailPath = findMicroPath(state, exitCoord, destCoord, { isHauler: true });
              path = tailPath.length > 0 ? [exitCoord, ...tailPath] : [exitCoord, destCoord];
            }
            const endX =
              trip.phase === 'TO_DROPOFF' ? homeApron.x : (destCoord.col + 0.5) * CELL_WORLD_SIZE;
            const endZ =
              trip.phase === 'TO_DROPOFF' ? homeApron.z : (destCoord.row + 0.5) * CELL_WORLD_SIZE;
            const built = buildPolylinePoints(
              state,
              ag.curX,
              ag.curZ,
              path,
              endX,
              endZ,
              nominalBaseSpeed,
            );
            // Polyline starts at `(ag.curX, ag.curZ)`, so anchor BOTH `startElapsed`
            // and `ag.haulerVisualElapsed` identically (zero teleport on replan/new leg!)
            // and floor `spanSeconds` by natural travel time / 1.35 so catch-up stays smooth.
            const replanStartElapsed = isNewLeg
              ? clamp(effElapsed, 0, Math.max(0, walkDuration - 0.25))
              : clamp(ag.haulerVisualElapsed, 0, Math.max(0, walkDuration - 0.25));
            const remainingSimSec = Math.max(0.25, walkDuration - replanStartElapsed);
            const spanSeconds = Math.max(remainingSimSec, built.totalTime / 1.35);
            const destLookYard =
              trip.phase === 'TO_PRODUCER' ? getBuildingYardStations(destBuilding) : null;
            ag.haulerPolyline = {
              key: polyKey,
              points: built.points,
              totalDist: built.totalDist,
              totalTime: built.totalTime,
              startElapsed: replanStartElapsed,
              spanSeconds,
              destLookX: destLookYard
                ? destLookYard.pile.lookX
                : (destBuilding.microCol + buildingFootprintWidth(destBuilding) * 0.5) * CELL_WORLD_SIZE,
              destLookZ: destLookYard
                ? destLookYard.pile.lookZ
                : (destBuilding.microRow + buildingFootprintHeight(destBuilding) * 0.5) * CELL_WORLD_SIZE,
            };
            ag.haulerLegId = legId;
            ag.haulerDistAlong = 0;
            ag.haulerVisualElapsed = replanStartElapsed;
            if (isNewLeg) {
              ag.haulerProducerCrouchSec = 0;
            }
          }
        }

        const poly = ag.haulerPolyline!;
        const roadMult = pathSpeedMultiplierAt(
          state,
          Math.floor(ag.curZ / CELL_WORLD_SIZE),
          Math.floor(ag.curX / CELL_WORLD_SIZE),
        );
        ag.smoothedRoadMult += (roadMult - ag.smoothedRoadMult) * (1 - Math.exp(-3.5 * dt));

        // Monotonic smooth visual progress: gently corrects minor 1Hz/server clock drift
        // within ±8–25% (never freezes to 0 on sub-tick reset, never sprints unnaturally!)
        const maxEndElapsed = poly.startElapsed + poly.spanSeconds;
        const clockError = effElapsed - ag.haulerVisualElapsed;
        const maxRate = clockError > 1.5 ? 1.25 : 1.08;
        const rate = clamp(1.0 + clockError * 0.45, 0.92, maxRate);
        ag.haulerVisualElapsed = Math.min(maxEndElapsed, ag.haulerVisualElapsed + dt * rate);

        const polySpan = Math.max(0.25, poly.spanSeconds);
        const timeFrac = clamp((ag.haulerVisualElapsed - poly.startElapsed) / polySpan, 0, 1);
        const sample = samplePolyline(poly, timeFrac);
        ag.haulerDistAlong = sample.distAlong;
        ag.curX = sample.x;
        ag.curZ = sample.z;

        const isActionPause = timeFrac >= 0.995;
        if (isActionPause) {
          if (trip.phase === 'TO_PRODUCER') {
            ag.haulerProducerCrouchSec += dt;
            this.notifyProducerWorkersOfHaulerPickup(ag, target.id);
          } else {
            ag.haulerProducerCrouchSec = 0;
          }
          // Crisp knee-bent crouch facing producer or storage during pickup/dropoff (~0.4s)
          this.decayLocomotionSpeed(ag, dt);
          const lookYaw = Math.atan2(
            poly.destLookX - ag.curX,
            poly.destLookZ - ag.curZ,
          );
          this.updateYawSmooth(ag, lookYaw, dt, 12);
          this.updateAgentGrounding(ag, state, bounds, 0);

          const p = ag.poseBlender.target;
          resetPoseTarget(p);
          p.hipsY = -0.15;
          p.bodyPitch = 0.34;
          p.headPitch = 0.16;
          p.armLPitch = -0.88;
          p.armLYaw = 0.22;
          p.armLRoll = 0.08;
          p.forearmLPitch = -0.86;
          p.armRPitch = -0.88;
          p.armRYaw = -0.22;
          p.armRRoll = -0.08;
          p.forearmRPitch = -0.86;
          p.legLPitch = -0.56;
          p.shinLPitch = 0.72;
          p.legRPitch = -0.48;
          p.shinRPitch = 0.64;
          ag.dynamicLookX = poly.destLookX;
          ag.dynamicLookZ = poly.destLookZ;
          this.stepAgentPose(ag, dt, state, bounds, 'normal');
        } else {
          ag.haulerProducerCrouchSec = 0;
          if (Math.hypot(sample.dirX, sample.dirZ) > 1e-4) {
            const desiredYaw = Math.atan2(sample.dirX, sample.dirZ);
            this.updateYawSmooth(ag, desiredYaw, dt, 10);
          }
          // Subtle look-ahead along polyline
          const ahead = samplePolyline(poly, Math.min(1, timeFrac + 0.04));
          if (Math.hypot(ahead.dirX, ahead.dirZ) > 1e-4) {
            const aheadYaw = Math.atan2(ahead.dirX, ahead.dirZ);
            const diff = clamp(normalizeAngleDiff(aheadYaw - ag.facingY), -0.35, 0.35);
            ag.lookAheadYaw += (diff - ag.lookAheadYaw) * (1 - Math.exp(-7 * dt));
          }
          const speedScale = clamp(poly.totalTime / polySpan, 0.75, 1.35);
          const smoothTargetSpeed = nominalBaseSpeed * ag.smoothedRoadMult * rate * speedScale;
          const rampK = smoothTargetSpeed > ag.curSpeed ? 5.5 : 7.5;
          ag.curSpeed += (smoothTargetSpeed - ag.curSpeed) * (1 - Math.exp(-rampK * dt));
          this.applyWalkStep(ag, dt, nominalBaseSpeed, state, bounds);
        }
        return;
      }
    }

    // Idle Hauler (`haulerTrip === null`): clear load, return smoothly inside Storage plot, sit & nap with zZz
    const staleHold = this.pendingHaulerPickupByStorage.get(storage.id);
    if (staleHold) {
      if (!staleHold.pickedUp) this.visualPileDirty = true;
      this.pendingHaulerPickupByStorage.delete(storage.id);
    }
    this.clearCarryLoad(ag);
    ag.haulerPolyline = null;
    ag.haulerLegId = '';
    ag.haulerDistAlong = 0;
    ag.haulerVisualElapsed = 0;
    ag.haulerNeedsInitialSnap = false;
    ag.haulerProducerCrouchSec = 0;

    const insideHomePlot = isWorldPointInsideBuildingPlot(storage, ag.curX, ag.curZ, 0.15);
    if (!storageOperational && !insideHomePlot) {
      this.resetSleepState(ag);
      this.poseIdle(ag, dt, elapsedSec, state, bounds, false);
      return;
    }

    // Dawn stagger-wake for sleeping idle Haulers
    if (
      ag.isSleepingSeated &&
      ag.pendingDawnWake &&
      !this.lastIsNightOrDusk &&
      storageOperational &&
      ag.dawnWakeDelaySec <= 0
    ) {
      this.resetSleepState(ag);
      this.seedHaulerDaytimeStandby(ag, storage, false, this.lastIsNightOrDusk);
      ag.workerSubstate = 'STANDBY_PORCH';
    }

    // Seed daytime active apron-tally standby when entering idle state during daytime
    if (
      !this.lastIsNightOrDusk &&
      storageOperational &&
      !ag.isSleepingSeated &&
      ag.workerSubstate !== 'STANDBY_PORCH' &&
      ag.activeStandbyRemainingSec <= 0
    ) {
      this.seedHaulerDaytimeStandby(ag, storage, false, this.lastIsNightOrDusk);
      ag.workerSubstate = 'STANDBY_PORCH';
    }

    const haulerActiveStandby =
      !this.lastIsNightOrDusk &&
      storageOperational &&
      !ag.isSleepingSeated &&
      ag.activeStandbyRemainingSec > 0;

    if (haulerActiveStandby) {
      ag.activeStandbyRemainingSec = Math.max(0, ag.activeStandbyRemainingSec - dt);
      if (
        ag.activeStandbyRemainingSec <= 0 &&
        !this.pendingHaulerPickupByStorage.has(storage.id) &&
        ag.carryResource === null
      ) {
        this.enterOffDutyRoaming(ag, state, bounds, storage, this.lastIsNightOrDusk);
        return;
      }
      const distApron = Math.hypot(homeApron.x - ag.curX, homeApron.z - ag.curZ);
      if (distApron > 0.14) {
        if (!ag.haulerReturningHome) {
          ag.haulerReturningHome = true;
          if (distApron > 1.8) {
            const homeEntry = findBuildingPickupCoord(state, storage);
            this.planCommutePath(state, ag, homeEntry);
            if (exitedBenchApproach) {
              ag.waypoints.unshift({
                x: (exitedBenchApproach.col + 0.5) * CELL_WORLD_SIZE,
                z: (exitedBenchApproach.row + 0.5) * CELL_WORLD_SIZE,
              });
            }
          } else {
            ag.path = [];
            ag.waypoints = [];
            ag.waypointCursor = 0;
          }
        }
        if (ag.waypoints.length > 0 && ag.waypointCursor < ag.waypoints.length) {
          this.stepAlongWaypoints(ag, dt, state, bounds, HAULER_SPEED_EMPTY);
          return;
        }
        const arrivedApron = this.stepDirectToWorldPoint(
          ag,
          homeApron.x,
          homeApron.z,
          dt,
          state,
          bounds,
          HAULER_SPEED_EMPTY * 0.85,
        );
        if (arrivedApron) {
          ag.haulerReturningHome = false;
        }
        return;
      }

      ag.haulerReturningHome = false;
      ag.workerSubstate = 'STANDBY_PORCH';
      this.decayLocomotionSpeed(ag, dt);
      ag.dynamicLookX = homeApron.lookX;
      ag.dynamicLookZ = homeApron.lookZ;
      const apronYaw = Math.atan2(homeApron.lookX - ag.curX, homeApron.lookZ - ag.curZ);
      this.updateYawSmooth(ag, apronYaw, dt, 7.5);
      this.updateAgentGrounding(ag, state, bounds, 0);
      writeActiveStandbyTidyPose(ag.poseBlender.target, elapsedSec, ag.wanderSeed, true);
      this.stepAgentPose(ag, dt, state, bounds, 'relaxed');
      return;
    }

    // Daytime standby finished -> Hauler clocks out into neighborhood life (10u soft tether)
    if (
      !this.lastIsNightOrDusk &&
      storageOperational &&
      !ag.isSleepingSeated &&
      ag.activeStandbyRemainingSec <= 0 &&
      !this.pendingHaulerPickupByStorage.has(storage.id) &&
      ag.carryResource === null
    ) {
      this.enterOffDutyRoaming(ag, state, bounds, storage, this.lastIsNightOrDusk);
      return;
    }

    const distHome = Math.hypot(sleepSpot.x - ag.curX, sleepSpot.z - ag.curZ);
    if (distHome > 0.12) {
      this.resetSleepState(ag);
      if (!ag.haulerReturningHome) {
        ag.haulerReturningHome = true;
        if (distHome > 1.8) {
          const homeEntry = findBuildingPickupCoord(state, storage);
          this.planCommutePath(state, ag, homeEntry);
          if (exitedBenchApproach) {
            ag.waypoints.unshift({
              x: (exitedBenchApproach.col + 0.5) * CELL_WORLD_SIZE,
              z: (exitedBenchApproach.row + 0.5) * CELL_WORLD_SIZE,
            });
          }
        } else {
          ag.path = [];
          ag.waypoints = [];
          ag.waypointCursor = 0;
        }
      }
      if (ag.waypoints.length > 0 && ag.waypointCursor < ag.waypoints.length) {
        this.stepAlongWaypoints(ag, dt, state, bounds, HAULER_SPEED_EMPTY);
        return;
      }
      const arrivedHome = this.stepDirectToWorldPoint(
        ag,
        sleepSpot.x,
        sleepSpot.z,
        dt,
        state,
        bounds,
        HAULER_SPEED_EMPTY * 0.85,
      );
      if (arrivedHome) {
        ag.haulerReturningHome = false;
      }
      return;
    }

    // Settled inside home Storage plot with no active haul: sit down and fall asleep with zZz
    ag.haulerReturningHome = false;
    ag.workerSubstate = 'STANDBY_PORCH';
    const desiredYaw = Math.atan2(sleepSpot.lookX - ag.curX, sleepSpot.lookZ - ag.curZ);
    this.updateYawSmooth(ag, desiredYaw, dt, 7.5);
    this.poseSleepSeated(ag, dt, elapsedSec, state, bounds);
  }

  /** Purely cosmetic Hauler patrol when visiting a friend's town whose saved state has no in-flight trip. */
  private updateReadOnlyVisualHauler(
    ag: LiveVillagerAgent,
    dt: number,
    elapsedSec: number,
    state: TownState,
    bounds: MicroBounds,
    storage: PlacedBuilding,
    homeApron: WorldWorkStation,
    sleepSpot: WorldWorkStation,
  ): void {
    const family = BUILDING_DEFINITIONS[storage.type].blueprint.storageDepot;
    if (!family) {
      this.poseSleepSeated(ag, dt, elapsedSec, state, bounds);
      return;
    }
    if (ag.readonlyVisitPhase === 'IDLE') {
      ag.readonlyVisitTimer -= dt;
      if (ag.readonlyVisitTimer > 0) {
        const desiredYaw = Math.atan2(sleepSpot.lookX - ag.curX, sleepSpot.lookZ - ag.curZ);
        this.updateYawSmooth(ag, desiredYaw, dt, 7.5);
        this.poseSleepSeated(ag, dt, elapsedSec, state, bounds);
        return;
      }
      const target = state.tiles.find((t) => {
        const b = t.building;
        if (!b || !isBuildingOperational(b) || !isCollectibleBuildingType(b.type)) return false;
        const depot = depotFamilyForBuildingOutput(b.type);
        return Boolean(
          depot === family && (b.assignedWorkers > 0 || buildingStoredUnits(b) > 0),
        );
      })?.building;
      if (!target) {
        ag.readonlyVisitTimer = 3.0;
        const desiredYaw = Math.atan2(sleepSpot.lookX - ag.curX, sleepSpot.lookZ - ag.curZ);
        this.updateYawSmooth(ag, desiredYaw, dt, 7.5);
        this.poseSleepSeated(ag, dt, elapsedSec, state, bounds);
        return;
      }
      this.resetSleepState(ag);
      ag.readonlyVisitTargetId = target.id;
      ag.readonlyVisitPhase = 'TO_PRODUCER';
      this.planPathTo(state, ag, findBuildingPickupCoord(state, target), true);
      return;
    }
    this.resetSleepState(ag);
    if (ag.readonlyVisitPhase === 'TO_PRODUCER') {
      if (!this.stepAlongWaypoints(ag, dt, state, bounds, HAULER_SPEED_EMPTY)) return;
      const target = ag.readonlyVisitTargetId
        ? getBuildingById(state, ag.readonlyVisitTargetId)
        : undefined;
      const res = target ? primaryOutputItemForBuilding(target) : null;
      if (res) this.attachCarryLoad(ag, res);
      ag.readonlyVisitPhase = 'TO_DROPOFF';
      this.planPathTo(state, ag, findBuildingPickupCoord(state, storage), true);
      return;
    }
    if (ag.readonlyVisitPhase === 'TO_DROPOFF') {
      if (!this.stepAlongWaypoints(ag, dt, state, bounds, HAULER_SPEED_LADEN)) return;
      ag.readonlyVisitPhase = 'TO_APRON';
      return;
    }
    if (!this.stepDirectToWorldPoint(ag, sleepSpot.x, sleepSpot.z, dt, state, bounds, 1.85)) {
      return;
    }
    this.clearCarryLoad(ag);
    ag.readonlyVisitPhase = 'IDLE';
    ag.readonlyVisitTargetId = null;
    ag.readonlyVisitTimer = 2.5;
    void homeApron;
  }

  // =========================================================================
  // RICH IDLE VILLAGE LIFE FSM (`STROLL`, `CHAT`, `SIT_BENCH`, `WARM_HANDS`,
  // `WATCH_POND`, `BROWSE_CART`, `WATCH_WORK`, `FIDGET`), COURTEOUS ROAD
  // YIELDING & PERSONAL-SPACE SEPARATION
  // =========================================================================

  /**
   * Triggers brief friendly `WAVE` or head `NOD` upper-body overlays when two walking
   * villagers pass within ~1.4u facing roughly toward each other (with ~18s cooldown).
   */
  private updatePassingGreetings(dt: number, elapsedSec: number): void {
    const walkerIndices = this.scratchWalkerIndices;
    walkerIndices.length = 0;

    for (let i = 0; i < this.agents.length; i += 1) {
      const ag = this.agents[i]!;
      ag.greetingCooldown = Math.max(0, ag.greetingCooldown - dt);
      if (ag.greetingTimer > 0) {
        ag.greetingTimer = Math.max(0, ag.greetingTimer - dt);
        if (ag.greetingTimer <= 0) {
          ag.greetingKind = 'NONE';
          ag.greetingPartnerId = null;
        }
      }
      if (ag.insidePlotLocked || ag.isSleepingSeated) continue;
      if (
        this.isRoamEligible(ag) &&
        (ag.idleBehavior === 'CHAT' || ag.idleBehavior === 'SIT_BENCH')
      ) {
        continue;
      }
      if (ag.curSpeed <= 0.45) continue;
      if (ag.greetingTimer > 0 || ag.greetingCooldown > 0) continue;
      walkerIndices.push(i);
    }

    const greetedThisFrame = this.scratchGreetedIds;
    greetedThisFrame.clear();
    const neighbors = this.scratchNeighborIndices;
    for (let wi = 0; wi < walkerIndices.length; wi += 1) {
      const i = walkerIndices[wi]!;
      const a = this.agents[i]!;
      if (greetedThisFrame.has(a.id)) continue;

      const fwdAX = Math.sin(a.facingY);
      const fwdAZ = Math.cos(a.facingY);

      const nearbyCount = this.spatialGrid.queryNearbyAgents(
        a.curX,
        a.curZ,
        PASSING_GREETING_DIST,
        neighbors,
        i,
      );
      for (let k = 0; k < nearbyCount; k += 1) {
        const j = neighbors[k]!;
        const b = this.agents[j]!;
        if (greetedThisFrame.has(b.id)) continue;
        if (b.insidePlotLocked || b.isSleepingSeated) continue;
        if (
          this.isRoamEligible(b) &&
          (b.idleBehavior === 'CHAT' || b.idleBehavior === 'SIT_BENCH')
        ) {
          continue;
        }
        if (b.curSpeed <= 0.45 || b.greetingTimer > 0 || b.greetingCooldown > 0) continue;

        const dx = b.curX - a.curX;
        const dz = b.curZ - a.curZ;
        const dist = Math.hypot(dx, dz);
        if (dist < 0.32 || dist > PASSING_GREETING_DIST) continue;

        const ux = dx / dist;
        const uz = dz / dist;
        const dotA = fwdAX * ux + fwdAZ * uz;
        const fwdBX = Math.sin(b.facingY);
        const fwdBZ = Math.cos(b.facingY);
        const dotB = fwdBX * -ux + fwdBZ * -uz;
        if (dotA <= 0.25 || dotB <= 0.25) continue;

        greetedThisFrame.add(a.id);
        greetedThisFrame.add(b.id);

        const yawA = Math.atan2(dx, dz);
        const yawB = Math.atan2(-dx, -dz);
        const housemates = areHousemates(a.identity, b.identity);
        const waveChance = housemates ? 0.88 : 0.62;
        const greetCd = housemates ? 8.0 : PASSING_GREETING_COOLDOWN_SEC;

        a.greetingKind = a.carryResource
          ? 'NOD'
          : deterministicUnit(a.wanderSeed, Math.floor(elapsedSec * 10), 613) < waveChance
            ? 'WAVE'
            : 'NOD';
        a.greetingDuration = PASSING_GREETING_DURATION_SEC;
        a.greetingTimer = PASSING_GREETING_DURATION_SEC;
        a.greetingCooldown = greetCd;
        a.greetingTargetYaw = clamp(normalizeAngleDiff(yawA - a.facingY), -0.65, 0.65);
        a.greetingPartnerId = b.id;

        b.greetingKind = b.carryResource
          ? 'NOD'
          : deterministicUnit(b.wanderSeed, Math.floor(elapsedSec * 10), 617) < waveChance
            ? 'WAVE'
            : 'NOD';
        b.greetingDuration = PASSING_GREETING_DURATION_SEC;
        b.greetingTimer = PASSING_GREETING_DURATION_SEC;
        b.greetingCooldown = greetCd;
        b.greetingTargetYaw = clamp(normalizeAngleDiff(yawB - b.facingY), -0.65, 0.65);
        b.greetingPartnerId = a.id;
        break;
      }
    }
  }

  /**
   * Courteous Road Right-of-Way Yielding:
   * When an `IDLE_ROAM` villager in `STROLL` sees an active working/commuting/hauling agent
   * within `1.65u` moving (`other.curSpeed > 0.45`) roughly toward them, they sidestep
   * `0.18–0.26u` perpendicular to the worker's path (if walkable), pause for `0.9–1.3s`,
   * track the worker with `Head` attention, and give a polite nod or wave.
   */
  private updateRoadYielding(dt: number, state: TownState): void {
    for (let i = 0; i < this.agents.length; i += 1) {
      const ag = this.agents[i]!;
      ag.yieldCooldown = Math.max(0, ag.yieldCooldown - dt);
    }

    const neighbors = this.scratchNeighborIndices;
    for (let i = 0; i < this.agents.length; i += 1) {
      const ag = this.agents[i]!;
      if (!this.isRoamEligible(ag) || ag.isSleepingSeated || ag.idleBehavior !== 'STROLL') continue;
      if (ag.yieldTimer > 0 || ag.yieldCooldown > 0) continue;

      const nearbyCount = this.spatialGrid.queryNearbyAgents(
        ag.curX,
        ag.curZ,
        ROAD_YIELD_TRIGGER_DIST,
        neighbors,
        i,
      );
      for (let k = 0; k < nearbyCount; k += 1) {
        const other = this.agents[neighbors[k]!]!;
        if (this.isRoamEligible(other)) continue;
        if (other.insidePlotLocked || other.curSpeed <= 0.45) continue;

        const dx = ag.curX - other.curX;
        const dz = ag.curZ - other.curZ;
        const dist = Math.hypot(dx, dz);
        if (dist < 0.14 || dist > ROAD_YIELD_TRIGGER_DIST) continue;

        const wDirX = Math.sin(other.facingY);
        const wDirZ = Math.cos(other.facingY);
        const ux = dx / dist;
        const uz = dz / dist;
        const approachDot = wDirX * ux + wDirZ * uz;
        if (approachDot <= 0.35) continue;

        // Ensure approaching worker is not directly behind the stroller's back
        const agSeeDot = Math.sin(ag.facingY) * -ux + Math.cos(ag.facingY) * -uz;
        if (agSeeDot < -0.35) continue;

        const det = deterministicUnit(ag.wanderSeed, ++ag.decisionStep, 733);
        ag.yieldTimer = 0.9 + det * 0.4;
        ag.yieldCooldown = 6.5;
        ag.yieldLookAgentId = other.id;

        const nudgeDist = 0.18 + det * 0.08;
        const cross = dx * wDirZ - dz * wDirX;
        const prefSign =
          Math.abs(cross) > 0.02 ? Math.sign(cross) : ag.wanderSeed % 2 === 0 ? 1 : -1;

        let targetX = ag.curX;
        let targetZ = ag.curZ;
        for (let sIdx = 0; sIdx < 2; sIdx += 1) {
          const sign = sIdx === 0 ? prefSign : -prefSign;
          const candX = ag.curX + wDirZ * sign * nudgeDist;
          const candZ = ag.curZ - wDirX * sign * nudgeDist;
          if (
            isWalkableForVillager(
              state,
              Math.floor(candZ / CELL_WORLD_SIZE),
              Math.floor(candX / CELL_WORLD_SIZE),
            )
          ) {
            targetX = candX;
            targetZ = candZ;
            break;
          }
        }
        ag.yieldTargetX = targetX;
        ag.yieldTargetZ = targetZ;
        break;
      }
    }
  }

  private writeCourteousYieldPose(
    target: PoseChannels,
    elapsedSec: number,
    ag: LiveVillagerAgent,
  ): void {
    resetPoseTarget(target);
    const breath = Math.sin(elapsedSec * 2.0 + ag.wanderSeed) * 0.02;
    const isPoliteWave = ag.wanderSeed % 3 === 0;
    const nodPulse = Math.sin(clamp(ag.yieldTimer / 1.1, 0, 1) * Math.PI);

    target.hipsRoll = (ag.wanderSeed % 2 === 0 ? 1 : -1) * 0.03;
    target.bodyPitch = 0.06 * nodPulse + breath;
    target.headPitch = 0.16 * nodPulse;

    if (isPoliteWave) {
      const wave = Math.sin(elapsedSec * 11.0 + ag.wanderSeed);
      target.armRPitch = -1.32 * nodPulse - 0.08 * (1 - nodPulse);
      target.armRRoll = -0.26 + wave * 0.12;
      target.forearmRPitch = -0.68 + wave * 0.28;
      target.armLPitch = -0.10;
      target.armLRoll = 0.18;
      target.forearmLPitch = -0.64;
      return;
    }

    // Polite respectful nod with hands gathered comfortably in front / at belt
    target.armLPitch = -0.22;
    target.armLYaw = -0.18;
    target.armLRoll = 0.12;
    target.forearmLPitch = -0.86;

    target.armRPitch = -0.22;
    target.armRYaw = 0.18;
    target.armRRoll = -0.12;
    target.forearmRPitch = -0.86;
  }

  private tryPairChattingIdleVillagers(
    state: TownState,
    dt: number,
    elapsedSec: number,
  ): void {
    this.chatPairCheckAccum += dt;
    if (this.chatPairCheckAccum < CHAT_PAIR_CHECK_INTERVAL_SEC) return;
    this.chatPairCheckAccum = 0;

    const effectiveHoverId = this.getEffectiveHoveredId();

    // 1. First allow an eligible idle villager near an active 2-person CHAT to join as a 3rd member!
    const socialViews = this.buildSocialAgentViews();
    let circleJoined = false;
    for (let i = 0; i < socialViews.length; i += 1) {
      const candView = socialViews[i]!;
      if (
        tryJoinExistingChatCircle(
          state,
          candView,
          socialViews,
          effectiveHoverId,
          this.tapGreetVillagerId,
        )
      ) {
        circleJoined = true;
      }
    }
    if (circleJoined) {
      for (let i = 0; i < this.agents.length; i += 1) {
        const ag = this.agents[i]!;
        const v = socialViews[i];
        if (!v) continue;
        const wasChat = ag.idleBehavior === 'CHAT';
        this.syncSocialViewBack(ag, v);
        if (!wasChat && ag.idleBehavior === 'CHAT') {
          ag.path = [];
          ag.waypoints = [];
          ag.waypointCursor = 0;
          ag.pendingIdleGoal = null;
        }
      }
    }

    let activeChatAgents = 0;
    let totalIdleAgents = 0;
    const eligibleIndices = this.scratchChatEligibleIndices;
    eligibleIndices.length = 0;
    const eligibleSet = this.scratchChatEligibleSet;
    eligibleSet.clear();
    for (let i = 0; i < this.agents.length; i += 1) {
      const ag = this.agents[i]!;
      if (!this.isRoamEligible(ag) || ag.isSleepingSeated) continue;
      totalIdleAgents += 1;
      if (ag.idleBehavior === 'CHAT' && ag.chatPartnerId !== null) {
        activeChatAgents += 1;
        continue;
      }
      if (
        ag.isSleepingSeated ||
        ag.chatPartnerId !== null ||
        ag.chatThirdPartnerId !== null ||
        ag.chatCooldown > 0 ||
        ag.reservedBenchKey !== null ||
        ag.yieldTimer > 0 ||
        ag.hoverWasEngaged ||
        ag.id === effectiveHoverId ||
        ag.id === this.tapGreetVillagerId
      ) {
        continue;
      }
      if (ag.idleBehavior === 'STROLL' || ag.idleBehavior === 'FIDGET') {
        eligibleIndices.push(i);
        eligibleSet.add(ag.id);
      }
    }

    const maxPairs = Math.max(
      1,
      Math.min(MAX_CONCURRENT_CHAT_PAIRS, Math.floor(totalIdleAgents / 3) || 1),
    );
    let currentPairs = Math.floor(activeChatAgents / 2);

    if (currentPairs < maxPairs && eligibleIndices.length >= 2) {
      const timeSalt = Math.floor(elapsedSec * 7) + this.chatEncounterCounter * 31;
      const pairedThisFrame = this.scratchPairedIds;
      pairedThisFrame.clear();
      const neighbors = this.scratchNeighborIndices;

      for (let ei = 0; ei < eligibleIndices.length && currentPairs < maxPairs; ei += 1) {
        const agentIdx = eligibleIndices[ei]!;
        const a = this.agents[agentIdx]!;
        if (pairedThisFrame.has(a.id)) continue;

        let bestPartner: LiveVillagerAgent | null = null;
        let bestScore = Infinity;

        const nearbyCount = this.spatialGrid.queryNearbyAgents(
          a.curX,
          a.curZ,
          CHAT_PAIR_DIST,
          neighbors,
          agentIdx,
        );
        for (let k = 0; k < nearbyCount; k += 1) {
          const b = this.agents[neighbors[k]!]!;
          if (!eligibleSet.has(b.id) || pairedThisFrame.has(b.id)) continue;
          const d = Math.hypot(a.curX - b.curX, a.curZ - b.curZ);
          if (d >= CHAT_PAIR_DIST || d <= 0.28) continue;

          const housemates = areHousemates(a.identity, b.identity);
          const repeatedPair = a.lastChatPartnerId === b.id || b.lastChatPartnerId === a.id;
          if (repeatedPair && !housemates && totalIdleAgents >= 4) {
            const allowRepeat =
              deterministicUnit(a.wanderSeed ^ timeSalt, b.wanderSeed, 449) > 0.82;
            if (!allowRepeat) continue;
          }

          // Strongly favor housemates (2.2x affinity) and SOCIAL temperaments
          let score = d + (repeatedPair ? 0.85 : 0);
          if (housemates) score *= 0.45;
          if (a.identity.temperament === 'SOCIAL' || b.identity.temperament === 'SOCIAL') {
            score *= 0.72;
          }
          if (
            score < bestScore - 1e-6 ||
            (Math.abs(score - bestScore) <= 1e-6 && (!bestPartner || b.id < bestPartner.id))
          ) {
            bestScore = score;
            bestPartner = b;
          }
        }

        if (!bestPartner) continue;
        pairedThisFrame.add(a.id);
        pairedThisFrame.add(bestPartner.id);

        // Natural social variance: sometimes villagers simply pass with a nod instead of stopping
        const housemates = areHousemates(a.identity, bestPartner.identity);
        const socialPair =
          a.identity.temperament === 'SOCIAL' || bestPartner.identity.temperament === 'SOCIAL';
        const skipThreshold = housemates ? 0.14 : socialPair ? 0.20 : 0.34;
        const encounterRoll = deterministicUnit(
          a.wanderSeed + timeSalt,
          bestPartner.wanderSeed + this.chatEncounterCounter * 17,
          457,
        );
        if (encounterRoll < skipThreshold) {
          const passCd = 4.5 + encounterRoll * 8.0;
          a.chatCooldown = Math.max(a.chatCooldown, passCd);
          bestPartner.chatCooldown = Math.max(bestPartner.chatCooldown, passCd);
          continue;
        }

        this.breakWalkCompanion(a);
        this.breakWalkCompanion(bestPartner);

        this.chatEncounterCounter += 1;
        const encId = this.chatEncounterCounter;
        const r1 = deterministicUnit(a.wanderSeed + encId * 13, bestPartner.wanderSeed, 461);
        const r2 = deterministicUnit(bestPartner.wanderSeed, a.wanderSeed + encId * 29, 463);
        const r3 = deterministicUnit(encId * 41, a.wanderSeed ^ bestPartner.wanderSeed, 467);
        const r4 = deterministicUnit(a.wanderSeed, encId * 53 + bestPartner.wanderSeed, 479);

        // Weighted varied conversation archetypes
        let style: VillagerChatArchetype;
        if (r1 < 0.28) style = 'casual';
        else if (r1 < 0.50) style = 'lively';
        else if (r1 < 0.70) style = 'curious';
        else if (r1 < 0.86) style = 'laugh';
        else style = 'quick';

        let dur: number;
        let turnDur: number;
        switch (style) {
          case 'quick':
            turnDur = 1.5 + r2 * 0.45;
            dur = 3.9 + r3 * 1.3;
            break;
          case 'lively':
            turnDur = 2.15 + r2 * 0.75;
            dur = 7.4 + r3 * 3.0;
            break;
          case 'curious':
            turnDur = 2.55 + r2 * 0.85;
            dur = 6.6 + r3 * 2.6;
            break;
          case 'laugh':
            turnDur = 2.25 + r2 * 0.7;
            dur = 6.2 + r3 * 2.3;
            break;
          case 'casual':
          default:
            turnDur = 2.45 + r2 * 0.85;
            dur = 6.2 + r3 * 2.6;
            break;
        }

        const spacing = CHAT_COMFORT_SPACING + (r4 - 0.5) * 0.22; // ~0.95u..1.17u natural variance
        const midX = (a.curX + bestPartner.curX) * 0.5;
        const midZ = (a.curZ + bestPartner.curZ) * 0.5;
        const dx = a.curX - bestPartner.curX;
        const dz = a.curZ - bestPartner.curZ;
        const d = Math.max(0.01, Math.hypot(dx, dz));
        const ux = dx / d;
        const uz = dz / d;
        const halfSpan = spacing * 0.5;

        const candAX = midX + ux * halfSpan;
        const candAZ = midZ + uz * halfSpan;
        const candBX = midX - ux * halfSpan;
        const candBZ = midZ - uz * halfSpan;

        const walkA = isWalkableForVillager(
          state,
          Math.floor(candAZ / CELL_WORLD_SIZE),
          Math.floor(candAX / CELL_WORLD_SIZE),
        );
        const walkB = isWalkableForVillager(
          state,
          Math.floor(candBZ / CELL_WORLD_SIZE),
          Math.floor(candBX / CELL_WORLD_SIZE),
        );
        const spotAX = walkA ? candAX : a.curX;
        const spotAZ = walkA ? candAZ : a.curZ;
        const spotBX = walkB ? candBX : bestPartner.curX;
        const spotBZ = walkB ? candBZ : bestPartner.curZ;

        const aLeads = r4 >= 0.5;

        a.idleBehavior = 'CHAT';
        a.chatPartnerId = bestPartner.id;
        a.chatThirdPartnerId = null;
        a.chatGroupIndex = aLeads ? 0 : 1;
        a.chatLead = aLeads;
        a.chatStyle = style;
        a.chatEncounterId = encId;
        a.chatSpotX = spotAX;
        a.chatSpotZ = spotAZ;
        a.chatHopPhase = 0;
        a.chatTurnDuration = turnDur;
        a.behaviorDuration = dur;
        a.behaviorTimer = dur;
        a.path = [];
        a.waypoints = [];
        a.waypointCursor = 0;
        a.pendingIdleGoal = null;

        bestPartner.idleBehavior = 'CHAT';
        bestPartner.chatPartnerId = a.id;
        bestPartner.chatThirdPartnerId = null;
        bestPartner.chatGroupIndex = aLeads ? 1 : 0;
        bestPartner.chatLead = !aLeads;
        bestPartner.chatStyle = style;
        bestPartner.chatEncounterId = encId;
        bestPartner.chatSpotX = spotBX;
        bestPartner.chatSpotZ = spotBZ;
        bestPartner.chatHopPhase = 0;
        bestPartner.chatTurnDuration = turnDur;
        bestPartner.behaviorDuration = dur;
        bestPartner.behaviorTimer = dur;
        bestPartner.path = [];
        bestPartner.waypoints = [];
        bestPartner.waypointCursor = 0;
        bestPartner.pendingIdleGoal = null;

        currentPairs += 1;
      }
    }

    // 3. Pair nearby same-direction strollers into side-by-side Walk-and-Talk companions
    const walkViews = this.buildSocialAgentViews();
    tryPairWalkAndTalkCompanions(walkViews, effectiveHoverId, this.tapGreetVillagerId, elapsedSec);
    for (let i = 0; i < this.agents.length; i += 1) {
      const ag = this.agents[i]!;
      const v = walkViews[i];
      if (!v) continue;
      ag.walkCompanionId = v.walkCompanionId;
      ag.walkCompanionTimer = v.walkCompanionTimer;
      ag.walkCompanionLaneSign = v.walkCompanionLaneSign;
    }
  }

  private applyIdlePersonalSpaceSeparation(dt: number, state: TownState): void {
    const neighbors = this.scratchNeighborIndices;
    const queryRadius = PERSONAL_SPACE_RADIUS + 0.08;

    for (let i = 0; i < this.agents.length; i += 1) {
      const a = this.agents[i]!;
      if (
        !this.isRoamEligible(a) ||
        a.isSleepingSeated ||
        a.idleBehavior !== 'STROLL' ||
        a.yieldTimer > 0
      ) {
        continue;
      }
      let pushX = 0;
      let pushZ = 0;

      const nearbyCount = this.spatialGrid.queryNearbyAgents(
        a.curX,
        a.curZ,
        queryRadius,
        neighbors,
        i,
      );
      for (let k = 0; k < nearbyCount; k += 1) {
        const b = this.agents[neighbors[k]!]!;
        if (
          !this.isRoamEligible(b) ||
          b.isSleepingSeated ||
          b.idleBehavior === 'CHAT' ||
          b.idleBehavior === 'SIT_BENCH'
        ) {
          continue;
        }
        const dx = a.curX - b.curX;
        const dz = a.curZ - b.curZ;
        const dist = Math.hypot(dx, dz);
        if (dist > 1e-4 && dist < PERSONAL_SPACE_RADIUS) {
          const strength = (PERSONAL_SPACE_RADIUS - dist) / PERSONAL_SPACE_RADIUS;
          pushX += (dx / dist) * strength;
          pushZ += (dz / dist) * strength;
        }
      }

      const pushLen = Math.hypot(pushX, pushZ);
      if (pushLen > 1e-4) {
        // Project separation purely perpendicular to heading so passing villagers gently
        // sidestep around each other without artificially slowing down or surging forward!
        const rightX = Math.cos(a.facingY);
        const rightZ = -Math.sin(a.facingY);
        const lateralDot = (pushX / pushLen) * rightX + (pushZ / pushLen) * rightZ;
        const clampedLen = Math.min(1.0, pushLen);
        const step = clampedLen * dt * 0.34 * lateralDot;
        if (Math.abs(step) > 1e-5) {
          const nextX = a.curX + rightX * step;
          const nextZ = a.curZ + rightZ * step;
          if (
            isWalkableForVillager(
              state,
              Math.floor(nextZ / CELL_WORLD_SIZE),
              Math.floor(nextX / CELL_WORLD_SIZE),
            )
          ) {
            a.curX = nextX;
            a.curZ = nextZ;
          }
        }
      }
    }
  }

  private tryTriggerAmbientEventReaction(ag: LiveVillagerAgent): boolean {
    if (
      !this.spatialGrid.findNearestWorldEvent(
        ag.curX,
        ag.curZ,
        7.8,
        this.scratchEventHit,
        ag.lastReactedEventId,
      )
    ) {
      return false;
    }
    const hit = this.scratchEventHit;
    if (hit.kind === 'CART_ARRIVED' && ag.pendingIdleGoal?.kind === 'BROWSE_CART') {
      ag.lastReactedEventId = hit.id;
      return false;
    }
    this.releaseAgentBench(ag);
    this.breakWalkCompanion(ag);
    if (
      ag.equippedToolId === 'tool_watering_can' ||
      ag.equippedToolId === 'tool_water_bucket'
    ) {
      this.syncEquippedTool(ag, null);
    }
    ag.lastReactedEventId = hit.id;
    ag.activeEventKind = hit.kind;
    ag.eventLookX = hit.x;
    ag.eventLookZ = hit.z;
    ag.idleBehavior = 'REACT_EVENT';
    const det = deterministicUnit(ag.wanderSeed, hit.id, 787);
    ag.behaviorDuration = 2.6 + det * 1.2;
    ag.behaviorTimer = ag.behaviorDuration;
    ag.pendingIdleGoal = null;
    ag.path = [];
    ag.waypoints = [];
    ag.waypointCursor = 0;
    return true;
  }

  private updateRoamingVillager(
    ag: LiveVillagerAgent,
    dt: number,
    elapsedSec: number,
    state: TownState,
    bounds: MicroBounds,
    isNightOrDusk: boolean,
  ): void {
    ag.chatCooldown = Math.max(0, ag.chatCooldown - dt);

    switch (ag.idleBehavior) {
      case 'CHAT':
        this.updateIdleChat(ag, dt, elapsedSec, state, bounds);
        return;
      case 'SIT_BENCH':
        this.updateIdleSitBench(ag, dt, elapsedSec, state, bounds);
        return;
      case 'WARM_HANDS':
        this.updateIdleWarmHands(ag, dt, elapsedSec, state, bounds, isNightOrDusk);
        return;
      case 'WATCH_POND':
        this.updateIdleWatchPond(ag, dt, elapsedSec, state, bounds);
        return;
      case 'BROWSE_CART':
        this.updateIdleBrowseCart(ag, dt, elapsedSec, state, bounds, isNightOrDusk);
        return;
      case 'WATCH_WORK':
        this.updateIdleWatchWork(ag, dt, elapsedSec, state, bounds);
        return;
      case 'HOME_PORCH':
        this.updateIdleHomePorch(ag, dt, elapsedSec, state, bounds);
        return;
      case 'SPOT_NATURE_FIND':
        this.updateIdleSpotNatureFind(ag, dt, elapsedSec, state, bounds);
        return;
      case 'ADMIRE_WILDLIFE':
        this.updateIdleAdmireWildlife(ag, dt, elapsedSec, state, bounds);
        return;
      case 'TEND_MEADOW':
        this.updateIdleTendMeadow(ag, dt, elapsedSec, state, bounds, isNightOrDusk);
        return;
      case 'STARGAZE':
        this.updateIdleStargaze(ag, dt, elapsedSec, state, bounds, isNightOrDusk);
        return;
      case 'REACT_EVENT':
        this.updateIdleReactEvent(ag, dt, elapsedSec, state, bounds);
        return;
      case 'FIDGET':
        this.updateIdleFidget(ag, dt, elapsedSec, state, bounds);
        return;
      case 'STROLL':
      default:
        this.updateIdleStroll(ag, dt, elapsedSec, state, bounds, isNightOrDusk);
    }
  }

  private updateIdleStroll(
    ag: LiveVillagerAgent,
    dt: number,
    elapsedSec: number,
    state: TownState,
    bounds: MicroBounds,
    isNightOrDusk: boolean,
  ): void {
    // Active courteous road right-of-way yield to passing hauler / worker
    if (ag.yieldTimer > 0) {
      ag.yieldTimer = Math.max(0, ag.yieldTimer - dt);
      const dTarget = Math.hypot(ag.yieldTargetX - ag.curX, ag.yieldTargetZ - ag.curZ);
      if (dTarget > 0.01) {
        const glide = 1 - Math.exp(-11 * dt);
        const nx = ag.curX + (ag.yieldTargetX - ag.curX) * glide;
        const nz = ag.curZ + (ag.yieldTargetZ - ag.curZ) * glide;
        if (
          isWalkableForVillager(
            state,
            Math.floor(nz / CELL_WORLD_SIZE),
            Math.floor(nx / CELL_WORLD_SIZE),
          )
        ) {
          ag.curX = nx;
          ag.curZ = nz;
        }
      }
      this.decayLocomotionSpeed(ag, dt);
      const worker = this.findAgentById(ag.yieldLookAgentId);
      if (worker) {
        const towardWorkerYaw = Math.atan2(worker.curX - ag.curX, worker.curZ - ag.curZ);
        this.updateYawSmooth(ag, towardWorkerYaw, dt, 5.5);
      }
      this.updateAgentGrounding(ag, state, bounds, 0);
      this.writeCourteousYieldPose(ag.poseBlender.target, elapsedSec, ag);
      this.stepAgentPose(ag, dt, state, bounds, 'attentive');
      if (ag.yieldTimer <= 0) {
        ag.yieldLookAgentId = null;
      }
      return;
    }

    // Nearby world milestone pulse (construction completed, fish caught, pantry restocked, cart arrived)
    if (this.tryTriggerAmbientEventReaction(ag)) {
      this.updateIdleReactEvent(ag, dt, elapsedSec, state, bounds);
      return;
    }

    // Respectful wildlife admiration (3.1u..5.2u — stays strictly outside deer/rabbit startle radius!)
    if (
      !isNightOrDusk &&
      ag.wildlifeAdmireCooldown <= 0 &&
      ag.reservedBenchKey === null &&
      ag.walkCompanionId === null &&
      (ag.identity.temperament === 'NATURE_LOVER' || ag.identity.temperament === 'CURIOUS') &&
      this.spatialGrid.findNearestWildlife(
        ag.curX,
        ag.curZ,
        3.1,
        5.2,
        true,
        this.scratchWildlifeHit,
      )
    ) {
      const hit = this.scratchWildlifeHit;
      if (!(hit.kind === 'bird' && hit.y > ag.rig.root.position.y + 2.4)) {
        ag.wildlifeAdmireKind = hit.kind;
        ag.wildlifeAdmireX = hit.x;
        ag.wildlifeAdmireZ = hit.z;
        ag.wildlifeAdmireCooldown = 28;
        ag.idleBehavior = 'ADMIRE_WILDLIFE';
        const det = deterministicUnit(ag.wanderSeed, ++ag.decisionStep, 797);
        ag.behaviorDuration = 3.6 + det * 1.8;
        ag.behaviorTimer = ag.behaviorDuration;
        this.updateIdleAdmireWildlife(ag, dt, elapsedSec, state, bounds);
        return;
      }
    }

    // If reserved bench disappeared mid-walk, release and pick a fresh goal
    if (
      ag.pendingIdleGoal?.kind === 'BENCH' &&
      ag.reservedBenchKey &&
      state.paths[ag.reservedBenchKey] !== 'WOOD_BENCH'
    ) {
      this.releaseAgentBench(ag);
      ag.pendingIdleGoal = null;
      ag.waypoints = [];
      ag.waypointCursor = 0;
    }

    // If spotted Nature Find was collected mid-walk, cancel smoothly
    if (
      ag.pendingIdleGoal?.kind === 'SPOT_NATURE_FIND' &&
      ag.pendingIdleGoal.natureFindId &&
      !(state.natureFinds ?? []).some((f) => f.id === ag.pendingIdleGoal?.natureFindId)
    ) {
      ag.pendingIdleGoal = null;
      ag.waypoints = [];
      ag.waypointCursor = 0;
    }

    // If Dusk arrives or Traveling Cart departs mid-stroll to cart, redirect back into town
    if (
      ag.pendingIdleGoal?.kind === 'BROWSE_CART' &&
      (isNightOrDusk ||
        !state.travelingMerchant ||
        !this.getEffectiveMerchantAnchor(state, bounds))
    ) {
      ag.pendingIdleGoal = null;
      ag.waypoints = [];
      ag.waypointCursor = 0;
    }

    if (ag.waypoints.length === 0 || ag.waypointCursor >= ag.waypoints.length) {
      const picked = this.pickScenicIdleGoal(state, bounds, ag, isNightOrDusk);
      if (!picked) {
        ag.idleBehavior = 'FIDGET';
        ag.fidgetKind = pickPersonalityFidget(
          ag.identity.temperament,
          ag.wanderSeed + ag.decisionStep,
        );
        ag.behaviorDuration = 2.4;
        ag.behaviorTimer = 2.4;
        this.poseIdle(ag, dt, elapsedSec, state, bounds);
        return;
      }
      ag.pendingIdleGoal = picked.goal;
      this.planPathTo(state, ag, picked.destCoord);
    }

    // Side-by-side Walk-and-Talk companion gentle perpendicular lane offset
    if (ag.walkCompanionId) {
      const comp = this.findAgentById(ag.walkCompanionId);
      if (comp && comp.idleBehavior === 'STROLL' && comp.walkCompanionId === ag.id) {
        const distComp = Math.hypot(comp.curX - ag.curX, comp.curZ - ag.curZ);
        if (distComp > 2.4) {
          this.breakWalkCompanion(ag);
        } else if (distComp > 0.1 && distComp < 1.1) {
          const rightX = Math.cos(ag.facingY);
          const rightZ = -Math.sin(ag.facingY);
          const step = ag.walkCompanionLaneSign * Math.min(0.24, (0.72 - distComp) * 0.5) * dt * 2.2;
          if (Math.abs(step) > 1e-4) {
            const nx = ag.curX + rightX * step;
            const nz = ag.curZ + rightZ * step;
            if (
              isWalkableForVillager(
                state,
                Math.floor(nz / CELL_WORLD_SIZE),
                Math.floor(nx / CELL_WORLD_SIZE),
              )
            ) {
              ag.curX = nx;
              ag.curZ = nz;
            }
          }
        }
      } else {
        this.breakWalkCompanion(ag);
      }
    }

    const reached = this.stepAlongWaypoints(ag, dt, state, bounds, 1.30);
    if (!reached) return;

    ag.path = [];
    ag.waypoints = [];
    ag.waypointCursor = 0;
    ag.decisionStep += 1;
    this.breakWalkCompanion(ag);

    const goal = ag.pendingIdleGoal;
    const det = deterministicUnit(ag.wanderSeed + ag.decisionStep * 13, ag.curX * 10, 641);

    if (
      goal?.kind === 'BENCH' &&
      goal.benchKey &&
      state.paths[goal.benchKey] === 'WOOD_BENCH'
    ) {
      ag.idleBehavior = 'SIT_BENCH';
      ag.benchSubPhase = 'STEP_ON';
      return;
    }

    if (goal?.kind === 'HEARTH' && isNightOrDusk) {
      ag.idleBehavior = 'WARM_HANDS';
      ag.behaviorDuration = 5.0 + det * 4.0;
      ag.behaviorTimer = ag.behaviorDuration;
      return;
    }

    if (goal?.kind === 'POND') {
      ag.idleBehavior = 'WATCH_POND';
      ag.behaviorDuration = 4.0 + det * 3.0;
      ag.behaviorTimer = ag.behaviorDuration;
      return;
    }

    if (
      goal?.kind === 'BROWSE_CART' &&
      !isNightOrDusk &&
      state.travelingMerchant !== null &&
      this.getEffectiveMerchantAnchor(state, bounds) !== null
    ) {
      ag.idleBehavior = 'BROWSE_CART';
      ag.behaviorDuration = 6.5 + det * 3.5;
      ag.behaviorTimer = ag.behaviorDuration;
      return;
    }

    if (goal?.kind === 'WATCH_WORK') {
      ag.idleBehavior = 'WATCH_WORK';
      ag.behaviorDuration = 5.5 + det * 3.0;
      ag.behaviorTimer = ag.behaviorDuration;
      ag.fenceGreetCooldown = 0.25;
      return;
    }

    if (goal?.kind === 'HOME_PORCH') {
      ag.idleBehavior = 'HOME_PORCH';
      ag.memory.timeSinceHomeVisit = 0;
      ag.behaviorDuration = 4.8 + det * 3.2;
      ag.behaviorTimer = ag.behaviorDuration;
      return;
    }

    if (
      goal?.kind === 'SPOT_NATURE_FIND' &&
      goal.natureFindId &&
      (state.natureFinds ?? []).some((f) => f.id === goal.natureFindId)
    ) {
      ag.idleBehavior = 'SPOT_NATURE_FIND';
      ag.behaviorDuration = 4.5 + det * 2.5;
      ag.behaviorTimer = ag.behaviorDuration;
      ag.natureSpotGlintCount = 0;
      return;
    }

    if (goal?.kind === 'TEND_MEADOW' && !isNightOrDusk) {
      ag.idleBehavior = 'TEND_MEADOW';
      ag.behaviorDuration = 5.2 + det * 2.8;
      ag.behaviorTimer = ag.behaviorDuration;
      ag.meadowWaterEmitCooldown = 0.22;
      this.setAgentRoleToolsVisible(ag, false);
      this.syncEquippedTool(ag, 'tool_watering_can');
      return;
    }

    if (goal?.kind === 'STARGAZE' && isNightOrDusk) {
      ag.idleBehavior = 'STARGAZE';
      ag.behaviorDuration = 5.8 + det * 3.4;
      ag.behaviorTimer = ag.behaviorDuration;
      return;
    }

    ag.idleBehavior = 'FIDGET';
    ag.fidgetKind = pickPersonalityFidget(
      ag.identity.temperament,
      ag.wanderSeed + ag.decisionStep * 7,
    );
    ag.behaviorDuration = (isNightOrDusk ? 3.6 : 2.5) + det * 2.5;
    ag.behaviorTimer = ag.behaviorDuration;
  }

  private updateIdleChat(
    ag: LiveVillagerAgent,
    dt: number,
    elapsedSec: number,
    state: TownState,
    bounds: MicroBounds,
  ): void {
    const partner = this.findAgentById(ag.chatPartnerId);
    const partnerValid = Boolean(
      partner &&
        this.isRoamEligible(partner) &&
        !partner.isSleepingSeated &&
        partner.idleBehavior === 'CHAT' &&
        (partner.chatPartnerId === ag.id || partner.chatThirdPartnerId === ag.id),
    );

    if (!partner || !partnerValid) {
      this.breakAgentChat(ag);
      ag.idleBehavior = 'STROLL';
      ag.chatCooldown = Math.max(ag.chatCooldown, 10);
      this.poseIdle(ag, dt, elapsedSec, state, bounds);
      return;
    }

    let third = ag.chatThirdPartnerId ? this.findAgentById(ag.chatThirdPartnerId) : null;
    if (
      third &&
      (third.idleBehavior !== 'CHAT' ||
        (third.chatPartnerId !== ag.id && third.chatThirdPartnerId !== ag.id))
    ) {
      // Cleanly downgrade to 2-person chat if the 3rd villager wandered off or got reassigned
      ag.chatThirdPartnerId = null;
      ag.chatGroupIndex = ag.chatLead ? 0 : 1;
      if (partner.chatThirdPartnerId === third.id) {
        partner.chatThirdPartnerId = null;
        partner.chatGroupIndex = partner.chatLead ? 0 : 1;
      }
      third = null;
    }

    // Glide gently into comfortable facing spacing (2-person line or 3-person equilateral circle)
    const dSpot = Math.hypot(ag.chatSpotX - ag.curX, ag.chatSpotZ - ag.curZ);
    if (dSpot > 0.04) {
      const glide = 1 - Math.exp(-5.5 * dt);
      ag.curX += (ag.chatSpotX - ag.curX) * glide;
      ag.curZ += (ag.chatSpotZ - ag.curZ) * glide;
    }
    this.decayLocomotionSpeed(ag, dt);

    ag.behaviorTimer -= dt;
    const elapsedInChat = Math.max(0, ag.behaviorDuration - ag.behaviorTimer);
    const remaining = ag.behaviorTimer;
    const turnDur = clamp(ag.chatTurnDuration || 3.0, 1.4, 3.6);
    const turnIdx = Math.floor(elapsedInChat / turnDur);

    let isActiveSpeaker: boolean;
    let activeSpeaker: LiveVillagerAgent;
    if (third) {
      const activeSlot = turnIdx % 3;
      if (ag.chatGroupIndex === activeSlot) {
        activeSpeaker = ag;
      } else if (partner.chatGroupIndex === activeSlot) {
        activeSpeaker = partner;
      } else if (third.chatGroupIndex === activeSlot) {
        activeSpeaker = third;
      } else {
        activeSpeaker = activeSlot === 0 ? ag : activeSlot === 1 ? partner : third;
      }
      isActiveSpeaker = activeSpeaker.id === ag.id;
    } else {
      isActiveSpeaker = (turnIdx % 2 === 0) === ag.chatLead;
      activeSpeaker = isActiveSpeaker ? ag : partner;
    }

    // Face partner in 2-person chat; face centroid blended toward speaker in 3-person circle
    let lookTargetX = partner.curX;
    let lookTargetZ = partner.curZ;
    if (third) {
      const midX = (ag.curX + partner.curX + third.curX) / 3;
      const midZ = (ag.curZ + partner.curZ + third.curZ) / 3;
      if (isActiveSpeaker) {
        lookTargetX = midX;
        lookTargetZ = midZ;
      } else {
        lookTargetX = midX * 0.45 + activeSpeaker.curX * 0.55;
        lookTargetZ = midZ * 0.45 + activeSpeaker.curZ * 0.55;
      }
    }
    const lookYaw = Math.atan2(lookTargetX - ag.curX, lookTargetZ - ag.curZ);
    this.updateYawSmooth(ag, lookYaw, dt, 10);

    const style: VillagerChatArchetype = ag.chatStyle || 'casual';
    const isSharedLaughBeat = style === 'laugh' && remaining > 0.85 && remaining <= 2.05;

    // Archetype-tuned hops: lively storyteller bounce, casual accent hop, or shared laugh rhythm
    let hopY = 0;
    if (isSharedLaughBeat) {
      const laughPhase = (elapsedSec * 7.2 + ag.chatGroupIndex * 0.85) % Math.PI;
      hopY = Math.sin(laughPhase) * 0.055;
    } else if (remaining > 0.85 && isActiveSpeaker && (style === 'lively' || style === 'casual')) {
      const hopWindowStart = ag.chatGroupIndex * turnDur + 0.85;
      const hopLen = style === 'lively' ? 0.38 : 0.32;
      if (elapsedInChat >= hopWindowStart && elapsedInChat <= hopWindowStart + hopLen) {
        const u = (elapsedInChat - hopWindowStart) / hopLen;
        hopY = Math.sin(u * Math.PI) * (style === 'lively' ? 0.12 : 0.085);
      }
    }

    this.updateAgentGrounding(ag, state, bounds, hopY);

    const p = ag.poseBlender.target;
    resetPoseTarget(p);

    if (remaining <= 0.85) {
      // Final 0.85s: warm parting wave & nod from both villagers before walking away!
      ag.attentionCuriosityTilt = 0;
      const wave = Math.sin(elapsedSec * 13.0 + ag.wanderSeed);
      const nod = Math.sin(clamp((0.85 - remaining) / 0.85, 0, 1) * Math.PI);
      p.bodyPitch = 0.04 * nod;
      p.headPitch = 0.16 * nod;
      p.headRoll = 0.07 * wave;
      p.armRPitch = -1.52;
      p.armRRoll = -0.34 + wave * 0.14;
      p.forearmRPitch = -0.58 + wave * 0.38;
      p.armLPitch = -0.10;
      p.forearmLPitch = -0.35;
      this.stepAgentPose(ag, dt, state, bounds, 'normal');
    } else if (isSharedLaughBeat) {
      // Shared laugh beat: upbeat chest laugh bounce, slight lean-back & cheerful clapping gestures
      ag.attentionCuriosityTilt = 0;
      const laughOsc = Math.sin(elapsedSec * 9.5 + (ag.chatLead ? 0 : 0.8));
      p.bodyPitch = -0.04 + Math.abs(laughOsc) * 0.06;
      p.headPitch = -0.09 + laughOsc * 0.10;
      p.headRoll = laughOsc * 0.10;
      p.armLPitch = -0.62 + laughOsc * 0.14;
      p.armLYaw = -0.26;
      p.armLRoll = 0.12;
      p.forearmLPitch = -1.06 + laughOsc * 0.18;
      p.armRPitch = -0.62 - laughOsc * 0.14;
      p.armRYaw = 0.26;
      p.armRRoll = -0.12;
      p.forearmRPitch = -1.06 - laughOsc * 0.18;
      this.stepAgentPose(ag, dt, state, bounds, 'normal');
    } else if (isActiveSpeaker) {
      // Active Speaker: archetype-varied conversational gestures, lean & head emphasis
      const energy = style === 'lively' ? 1.24 : style === 'quick' ? 1.12 : 1.0;
      const speedMul = style === 'lively' ? 1.18 : style === 'curious' ? 0.88 : 1.0;
      const inquisitiveTilt =
        style === 'curious' && turnIdx === 0 ? (ag.wanderSeed % 2 === 0 ? 0.11 : -0.11) : 0;
      ag.attentionCuriosityTilt = inquisitiveTilt;

      const g1 = Math.sin(elapsedSec * 5.2 * speedMul + ag.wanderSeed);
      const g2 = Math.cos(elapsedSec * 4.4 * speedMul + ag.wanderSeed);
      p.bodyPitch = (style === 'curious' ? 0.10 : 0.085) + Math.abs(g1) * 0.04 * energy;
      p.bodyYaw = g1 * 0.13 * energy;
      p.headPitch = (style === 'lively' ? -0.07 : -0.04) + g2 * 0.07 * energy;
      p.headYaw = -g1 * 0.11;
      p.headRoll = g2 * 0.08 + inquisitiveTilt;

      p.armLPitch = -0.68 * energy + g1 * 0.20 * energy;
      p.armLYaw = -0.20;
      p.armLRoll = 0.16;
      p.forearmLPitch = -0.96 + g2 * 0.34 * energy;

      p.armRPitch = -0.66 * energy - g2 * 0.20 * energy;
      p.armRYaw = 0.20;
      p.armRRoll = -0.16;
      p.forearmRPitch = -0.92 - g1 * 0.32 * energy;
      if (hopY > 0.01) {
        p.shinLPitch = 0.32 * Math.min(1.2, hopY / 0.10);
        p.shinRPitch = 0.32 * Math.min(1.2, hopY / 0.10);
      }
      this.stepAgentPose(ag, dt, state, bounds, 'normal');
    } else {
      // Attentive Listener: curiosity head tilt, nods, & thoughtful pondering on curious chats
      const tiltSign = ag.wanderSeed % 2 === 0 ? 1 : -1;
      const isPondering = style === 'curious' && turnIdx === 0;
      ag.attentionCuriosityTilt = tiltSign * (isPondering ? 0.16 : 0.13);
      const nodFreq = style === 'lively' ? 4.4 : style === 'quick' ? 4.8 : 3.6;
      const nod = Math.max(0, Math.sin(elapsedSec * nodFreq + ag.wanderSeed));
      p.hipsRoll = 0.04 * tiltSign;
      p.bodyPitch = style === 'lively' ? 0.035 : 0.015;
      p.headPitch = (isPondering ? 0.09 : 0.06) + nod * (isPondering ? 0.14 : 0.20);
      p.armLPitch = -0.14;
      p.armLYaw = -0.18;
      p.armLRoll = 0.28;
      p.forearmLPitch = -1.04;
      p.armRPitch = isPondering ? -0.26 : -0.22;
      p.armRYaw = isPondering ? 0.34 : 0.20;
      p.armRRoll = -0.08;
      p.forearmRPitch = isPondering ? -1.32 : -0.84;
      this.stepAgentPose(ag, dt, state, bounds, 'relaxed');
    }

    if (ag.behaviorTimer <= 0) {
      const salt = ag.chatEncounterId * 19;
      const cdA = 12 + deterministicUnit(ag.wanderSeed + salt, partner.wanderSeed, 719) * 12;
      const cdB = 12 + deterministicUnit(partner.wanderSeed + salt, ag.wanderSeed, 727) * 12;
      ag.lastChatPartnerId = partner.id;
      ag.chatPartnerId = null;
      ag.chatThirdPartnerId = null;
      ag.chatGroupIndex = 0;
      ag.chatCooldown = cdA;
      ag.chatStyle = 'casual';
      ag.attentionCuriosityTilt = 0;
      ag.idleBehavior = 'STROLL';

      partner.lastChatPartnerId = ag.id;
      partner.chatPartnerId = null;
      partner.chatThirdPartnerId = null;
      partner.chatGroupIndex = 0;
      partner.chatCooldown = cdB;
      partner.chatStyle = 'casual';
      partner.attentionCuriosityTilt = 0;
      partner.idleBehavior = 'STROLL';

      if (third) {
        const cdC = 12 + deterministicUnit(third.wanderSeed + salt, ag.wanderSeed, 733) * 12;
        third.lastChatPartnerId = ag.id;
        third.chatPartnerId = null;
        third.chatThirdPartnerId = null;
        third.chatGroupIndex = 0;
        third.chatCooldown = cdC;
        third.chatStyle = 'casual';
        third.attentionCuriosityTilt = 0;
        third.idleBehavior = 'STROLL';
      }
    }
  }

  private writeBenchSitPose(target: PoseChannels, elapsedSec: number, ag: LiveVillagerAgent): void {
    resetPoseTarget(target);
    const breath = Math.sin(elapsedSec * 1.85 + ag.wanderSeed) * 0.02;
    const look = Math.sin(elapsedSec * 0.62 + ag.wanderSeed) * 0.22;

    target.hipsY = -0.22;
    target.bodyPitch = -0.04 + breath;
    target.headPitch = 0.03 + Math.sin(elapsedSec * 0.42 + ag.wanderSeed) * 0.05;
    target.headYaw = look;
    target.headRoll = look * 0.12;

    // Thighs horizontal forward (-1.42), shins hanging vertically (+1.42)
    target.legLPitch = -1.42;
    target.shinLPitch = 1.42;
    target.legRPitch = -1.42;
    target.shinRPitch = 1.42;

    // Relaxed hands resting on lap
    target.armLPitch = -0.36;
    target.armLYaw = -0.16;
    target.armLRoll = 0.08;
    target.forearmLPitch = -0.82;

    target.armRPitch = -0.36;
    target.armRYaw = 0.16;
    target.armRRoll = -0.08;
    target.forearmRPitch = -0.82;
  }

  private updateIdleSitBench(
    ag: LiveVillagerAgent,
    dt: number,
    elapsedSec: number,
    state: TownState,
    bounds: MicroBounds,
  ): void {
    const goal = ag.pendingIdleGoal;
    const benchStillExists = Boolean(
      ag.reservedBenchKey && state.paths[ag.reservedBenchKey] === 'WOOD_BENCH',
    );

    if (!benchStillExists || !goal || goal.seatX === undefined || goal.seatZ === undefined) {
      // Bench was demolished — transition smoothly to STROLL / STEP_OFF from current (curX, curZ)
      this.releaseAgentBench(ag);
      ag.idleBehavior = 'STROLL';
      ag.benchSubPhase = 'STEP_ON';
      if (
        goal?.approachCoord &&
        isWalkableForVillager(state, goal.approachCoord.row, goal.approachCoord.col)
      ) {
        ag.pendingIdleGoal = { kind: 'SCENIC' };
        ag.waypoints = [
          {
            x: (goal.approachCoord.col + 0.5) * CELL_WORLD_SIZE,
            z: (goal.approachCoord.row + 0.5) * CELL_WORLD_SIZE,
          },
        ];
        ag.waypointCursor = 0;
      } else {
        ag.pendingIdleGoal = null;
        ag.waypoints = [];
        ag.waypointCursor = 0;
      }
      this.updateIdleStroll(ag, dt, elapsedSec, state, bounds, false);
      return;
    }

    if (ag.benchSubPhase === 'STEP_ON') {
      const arrived = this.stepDirectToWorldPoint(
        ag,
        goal.seatX,
        goal.seatZ,
        dt,
        state,
        bounds,
        1.22,
      );
      if (arrived) {
        ag.benchSubPhase = 'SEATED';
        const det = deterministicUnit(ag.wanderSeed, elapsedSec, 557);
        ag.behaviorDuration = 8.0 + det * 6.0; // 8..14s
        ag.behaviorTimer = ag.behaviorDuration;
      }
      return;
    }

    if (ag.benchSubPhase === 'SEATED') {
      this.decayLocomotionSpeed(ag, dt);
      this.updateYawSmooth(ag, goal.seatFacingY ?? 0, dt, 8);
      this.updateAgentGrounding(ag, state, bounds, 0, 1.06);
      this.writeBenchSitPose(ag.poseBlender.target, elapsedSec, ag);
      this.stepAgentPose(ag, dt, state, bounds, 'relaxed');

      ag.behaviorTimer -= dt;
      if (ag.behaviorTimer <= 0) {
        ag.benchSubPhase = 'STEP_OFF';
      }
      return;
    }

    // STEP_OFF: stand cleanly back onto the walkable approach cell
    const exitCoord = goal.approachCoord;
    if (!exitCoord || !isWalkableForVillager(state, exitCoord.row, exitCoord.col)) {
      this.releaseAgentBench(ag);
      ag.pendingIdleGoal = null;
      ag.idleBehavior = 'STROLL';
      return;
    }
    const steppedOff = this.stepDirectToWorldPoint(
      ag,
      (exitCoord.col + 0.5) * CELL_WORLD_SIZE,
      (exitCoord.row + 0.5) * CELL_WORLD_SIZE,
      dt,
      state,
      bounds,
      1.28,
    );
    if (steppedOff) {
      this.releaseAgentBench(ag);
      ag.pendingIdleGoal = null;
      ag.idleBehavior = 'STROLL';
    }
  }

  private updateIdleWarmHands(
    ag: LiveVillagerAgent,
    dt: number,
    elapsedSec: number,
    state: TownState,
    bounds: MicroBounds,
    isNightOrDusk: boolean,
  ): void {
    this.decayLocomotionSpeed(ag, dt);
    const goal = ag.pendingIdleGoal;
    if (goal?.lookAtX !== undefined && goal.lookAtZ !== undefined) {
      const yaw = Math.atan2(goal.lookAtX - ag.curX, goal.lookAtZ - ag.curZ);
      this.updateYawSmooth(ag, yaw, dt, 8);
    }
    this.updateAgentGrounding(ag, state, bounds, 0);

    const sway = Math.sin(elapsedSec * 1.25 + ag.wanderSeed);
    const rub = Math.sin(elapsedSec * 6.4 + ag.wanderSeed);
    const p = ag.poseBlender.target;
    resetPoseTarget(p);

    p.hipsRoll = sway * 0.038;
    p.bodyPitch = 0.10 + Math.abs(sway) * 0.02;
    p.bodyRoll = sway * 0.028;
    p.headPitch = 0.08;
    p.headYaw = Math.sin(elapsedSec * 0.7 + ag.wanderSeed) * 0.14;
    p.headRoll = -sway * 0.04;

    p.armLPitch = -0.68;
    p.armLYaw = -0.28;
    p.armLRoll = 0.06;
    p.forearmLPitch = -0.98 + rub * 0.15;

    p.armRPitch = -0.68;
    p.armRYaw = 0.28;
    p.armRRoll = -0.06;
    p.forearmRPitch = -0.98 - rub * 0.15;

    this.stepAgentPose(ag, dt, state, bounds, 'relaxed');

    ag.behaviorTimer -= dt;
    if (!isNightOrDusk || ag.behaviorTimer <= 0) {
      ag.pendingIdleGoal = null;
      ag.idleBehavior = 'STROLL';
    }
  }

  private writeWatchPondPose(target: PoseChannels, elapsedSec: number, ag: LiveVillagerAgent): void {
    resetPoseTarget(target);
    const breath = Math.sin(elapsedSec * 1.9 + ag.wanderSeed) * 0.022;
    const duckTrack = Math.sin(elapsedSec * 0.68 + ag.wanderSeed) * 0.26;

    target.hipsRoll = Math.sin(elapsedSec * 0.48 + ag.wanderSeed) * 0.03;
    target.bodyPitch = 0.06 + breath;
    target.headPitch = 0.12 + Math.sin(elapsedSec * 0.45 + ag.wanderSeed) * 0.05;
    target.headYaw = duckTrack;
    target.headRoll = duckTrack * 0.10;

    // Cozy hands clasped loosely behind back
    target.armLPitch = 0.48;
    target.armLYaw = -1.10;
    target.armLRoll = -0.10;
    target.forearmLPitch = -0.84;

    target.armRPitch = 0.48;
    target.armRYaw = 1.10;
    target.armRRoll = 0.10;
    target.forearmRPitch = -0.84;
  }

  private updateIdleWatchPond(
    ag: LiveVillagerAgent,
    dt: number,
    elapsedSec: number,
    state: TownState,
    bounds: MicroBounds,
  ): void {
    this.decayLocomotionSpeed(ag, dt);
    const goal = ag.pendingIdleGoal;
    if (goal?.lookAtX !== undefined && goal.lookAtZ !== undefined) {
      const yaw = Math.atan2(goal.lookAtX - ag.curX, goal.lookAtZ - ag.curZ);
      this.updateYawSmooth(ag, yaw, dt, 7.5);
    }
    this.updateAgentGrounding(ag, state, bounds, 0);
    this.writeWatchPondPose(ag.poseBlender.target, elapsedSec, ag);
    this.stepAgentPose(ag, dt, state, bounds, 'relaxed');

    ag.behaviorTimer -= dt;
    if (ag.behaviorTimer <= 0) {
      ag.pendingIdleGoal = null;
      ag.idleBehavior = 'STROLL';
    }
  }

  /**
   * Daytime Traveling Cart Browsing (`BROWSE_CART`):
   * - Faces the merchant wagon near the South Gate, pointing at wares, scratching chin
   *   thoughtfully, and nodding approvingly.
   * - Smoothly transitions back into town if Dusk arrives or `state.travelingMerchant === null`.
   */
  private writeBrowseCartPose(
    target: PoseChannels,
    elapsedSec: number,
    ag: LiveVillagerAgent,
  ): void {
    resetPoseTarget(target);
    const breath = Math.sin(elapsedSec * 2.0 + ag.wanderSeed) * 0.02;
    const cycle = (elapsedSec * 0.185 + ag.wanderSeed * 0.17) % 1;

    if (cycle < 0.36) {
      // Beat 1: Point at goods on the merchant wagon
      const u = cycle / 0.36;
      const env = Math.sin(u * Math.PI);
      const scan = Math.sin(u * Math.PI * 2);
      target.bodyPitch = 0.08 * env + breath;
      target.bodyYaw = scan * 0.10;
      target.headPitch = -0.03 * env;
      target.headYaw = scan * 0.18;

      target.armRPitch = -1.04 * env - 0.12 * (1 - env);
      target.armRYaw = scan * 0.22 * env;
      target.armRRoll = -0.10;
      target.forearmRPitch = -0.30 * env - 0.34 * (1 - env);

      target.armLPitch = -0.12;
      target.armLRoll = 0.32;
      target.forearmLPitch = -1.12;
      return;
    }

    if (cycle < 0.72) {
      // Beat 2: Scratch chin thoughtfully while weighing a barter offer
      const u = (cycle - 0.36) / 0.36;
      const env = Math.sin(u * Math.PI);
      const scratch = Math.sin(elapsedSec * 7.5 + ag.wanderSeed) * 0.08 * env;

      target.hipsRoll = 0.04 * env;
      target.bodyPitch = -0.03 * env + breath;
      target.headPitch = -0.02 * env;
      target.headRoll = 0.12 * env;

      target.armRPitch = -1.16 * env - 0.14 * (1 - env);
      target.armRYaw = 0.28 * env;
      target.armRRoll = -0.08;
      target.forearmRPitch = -1.38 * env + scratch - 0.36 * (1 - env);

      target.armLPitch = -0.44 * env - 0.10 * (1 - env);
      target.armLYaw = -0.36 * env;
      target.forearmLPitch = -1.16 * env - 0.34 * (1 - env);
      return;
    }

    // Beat 3: Pleased approving nods
    const nod = Math.max(0, Math.sin(elapsedSec * 4.4 + ag.wanderSeed));
    target.bodyPitch = 0.03 + breath;
    target.headPitch = 0.05 + nod * 0.20;
    target.armLPitch = -0.12;
    target.armLRoll = 0.30;
    target.forearmLPitch = -1.08;
    target.armRPitch = -0.12;
    target.armRRoll = -0.30;
    target.forearmRPitch = -1.08;
  }

  private updateIdleBrowseCart(
    ag: LiveVillagerAgent,
    dt: number,
    elapsedSec: number,
    state: TownState,
    bounds: MicroBounds,
    isNightOrDusk: boolean,
  ): void {
    // Check if CART_DEPARTING just fired nearby -> play 1.8s warm parting wave before heading back into town!
    if (
      this.spatialGrid.findNearestWorldEvent(
        ag.curX,
        ag.curZ,
        8.5,
        this.scratchEventHit,
        ag.lastReactedEventId,
      ) &&
      this.scratchEventHit.kind === 'CART_DEPARTING'
    ) {
      ag.lastReactedEventId = this.scratchEventHit.id;
      ag.activeEventKind = 'CART_DEPARTING';
      ag.eventLookX = this.scratchEventHit.x;
      ag.eventLookZ = this.scratchEventHit.z;
      ag.idleBehavior = 'REACT_EVENT';
      ag.behaviorDuration = 1.8;
      ag.behaviorTimer = 1.8;
      ag.pendingIdleGoal = null;
      this.updateIdleReactEvent(ag, dt, elapsedSec, state, bounds);
      return;
    }

    const cart = !isNightOrDusk ? this.getEffectiveMerchantAnchor(state, bounds) : null;
    if (!cart || !state.travelingMerchant) {
      ag.pendingIdleGoal = null;
      ag.idleBehavior = 'STROLL';
      ag.waypoints = [];
      ag.waypointCursor = 0;
      this.updateIdleStroll(ag, dt, elapsedSec, state, bounds, isNightOrDusk);
      return;
    }

    this.decayLocomotionSpeed(ag, dt);
    const yaw = Math.atan2(cart.x - ag.curX, cart.z - ag.curZ);
    this.updateYawSmooth(ag, yaw, dt, 8.0);
    this.updateAgentGrounding(ag, state, bounds, 0);
    this.writeBrowseCartPose(ag.poseBlender.target, elapsedSec, ag);
    this.stepAgentPose(ag, dt, state, bounds, 'attentive');

    ag.behaviorTimer -= dt;
    if (ag.behaviorTimer <= 0) {
      ag.pendingIdleGoal = null;
      ag.idleBehavior = 'STROLL';
    }
  }

  /**
   * Spectator Town Life (`WATCH_WORK`):
   * - Stands outside an active `isUnderConstruction` scaffold, busy workshop, or lively livestock
   *   pen with hands clasped behind back (or friendly wave at livestock fences), tracking the live
   *   worker/animals with `Head` attention and nodding approvingly!
   */
  private writeWatchWorkPose(
    target: PoseChannels,
    elapsedSec: number,
    ag: LiveVillagerAgent,
    isLivestockPen = false,
  ): void {
    resetPoseTarget(target);
    const breath = Math.sin(elapsedSec * 1.85 + ag.wanderSeed) * 0.02;
    const sway = Math.sin(elapsedSec * 0.55 + ag.wanderSeed) * 0.03;
    const nodCycle = (elapsedSec * 0.28 + ag.wanderSeed * 0.19) % 1;
    const nod = nodCycle > 0.64 ? Math.sin(((nodCycle - 0.64) / 0.36) * Math.PI) * 0.18 : 0;

    target.hipsRoll = sway;
    target.bodyPitch = 0.025 + breath;
    target.headPitch = 0.03 + nod;

    if (isLivestockPen) {
      const waveCycle = (elapsedSec * 0.34 + ag.wanderSeed * 0.13) % 1;
      if (waveCycle > 0.55) {
        const wEnv = Math.sin(((waveCycle - 0.55) / 0.45) * Math.PI);
        const wOsc = Math.sin(elapsedSec * 10.5 + ag.wanderSeed);
        target.bodyPitch = 0.06 * wEnv + breath;
        target.headRoll = 0.08 * wEnv;
        target.armRPitch = -1.28 * wEnv + 0.50 * (1 - wEnv);
        target.armRRoll = -0.26 * wEnv + wOsc * 0.14 * wEnv;
        target.forearmRPitch = -0.62 + wOsc * 0.28 * wEnv;
        target.armLPitch = 0.44;
        target.armLYaw = -1.04;
        target.forearmLPitch = -0.82;
        return;
      }
    }

    // Relaxed spectator posture with hands clasped behind back
    target.armLPitch = 0.50;
    target.armLYaw = -1.12;
    target.armLRoll = -0.10;
    target.forearmLPitch = -0.85;

    target.armRPitch = 0.50;
    target.armRYaw = 1.12;
    target.armRRoll = 0.10;
    target.forearmRPitch = -0.85;
  }

  private updateIdleWatchWork(
    ag: LiveVillagerAgent,
    dt: number,
    elapsedSec: number,
    state: TownState,
    bounds: MicroBounds,
  ): void {
    const goal = ag.pendingIdleGoal;
    const watchedB = goal?.watchBuildingId ? getBuildingById(state, goal.watchBuildingId) : undefined;
    if (goal?.watchBuildingId && !watchedB) {
      ag.pendingIdleGoal = null;
      ag.idleBehavior = 'STROLL';
      return;
    }

    const isLivestockPen = Boolean(watchedB && isLivestockBuildingType(watchedB.type));
    if (isLivestockPen && watchedB) {
      ag.fenceGreetCooldown -= dt;
      if (ag.fenceGreetCooldown <= 0) {
        ag.fenceGreetCooldown = 1.8;
        this.callbacks.onLivestockFenceGreet?.(watchedB.id, ag.curX, ag.curZ);
      }
    }

    this.decayLocomotionSpeed(ag, dt);
    if (goal?.lookAtX !== undefined && goal.lookAtZ !== undefined) {
      const yaw = Math.atan2(goal.lookAtX - ag.curX, goal.lookAtZ - ag.curZ);
      this.updateYawSmooth(ag, yaw, dt, 7.5);
    }
    this.updateAgentGrounding(ag, state, bounds, 0);
    this.writeWatchWorkPose(ag.poseBlender.target, elapsedSec, ag, isLivestockPen);
    this.stepAgentPose(ag, dt, state, bounds, 'attentive');

    ag.behaviorTimer -= dt;
    if (ag.behaviorTimer <= 0) {
      ag.pendingIdleGoal = null;
      ag.idleBehavior = 'STROLL';
    }
  }

  private updateIdleHomePorch(
    ag: LiveVillagerAgent,
    dt: number,
    elapsedSec: number,
    state: TownState,
    bounds: MicroBounds,
  ): void {
    this.decayLocomotionSpeed(ag, dt);
    const goal = ag.pendingIdleGoal;
    if (goal?.lookAtX !== undefined && goal.lookAtZ !== undefined) {
      const yaw = Math.atan2(goal.lookAtX - ag.curX, goal.lookAtZ - ag.curZ);
      this.updateYawSmooth(ag, yaw, dt, 7.0);
    }
    this.updateAgentGrounding(ag, state, bounds, 0);
    writeActiveStandbyTidyPose(ag.poseBlender.target, elapsedSec, ag.wanderSeed, false);
    this.stepAgentPose(ag, dt, state, bounds, 'relaxed');

    ag.behaviorTimer -= dt;
    if (ag.behaviorTimer <= 0) {
      ag.pendingIdleGoal = null;
      ag.idleBehavior = 'STROLL';
    }
  }

  private updateIdleSpotNatureFind(
    ag: LiveVillagerAgent,
    dt: number,
    elapsedSec: number,
    state: TownState,
    bounds: MicroBounds,
  ): void {
    const goal = ag.pendingIdleGoal;
    const stillExists =
      goal?.natureFindId &&
      (state.natureFinds ?? []).some((f) => f.id === goal.natureFindId);
    if (!stillExists) {
      ag.pendingIdleGoal = null;
      ag.idleBehavior = 'STROLL';
      return;
    }

    this.decayLocomotionSpeed(ag, dt);
    if (goal.lookAtX !== undefined && goal.lookAtZ !== undefined) {
      const yaw = Math.atan2(goal.lookAtX - ag.curX, goal.lookAtZ - ag.curZ);
      this.updateYawSmooth(ag, yaw, dt, 8.5);
    }
    const groundY = this.updateAgentGrounding(ag, state, bounds, 0);
    const elapsedIn = Math.max(0, ag.behaviorDuration - ag.behaviorTimer);
    const frac = ag.behaviorDuration > 0.1 ? clamp(elapsedIn / ag.behaviorDuration, 0, 1) : 0.5;
    if (
      goal.lookAtX !== undefined &&
      goal.lookAtZ !== undefined &&
      (ag.natureSpotGlintCount === 0 || (ag.natureSpotGlintCount === 1 && frac >= 0.45))
    ) {
      ag.natureSpotGlintCount += 1;
      this.callbacks.onAmbientVfx?.('nature_spot', goal.lookAtX, groundY + 0.22, goal.lookAtZ);
    }
    writeKneelInspectFloraPose(ag.poseBlender.target, elapsedSec, frac, ag.wanderSeed);
    this.stepAgentPose(ag, dt, state, bounds, 'attentive');

    ag.behaviorTimer -= dt;
    if (ag.behaviorTimer <= 0) {
      ag.pendingIdleGoal = null;
      ag.idleBehavior = 'STROLL';
    }
  }

  private updateIdleAdmireWildlife(
    ag: LiveVillagerAgent,
    dt: number,
    elapsedSec: number,
    state: TownState,
    bounds: MicroBounds,
  ): void {
    this.decayLocomotionSpeed(ag, dt);
    const yaw = Math.atan2(ag.wildlifeAdmireX - ag.curX, ag.wildlifeAdmireZ - ag.curZ);
    this.updateYawSmooth(ag, yaw, dt, 7.5);
    this.updateAgentGrounding(ag, state, bounds, 0);
    writeGentleWildlifeAdmirePose(ag.poseBlender.target, elapsedSec, ag.wanderSeed);
    this.stepAgentPose(ag, dt, state, bounds, 'relaxed');

    ag.behaviorTimer -= dt;
    if (ag.behaviorTimer <= 0) {
      ag.idleBehavior = 'STROLL';
    }
  }

  private updateIdleTendMeadow(
    ag: LiveVillagerAgent,
    dt: number,
    elapsedSec: number,
    state: TownState,
    bounds: MicroBounds,
    isNightOrDusk: boolean,
  ): void {
    if (isNightOrDusk) {
      this.syncEquippedTool(ag, null);
      if (ag.isMayor) this.setAgentRoleToolsVisible(ag, true);
      ag.pendingIdleGoal = null;
      ag.idleBehavior = 'STROLL';
      return;
    }

    this.setAgentRoleToolsVisible(ag, false);
    this.syncEquippedTool(ag, 'tool_watering_can');
    this.decayLocomotionSpeed(ag, dt);
    const goal = ag.pendingIdleGoal;
    if (goal?.lookAtX !== undefined && goal.lookAtZ !== undefined) {
      const yaw = Math.atan2(goal.lookAtX - ag.curX, goal.lookAtZ - ag.curZ);
      this.updateYawSmooth(ag, yaw, dt, 7.5);
    }
    const groundY = this.updateAgentGrounding(ag, state, bounds, 0);
    ag.meadowWaterEmitCooldown -= dt;
    if (ag.meadowWaterEmitCooldown <= 0) {
      ag.meadowWaterEmitCooldown =
        0.52 + deterministicUnit(ag.wanderSeed, Math.floor(elapsedSec * 2), 929) * 0.18;
      const dirX = Math.sin(ag.facingY);
      const dirZ = Math.cos(ag.facingY);
      const rightX = Math.cos(ag.facingY);
      const rightZ = -Math.sin(ag.facingY);
      const spoutX = ag.curX + dirX * 0.42 + rightX * 0.16;
      const spoutZ = ag.curZ + dirZ * 0.42 + rightZ * 0.16;
      this.callbacks.onAmbientVfx?.(
        'meadow_water',
        spoutX,
        groundY + 0.36 * ag.personalScale,
        spoutZ,
        dirX,
        dirZ,
      );
    }
    writeWateringTendPose(ag.poseBlender.target, elapsedSec, ag.wanderSeed);
    this.stepAgentPose(ag, dt, state, bounds, 'normal');

    ag.behaviorTimer -= dt;
    if (ag.behaviorTimer <= 0) {
      this.syncEquippedTool(ag, null);
      if (ag.isMayor) this.setAgentRoleToolsVisible(ag, true);
      ag.pendingIdleGoal = null;
      ag.idleBehavior = 'STROLL';
    }
  }

  private updateIdleStargaze(
    ag: LiveVillagerAgent,
    dt: number,
    elapsedSec: number,
    state: TownState,
    bounds: MicroBounds,
    isNightOrDusk: boolean,
  ): void {
    if (!isNightOrDusk) {
      ag.pendingIdleGoal = null;
      ag.idleBehavior = 'STROLL';
      return;
    }

    this.decayLocomotionSpeed(ag, dt);
    this.updateAgentGrounding(ag, state, bounds, 0);
    writeStargazePose(ag.poseBlender.target, elapsedSec, ag.wanderSeed);
    this.stepAgentPose(ag, dt, state, bounds, 'relaxed');

    ag.behaviorTimer -= dt;
    if (ag.behaviorTimer <= 0) {
      ag.pendingIdleGoal = null;
      ag.idleBehavior = 'STROLL';
    }
  }

  private updateIdleReactEvent(
    ag: LiveVillagerAgent,
    dt: number,
    elapsedSec: number,
    state: TownState,
    bounds: MicroBounds,
  ): void {
    this.decayLocomotionSpeed(ag, dt);
    const yaw = Math.atan2(ag.eventLookX - ag.curX, ag.eventLookZ - ag.curZ);
    this.updateYawSmooth(ag, yaw, dt, 9.5);
    if (ag.activeEventKind === 'CART_DEPARTING') {
      const p = ag.poseBlender.target;
      resetPoseTarget(p);
      const wave = Math.sin(elapsedSec * 11.5 + ag.wanderSeed);
      const nod = Math.sin(clamp(ag.behaviorTimer / Math.max(0.2, ag.behaviorDuration), 0, 1) * Math.PI);
      p.bodyPitch = 0.04 * nod;
      p.headPitch = 0.10 * nod;
      p.headRoll = 0.07 * wave;
      p.armRPitch = -1.55;
      p.armRRoll = -0.34 + wave * 0.16;
      p.forearmRPitch = -0.56 + wave * 0.36;
      p.armLPitch = -0.10;
      p.forearmLPitch = -0.35;
      this.updateAgentGrounding(ag, state, bounds, 0);
      this.stepAgentPose(ag, dt, state, bounds, 'normal');
    } else {
      const hopY = writeApplaudCheerPose(ag.poseBlender.target, elapsedSec, ag.wanderSeed);
      this.updateAgentGrounding(ag, state, bounds, hopY);
      this.stepAgentPose(ag, dt, state, bounds, 'snappy');
    }

    ag.behaviorTimer -= dt;
    if (ag.behaviorTimer <= 0) {
      ag.activeEventKind = null;
      ag.idleBehavior = 'STROLL';
    }
  }

  private writeFidgetPose(target: PoseChannels, elapsedSec: number, ag: LiveVillagerAgent): void {
    const elapsedInFidget = Math.max(0, ag.behaviorDuration - ag.behaviorTimer);
    const frac = ag.behaviorDuration > 0.1 ? clamp(elapsedInFidget / ag.behaviorDuration, 0, 1) : 0.5;
    writeExtendedFidgetPose(target, ag.fidgetKind, elapsedSec, frac, ag.wanderSeed);
  }

  private updateIdleFidget(
    ag: LiveVillagerAgent,
    dt: number,
    elapsedSec: number,
    state: TownState,
    bounds: MicroBounds,
  ): void {
    if (this.tryTriggerAmbientEventReaction(ag)) {
      this.updateIdleReactEvent(ag, dt, elapsedSec, state, bounds);
      return;
    }

    this.decayLocomotionSpeed(ag, dt);
    this.updateAgentGrounding(ag, state, bounds, 0);
    this.writeFidgetPose(ag.poseBlender.target, elapsedSec, ag);
    this.stepAgentPose(ag, dt, state, bounds, 'relaxed');

    ag.behaviorTimer -= dt;
    if (ag.behaviorTimer <= 0) {
      ag.pendingIdleGoal = null;
      ag.idleBehavior = 'STROLL';
    }
  }

  private pickScenicIdleGoal(
    state: TownState,
    bounds: MicroBounds,
    ag: LiveVillagerAgent,
    isNightOrDusk: boolean,
  ): { readonly destCoord: GridCoord; readonly goal: PendingIdleGoal } | null {
    let activeBrowsersCount = 0;
    let activeMeadowTendersCount = 0;
    this.scratchWatchedBldgs.clear();
    this.scratchSpottedFinds.clear();
    this.scratchOccupiedHearthCells.clear();
    this.scratchClaimedCartCells.clear();

    for (let i = 0; i < this.agents.length; i += 1) {
      const other = this.agents[i]!;
      if (other.id === ag.id || !this.isRoamEligible(other) || other.isSleepingSeated) continue;
      if (other.idleBehavior === 'BROWSE_CART' || other.pendingIdleGoal?.kind === 'BROWSE_CART') {
        activeBrowsersCount += 1;
        const tail = other.path.length > 0 ? other.path[other.path.length - 1]! : null;
        const r = tail ? tail.row : Math.floor(other.curZ / CELL_WORLD_SIZE);
        const c = tail ? tail.col : Math.floor(other.curX / CELL_WORLD_SIZE);
        this.scratchClaimedCartCells.add(`${r}_${c}`);
      }
      if (other.idleBehavior === 'WARM_HANDS' || other.pendingIdleGoal?.kind === 'HEARTH') {
        const tail = other.path.length > 0 ? other.path[other.path.length - 1]! : null;
        const r = tail ? tail.row : Math.floor(other.curZ / CELL_WORLD_SIZE);
        const c = tail ? tail.col : Math.floor(other.curX / CELL_WORLD_SIZE);
        this.scratchOccupiedHearthCells.add(`${r}_${c}`);
      }
      if (other.idleBehavior === 'TEND_MEADOW' || other.pendingIdleGoal?.kind === 'TEND_MEADOW') {
        activeMeadowTendersCount += 1;
      }
      if (
        (other.idleBehavior === 'WATCH_WORK' || other.pendingIdleGoal?.kind === 'WATCH_WORK') &&
        other.pendingIdleGoal?.watchBuildingId
      ) {
        this.scratchWatchedBldgs.add(other.pendingIdleGoal.watchBuildingId);
      }
      if (
        (other.idleBehavior === 'SPOT_NATURE_FIND' ||
          other.pendingIdleGoal?.kind === 'SPOT_NATURE_FIND') &&
        other.pendingIdleGoal?.natureFindId
      ) {
        this.scratchSpottedFinds.add(other.pendingIdleGoal.natureFindId);
      }
    }

    // Off-duty Haulers use a 10u soft tether around their Storage Depot so they never drift far before a pickup
    let tetherAnchor: { readonly x: number; readonly z: number; readonly softRadius: number } | undefined;
    if (ag.offDutyRoaming && ag.assignment.kind === 'HAULER_STORAGE' && ag.assignment.buildingId) {
      const storage = getBuildingById(state, ag.assignment.buildingId);
      if (storage) {
        tetherAnchor = {
          x: (storage.microCol + buildingFootprintWidth(storage) * 0.5) * CELL_WORLD_SIZE,
          z: (storage.microRow + buildingFootprintHeight(storage) * 0.5) * CELL_WORLD_SIZE,
          softRadius: 10.0,
        };
      }
    }

    const picked = pickUtilityIdleGoal({
      state,
      bounds,
      curX: ag.curX,
      curZ: ag.curZ,
      wanderSeed: ag.wanderSeed,
      decisionStep: ag.decisionStep,
      isNightOrDusk,
      temperament: ag.identity.temperament,
      secondaryTrait: ag.identity.secondaryTrait,
      chronotype: ag.identity.chronotype,
      homeBuildingId: ag.identity.homeBuildingId,
      isMayor: ag.isMayor,
      memory: ag.memory,
      occupiedBenchSlots: this.occupiedBenchSlotSet,
      occupiedHearthCells: this.scratchOccupiedHearthCells,
      claimedCartCells: this.scratchClaimedCartCells,
      tetherAnchor,
      lanternPoints: this.lanternPoints,
      merchantAnchor: this.getEffectiveMerchantAnchor(state, bounds),
      activeBrowsersCount,
      activeMeadowTendersCount,
      watchedBuildingIds: this.scratchWatchedBldgs,
      spottedFindIds: this.scratchSpottedFinds,
    });
    if (!picked) return null;

    if (picked.goal.poiMemoryKey) {
      recordVillagerMemory(ag.memory, picked.goal.poiMemoryKey, picked.intentLabel);
    } else {
      ag.memory.currentIntentLabel = picked.intentLabel;
    }
    if (picked.goal.kind === 'HOME_PORCH') {
      ag.memory.timeSinceHomeVisit = 0;
    }

    // Reserve shared bench seat immediately (`row_col#0` or `row_col#1`)
    if (picked.goal.kind === 'BENCH' && picked.goal.benchKey) {
      const slotKey =
        picked.goal.benchSlotKey ?? `${picked.goal.benchKey}#${picked.goal.benchSeatIndex ?? 0}`;
      this.reserveBenchSlot(ag, picked.goal.benchKey, slotKey);
    }

    return { destCoord: picked.destCoord, goal: picked.goal };
  }

  public clearAll(): void {
    for (const ag of this.agents) {
      this.group.remove(ag.rig.root);
      this.group.remove(ag.shadowDisc);
    }
    this.agents = [];
    this.occupiedBenches.clear();
    this.occupiedBenchSlotSet.clear();
    this.spatialGrid.reset();
    this.prevPantryRations = null;
    this.lastMerchantVisitDaySeen = null;
    this.lastMerchantDepartingDaySeen = null;
    this.lastObservedDayPhase = null;
    this.lastCarrierSlotByBuilding.clear();
    this.clearVisualPileHandoffState(true);
    this.hasSyncedOnce = false;
    this.hasUpdatedOnce = false;
    this.lastVillagerSyncSig = '';
    this.lastPathsRef = null;
    this.lastPathRotationsRef = null;
    this.hoveredVillagerId = null;
    this.exhaustedHoverVillagerId = null;
    this.hoverTimedOutRequireCursorMove = false;
    this.tapGreetVillagerId = null;
    this.tapGreetHoldSec = 0;
    this.pendingGreetAudioPos = null;
    this.lastUpdatedState = null;
    this.sharedUniforms.uChopImpact.value.set(-999, -999, 0);
  }

  public dispose(): void {
    this.clearAll();
    if (this.contactShadowGeo) {
      this.contactShadowGeo.dispose();
      this.contactShadowGeo = null;
    }
    if (this.contactShadowMat) {
      this.contactShadowMat.dispose();
      this.contactShadowMat = null;
    }
  }
}
