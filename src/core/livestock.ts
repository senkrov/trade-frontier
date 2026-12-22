/**
 * Trade Frontier v1.1.2 — Breeding-Free, Zero-Trough 4-Species Livestock Ranching (Option A).
 *
 * Every operational staffed pen runs 1 deterministic batch cycle while its output crate is empty,
 * deposits a generous dual/primary batch yield, then pauses at `Ready to Collect` (`cycleSecondsElapsed = 0`)
 * until the player collects (haulers never auto-drain livestock pens):
 * - CHICKEN (`CHICKEN_COOP`, TH3, 15m): 4×herd Eggs + 1×herd Chicken Meat every batch
 * - SHEEP   (`SHEEP_PASTURE`, TH3, 20m): 3×herd Wool (Lv.1–4) / 5×herd Wool (Lv.5–10)
 * - COW     (`COW_PASTURE`, TH5, 30m): 4×herd Milk + 1×herd Beef every batch
 * - PIG     (`PIG_PEN`, TH7, 30m): 5×herd Pork per batch
 */

import type { StorableItemId } from './items';

export type LivestockSpecies = 'CHICKEN' | 'SHEEP' | 'COW' | 'PIG';

export interface LivestockSpeciesSpec {
  readonly species: LivestockSpecies;
  readonly displayName: string;
  readonly pluralName: string;
  readonly unlockTownHallLevel: number;
  readonly cycleSeconds: number;
  readonly primaryYieldItem: StorableItemId;
  readonly primaryYieldPerMemberBase: number;
  /** Optional upgraded per-member primary yield at `primaryBoostLevel` (e.g. Sheep +1 Wool at Lv.5). */
  readonly primaryBoostLevel?: number;
  readonly primaryYieldPerMemberBoosted?: number;
  /** Optional periodic secondary meat yield deposited into the pen output crate. */
  readonly secondaryYieldItem: StorableItemId | null;
  readonly secondaryYieldPerMember: number;
  /** Fires every Nth completed cycle (`1`-based modulo). `0` means no secondary output. */
  readonly secondaryEveryCycles: number;
  readonly adultModelId: string;
}

export interface LivestockPenState {
  readonly species: LivestockSpecies;
  readonly cycleSecondsElapsed: number;
  /** Cumulative completed yield cycles (drives periodic secondary meat drops deterministically). */
  readonly yieldCycleCounter: number;
}

export const HERD_COUNT_BY_LEVEL: readonly number[] = [
  0, 2, 3, 4, 4, 5, 5, 6, 6, 7, 8,
];

export const LIVESTOCK_SPECS: Readonly<
  Record<LivestockSpecies, LivestockSpeciesSpec>
> = {
  CHICKEN: {
    species: 'CHICKEN',
    displayName: 'Chicken',
    pluralName: 'Chickens',
    unlockTownHallLevel: 3,
    cycleSeconds: 900, // 15m single batch -> Lv.5: 20 Egg + 5 Chicken Meat, Lv.10: 32 Egg + 8 Meat
    primaryYieldItem: 'EGG',
    primaryYieldPerMemberBase: 4,
    secondaryYieldItem: 'CHICKEN_MEAT',
    secondaryYieldPerMember: 1,
    secondaryEveryCycles: 1,
    adultModelId: 'livestock_chicken',
  },
  SHEEP: {
    species: 'SHEEP',
    displayName: 'Sheep',
    pluralName: 'Sheep',
    unlockTownHallLevel: 3,
    cycleSeconds: 1_200, // 20m single batch -> Lv.1: 6 Wool, Lv.5: 25 Wool, Lv.10: 40 Wool
    primaryYieldItem: 'WOOL',
    primaryYieldPerMemberBase: 3,
    primaryBoostLevel: 5,
    primaryYieldPerMemberBoosted: 5,
    secondaryYieldItem: null,
    secondaryYieldPerMember: 0,
    secondaryEveryCycles: 0,
    adultModelId: 'wildlife_sheep',
  },
  COW: {
    species: 'COW',
    displayName: 'Dairy Cow',
    pluralName: 'Cows',
    unlockTownHallLevel: 5,
    cycleSeconds: 1_800, // 30m single batch -> Lv.5: 20 Milk + 5 Beef, Lv.10: 32 Milk + 8 Beef
    primaryYieldItem: 'MILK',
    primaryYieldPerMemberBase: 4,
    secondaryYieldItem: 'BEEF',
    secondaryYieldPerMember: 1,
    secondaryEveryCycles: 1,
    adultModelId: 'livestock_cow',
  },
  PIG: {
    species: 'PIG',
    displayName: 'Pig',
    pluralName: 'Pigs',
    unlockTownHallLevel: 7,
    cycleSeconds: 1_800, // 30m single batch -> Lv.7: 30 Pork, Lv.10: 40 Pork
    primaryYieldItem: 'PORK',
    primaryYieldPerMemberBase: 5,
    secondaryYieldItem: null,
    secondaryYieldPerMember: 0,
    secondaryEveryCycles: 0,
    adultModelId: 'livestock_pig',
  },
};

