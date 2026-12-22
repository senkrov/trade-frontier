/**
 * Pure deterministic villager identity, personality, name-roster, and model-variant
 * synthesis for Trade Frontier.
 *
 * - Zero randomness (`Math.random()` never called)
 * - Zero DOM dependencies
 * - Zero Three.js imports
 * - Adding new cottages appends stably without disturbing earlier residents' identities
 */

import {
  calculateTotalResidents,
  residentCapacityForBuilding,
  type PlacedBuilding,
  type TownState,
  type VillagerRole,
} from '../core';
import type { AnyVillagerModelId, VillagerModelId } from '../render/assetRegistry';
import { deterministicUnit } from '../render/islandBuilder';

export type VillagerTemperament =
  | 'BRISK'
  | 'COZY'
  | 'CURIOUS'
  | 'NATURE_LOVER'
  | 'SOCIAL'
  | 'STEADFAST';

export type VillagerChronotype = 'EARLY_BIRD' | 'DAYLIGHT' | 'NIGHT_OWL';

export type VillagerPresentation = 'MASC' | 'FEM' | 'ELDER_MASC' | 'ELDER_FEM';

export type VillagerAssignmentKind =
  | 'IDLE_ROAM'
  | 'WORK_BUILDING'
  | 'HAULER_STORAGE'
  | 'BUILD_CONSTRUCTION'
  | 'CHOP_TREE'
  | 'CLEAR_OBSTACLE'
  | 'FILL_POND';

export const TEMPERAMENT_LABELS: Readonly<Record<VillagerTemperament, string>> = {
  BRISK: 'Brisk',
  COZY: 'Cozy',
  CURIOUS: 'Curious',
  NATURE_LOVER: 'Nature-Lover',
  SOCIAL: 'Social',
  STEADFAST: 'Steadfast',
};

export const EXTENDED_TOWNSFOLK_MODEL_VARIANTS = [
  'villager_idle',
  'villager_townsfolk_b',
  'villager_townsfolk_c',
  'villager_townsfolk_d',
  'villager_townsfolk_e',
  'villager_townsfolk_f',
  'villager_townsfolk_g',
  'villager_townsfolk_h',
] as const;

export type ExtendedTownsfolkModelId =
  (typeof EXTENDED_TOWNSFOLK_MODEL_VARIANTS)[number];

export interface VillagerIdentity {
  readonly slotKey: string;
  readonly isMayor: boolean;
  readonly isTourGuide: boolean;
  readonly givenName: string;
  readonly homeBuildingId: string | null;
  readonly homeSlotIndex: number;
  readonly presentation: VillagerPresentation;
  readonly temperament: VillagerTemperament;
  readonly secondaryTrait: VillagerTemperament;
  readonly traitDisplayLabel: string;
  readonly chronotype: VillagerChronotype;
  readonly townsfolkModelId: string;
  readonly baseTownsfolkModelId: string;
  readonly roleVariantSalt: number;
  readonly heightScale: number;
  readonly strideCadenceFactor: number;
  readonly postureLean: number;
  readonly armSwingScale: number;
  readonly bounceScale: number;
  readonly greetPitchSemitones: number;
  readonly seed: number;
}

export interface ResolveAgentModelParams {
  readonly role: VillagerRole;
  readonly kind: VillagerAssignmentKind;
  readonly identity: VillagerIdentity;
  readonly workerSlotIndex: number;
  readonly hasRealTemplate: (id: string) => boolean;
  readonly avoidModelId?: string | null;
}

export interface ResolvedAgentModelIds {
  readonly activeModelId: string;
  readonly preferredModelId: string;
}

const ALL_TEMPERAMENTS: readonly VillagerTemperament[] = [
  'BRISK',
  'COZY',
  'CURIOUS',
  'NATURE_LOVER',
  'SOCIAL',
  'STEADFAST',
];

const MASC_TOWNSFOLK_MODELS: readonly ExtendedTownsfolkModelId[] = [
  'villager_idle',
  'villager_townsfolk_d',
  'villager_townsfolk_f',
  'villager_townsfolk_h',
];

const FEM_TOWNSFOLK_MODELS: readonly ExtendedTownsfolkModelId[] = [
  'villager_townsfolk_b',
  'villager_townsfolk_e',
];

const BASE_TOWNSFOLK_FOR_EXTENDED: Readonly<
  Record<ExtendedTownsfolkModelId, VillagerModelId>
