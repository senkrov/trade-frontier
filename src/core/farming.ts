/**
 * Trade Frontier v1.0 — Open-Air Expanding Multi-Bed Farm Plot Helpers.
 *
 * Footprint & Bed Evolution (no house structure on any tier; +1 new plot every level!):
 * - Lv.1:     8×8 subunits (4.0u), 2 plantable beds
 * - Lv.2:     8×8 subunits (4.0u), 3 plantable beds
 * - Lv.3:    10×10 subunits (5.0u), 4 plantable beds
 * - Lv.4:    10×10 subunits (5.0u), 5 plantable beds
 * - Lv.5:    10×10 subunits (5.0u), 6 plantable beds
 * - Lv.6:    12×12 subunits (6.0u), 7 plantable beds
 * - Lv.7:    12×12 subunits (6.0u), 8 plantable beds
 * - Lv.8:    12×12 subunits (6.0u), 9 plantable beds
 * - Lv.9:    12×12 subunits (6.0u), 10 plantable beds
 * - Lv.10:   12×12 subunits (6.0u), 11 plantable beds
 */

import {
  ALL_SEED_IDS,
  SEED_DEFINITIONS,
  getSeedCount,
  isSeedUnlockedForTownHall,
  type SeedItemId,
  type SeedPouch,
} from './items';

export interface FarmBedState {
  readonly bedIndex: number;
  readonly seedId: SeedItemId | null;
  readonly elapsedSeconds: number;
  readonly totalSeconds: number;
  /** Most recently planted crop seed in this bed (used by Farm Plot Auto-Replant). */
  readonly lastSeedId?: SeedItemId | null;
}

export const MAX_FARM_PLOT_BEDS = 11;

const FARM_BED_COUNT_TABLE: readonly number[] = [
  0, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11,
];

const FARM_FOOTPRINT_SUBUNITS_TABLE: readonly number[] = [
  0, 8, 8, 10, 10, 10, 12, 12, 12, 12, 12,
];

/**
 * Harvest crop yield per completed bed (`Lv.1..10`).
 * Staple Wheat yields `5` at Lv.1–2 scaling up to `14` at Lv.10; specialty crops yield `3` at Lv.1–2 scaling up to `11` at Lv.10.
 */
const FARM_WHEAT_YIELD_PER_BED_TABLE: readonly number[] = [
  0, 5, 5, 6, 7, 8, 9, 10, 11, 12, 14,
];

const FARM_YIELD_PER_BED_TABLE: readonly number[] = [
  0, 3, 3, 4, 5, 6, 7, 8, 9, 10, 11,
];

/** Water units delivered per Town Well bucket trip. */
export const FARM_WATER_BUCKET_AMOUNT = 20;

const FARM_MAX_WATER_TABLE: readonly number[] = [
  0, 40, 50, 65, 80, 95, 110, 125, 140, 155, 170,
];

const SEED_WATER_COST_TABLE: Readonly<Record<SeedItemId, number>> = {
  SEED_WHEAT: 10,
  SEED_CARROT: 10,
  SEED_CORN: 12,
  SEED_POTATO: 12,
  SEED_CABBAGE: 15,
  SEED_PUMPKIN: 15,
};

function clampLv(level: number): number {
  return Math.max(1, Math.min(10, Math.floor(level)));
}

export function farmMaxWaterForLevel(level: number): number {
  return FARM_MAX_WATER_TABLE[clampLv(level)] ?? 120;
}

export function farmWaterRefillThreshold(level: number): number {
  return Math.max(15, farmMaxWaterForLevel(level) - FARM_WATER_BUCKET_AMOUNT);
}

export function seedWaterCost(seedId: SeedItemId): number {
  return SEED_WATER_COST_TABLE[seedId] ?? 10;
}

export function farmPlotBedCountForLevel(level: number): number {
  return FARM_BED_COUNT_TABLE[clampLv(level)] ?? 6;
}

export function farmPlotFootprintSizeForLevel(level: number): number {
  return FARM_FOOTPRINT_SUBUNITS_TABLE[clampLv(level)] ?? 12;
}

export function farmPlotYieldPerBedForLevel(
  level: number,
  seedId: SeedItemId,
): number {
  const lv = clampLv(level);
  const base = SEED_DEFINITIONS[seedId].baseYieldPerBed;
  const tableYield =
    seedId === 'SEED_WHEAT'
      ? (FARM_WHEAT_YIELD_PER_BED_TABLE[lv] ?? 14)
      : (FARM_YIELD_PER_BED_TABLE[lv] ?? 11);
  return Math.max(base, tableYield);
}