export const ALL_LIVESTOCK_SPECIES: readonly LivestockSpecies[] = [
  'CHICKEN',
  'SHEEP',
  'COW',
  'PIG',
];

function clampLv(level: number): number {
  return Math.max(1, Math.min(10, Math.floor(level)));
}

/** Fixed visual & production herd size scaling directly by pen level (`Lv.1..10`). */
export function herdCountForPenLevel(level: number): number {
  return HERD_COUNT_BY_LEVEL[clampLv(level)] ?? 8;
}

/** Backward-compatible alias for `herdCountForPenLevel`. */
export const penMaxAnimalsForLevel = herdCountForPenLevel;

/**
 * Compact livestock pen logical footprint (`0.5u` subunits):
 * - `Lv.1–4`: `8×8` (`4.0u × 4.0u`)
 * - `Lv.5–10`: `10×10` (`5.0u × 5.0u`) — eliminates `12×12` footprint bloat!
 */
export function livestockPenFootprintSizeForLevel(level: number): number {
  return clampLv(level) <= 4 ? 8 : 10;
}

/**
 * Uniform visual scale matching handcrafted GLB tier bases (`8×8` t1–t2, `10×10` t3, `12×12` t4–t5)
 * cleanly inside the compact `8×8` / `10×10` logical footprint with zero clipping.
 */
export function livestockPenVisualScaleForLevel(level: number): number {
  const lv = clampLv(level);
  const logical = livestockPenFootprintSizeForLevel(lv);
  const meshBase = lv <= 3 ? 8 : lv <= 5 ? 10 : 12;
  return logical / meshBase;
}

export function primaryYieldPerCycleForLevel(
  species: LivestockSpecies,
  level: number,
): number {
  const spec = LIVESTOCK_SPECS[species];
  const lv = clampLv(level);
  const herd = herdCountForPenLevel(lv);
  const perMember =
    spec.primaryBoostLevel !== undefined &&
    spec.primaryYieldPerMemberBoosted !== undefined &&
    lv >= spec.primaryBoostLevel
      ? spec.primaryYieldPerMemberBoosted
      : spec.primaryYieldPerMemberBase;
  return herd * perMember;
}

export function secondaryYieldPerTriggerForLevel(
  species: LivestockSpecies,
  level: number,
): number {
  const spec = LIVESTOCK_SPECS[species];
  if (!spec.secondaryYieldItem || spec.secondaryEveryCycles <= 0) return 0;
  return herdCountForPenLevel(level) * spec.secondaryYieldPerMember;
}

export function computePenHourlyYields(
  species: LivestockSpecies,
  level: number,
): {
  readonly primaryItem: StorableItemId;
  readonly primaryPerHour: number;
  readonly secondaryItem: StorableItemId | null;
  readonly secondaryPerHour: number;
} {
  const spec = LIVESTOCK_SPECS[species];
  const cyclesPerHour = 3600 / spec.cycleSeconds;
  const primaryPerHour = primaryYieldPerCycleForLevel(species, level) * cyclesPerHour;
  const secondaryPerHour =
    spec.secondaryYieldItem && spec.secondaryEveryCycles > 0
      ? (secondaryYieldPerTriggerForLevel(species, level) * cyclesPerHour) /
        spec.secondaryEveryCycles
      : 0;
  return {
    primaryItem: spec.primaryYieldItem,
    primaryPerHour,
    secondaryItem: spec.secondaryYieldItem,
    secondaryPerHour,
  };
}

export function createInitialLivestockPen(species: LivestockSpecies): LivestockPenState {
  return {
    species,
    cycleSecondsElapsed: 0,
    yieldCycleCounter: 0,
  };
}

export const createStarterLivestockPen = createInitialLivestockPen;

export function isValidLivestockSpecies(value: unknown): value is LivestockSpecies {
  return typeof value === 'string' && Object.hasOwn(LIVESTOCK_SPECS, value);
}