> = {
  villager_idle: 'villager_idle',
  villager_townsfolk_b: 'villager_townsfolk_b',
  villager_townsfolk_c: 'villager_townsfolk_c',
  villager_townsfolk_d: 'villager_townsfolk_d',
  villager_townsfolk_e: 'villager_townsfolk_b',
  villager_townsfolk_f: 'villager_idle',
  villager_townsfolk_g: 'villager_townsfolk_b',
  villager_townsfolk_h: 'villager_townsfolk_d',
};

// Curated warm storybook frontier name pools (40 MASC, 40 FEM, 16 ELDER_MASC, 16 ELDER_FEM = 112 unique names)
const NAME_POOL_MASC: readonly string[] = [
  'Rowan',
  'Bram',
  'Finn',
  'Gideon',
  'Callum',
  'Silas',
  'Alden',
  'Jasper',
  'Emmett',
  'Cedric',
  'Barnaby',
  'Milo',
  'Owen',
  'Theo',
  'Corin',
  'Arthur',
  'Leo',
  'Abel',
  'Tobias',
  'Hal',
  'Nolan',
  'Rory',
  'Felix',
  'Jude',
  'Amos',
  'Reuben',
  'Orson',
  'Wesley',
  'Hugh',
  'Declan',
  'Ellis',
  'Graham',
  'Percy',
  'Stellan',
  'Caleb',
  'Isaac',
  'Jonah',
  'Malcolm',
  'Robin',
  'Beckett',
];

const NAME_POOL_FEM: readonly string[] = [
  'Wren',
  'Maren',
  'Clara',
  'Tessa',
  'Hazel',
  'Nora',
  'Pippa',
  'Maeve',
  'Lottie',
  'Juniper',
  'Freya',
  'Ada',
  'Ivy',
  'Sylvie',
  'Eloise',
  'Briar',
  'Margot',
  'Olive',
  'Rosalie',
  'Nell',
  'Flora',
  'Iris',
  'Maple',
  'Linnea',
  'Willa',
  'Fiona',
  'Cora',
  'Fern',
  'Astrid',
  'Sadie',
  'Mabel',
  'Daisy',
  'Elsie',
  'Poppy',
  'Naomi',
  'Esme',
  'Alma',
  'Hannah',
  'Bonnie',
  'Clover',
];

const NAME_POOL_ELDER_MASC: readonly string[] = [
  'Walter',
  'Bertram',
  'Edgar',
  'Oswald',
  'Harold',
  'Ernest',
  'Wilfred',
  'Martin',
  'Alfred',
  'Conrad',
  'Edmund',
  'Bernard',
  'Anselm',
  'Horace',
  'Godfrey',
  'Roland',
];

const NAME_POOL_ELDER_FEM: readonly string[] = [
  'Agnes',
  'Edith',
  'Martha',
  'Beatrice',
  'Greta',
  'Esther',
  'Myrtle',
  'Enid',
  'Mildred',
  'Florence',
  'Harriet',
  'Ethel',
  'Winifred',
  'Ruth',
  'Maud',
  'Agatha',
];

const NAME_POOLS_BY_PRESENTATION: Readonly<
  Record<VillagerPresentation, readonly string[]>
> = {
  MASC: NAME_POOL_MASC,
  FEM: NAME_POOL_FEM,
  ELDER_MASC: NAME_POOL_ELDER_MASC,
  ELDER_FEM: NAME_POOL_ELDER_FEM,
};

const SECONDARY_NAME_POOLS_BY_PRESENTATION: Readonly<
  Record<VillagerPresentation, readonly (readonly string[])[]>
> = {
  MASC: [NAME_POOL_ELDER_MASC, NAME_POOL_FEM, NAME_POOL_ELDER_FEM],
  FEM: [NAME_POOL_ELDER_FEM, NAME_POOL_MASC, NAME_POOL_ELDER_MASC],
  ELDER_MASC: [NAME_POOL_MASC, NAME_POOL_ELDER_FEM, NAME_POOL_FEM],
  ELDER_FEM: [NAME_POOL_FEM, NAME_POOL_ELDER_MASC, NAME_POOL_MASC],
};

const BUILDER_VARIANT_POOL: readonly AnyVillagerModelId[] = [
  'villager_builder',
  'villager_builder_b',
];

