/**
 * Trade Frontier v1.0 — 4-Species Livestock Husbandry, Breeding & Guarded Meat Lifecycle.
 *
 * Species:
 * - CHICKEN (`CHICKEN_COOP`, TH3): Frequent Eggs -> Chicken Meat at end of lifespan (guarded >= 2 adults)
 * - SHEEP   (`SHEEP_PASTURE`, TH3): Wool indefinitely (no meat harvest; spare adults can be rehomed for modest supplies)
 * - COW     (`COW_PASTURE`, TH5): Milk -> Beef at end of lifespan (guarded >= 2 adults)
 * - PIG     (`PIG_PEN`, TH7): Raised strictly for Pork at maturity (guarded >= 2 adults)
 */

import type { ItemBag, StorableItemId } from './items';

export type LivestockSpecies = 'CHICKEN' | 'SHEEP' | 'COW' | 'PIG';

export type LivestockStage = 'BABY' | 'ADULT' | 'READY_FOR_HARVEST';

export interface LivestockSpeciesSpec {
  readonly species: LivestockSpecies;
  readonly displayName: string;
  readonly babyName: string;
  readonly unlockTownHallLevel: number;
  /** Materials & Animal Feed required to acquire an extra adult inside the pen. */
  readonly acquireCost: ItemBag;
  /** Modest supplies returned when rehoming a spare adult to free a pen slot (strictly < acquireCost). */
  readonly rehomeReturn: ItemBag;
  readonly breedFeedCost: number;
  readonly breedCooldownSeconds: number;
  readonly babyGrowSeconds: number;
  readonly cycleSeconds: number;
  readonly feedPerCycle: number;
  readonly ongoingYieldItem: StorableItemId | null;
  readonly ongoingYieldQty: number;
  /** `null` for indefinite Wool-producing Sheep; positive integer cycles before meat maturity for Chicken/Cow/Pig. */
  readonly lifespanCycles: number | null;
  readonly meatYieldItem: StorableItemId | null;
  readonly meatYieldQty: number;
  readonly adultModelId: string;
  readonly babyModelId: string;
}

export interface LivestockAnimal {
  readonly id: string;
  readonly species: LivestockSpecies;
  readonly stage: LivestockStage;
  /** Progress toward adulthood (when `BABY`) or next production/growth cycle (when `ADULT`). */
  readonly cycleElapsedSeconds: number;
  /** Remaining productive/growth cycles before reaching meat maturity (`null` for Sheep). */
  readonly lifespanCyclesRemaining: number | null;
}

export interface LivestockPenState {
  readonly species: LivestockSpecies;
  readonly troughFeed: number;
  readonly animals: readonly LivestockAnimal[];
  readonly breedCooldownRemainingSeconds: number;
  readonly nextAnimalSerial: number;
}

/** Minimum mature adult animals protected by the Rancher auto-harvest breeding guard. */
export const LIVESTOCK_BREEDING_GUARD_MIN_ADULTS = 2;

export const LIVESTOCK_SPECS: Readonly<
  Record<LivestockSpecies, LivestockSpeciesSpec>
> = {
  CHICKEN: {
    species: 'CHICKEN',
    displayName: 'Chicken',
    babyName: 'Chick',
    unlockTownHallLevel: 3,
    acquireCost: { ANIMAL_FEED: 3, WHEAT: 6, WOOD: 8 },
    rehomeReturn: { ANIMAL_FEED: 1, WHEAT: 2 },
    breedFeedCost: 2,
    breedCooldownSeconds: 900, // 15m
    babyGrowSeconds: 1_200, // 20m
    cycleSeconds: 900, // 15m
    feedPerCycle: 1,
    ongoingYieldItem: 'EGG',
    ongoingYieldQty: 2,
    lifespanCycles: 12,
    meatYieldItem: 'CHICKEN_MEAT',
    meatYieldQty: 1,
    adultModelId: 'livestock_chicken',
    babyModelId: 'livestock_chick',
  },
  SHEEP: {
    species: 'SHEEP',
    displayName: 'Sheep',
    babyName: 'Lamb',
    unlockTownHallLevel: 3,
    acquireCost: { ANIMAL_FEED: 6, WOOD: 14, WHEAT: 8 },
    rehomeReturn: { ANIMAL_FEED: 2, WOOL: 1 },
    breedFeedCost: 4,
    breedCooldownSeconds: 1_800, // 30m
    babyGrowSeconds: 2_700, // 45m
    cycleSeconds: 1_800, // 30m
    feedPerCycle: 1,
    ongoingYieldItem: 'WOOL',
    ongoingYieldQty: 2,
    lifespanCycles: null, // Lives indefinitely!
    meatYieldItem: null,
    meatYieldQty: 0,
    adultModelId: 'wildlife_sheep',
    babyModelId: 'livestock_lamb',
  },
  COW: {
    species: 'COW',
    displayName: 'Dairy Cow',
    babyName: 'Calf',
    unlockTownHallLevel: 5,
    acquireCost: { ANIMAL_FEED: 10, CORN: 8, WOOD: 18 },
    rehomeReturn: { ANIMAL_FEED: 2, MILK: 1 },
    breedFeedCost: 6,
    breedCooldownSeconds: 2_700, // 45m
    babyGrowSeconds: 5_400, // 90m
    cycleSeconds: 2_700, // 45m
    feedPerCycle: 1,
    ongoingYieldItem: 'MILK',
    ongoingYieldQty: 2,
    lifespanCycles: 16,
    meatYieldItem: 'BEEF',
    meatYieldQty: 2,
    adultModelId: 'livestock_cow',
    babyModelId: 'livestock_calf',
  },
  PIG: {
    species: 'PIG',
    displayName: 'Pig',
    babyName: 'Piglet',
    unlockTownHallLevel: 7,
    acquireCost: { ANIMAL_FEED: 5, POTATO: 4, WOOD: 12 },
    rehomeReturn: { ANIMAL_FEED: 2, WOOD: 6 },
    breedFeedCost: 4,
    breedCooldownSeconds: 2_400, // 40m
    babyGrowSeconds: 4_500, // 75m
    cycleSeconds: 3_600, // 60m growth feeding cycle
    feedPerCycle: 1,
    ongoingYieldItem: null,
    ongoingYieldQty: 0,
    lifespanCycles: 4,
    meatYieldItem: 'PORK',
    meatYieldQty: 6,
    adultModelId: 'livestock_pig',
    babyModelId: 'livestock_piglet',
  },
};