export function createEmptyFarmBeds(level: number): readonly FarmBedState[] {
  const count = farmPlotBedCountForLevel(level);
  const beds: FarmBedState[] = [];
  for (let i = 0; i < count; i += 1) {
    beds.push({
      bedIndex: i,
      seedId: null,
      elapsedSeconds: 0,
      totalSeconds: 0,
    });
  }
  return beds;
}

/**
 * Preserves all currently planted beds cleanly when a Farm Plot upgrades from `1 -> 2 -> 4 -> 6` beds.
 */
export function expandFarmBedsForLevel(
  existingBeds: readonly FarmBedState[] | undefined,
  newLevel: number,
): readonly FarmBedState[] {
  const targetCount = farmPlotBedCountForLevel(newLevel);
  const result: FarmBedState[] = [];
  for (let i = 0; i < targetCount; i += 1) {
    const prev = existingBeds?.find((b) => b.bedIndex === i);
    if (prev) {
      result.push(prev);
    } else {
      result.push({
        bedIndex: i,
        seedId: null,
        elapsedSeconds: 0,
        totalSeconds: 0,
      });
    }
  }
  return result;
}

/**
 * Deterministic `[0, 1)` PRNG roll for Hybrid Seed recovery on crop harvest.
 */
export function rollHybridSeedReturn(
  worldSeed: number,
  harvestSerial: number,
  seedId: SeedItemId,
): boolean {
  const chance = SEED_DEFINITIONS[seedId].seedReturnChance;
  if (chance <= 0) return false;
  let h = (worldSeed >>> 0) ^ Math.imul(harvestSerial + 1, 0x9e3779b1);
  for (let i = 0; i < seedId.length; i += 1) {
    h = Math.imul(h ^ seedId.charCodeAt(i), 0x85ebca6b) >>> 0;
  }
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35) >>> 0;
  h ^= h >>> 16;
  const unit = (h >>> 0) / 4_294_967_296;
  return unit < chance;
}

export function farmBedGrowthStage(bed: FarmBedState): 0 | 1 | 2 | 3 {
  if (!bed.seedId || bed.totalSeconds <= 0) return 0;
  const pct = Math.max(0, Math.min(1, bed.elapsedSeconds / bed.totalSeconds));
  if (pct < 0.34) return 1;
  if (pct < 0.78) return 2;
  return 3;
}

/**
 * Returns every seed variety unlocked at `thLevel` with quantity `> 0` in the decoupled `seedPouch`.
 */
export function getUnlockedOwnedSeeds(
  seedPouch: SeedPouch | undefined,
  thLevel: number,
): readonly SeedItemId[] {
  const out: SeedItemId[] = [];
  for (const sid of ALL_SEED_IDS) {
    if (isSeedUnlockedForTownHall(sid, thLevel) && getSeedCount(seedPouch, sid) > 0) {
      out.push(sid);
    }
  }
  return out;
}

/**
 * Resolves the active seed for Farm Plot planting (`Plant All`, mobile 1-tap pop-up,
 * and inline inspector selection) strictly from the decoupled `seedPouch`:
 * 1. Explicit user-selected chip if unlocked and `count > 0`.
 * 2. Most recent bed `lastSeedId` (or active `seedId`) if unlocked and `count > 0`.
 * 3. Most-stocked unlocked seed with `count > 0` (stable `ALL_SEED_IDS` tie-break).
 */
export function resolveActiveSeedForFarmPlot(
  seedPouch: SeedPouch | undefined,
  thLevel: number,
  cropBeds: readonly FarmBedState[] | undefined,
  explicitSelectedSeed?: SeedItemId | null,
): SeedItemId | null {
  if (
    explicitSelectedSeed &&
    isSeedUnlockedForTownHall(explicitSelectedSeed, thLevel) &&
    getSeedCount(seedPouch, explicitSelectedSeed) > 0
  ) {
    return explicitSelectedSeed;
  }
  if (cropBeds) {
    for (const bed of cropBeds) {
      const candidate = bed.lastSeedId ?? bed.seedId ?? null;
      if (
        candidate &&
        isSeedUnlockedForTownHall(candidate, thLevel) &&
        getSeedCount(seedPouch, candidate) > 0
      ) {
        return candidate;
      }
    }
  }
  const owned = getUnlockedOwnedSeeds(seedPouch, thLevel);
  if (owned.length === 0) return null;
  let best: SeedItemId = owned[0]!;
  let bestQty = getSeedCount(seedPouch, best);
  for (let i = 1; i < owned.length; i += 1) {
    const sid = owned[i]!;
    const qty = getSeedCount(seedPouch, sid);
    if (qty > bestQty) {
      best = sid;
      bestQty = qty;
    }
  }
  return best;
}