const FARMER_VARIANT_POOL: readonly AnyVillagerModelId[] = [
  'villager_farmer',
  'villager_farmer_b',
  'villager_farmer_c',
];

const LUMBERJACK_VARIANT_POOL: readonly AnyVillagerModelId[] = [
  'villager_lumberjack',
  'villager_lumberjack_b',
  'villager_lumberjack_c',
];

const MINER_VARIANT_POOL: readonly AnyVillagerModelId[] = [
  'villager_miner',
  'villager_miner_b',
  'villager_miner_c',
];

const HAULER_VARIANT_POOL: readonly AnyVillagerModelId[] = [
  'villager_hauler',
  'villager_hauler_b',
  'villager_hauler_c',
];

const BAKER_VARIANT_POOL: readonly AnyVillagerModelId[] = [
  'villager_baker',
  'villager_baker_b',
];

const MILLER_VARIANT_POOL: readonly AnyVillagerModelId[] = [
  'villager_miller',
  'villager_miller_b',
];

const SAWYER_VARIANT_POOL: readonly AnyVillagerModelId[] = [
  'villager_sawyer',
  'villager_sawyer_b',
];

const STONEMASON_VARIANT_POOL: readonly AnyVillagerModelId[] = [
  'villager_stonemason',
  'villager_stonemason_b',
];

const SHEPHERD_VARIANT_POOL: readonly AnyVillagerModelId[] = [
  'villager_shepherd',
  'villager_shepherd_b',
];

const RANCHER_VARIANT_POOL: readonly AnyVillagerModelId[] = [
  'villager_rancher',
  'villager_rancher_b',
];

const COOK_VARIANT_POOL: readonly AnyVillagerModelId[] = [
  'villager_cook',
  'villager_cook_b',
];

const DAIRYMAN_VARIANT_POOL: readonly AnyVillagerModelId[] = [
  'villager_dairyman',
  'villager_dairyman_b',
];

const WEAVER_VARIANT_POOL: readonly AnyVillagerModelId[] = [
  'villager_weaver',
  'villager_weaver_b',
];

function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

/** Deterministic positive 31-bit integer seed derived from `(worldSeed, slotKey)`. */
function deriveStableSlotSeed(worldSeed: number, slotKey: string): number {
  const normalizedWorldSeed = Number.isFinite(worldSeed)
    ? Math.trunc(worldSeed)
    : 1337;
  let h = (2166136261 ^ (normalizedWorldSeed | 0)) >>> 0;
  for (let i = 0; i < slotKey.length; i += 1) {
    h ^= slotKey.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b) >>> 0;
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35) >>> 0;
  h ^= h >>> 16;
  const positive = (h >>> 0) & 0x7fffffff;
  return positive === 0 ? 1 : positive;
}

function pickPresentation(seed: number): VillagerPresentation {
  const u = deterministicUnit(13, 107, seed);
  if (u < 0.40) return 'MASC';
  if (u < 0.78) return 'FEM';
  if (u < 0.89) return 'ELDER_MASC';
  return 'ELDER_FEM';
}

function pickTownsfolkModels(
  presentation: VillagerPresentation,
  seed: number,
): {
  readonly townsfolkModelId: ExtendedTownsfolkModelId;
  readonly baseTownsfolkModelId: VillagerModelId;
} {
  let townsfolkModelId: ExtendedTownsfolkModelId;
  if (presentation === 'MASC') {
    const idx = Math.floor(
      deterministicUnit(19, 149, seed) * MASC_TOWNSFOLK_MODELS.length,
    );
    townsfolkModelId = MASC_TOWNSFOLK_MODELS[idx] ?? 'villager_idle';
  } else if (presentation === 'FEM') {
    const idx = Math.floor(
      deterministicUnit(19, 149, seed) * FEM_TOWNSFOLK_MODELS.length,
    );
    townsfolkModelId = FEM_TOWNSFOLK_MODELS[idx] ?? 'villager_townsfolk_b';
  } else if (presentation === 'ELDER_MASC') {
    townsfolkModelId = 'villager_townsfolk_c';
  } else {
    townsfolkModelId = 'villager_townsfolk_g';
  }
  return {
    townsfolkModelId,
    baseTownsfolkModelId: BASE_TOWNSFOLK_FOR_EXTENDED[townsfolkModelId],
  };
}