export const ALL_LIVESTOCK_SPECIES: readonly LivestockSpecies[] = [
  'CHICKEN',
  'SHEEP',
  'COW',
  'PIG',
];

const PEN_ANIMAL_CAPACITY_TABLE: readonly number[] = [
  0, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8,
];

const PEN_TROUGH_FEED_CAP_TABLE: readonly number[] = [
  0, 12, 16, 22, 30, 40, 56, 80, 104, 130, 160,
];

function clampLv(level: number): number {
  return Math.max(1, Math.min(10, Math.floor(level)));
}

export function penMaxAnimalsForLevel(level: number): number {
  return PEN_ANIMAL_CAPACITY_TABLE[clampLv(level)] ?? 8;
}

export function penMaxTroughFeedForLevel(level: number): number {
  return PEN_TROUGH_FEED_CAP_TABLE[clampLv(level)] ?? 160;
}

/**
 * Livestock pen physical footprint (`0.5u` subunits) matching the 5 handcrafted GLB tiers:
 * - `Lv.1–3` (`t1–t2`): `8×8` (`4.0u × 4.0u`)
 * - `Lv.4–5` (`t3`):    `10×10` (`5.0u × 5.0u`)
 * - `Lv.6–10` (`t4–t5`): `12×12` (`6.0u × 6.0u`)
 */
export function livestockPenFootprintSizeForLevel(level: number): number {
  const lv = Math.max(1, Math.floor(level));
  if (lv <= 3) return 8;
  if (lv <= 5) return 10;
  return 12;
}

export function createInitialLivestockPen(species: LivestockSpecies): LivestockPenState {
  return {
    species,
    troughFeed: 0,
    animals: [],
    breedCooldownRemainingSeconds: 0,
    nextAnimalSerial: 1,
  };
}

/**
 * Starter pen state granted automatically when a newly built Livestock Pen completes
 * initial construction: 2 mature adults ready to breed once fed!
 */
export function createStarterLivestockPen(species: LivestockSpecies): LivestockPenState {
  return {
    species,
    troughFeed: 0,
    animals: [
      createLivestockAnimal(species, 1, 'ADULT'),
      createLivestockAnimal(species, 2, 'ADULT'),
    ],
    breedCooldownRemainingSeconds: 0,
    nextAnimalSerial: 3,
  };
}

export function createLivestockAnimal(
  species: LivestockSpecies,
  serial: number,
  stage: 'BABY' | 'ADULT',
): LivestockAnimal {
  const spec = LIVESTOCK_SPECS[species];
  return {
    id: `${species.toLowerCase()}_${serial}`,
    species,
    stage,
    cycleElapsedSeconds: 0,
    lifespanCyclesRemaining: spec.lifespanCycles,
  };
}

export function countBreedingAdults(pen: LivestockPenState): number {
  let count = 0;
  for (const a of pen.animals) {
    if (a.stage === 'ADULT' || a.stage === 'READY_FOR_HARVEST') {
      count += 1;
    }
  }
  return count;
}

export function isValidLivestockSpecies(value: unknown): value is LivestockSpecies {
  return typeof value === 'string' && Object.hasOwn(LIVESTOCK_SPECS, value);
}