function pickUniqueNameFromPools(
  presentation: VillagerPresentation,
  seed: number,
  usedNamesLower: Set<string>,
): string {
  const primaryPool = NAME_POOLS_BY_PRESENTATION[presentation];
  const startIdx = Math.floor(
    deterministicUnit(17, 137, seed) * primaryPool.length,
  );
  for (let offset = 0; offset < primaryPool.length; offset += 1) {
    const candidate = primaryPool[(startIdx + offset) % primaryPool.length]!;
    const key = candidate.toLowerCase();
    if (!usedNamesLower.has(key)) {
      usedNamesLower.add(key);
      return candidate;
    }
  }

  // Fallback to unused names in sibling pools if the primary pool is exhausted
  const fallbackPools = SECONDARY_NAME_POOLS_BY_PRESENTATION[presentation];
  for (let p = 0; p < fallbackPools.length; p += 1) {
    const pool = fallbackPools[p]!;
    const fbStart = Math.floor(
      deterministicUnit(23 + p * 7, 173 + p * 11, seed) * pool.length,
    );
    for (let offset = 0; offset < pool.length; offset += 1) {
      const candidate = pool[(fbStart + offset) % pool.length]!;
      const key = candidate.toLowerCase();
      if (!usedNamesLower.has(key)) {
        usedNamesLower.add(key);
        return candidate;
      }
    }
  }

  return primaryPool[startIdx] ?? 'Rowan';
}

/** Deterministic Frontier Tour Guide name, avoiding collisions if the Mayor chose "Rowan". */
export function getTourGuideGivenName(mayorName?: string | null): string {
  return mayorName?.trim().toLowerCase() === 'rowan' ? 'Barnaby' : 'Rowan';
}

function synthesizeIdentity(params: {
  readonly worldSeed: number;
  readonly slotKey: string;
  readonly isMayor: boolean;
  readonly isTourGuide?: boolean;
  readonly homeBuildingId: string | null;
  readonly homeSlotIndex: number;
  readonly givenNameOverride?: string | null;
  readonly presentationOverride?: VillagerPresentation;
  readonly temperamentOverride?: VillagerTemperament;
  readonly secondaryTraitOverride?: VillagerTemperament;
  readonly townsfolkModelOverride?: ExtendedTownsfolkModelId;
  readonly usedNamesLower: Set<string>;
}): VillagerIdentity {
  const seed = deriveStableSlotSeed(params.worldSeed, params.slotKey);
  const presentation = params.presentationOverride ?? pickPresentation(seed);
  const pickedModels = pickTownsfolkModels(presentation, seed);
  const townsfolkModelId =
    params.townsfolkModelOverride ?? pickedModels.townsfolkModelId;
  const baseTownsfolkModelId =
    params.townsfolkModelOverride
      ? BASE_TOWNSFOLK_FOR_EXTENDED[params.townsfolkModelOverride]
      : pickedModels.baseTownsfolkModelId;

  const primaryIdx = Math.floor(
    deterministicUnit(29, 223, seed) * ALL_TEMPERAMENTS.length,
  );
  const secondaryOffset =
    1 +
    Math.floor(
      deterministicUnit(31, 229, seed) * (ALL_TEMPERAMENTS.length - 1),
    );
  const temperament =
    params.temperamentOverride ?? ALL_TEMPERAMENTS[primaryIdx] ?? 'STEADFAST';
  const secondaryTrait =
    params.secondaryTraitOverride ??
    ALL_TEMPERAMENTS[(primaryIdx + secondaryOffset) % ALL_TEMPERAMENTS.length] ??
    'COZY';
  const traitDisplayLabel = TEMPERAMENT_LABELS[temperament];

  const chronoRoll = deterministicUnit(37, 251, seed);
  const chronotype: VillagerChronotype =
    chronoRoll < 0.28
      ? 'EARLY_BIRD'
      : chronoRoll < 0.74
        ? 'DAYLIGHT'
        : 'NIGHT_OWL';

  // Divisible by 2 and 3 (600,000) to avoid modulo bias on 2- and 3-variant pools
  const roleVariantSalt = Math.floor(deterministicUnit(41, 269, seed) * 600_000);

  const isElder = presentation === 'ELDER_MASC' || presentation === 'ELDER_FEM';

  const heightBias =
    presentation === 'MASC'
      ? 0.06
      : presentation === 'FEM'
        ? -0.04
        : -0.10;
  const heightU = clamp(deterministicUnit(43, 281, seed) + heightBias, 0, 1);
  const heightScale = clamp(0.96 + heightU * 0.08, 0.96, 1.04);

  const strideU = deterministicUnit(47, 293, seed);
  let strideCadenceFactor: number;
  if (temperament === 'BRISK') {
    strideCadenceFactor = 1.01 + strideU * 0.05;
  } else if (temperament === 'COZY') {
    strideCadenceFactor = 0.94 + strideU * 0.05;
  } else if (temperament === 'STEADFAST') {
    strideCadenceFactor = 0.96 + strideU * 0.06;
  } else {
    strideCadenceFactor = 0.95 + strideU * 0.10;
  }
  if (secondaryTrait === 'BRISK') strideCadenceFactor += 0.012;
  else if (secondaryTrait === 'COZY') strideCadenceFactor -= 0.012;
  if (isElder) strideCadenceFactor -= 0.01;
  strideCadenceFactor = clamp(strideCadenceFactor, 0.94, 1.06);

  const leanU = deterministicUnit(53, 307, seed);
  let postureLean = -0.035 + leanU * 0.080;
  if (temperament === 'BRISK' || temperament === 'CURIOUS') postureLean += 0.010;
  else if (temperament === 'COZY') postureLean -= 0.008;
  if (isElder) postureLean += 0.008;
  postureLean = clamp(postureLean, -0.035, 0.045);

  const armU = deterministicUnit(59, 313, seed);
  let armSwingScale = 0.84 + armU * 0.38;
  if (temperament === 'BRISK' || temperament === 'SOCIAL') armSwingScale += 0.07;
  else if (temperament === 'COZY' || temperament === 'STEADFAST') {
    armSwingScale -= 0.05;
  }
  armSwingScale = clamp(armSwingScale, 0.84, 1.22);

  const bounceU = deterministicUnit(61, 331, seed);
  let bounceScale = 0.82 + bounceU * 0.44;
  if (
    temperament === 'BRISK' ||
    temperament === 'SOCIAL' ||
    temperament === 'CURIOUS'
  ) {
    bounceScale += 0.06;
  } else if (temperament === 'COZY' || temperament === 'STEADFAST') {
    bounceScale -= 0.05;
  }
  if (isElder) bounceScale -= 0.04;
  bounceScale = clamp(bounceScale, 0.82, 1.26);

  const pitchU = deterministicUnit(67, 349, seed);
  let greetPitchSemitones: number;
  if (presentation === 'MASC') {
    greetPitchSemitones = -2.1 + pitchU * 2.5;
  } else if (presentation === 'ELDER_MASC') {
    greetPitchSemitones = -2.4 + pitchU * 1.9;
  } else if (presentation === 'FEM') {
    greetPitchSemitones = 0.2 + pitchU * 2.6;
  } else {
    greetPitchSemitones = -0.6 + pitchU * 2.1;
  }
  greetPitchSemitones = clamp(greetPitchSemitones, -2.4, 2.8);

  let givenName: string;
  const trimmedOverride = params.givenNameOverride?.trim();
  if (trimmedOverride) {
    givenName = trimmedOverride;
    params.usedNamesLower.add(givenName.toLowerCase());
  } else if (params.isMayor) {
    givenName = 'Mayor';
    params.usedNamesLower.add('mayor');
  } else {
    givenName = pickUniqueNameFromPools(presentation, seed, params.usedNamesLower);
  }

  return {
    slotKey: params.slotKey,
    isMayor: params.isMayor,
    isTourGuide: Boolean(params.isTourGuide),
    givenName,
    homeBuildingId: params.homeBuildingId,
    homeSlotIndex: params.homeSlotIndex,
    presentation,
    temperament,
    secondaryTrait,
    traitDisplayLabel,
    chronotype,
    townsfolkModelId,
    baseTownsfolkModelId,
    roleVariantSalt,
    heightScale,
    strideCadenceFactor,
    postureLean,
    armSwingScale,
    bounceScale,
    greetPitchSemitones,
    seed,
  };
}

/**
 * Builds the complete deterministic resident roster for a town:
 * - Slot 0: Mayor (Town Hall resident)
 * - Cottage residents in stable numeric building-ID order, each with a distinct first name
 * - Guaranteed length `Math.max(1, calculateTotalResidents(state))`
 */
export function buildDeterministicResidentRoster(
  state: TownState,
  mayorNameOverride?: string,
): readonly VillagerIdentity[] {
  const targetCount = Math.max(1, calculateTotalResidents(state));
  const usedNamesLower = new Set<string>();
  const roster: VillagerIdentity[] = [];

  let townHall: PlacedBuilding | null = null;
  let operationalTownHall: PlacedBuilding | null = null;
  const cottages: PlacedBuilding[] = [];

  for (const tile of state.tiles) {
    const b = tile.building;
    if (!b) continue;
    if (b.type === 'TOWN_HALL') {
      if (!townHall) townHall = b;
      if (!(b.isUnderConstruction && !b.isUpgrading) && !operationalTownHall) {
        operationalTownHall = b;
      }
    } else if (
      b.type === 'COTTAGE' &&
      !(b.isUnderConstruction && !b.isUpgrading)
    ) {
      cottages.push(b);
    }
  }

  cottages.sort((a, b) => {
    const cmp = a.id.localeCompare(b.id, undefined, { numeric: true });
    if (cmp !== 0) return cmp;
    if (a.microRow !== b.microRow) return a.microRow - b.microRow;
    return a.microCol - b.microCol;
  });

  const primaryTownHall = operationalTownHall ?? townHall;
  const mayorName = mayorNameOverride?.trim() || 'Mayor';

  // Slot 0: Town Hall Mayor
  roster.push(
    synthesizeIdentity({
      worldSeed: state.worldSeed,
      slotKey: 'mayor',
      isMayor: true,
      homeBuildingId: primaryTownHall?.id ?? null,
      homeSlotIndex: 0,
      givenNameOverride: mayorName,
      usedNamesLower,
    }),
  );

  // Slot 1: Starter Frontier Tour Guide NPC (lives at Town Hall, fills the 5th worker slot at TH1)
  if (primaryTownHall) {
    const thCap = residentCapacityForBuilding(
      'TOWN_HALL',
      primaryTownHall.level,
    );
    for (let slot = 1; slot < thCap; slot += 1) {
      if (slot === 1) {
        roster.push(
          synthesizeIdentity({
            worldSeed: state.worldSeed,
            slotKey: 'tour_guide',
            isMayor: false,
            isTourGuide: true,
            homeBuildingId: primaryTownHall.id,
            homeSlotIndex: 1,
            givenNameOverride: getTourGuideGivenName(mayorName),
            presentationOverride: 'MASC',
            temperamentOverride: 'SOCIAL',
            secondaryTraitOverride: 'STEADFAST',
            townsfolkModelOverride: 'villager_townsfolk_d',
            usedNamesLower,
          }),
        );
      } else {
        roster.push(
          synthesizeIdentity({
            worldSeed: state.worldSeed,
            slotKey: `town_hall:${primaryTownHall.id}:${slot}`,
            isMayor: false,
            homeBuildingId: primaryTownHall.id,
            homeSlotIndex: slot,
            usedNamesLower,
          }),
        );
      }
    }
  }

  // Operational & upgrading Cottage residents in stable numeric building-ID order
  for (const cottage of cottages) {
    const cap = residentCapacityForBuilding('COTTAGE', cottage.level);
    for (let slot = 0; slot < cap; slot += 1) {
      roster.push(
        synthesizeIdentity({
          worldSeed: state.worldSeed,
          slotKey: `cottage:${cottage.id}:${slot}`,
          isMayor: false,
          homeBuildingId: cottage.id,
          homeSlotIndex: slot,
          usedNamesLower,
        }),
      );
    }
  }

  // Enforce exact invariant `roster.length === Math.max(1, calculateTotalResidents(state))`
  if (roster.length > targetCount) {
    roster.length = targetCount;
  } else {
    let extraIdx = 0;
    while (roster.length < targetCount) {
      roster.push(
        synthesizeIdentity({
          worldSeed: state.worldSeed,
          slotKey: `resident:extra:${extraIdx}`,
          isMayor: false,
          homeBuildingId: null,
          homeSlotIndex: extraIdx,
          usedNamesLower,
        }),
      );
      extraIdx += 1;
    }
  }

  return roster;
}

/**
 * Returns `[baseModelId, ...variantModelIds]` for a villager's active role / assignment kind.
 */
export function resolveRoleVariantPool(
  role: VillagerRole,
  kind: VillagerAssignmentKind,
): readonly string[] {
  if (kind === 'BUILD_CONSTRUCTION') {
    return BUILDER_VARIANT_POOL;
  }
  switch (role) {
    case 'FARMER':
      return FARMER_VARIANT_POOL;
    case 'LUMBERJACK':
      return LUMBERJACK_VARIANT_POOL;
    case 'MINER':
      return MINER_VARIANT_POOL;
    case 'WOOD_HAULER':
    case 'STONE_HAULER':
    case 'BARN_HAULER':
      return HAULER_VARIANT_POOL;
    case 'BAKER':
      return BAKER_VARIANT_POOL;
    case 'MILLER':
      return MILLER_VARIANT_POOL;
    case 'SAWYER':
      return SAWYER_VARIANT_POOL;
    case 'STONEMASON':
      return STONEMASON_VARIANT_POOL;
    case 'SHEPHERD':
      return SHEPHERD_VARIANT_POOL;
    case 'RANCHER':
      return RANCHER_VARIANT_POOL;
    case 'COOK':
      return COOK_VARIANT_POOL;
    case 'DAIRYMAN':
      return DAIRYMAN_VARIANT_POOL;
    case 'WEAVER':
      return WEAVER_VARIANT_POOL;
    case 'IDLE':
    default:
      return kind === 'HAULER_STORAGE'
        ? HAULER_VARIANT_POOL
        : EXTENDED_TOWNSFOLK_MODEL_VARIANTS;
  }
}

/**
 * Resolves an agent's preferred model variant and currently available active model ID,
 * cleanly falling back to preloaded base models while deferred variants stream in
 * and avoiding same-building variant collisions when `avoidModelId` is provided.
 */
export function resolveAgentModelIds(
  params: ResolveAgentModelParams,
): ResolvedAgentModelIds {
  const { role, kind, identity, workerSlotIndex, hasRealTemplate, avoidModelId } =
    params;

  if (kind === 'IDLE_ROAM' && identity.isMayor) {
    return {
      activeModelId: 'villager_mayor',
      preferredModelId: 'villager_mayor',
    };
  }

  if (
    kind === 'IDLE_ROAM' ||
    kind === 'CHOP_TREE' ||
    kind === 'CLEAR_OBSTACLE' ||
    kind === 'FILL_POND'
  ) {
    const preferredModelId = identity.townsfolkModelId;
    const activeModelId = hasRealTemplate(preferredModelId)
      ? preferredModelId
      : identity.baseTownsfolkModelId;
    return { activeModelId, preferredModelId };
  }

  const pool = resolveRoleVariantPool(role, kind);
  const safeSalt = Math.max(
    0,
    Math.floor(Number.isFinite(identity.roleVariantSalt) ? identity.roleVariantSalt : 0),
  );
  const safeSlot = Math.max(
    0,
    Math.floor(Number.isFinite(workerSlotIndex) ? workerSlotIndex : 0),
  );

  let preferredIdx = pool.length > 0 ? (safeSalt + safeSlot) % pool.length : 0;
  if (
    avoidModelId &&
    pool.length >= 2 &&
    pool[preferredIdx] === avoidModelId
  ) {
    preferredIdx = (preferredIdx + 1) % pool.length;
  }

  const baseModelId = pool[0] ?? 'villager_idle';
  const preferredModelId = pool[preferredIdx] ?? baseModelId;
  const activeModelId = hasRealTemplate(preferredModelId)
    ? preferredModelId
    : baseModelId;

  return { activeModelId, preferredModelId };
}

/**
 * Creates a deterministic fallback identity for defensive initialization before
 * a full town roster sync occurs.
 */
export function createFallbackIdentity(
  seed: number,
  isMayor = false,
): VillagerIdentity {
  const normalizedSeed = Number.isFinite(seed) ? Math.trunc(seed) : 1337;
  const slotKey = isMayor ? 'mayor' : `fallback:${normalizedSeed}`;
  return synthesizeIdentity({
    worldSeed: normalizedSeed,
    slotKey,
    isMayor,
    homeBuildingId: null,
    homeSlotIndex: 0,
    givenNameOverride: isMayor ? 'Mayor' : null,
    usedNamesLower: new Set<string>(),
  });
}
