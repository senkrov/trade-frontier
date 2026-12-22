import {
  BUILDING_DEFINITIONS,
  CELL_WORLD_SIZE,
  buildingFootprintHeight,
  buildingFootprintWidth,
  evaluateWorldClock,
  findAdjacentWalkableCellForPond,
  findBuildingPickupCoord,
  getBuildingById,
  getResolvedPathAt,
  isBuildingOperational,
  isBuildingStorageFull,
  isLivestockBuildingType,
  isRawProducerType,
  isWalkableForVillager,
  isWorkshopBuildingType,
  pathFootprintHeight,
  pathFootprintWidth,
  type DayPhase,
  type GridCoord,
  type MicroBounds,
  type PlacedBuilding,
  type TownState,
} from '../core';
import { getBuildingSpectatorSpot } from './buildingStations';

// ============================================================================
// PUBLIC TYPES — UTILITY AI + 4-SLOT RING-BUFFER MEMORY
// ============================================================================

export type VillagerTemperament =
  | 'BRISK'
  | 'COZY'
  | 'CURIOUS'
  | 'NATURE_LOVER'
  | 'SOCIAL'
  | 'STEADFAST';

export type VillagerChronotype = 'EARLY_BIRD' | 'DAYLIGHT' | 'NIGHT_OWL';

export type IdleGoalKind =
  | 'BENCH'
  | 'POND'
  | 'HEARTH'
  | 'BROWSE_CART'
  | 'WATCH_WORK'
  | 'SCENIC'
  | 'HOME_PORCH'
  | 'SPOT_NATURE_FIND'
  | 'TEND_MEADOW'
  | 'STARGAZE';

export interface PendingIdleGoal {
  readonly kind: IdleGoalKind;
  readonly benchKey?: string;
  readonly benchSlotKey?: string;
  readonly benchSeatIndex?: 0 | 1;
  readonly seatX?: number;
  readonly seatZ?: number;
  readonly seatFacingY?: number;
  readonly approachCoord?: GridCoord;
  readonly lookAtX?: number;
  readonly lookAtZ?: number;
  readonly watchBuildingId?: string;
  readonly natureFindId?: string;
  readonly homeBuildingId?: string;
  readonly poiMemoryKey?: string;
}

export interface VillagerMemory {
  readonly recentKeys: string[];
  cursor: number;
  currentIntentLabel: string;
  timeSinceHomeVisit: number;
}

export interface SharedBenchSeatGeometry {
  readonly seatIndex: 0 | 1;
  readonly seatX: number;
  readonly seatZ: number;
  readonly seatFacingY: number;
  readonly approachCoord: GridCoord | null;
}

export interface UtilityGoalPickParams {
  readonly state: TownState;
  readonly bounds: MicroBounds;
  readonly curX: number;
  readonly curZ: number;
  readonly wanderSeed: number;
  readonly decisionStep: number;
  readonly isNightOrDusk: boolean;
  readonly temperament: string;
  readonly secondaryTrait: string;
  readonly chronotype: string;
  readonly homeBuildingId: string | null;
  readonly isMayor: boolean;
  readonly memory: VillagerMemory;
  readonly occupiedBenchSlots: ReadonlySet<string>;
  readonly lanternPoints: readonly { readonly x: number; readonly z: number }[];
  readonly merchantAnchor: {
    readonly x: number;
    readonly y: number;
    readonly z: number;
  } | null;
  readonly activeBrowsersCount: number;
  readonly activeMeadowTendersCount: number;
  readonly watchedBuildingIds: ReadonlySet<string>;
  readonly spottedFindIds: ReadonlySet<string>;
  readonly occupiedHearthCells?: ReadonlySet<string>;
  readonly claimedCartCells?: ReadonlySet<string>;
  readonly tetherAnchor?: {
    readonly x: number;
    readonly z: number;
    readonly softRadius: number;
  } | null;
}

export interface UtilityGoalPickResult {
  readonly destCoord: GridCoord;
  readonly goal: PendingIdleGoal;
  readonly intentLabel: string;
}

// ============================================================================
// CONSTANTS & ZERO-GC POOLED SCRATCH BUFFERS
// ============================================================================

const MEMORY_CAPACITY = 4;
const BENCH_SEAT_LATERAL_OFFSET = 0.22;
const BENCH_SEAT_FORWARD_OFFSET = 0.04;

const CARDINAL_OFFSETS: readonly (readonly [number, number])[] = [
  [1, 0],
  [0, 1],
  [-1, 0],
  [0, -1],
];

/** Multi-cell 1..2 tile ring offsets so 2-4 villagers gather in a warm circle around hearths & lamps without stacking. */
const HEARTH_RING_OFFSETS: readonly (readonly [number, number])[] = [
  [1, 0],
  [0, 1],
  [-1, 0],
  [0, -1],
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
  [2, 0],
  [0, 2],
  [-2, 0],
  [0, -2],
];

// Seat-specific approach candidate orders so 2 villagers approaching #0 and #1
// naturally walk to their respective half of the 2x1 wooden bench.
const BENCH_APPROACH_UNROTATED_0: readonly (readonly [number, number])[] = [
  [1, 0],
  [1, 1],
  [0, -1],
  [-1, 0],
  [-1, 1],
  [0, 2],
];

const BENCH_APPROACH_UNROTATED_1: readonly (readonly [number, number])[] = [
  [1, 1],
  [1, 0],
  [0, 2],
  [-1, 1],
  [-1, 0],
  [0, -1],
];

const BENCH_APPROACH_ROTATED_0: readonly (readonly [number, number])[] = [
  [0, 1],
  [1, 1],
  [-1, 0],
  [0, -1],
  [1, -1],
  [2, 0],
];

const BENCH_APPROACH_ROTATED_1: readonly (readonly [number, number])[] = [
  [1, 1],
  [0, 1],
  [2, 0],
  [1, -1],
  [0, -1],
  [-1, 0],
];

interface PooledCandidate {
  kind: IdleGoalKind;
  destRow: number;
  destCol: number;
  weight: number;
  benchKey: string;
  benchSlotKey: string;
  benchSeatIndex: 0 | 1;
  hasBench: boolean;
  seatX: number;
  seatZ: number;
  seatFacingY: number;
  approachRow: number;
  approachCol: number;
  hasApproach: boolean;
  lookAtX: number;
  lookAtZ: number;
  hasLookAt: boolean;
  watchBuildingId: string;
  natureFindId: string;
  homeBuildingId: string;
  poiMemoryKey: string;
  intentLabel: string;
}

const candidatePool: PooledCandidate[] = [];
let candidateCount = 0;

// Reusable scratch arrays for road sampling & Traveling Cart spot search
const scratchRoadKeys: string[] = [];
const scratchCartIdealRows: number[] = [];
const scratchCartIdealCols: number[] = [];
const scratchCartFallbackRows: number[] = [];
const scratchCartFallbackCols: number[] = [];
const scratchCartFallbackDists: number[] = [];
const scratchCivicBuildings: PlacedBuilding[] = [];

function allocCandidate(): PooledCandidate {
  let slot = candidatePool[candidateCount];
  if (!slot) {
    slot = {
      kind: 'SCENIC',
      destRow: 0,
      destCol: 0,
      weight: 0,
      benchKey: '',
      benchSlotKey: '',
      benchSeatIndex: 0,
      hasBench: false,
      seatX: 0,
      seatZ: 0,
      seatFacingY: 0,
      approachRow: 0,
      approachCol: 0,
      hasApproach: false,
      lookAtX: 0,
      lookAtZ: 0,
      hasLookAt: false,
      watchBuildingId: '',
      natureFindId: '',
      homeBuildingId: '',
      poiMemoryKey: '',
      intentLabel: '',
    };
    candidatePool.push(slot);
  } else {
    slot.kind = 'SCENIC';
    slot.destRow = 0;
    slot.destCol = 0;
    slot.weight = 0;
    slot.benchKey = '';
    slot.benchSlotKey = '';
    slot.benchSeatIndex = 0;
    slot.hasBench = false;
    slot.seatX = 0;
    slot.seatZ = 0;
    slot.seatFacingY = 0;
    slot.approachRow = 0;
    slot.approachCol = 0;
    slot.hasApproach = false;
    slot.lookAtX = 0;
    slot.lookAtZ = 0;
    slot.hasLookAt = false;
    slot.watchBuildingId = '';
    slot.natureFindId = '';
    slot.homeBuildingId = '';
    slot.poiMemoryKey = '';
    slot.intentLabel = '';
  }
  candidateCount += 1;
  return slot;
}

function resetScratchBuffers(): void {
  candidateCount = 0;
  scratchRoadKeys.length = 0;
  scratchCartIdealRows.length = 0;
  scratchCartIdealCols.length = 0;
  scratchCartFallbackRows.length = 0;
  scratchCartFallbackCols.length = 0;
  scratchCartFallbackDists.length = 0;
  scratchCivicBuildings.length = 0;
}

// ============================================================================
// 4-SLOT RING-BUFFER MEMORY
// ============================================================================

export function createVillagerMemory(): VillagerMemory {
  return {
    recentKeys: [],
    cursor: 0,
    currentIntentLabel: 'Strolling',
    timeSinceHomeVisit: 0,
  };
}

export function recordVillagerMemory(
  mem: VillagerMemory,
  key: string,
  intentLabel: string,
): void {
  mem.currentIntentLabel = intentLabel;
  if (key.length > 0) {
    if (mem.recentKeys.length < MEMORY_CAPACITY) {
      mem.recentKeys.push(key);
      mem.cursor = mem.recentKeys.length % MEMORY_CAPACITY;
    } else {
      const slot = ((mem.cursor % MEMORY_CAPACITY) + MEMORY_CAPACITY) % MEMORY_CAPACITY;
      mem.recentKeys[slot] = key;
      mem.cursor = (slot + 1) % MEMORY_CAPACITY;
    }
    if (key.startsWith('HOME_PORCH')) {
      mem.timeSinceHomeVisit = 0;
    }
  }
}

/**
 * Returns novelty weight multiplier for a POI memory key:
 * - `0.22` if `key` matches either of the 2 most recent completed goals
 * - `0.55` if `key` appears earlier in the 4-slot ring buffer
 * - `1.0` if unseen in the last 4 goals
 */
export function getMemoryNoveltyMultiplier(mem: VillagerMemory, key: string): number {
  const len = mem.recentKeys.length;
  if (len === 0 || key.length === 0) return 1.0;

  for (let age = 0; age < len; age += 1) {
    const idx = (((mem.cursor - 1 - age) % len) + len) % len;
    if (mem.recentKeys[idx] === key) {
      return age < 2 ? 0.22 : 0.55;
    }
  }
  return 1.0;
}

// ============================================================================
// DETERMINISTIC HASH & INTERNAL HELPERS
// ============================================================================

function deterministicUnit(x: number, y: number, seed = 1337): number {
  let h =
    Math.imul(x | 0, 374761393) +
    Math.imul(y | 0, 668265263) +
    Math.imul(seed | 0, 2147483647);
  h = (h ^ (h >>> 13)) >>> 0;
  h = Math.imul(h, 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function parsePathKeyCoords(key: string): { readonly row: number; readonly col: number } | null {
  const sep = key.indexOf('_');
  if (sep <= 0) return null;
  const row = Number(key.slice(0, sep));
  const col = Number(key.slice(sep + 1));
  if (!Number.isFinite(row) || !Number.isFinite(col)) return null;
  return { row, col };
}

function isBuildingWorkerPaused(_state: TownState, b: PlacedBuilding): boolean {
  if (b.type === 'FARM_PLOT' && isBuildingOperational(b) && Boolean(b.waterTrip)) {
    return false;
  }
  const hasPlantedBeds =
    b.type === 'FARM_PLOT' && Boolean(b.cropBeds?.some((bed) => bed.seedId !== null));
  const livestockIdle =
    isLivestockBuildingType(b.type) &&
    ((b.livestock?.animals.length ?? 0) === 0 || (b.livestock?.troughFeed ?? 0) <= 0);
  return (
    !isBuildingOperational(b) ||
    (b.type === 'FARM_PLOT' && !hasPlantedBeds) ||
    (isRawProducerType(b.type) && isBuildingStorageFull(b)) ||
    (isLivestockBuildingType(b.type) && (livestockIdle || isBuildingStorageFull(b))) ||
    (isWorkshopBuildingType(b.type) &&
      ((b.craftQueue?.length ?? 0) === 0 || isBuildingStorageFull(b)))
  );
}

/**
 * Combines primary temperament (full multiplier) and secondary trait (~55% deviation).
 */
function traitMultiplier(
  temperament: string,
  secondaryTrait: string,
  target: VillagerTemperament,
  primaryMult: number,
  secondaryMult?: number,
): number {
  if (temperament === target) return primaryMult;
  if (secondaryTrait === target) {
    return secondaryMult ?? 1 + (primaryMult - 1) * 0.55;
  }
  return 1;
}

function distanceWeight(curX: number, curZ: number, r: number, c: number): number {
  const d = Math.hypot(
    (c + 0.5) * CELL_WORLD_SIZE - curX,
    (r + 0.5) * CELL_WORLD_SIZE - curZ,
  );
  if (d < 1.6) return 0.18;
  if (d >= 2.8 && d <= 13.5) return 1.35;
  if (d > 22.0) return 0.55;
  return 0.8;
}

function hasNatureFindAt(state: TownState, r: number, c: number): boolean {
  const finds = state.natureFinds;
  if (!finds || finds.length === 0) return false;
  for (let i = 0; i < finds.length; i += 1) {
    const f = finds[i]!;
    if (f.microRow === r && f.microCol === c) return true;
  }
  return false;
}

function isClearOfBuildings(state: TownState, r: number, c: number, marginCells: number): boolean {
  const tiles = state.tiles;
  for (let i = 0; i < tiles.length; i += 1) {
    const b = tiles[i]!.building;
    if (!b) continue;
    const minR = b.microRow - marginCells;
    const maxR = b.microRow + buildingFootprintHeight(b) - 1 + marginCells;
    const minC = b.microCol - marginCells;
    const maxC = b.microCol + buildingFootprintWidth(b) - 1 + marginCells;
    if (r >= minR && r <= maxR && c >= minC && c <= maxC) {
      return false;
    }
  }
  return true;
}

function findHearthRingCellZeroGc(
  state: TownState,
  baseR: number,
  baseC: number,
  rollSeed: number,
  occupiedHearthCells?: ReadonlySet<string>,
): { readonly row: number; readonly col: number } | null {
  const len = HEARTH_RING_OFFSETS.length;
  const start = ((rollSeed % len) + len) % len;
  let fallbackR = -1;
  let fallbackC = -1;
  for (let i = 0; i < len; i += 1) {
    const off = HEARTH_RING_OFFSETS[(start + i) % len]!;
    const r = baseR + off[0];
    const c = baseC + off[1];
    if (!isWalkableForVillager(state, r, c)) continue;
    if (!occupiedHearthCells || !occupiedHearthCells.has(`${r}_${c}`)) {
      return { row: r, col: c };
    }
    if (fallbackR < 0) {
      fallbackR = r;
      fallbackC = c;
    }
  }
  return fallbackR >= 0 ? { row: fallbackR, col: fallbackC } : null;
}

export function findBrowseCartSpot(
  state: TownState,
  bounds: MicroBounds,
  cartX: number,
  cartZ: number,
  seed: number,
  claimedCartCells?: ReadonlySet<string>,
): { readonly row: number; readonly col: number } | null {
  const centerR = Math.floor(cartZ / CELL_WORLD_SIZE);
  const centerC = Math.floor(cartX / CELL_WORLD_SIZE);

  scratchCartIdealRows.length = 0;
  scratchCartIdealCols.length = 0;
  scratchCartFallbackRows.length = 0;
  scratchCartFallbackCols.length = 0;
  scratchCartFallbackDists.length = 0;

  const minR = Math.max(bounds.grassMinMicroRow, centerR - 8);
  const maxR = Math.min(bounds.grassMaxMicroRow, centerR + 8);
  const minC = Math.max(bounds.grassMinMicroCol, centerC - 8);
  const maxC = Math.min(bounds.grassMaxMicroCol, centerC + 8);

  for (let r = minR; r <= maxR; r += 1) {
    for (let c = minC; c <= maxC; c += 1) {
      if (!isWalkableForVillager(state, r, c)) continue;
      const wx = (c + 0.5) * CELL_WORLD_SIZE;
      const wz = (r + 0.5) * CELL_WORLD_SIZE;
      const d = Math.hypot(wx - cartX, wz - cartZ);
      const isClaimed = Boolean(claimedCartCells && claimedCartCells.has(`${r}_${c}`));
      if (d >= 1.3 && d <= 2.65 && !isClaimed) {
        scratchCartIdealRows.push(r);
        scratchCartIdealCols.push(c);
      } else if (d >= 1.3 && d <= 3.8) {
        scratchCartFallbackRows.push(r);
        scratchCartFallbackCols.push(c);
        scratchCartFallbackDists.push(d + (isClaimed ? 2.5 : 0));
      }
    }
  }

  if (scratchCartIdealRows.length > 0) {
    const idx = Math.abs(seed) % scratchCartIdealRows.length;
    return {
      row: scratchCartIdealRows[idx]!,
      col: scratchCartIdealCols[idx]!,
    };
  }

  const fbCount = scratchCartFallbackDists.length;
  if (fbCount > 0) {
    // Partial selection of top 4 nearest fallback spots without allocating sort tuples
    const topCount = Math.min(4, fbCount);
    const chosenSlot = Math.abs(seed) % topCount;
    for (let i = 0; i < topCount; i += 1) {
      let bestIdx = i;
      let bestD = scratchCartFallbackDists[i]!;
      for (let j = i + 1; j < fbCount; j += 1) {
        const dj = scratchCartFallbackDists[j]!;
        if (dj < bestD) {
          bestD = dj;
          bestIdx = j;
        }
      }
      if (bestIdx !== i) {
        const tr = scratchCartFallbackRows[i]!;
        const tc = scratchCartFallbackCols[i]!;
        const td = scratchCartFallbackDists[i]!;
        scratchCartFallbackRows[i] = scratchCartFallbackRows[bestIdx]!;
        scratchCartFallbackCols[i] = scratchCartFallbackCols[bestIdx]!;
        scratchCartFallbackDists[i] = scratchCartFallbackDists[bestIdx]!;
        scratchCartFallbackRows[bestIdx] = tr;
        scratchCartFallbackCols[bestIdx] = tc;
        scratchCartFallbackDists[bestIdx] = td;
      }
    }
    return {
      row: scratchCartFallbackRows[chosenSlot]!,
      col: scratchCartFallbackCols[chosenSlot]!,
    };
  }

  return null;
}

// ============================================================================
// 2-SEAT SHARED WOOD BENCH GEOMETRY
// ============================================================================

/**
 * Computes exact seat world position on a `2×1` (`1.0u × 0.5u`) `WOOD_BENCH`
 * for either left/north seat (`0`) or right/south seat (`1`), applying a `±0.22u`
 * lateral offset along the bench's long axis (`X` when `!rotated`, `Z` when `rotated`)
 * and selecting the closest walkable approach tile in front/adjacent to that seat.
 */
export function computeSharedBenchSeatGeometry(
  state: TownState,
  mr: number,
  mc: number,
  rotated: boolean,
  seatIndex: 0 | 1,
): SharedBenchSeatGeometry {
  const bw = pathFootprintWidth('WOOD_BENCH', rotated);
  const bh = pathFootprintHeight('WOOD_BENCH', rotated);
  const seatFacingY = rotated ? Math.PI * 0.5 : 0;
  const lateral = seatIndex === 0 ? -BENCH_SEAT_LATERAL_OFFSET : BENCH_SEAT_LATERAL_OFFSET;

  const approachOffsets = rotated
    ? seatIndex === 0
      ? BENCH_APPROACH_ROTATED_0
      : BENCH_APPROACH_ROTATED_1
    : seatIndex === 0
      ? BENCH_APPROACH_UNROTATED_0
      : BENCH_APPROACH_UNROTATED_1;

  let approachCoord: GridCoord | null = null;
  for (let i = 0; i < approachOffsets.length; i += 1) {
    const off = approachOffsets[i]!;
    const r = mr + off[0];
    const c = mc + off[1];
    if (isWalkableForVillager(state, r, c)) {
      approachCoord = { row: r, col: c };
      break;
    }
  }

  const baseX = (mc + bw * 0.5) * CELL_WORLD_SIZE + Math.sin(seatFacingY) * BENCH_SEAT_FORWARD_OFFSET;
  const baseZ = (mr + bh * 0.5) * CELL_WORLD_SIZE + Math.cos(seatFacingY) * BENCH_SEAT_FORWARD_OFFSET;

  const seatX = rotated ? baseX : baseX + lateral;
  const seatZ = rotated ? baseZ + lateral : baseZ;

  return {
    seatIndex,
    seatX,
    seatZ,
    seatFacingY,
    approachCoord,
  };
}

// ============================================================================
// UTILITY AI IDLE GOAL SELECTOR
// ============================================================================

function materializeCandidate(c: PooledCandidate): UtilityGoalPickResult {
  const destCoord: GridCoord = { row: c.destRow, col: c.destCol };
  const goal: PendingIdleGoal = {
    kind: c.kind,
    ...(c.hasBench
      ? {
          benchKey: c.benchKey,
          benchSlotKey: c.benchSlotKey,
          benchSeatIndex: c.benchSeatIndex,
          seatX: c.seatX,
          seatZ: c.seatZ,
          seatFacingY: c.seatFacingY,
        }
      : {}),
    ...(c.hasApproach
      ? {
          approachCoord: { row: c.approachRow, col: c.approachCol },
        }
      : {}),
    ...(c.hasLookAt
      ? {
          lookAtX: c.lookAtX,
          lookAtZ: c.lookAtZ,
        }
      : {}),
    ...(c.watchBuildingId.length > 0 ? { watchBuildingId: c.watchBuildingId } : {}),
    ...(c.natureFindId.length > 0 ? { natureFindId: c.natureFindId } : {}),
    ...(c.homeBuildingId.length > 0 ? { homeBuildingId: c.homeBuildingId } : {}),
    ...(c.poiMemoryKey.length > 0 ? { poiMemoryKey: c.poiMemoryKey } : {}),
  };

  return {
    destCoord,
    goal,
    intentLabel: c.intentLabel,
  };
}

/**
 * Evaluates all context-aware idle village activities using Utility AI scoring:
 * `Base × Phase(DAWN|DAY|DUSK|NIGHT) × Trait(primary + secondary) × Chronotype × Distance × MemoryNovelty`.
 */
export function pickUtilityIdleGoal(params: UtilityGoalPickParams): UtilityGoalPickResult | null {
  const {
    state,
    bounds,
    curX,
    curZ,
    wanderSeed,
    decisionStep,
    isNightOrDusk,
    temperament,
    secondaryTrait,
    chronotype,
    homeBuildingId,
    isMayor,
    memory,
    occupiedBenchSlots,
    lanternPoints,
    merchantAnchor,
    activeBrowsersCount,
    activeMeadowTendersCount,
    watchedBuildingIds,
    spottedFindIds,
    occupiedHearthCells,
    claimedCartCells,
    tetherAnchor,
  } = params;

  resetScratchBuffers();

  const clock = evaluateWorldClock(state.worldClockSeconds, state.dayNumber);
  const phase: DayPhase = clock.phase;
  const isDawn = phase === 'DAWN';
  const isLateDawn = isDawn && clock.cycleSeconds >= 50;
  const isDay = phase === 'DAY';
  const isDusk = phase === 'DUSK';
  const isNight = phase === 'NIGHT';
  const effectiveNightOrDusk = isNightOrDusk || isDusk || isNight;
  const rollSeed = wanderSeed + decisionStep * 31;

  // Locate Home Cottage / Town Hall anchor once for Home Porch, Meadow Tending & Mayor logic
  const homeBuilding = homeBuildingId !== null ? getBuildingById(state, homeBuildingId) : null;
  let townHallBuilding: PlacedBuilding | null = null;
  for (let i = 0; i < state.tiles.length; i += 1) {
    const b = state.tiles[i]!.building;
    if (b && b.type === 'TOWN_HALL') {
      townHallBuilding = b;
      break;
    }
  }

  // --------------------------------------------------------------------------
  // 1. HOME COTTAGE PORCH (`HOME_PORCH`)
  // Strong at DAWN (2.6x, boosted 1.4x EARLY_BIRD) & NIGHT (3.2x, 0.45x NIGHT_OWL)
  // --------------------------------------------------------------------------
  let emittedHomeId = '';
  if (homeBuilding) {
    const front = findBuildingPickupCoord(state, homeBuilding);
    if (isWalkableForVillager(state, front.row, front.col)) {
      emittedHomeId = homeBuilding.id;
      const frontX = (front.col + 0.5) * CELL_WORLD_SIZE;
      const frontZ = (front.row + 0.5) * CELL_WORLD_SIZE;
      const homeCx =
        (homeBuilding.microCol + buildingFootprintWidth(homeBuilding) * 0.5) * CELL_WORLD_SIZE;
      const homeCz =
        (homeBuilding.microRow + buildingFootprintHeight(homeBuilding) * 0.5) * CELL_WORLD_SIZE;

      let phaseMult = 0.6;
      let chronoMult = 1.0;
      if (isDawn) {
        phaseMult = isLateDawn ? 1.05 : 2.6;
        if (chronotype === 'EARLY_BIRD') chronoMult = 1.4;
        else if (chronotype === 'NIGHT_OWL') chronoMult = 0.72;
      } else if (isNight) {
        phaseMult = 3.2;
        if (chronotype === 'NIGHT_OWL') chronoMult = 0.4;
        else if (chronotype === 'EARLY_BIRD') chronoMult = 1.25;
      } else if (isDusk) {
        phaseMult = 1.7;
        if (chronotype === 'EARLY_BIRD') chronoMult = 1.2;
        else if (chronotype === 'NIGHT_OWL') chronoMult = 0.7;
      }

      const overdueMult =
        memory.timeSinceHomeVisit > 120
          ? 1 + Math.min(0.65, (memory.timeSinceHomeVisit - 120) / 280)
          : 1.0;
      const traitM =
        traitMultiplier(temperament, secondaryTrait, 'COZY', 1.35) *
        traitMultiplier(temperament, secondaryTrait, 'STEADFAST', 1.15);
      const mayorBonus = isMayor && homeBuilding.type === 'TOWN_HALL' ? 1.25 : 1.0;

      const poiKey = `HOME_PORCH:${homeBuilding.id}`;
      const novelty = getMemoryNoveltyMultiplier(memory, poiKey);
      const weight =
        1.55 *
        phaseMult *
        chronoMult *
        traitM *
        overdueMult *
        mayorBonus *
        distanceWeight(curX, curZ, front.row, front.col) *
        novelty;

      const cand = allocCandidate();
      cand.kind = 'HOME_PORCH';
      cand.destRow = front.row;
      cand.destCol = front.col;
      cand.weight = weight;
      cand.hasLookAt = true;
      cand.lookAtX = frontX + (frontX - homeCx);
      cand.lookAtZ = frontZ + (frontZ - homeCz);
      cand.homeBuildingId = homeBuilding.id;
      cand.poiMemoryKey = poiKey;
      cand.intentLabel = isDawn
        ? homeBuilding.type === 'TOWN_HALL'
          ? 'Morning air at Town Hall'
          : 'Stepping out for dawn'
        : isNight
          ? homeBuilding.type === 'TOWN_HALL'
            ? 'Turning in at Town Hall'
            : 'Heading home for the night'
          : isDusk
            ? 'Returning to the porch'
            : 'Checking in at home';
    }
  }

  // --------------------------------------------------------------------------
  // 2. SPOT NATURE FIND (`SPOT_NATURE_FIND`)
  // Unspotted NatureFind, walkable cell 1.0..1.7u away (never on the find cell).
  // Daytime / Dawn / Dusk only; boosted 2.4x NATURE_LOVER & 1.8x CURIOUS.
  // --------------------------------------------------------------------------
  const natureFinds = state.natureFinds;
  if (!isNight && natureFinds && natureFinds.length > 0) {
    const natureMult =
      traitMultiplier(temperament, secondaryTrait, 'NATURE_LOVER', 2.4) *
      traitMultiplier(temperament, secondaryTrait, 'CURIOUS', 1.8);
    const phaseMult = isDay ? 1.15 : isDawn ? 1.0 : 0.75;

    for (let i = 0; i < natureFinds.length; i += 1) {
      const find = natureFinds[i]!;
      if (spottedFindIds.has(find.id)) continue;

      const findX = (find.microCol + 0.5) * CELL_WORLD_SIZE;
      const findZ = (find.microRow + 0.5) * CELL_WORLD_SIZE;

      let bestR = -1;
      let bestC = -1;
      let bestScore = Number.POSITIVE_INFINITY;

      const minR = Math.max(bounds.minMicroRow, find.microRow - 4);
      const maxR = Math.min(bounds.maxMicroRow, find.microRow + 4);
      const minC = Math.max(bounds.minMicroCol, find.microCol - 4);
      const maxC = Math.min(bounds.maxMicroCol, find.microCol + 4);

      for (let r = minR; r <= maxR; r += 1) {
        for (let c = minC; c <= maxC; c += 1) {
          if (r === find.microRow && c === find.microCol) continue;
          if (!isWalkableForVillager(state, r, c)) continue;
          const wx = (c + 0.5) * CELL_WORLD_SIZE;
          const wz = (r + 0.5) * CELL_WORLD_SIZE;
          const distToFind = Math.hypot(wx - findX, wz - findZ);
          if (distToFind < 1.0 || distToFind > 1.7) continue;

          // Prefer approach-side viewing cell near ideal ~1.25u ring
          const distToAgent = Math.hypot(wx - curX, wz - curZ);
          const ringError = Math.abs(distToFind - 1.25) * 1.4;
          const jitter = deterministicUnit(r + rollSeed, c, 503) * 0.25;
          const score = distToAgent * 0.35 + ringError + jitter;
          if (score < bestScore) {
            bestScore = score;
            bestR = r;
            bestC = c;
          }
        }
      }

      if (bestR < 0) continue;

      const poiKey = `SPOT_NATURE_FIND:${find.id}`;
      const novelty = getMemoryNoveltyMultiplier(memory, poiKey);
      const weight =
        1.75 *
        phaseMult *
        natureMult *
        distanceWeight(curX, curZ, bestR, bestC) *
        novelty;

      const cand = allocCandidate();
      cand.kind = 'SPOT_NATURE_FIND';
      cand.destRow = bestR;
      cand.destCol = bestC;
      cand.weight = weight;
      cand.hasLookAt = true;
      cand.lookAtX = findX;
      cand.lookAtZ = findZ;
      cand.natureFindId = find.id;
      cand.poiMemoryKey = poiKey;
      cand.intentLabel =
        find.kind === 'WILD_SEEDS'
          ? 'Spotting wild seeds'
          : find.kind === 'FALLEN_BRANCH'
            ? 'Inspecting fallen timber'
            : 'Examining loose stones';
    }
  }

  // --------------------------------------------------------------------------
  // 3. TEND MEADOW FLOWERS (`TEND_MEADOW`)
  // Daytime only, activeMeadowTendersCount < 1, favored by NATURE_LOVER / COZY.
  // Picks a pleasant walkable open grass tile near Home Cottage or Town Hall.
  // --------------------------------------------------------------------------
  if (isDay && !isNightOrDusk && activeMeadowTendersCount < 1) {
    const anchorBuilding =
      homeBuilding && (rollSeed % 3 !== 0 || !townHallBuilding)
        ? homeBuilding
        : townHallBuilding;
    const anchorX = anchorBuilding
      ? (anchorBuilding.microCol + buildingFootprintWidth(anchorBuilding) * 0.5) * CELL_WORLD_SIZE
      : ((bounds.grassMinMicroCol + bounds.grassMaxMicroCol) * 0.5 + 0.5) * CELL_WORLD_SIZE;
    const anchorZ = anchorBuilding
      ? (anchorBuilding.microRow + buildingFootprintHeight(anchorBuilding) * 0.5) * CELL_WORLD_SIZE
      : ((bounds.grassMinMicroRow + bounds.grassMaxMicroRow) * 0.5 + 0.5) * CELL_WORLD_SIZE;

    const anchorMicroR = Math.floor(anchorZ / CELL_WORLD_SIZE);
    const anchorMicroC = Math.floor(anchorX / CELL_WORLD_SIZE);
    const searchMinR = Math.max(bounds.grassMinMicroRow, anchorMicroR - 12);
    const searchMaxR = Math.min(bounds.grassMaxMicroRow, anchorMicroR + 12);
    const searchMinC = Math.max(bounds.grassMinMicroCol, anchorMicroC - 12);
    const searchMaxC = Math.min(bounds.grassMaxMicroCol, anchorMicroC + 12);
    const spanR = Math.max(1, searchMaxR - searchMinR + 1);
    const spanC = Math.max(1, searchMaxC - searchMinC + 1);

    let bestR = -1;
    let bestC = -1;
    let bestScore = Number.POSITIVE_INFINITY;

    for (let tries = 0; tries < 20; tries += 1) {
      const r =
        searchMinR + Math.floor(deterministicUnit(rollSeed + tries * 11, tries, 613) * spanR);
      const c =
        searchMinC + Math.floor(deterministicUnit(tries, rollSeed + tries * 17, 619) * spanC);
      if (!isWalkableForVillager(state, r, c)) continue;
      if (state.paths[`${r}_${c}`] !== undefined) continue;
      if (hasNatureFindAt(state, r, c)) continue;

      const wx = (c + 0.5) * CELL_WORLD_SIZE;
      const wz = (r + 0.5) * CELL_WORLD_SIZE;
      const dAnchor = Math.hypot(wx - anchorX, wz - anchorZ);
      if (dAnchor < 1.5 || dAnchor > 6.5) continue;

      const score = Math.abs(dAnchor - 3.2) + deterministicUnit(r, c, rollSeed + 71) * 1.1;
      if (score < bestScore) {
        bestScore = score;
        bestR = r;
        bestC = c;
      }
    }

    if (bestR >= 0) {
      const poiKey = `TEND_MEADOW:${Math.floor(bestR / 4)}_${Math.floor(bestC / 4)}`;
      const novelty = getMemoryNoveltyMultiplier(memory, poiKey);
      const traitM =
        traitMultiplier(temperament, secondaryTrait, 'NATURE_LOVER', 2.3) *
        traitMultiplier(temperament, secondaryTrait, 'COZY', 1.65) *
        traitMultiplier(temperament, secondaryTrait, 'BRISK', 0.72);
      const chronoMult = chronotype === 'DAYLIGHT' ? 1.15 : 1.0;
      const weight =
        1.55 *
        traitM *
        chronoMult *
        distanceWeight(curX, curZ, bestR, bestC) *
        novelty;

      const wx = (bestC + 0.5) * CELL_WORLD_SIZE;
      const wz = (bestR + 0.5) * CELL_WORLD_SIZE;
      const patchAngle = deterministicUnit(bestR, bestC, rollSeed + 83) * Math.PI * 2;

      const cand = allocCandidate();
      cand.kind = 'TEND_MEADOW';
      cand.destRow = bestR;
      cand.destCol = bestC;
      cand.weight = weight;
      cand.hasLookAt = true;
      cand.lookAtX = wx + Math.sin(patchAngle) * 0.45;
      cand.lookAtZ = wz + Math.cos(patchAngle) * 0.45;
      cand.poiMemoryKey = poiKey;
      cand.intentLabel = 'Tending meadow flowers';
    }
  }

  // --------------------------------------------------------------------------
  // 4. STARGAZE / WATCH FIREFLIES (`STARGAZE`)
  // NIGHT only; strongly favored by NIGHT_OWL (3.4x) & NATURE_LOVER/CURIOUS (1.6x).
  // Picks an open meadow tile clear of buildings.
  // --------------------------------------------------------------------------
  if (isNight) {
    const gMinR = bounds.grassMinMicroRow;
    const gMaxR = bounds.grassMaxMicroRow;
    const gMinC = bounds.grassMinMicroCol;
    const gMaxC = bounds.grassMaxMicroCol;
    const spanR = Math.max(1, gMaxR - gMinR + 1);
    const spanC = Math.max(1, gMaxC - gMinC + 1);

    let clearR = -1;
    let clearC = -1;
    let clearDist = -1;
    let fallbackR = -1;
    let fallbackC = -1;

    for (let tries = 0; tries < 26; tries += 1) {
      const r = gMinR + Math.floor(deterministicUnit(rollSeed + tries * 13, tries, 701) * spanR);
      const c = gMinC + Math.floor(deterministicUnit(tries, rollSeed + tries * 19, 709) * spanC);
      if (!isWalkableForVillager(state, r, c)) continue;
      if (state.paths[`${r}_${c}`] !== undefined) continue;
      if (hasNatureFindAt(state, r, c)) continue;

      let openNeighbors = 0;
      for (let n = 0; n < CARDINAL_OFFSETS.length; n += 1) {
        const off = CARDINAL_OFFSETS[n]!;
        if (isWalkableForVillager(state, r + off[0], c + off[1])) {
          openNeighbors += 1;
        }
      }

      if (openNeighbors >= 3 && isClearOfBuildings(state, r, c, 3)) {
        const dw = distanceWeight(curX, curZ, r, c);
        if (dw > clearDist) {
          clearDist = dw;
          clearR = r;
          clearC = c;
          if (dw >= 1.3) break;
        }
      } else if (fallbackR < 0 && openNeighbors >= 2 && isClearOfBuildings(state, r, c, 1)) {
        fallbackR = r;
        fallbackC = c;
      }
    }

    const chosenR = clearR >= 0 ? clearR : fallbackR;
    const chosenC = clearR >= 0 ? clearC : fallbackC;
    if (chosenR >= 0) {
      const poiKey = `STARGAZE:${Math.floor(chosenR / 4)}_${Math.floor(chosenC / 4)}`;
      const novelty = getMemoryNoveltyMultiplier(memory, poiKey);
      const chronoMult =
        chronotype === 'NIGHT_OWL' ? 3.4 : chronotype === 'EARLY_BIRD' ? 0.45 : 0.9;
      const traitM =
        traitMultiplier(temperament, secondaryTrait, 'NATURE_LOVER', 1.6) *
        traitMultiplier(temperament, secondaryTrait, 'CURIOUS', 1.6);
      const weight =
        1.55 *
        chronoMult *
        traitM *
        distanceWeight(curX, curZ, chosenR, chosenC) *
        novelty;

      const wx = (chosenC + 0.5) * CELL_WORLD_SIZE;
      const wz = (chosenR + 0.5) * CELL_WORLD_SIZE;
      const gazeYaw = deterministicUnit(chosenR, chosenC, rollSeed + 97) * Math.PI * 2;

      const cand = allocCandidate();
      cand.kind = 'STARGAZE';
      cand.destRow = chosenR;
      cand.destCol = chosenC;
      cand.weight = weight;
      cand.hasLookAt = true;
      cand.lookAtX = wx + Math.sin(gazeYaw) * 3.0;
      cand.lookAtZ = wz + Math.cos(gazeYaw) * 3.0;
      cand.poiMemoryKey = poiKey;
      cand.intentLabel =
        deterministicUnit(rollSeed, chosenR, 733) < 0.5
          ? 'Watching the fireflies'
          : 'Stargazing in the meadow';
    }
  }

  // --------------------------------------------------------------------------
  // 5. 2-SEAT SHARED BENCHES (`BENCH`), WARM LIGHTS (`HEARTH`), & ROAD COLLECTION
  // Single pass over `state.paths` (zero Object.entries / filter allocations!)
  // --------------------------------------------------------------------------
  const hearthTraitMult = traitMultiplier(temperament, secondaryTrait, 'COZY', 1.65);
  const lightPhaseBase = isNight ? 4.6 : isDusk || isNightOrDusk ? 4.0 : 0.55;
  const benchPhaseBase = isDay ? 2.5 : isDusk ? 2.1 : isDawn ? 1.7 : 1.15;
  const benchBaseTrait =
    traitMultiplier(temperament, secondaryTrait, 'COZY', 1.35) *
    traitMultiplier(temperament, secondaryTrait, 'BRISK', 0.68);
  const benchChrono = isNight && chronotype === 'NIGHT_OWL' ? 1.45 : 1.0;

  for (const key in state.paths) {
    const pType = state.paths[key];
    if (!pType) continue;

    // 5a. Collect player-laid roads for Section 10
    if (pType === 'DIRT_PATH' || pType === 'COBBLE_PATH') {
      scratchRoadKeys.push(key);
      continue;
    }

    // 5b. Torches & Street Lamps (`HEARTH` at DUSK/NIGHT, light `SCENIC` stop in daytime)
    if (pType === 'WOOD_TORCH' || pType === 'STREET_LAMP') {
      const coord = parsePathKeyCoords(key);
      if (!coord) continue;
      const ringCell = findHearthRingCellZeroGc(
        state,
        coord.row,
        coord.col,
        rollSeed + coord.row * 7 + coord.col * 13,
        isNightOrDusk ? occupiedHearthCells : undefined,
      );
      if (!ringCell) continue;
      const { row: r, col: c } = ringCell;
      const isHearth = isNightOrDusk;
      const poiKey = isHearth ? `HEARTH:light_${key}` : `SCENIC:light_${key}`;
      const novelty = getMemoryNoveltyMultiplier(memory, poiKey);
      const chronoM = isNight && chronotype === 'NIGHT_OWL' ? 1.4 : 1.0;
      const weight =
        lightPhaseBase *
        (isHearth ? hearthTraitMult * chronoM : 1.0) *
        distanceWeight(curX, curZ, r, c) *
        novelty;

      const cand = allocCandidate();
      cand.kind = isHearth ? 'HEARTH' : 'SCENIC';
      cand.destRow = r;
      cand.destCol = c;
      cand.weight = weight;
      cand.hasLookAt = true;
      cand.lookAtX = (coord.col + 0.5) * CELL_WORLD_SIZE;
      cand.lookAtZ = (coord.row + 0.5) * CELL_WORLD_SIZE;
      cand.poiMemoryKey = poiKey;
      cand.intentLabel = isHearth
        ? pType === 'WOOD_TORCH'
          ? 'Warming hands by the torch'
          : 'Gathering under the lamp'
        : 'Passing the lantern post';
      continue;
    }

    // 5c. 2-Seat Shared `WOOD_BENCH` (anchor keys only — checks both `#0` and `#1`)
    if (pType === 'WOOD_BENCH') {
      const coord = parsePathKeyCoords(key);
      if (!coord) continue;
      const resolved = getResolvedPathAt(state, coord.row, coord.col);
      if (!resolved || resolved.anchorRow !== coord.row || resolved.anchorCol !== coord.col) {
        continue;
      }

      const slot0Key = `${key}#0`;
      const slot1Key = `${key}#1`;
      const occ0 = occupiedBenchSlots.has(slot0Key);
      const occ1 = occupiedBenchSlots.has(slot1Key);
      if (occ0 && occ1) continue;

      const hasPartnerSeated = occ0 !== occ1;
      // Normalize per-slot weight when both seats are open so empty benches don't
      // unintentionally outweigh half-occupied benches 2:1 before trait preferences apply.
      const openSeatSplit = hasPartnerSeated ? 1.0 : 0.5;
      const companionMult = hasPartnerSeated
        ? traitMultiplier(temperament, secondaryTrait, 'SOCIAL', 1.5) *
          traitMultiplier(temperament, secondaryTrait, 'COZY', 0.7)
        : traitMultiplier(temperament, secondaryTrait, 'COZY', 1.3) *
          traitMultiplier(temperament, secondaryTrait, 'SOCIAL', 0.95);

      const poiKey = `BENCH:${key}`;
      const novelty = getMemoryNoveltyMultiplier(memory, poiKey);

      for (let s = 0; s < 2; s += 1) {
        const seatIndex: 0 | 1 = s === 0 ? 0 : 1;
        const slotKey = seatIndex === 0 ? slot0Key : slot1Key;
        if (occupiedBenchSlots.has(slotKey)) continue;

        const geom = computeSharedBenchSeatGeometry(
          state,
          coord.row,
          coord.col,
          resolved.rotated,
          seatIndex,
        );
        if (!geom.approachCoord) continue;

        const weight =
          benchPhaseBase *
          benchBaseTrait *
          benchChrono *
          companionMult *
          openSeatSplit *
          distanceWeight(curX, curZ, geom.approachCoord.row, geom.approachCoord.col) *
          novelty;

        const cand = allocCandidate();
        cand.kind = 'BENCH';
        cand.destRow = geom.approachCoord.row;
        cand.destCol = geom.approachCoord.col;
        cand.weight = weight;
        cand.hasBench = true;
        cand.benchKey = key;
        cand.benchSlotKey = slotKey;
        cand.benchSeatIndex = seatIndex;
        cand.seatX = geom.seatX;
        cand.seatZ = geom.seatZ;
        cand.seatFacingY = geom.seatFacingY;
        cand.hasApproach = true;
        cand.approachRow = geom.approachCoord.row;
        cand.approachCol = geom.approachCoord.col;
        cand.poiMemoryKey = poiKey;
        cand.intentLabel = hasPartnerSeated ? 'Sharing a bench' : 'Resting on a bench';
      }
    }
  }

  // --------------------------------------------------------------------------
  // 6. WORLD LANTERN POINTS (`HEARTH` at DUSK/NIGHT) — multi-cell fireside rings
  // --------------------------------------------------------------------------
  if (lanternPoints.length > 0 && (isNightOrDusk || rollSeed % 4 === 0)) {
    const lpChrono = isNight && chronotype === 'NIGHT_OWL' ? 1.35 : 1.0;
    const lpBase = isNightOrDusk ? 3.2 * hearthTraitMult * lpChrono : 0.45;
    for (let i = 0; i < lanternPoints.length; i += 1) {
      const lp = lanternPoints[i]!;
      const baseR = Math.floor(lp.z / CELL_WORLD_SIZE);
      const baseC = Math.floor(lp.x / CELL_WORLD_SIZE);
      const ringCell = findHearthRingCellZeroGc(
        state,
        baseR,
        baseC,
        rollSeed + i * 17,
        isNightOrDusk ? occupiedHearthCells : undefined,
      );
      if (!ringCell) continue;
      const { row: r, col: c } = ringCell;
      const poiKey = `HEARTH:lantern_${Math.round(lp.x)}_${Math.round(lp.z)}`;
      const novelty = getMemoryNoveltyMultiplier(memory, poiKey);
      const weight = lpBase * distanceWeight(curX, curZ, r, c) * novelty;

      const cand = allocCandidate();
      cand.kind = isNightOrDusk ? 'HEARTH' : 'SCENIC';
      cand.destRow = r;
      cand.destCol = c;
      cand.weight = weight;
      cand.hasLookAt = true;
      cand.lookAtX = lp.x;
      cand.lookAtZ = lp.z;
      cand.poiMemoryKey = poiKey;
      cand.intentLabel = isNightOrDusk ? 'Warming by the lantern' : 'Strolling past the square';
    }
  }

  // --------------------------------------------------------------------------
  // 7. NATURAL POND WATCHING (`POND`)
  // Boosted for NATURE_LOVER (2.2x) & COZY.
  // --------------------------------------------------------------------------
  const agentRow = Math.floor(curZ / CELL_WORLD_SIZE);
  const agentCol = Math.floor(curX / CELL_WORLD_SIZE);
  const pondPhaseBase = isDay ? 2.2 : isDawn ? 1.85 : isDusk ? 1.25 : 0.55;
  const pondTraitMult =
    traitMultiplier(temperament, secondaryTrait, 'NATURE_LOVER', 2.2) *
    traitMultiplier(temperament, secondaryTrait, 'COZY', 1.35);

  for (let i = 0; i < state.ponds.length; i += 1) {
    const pond = state.ponds[i]!;
    if (pond.clearingJob || pond.cells.length === 0) continue;

    let pcx = 0;
    let pcz = 0;
    for (let j = 0; j < pond.cells.length; j += 1) {
      const cell = pond.cells[j]!;
      pcx += (cell.col + 0.5) * CELL_WORLD_SIZE;
      pcz += (cell.row + 0.5) * CELL_WORLD_SIZE;
    }
    pcx /= pond.cells.length;
    pcz /= pond.cells.length;

    const shore = findAdjacentWalkableCellForPond(state, pond, {
      row: agentRow,
      col: agentCol,
    });
    if (!shore || !isWalkableForVillager(state, shore.row, shore.col)) continue;

    const poiKey = `POND:${pond.id}`;
    const novelty = getMemoryNoveltyMultiplier(memory, poiKey);
    const weight =
      pondPhaseBase *
      pondTraitMult *
      distanceWeight(curX, curZ, shore.row, shore.col) *
      novelty;

    const cand = allocCandidate();
    cand.kind = 'POND';
    cand.destRow = shore.row;
    cand.destCol = shore.col;
    cand.weight = weight;
    cand.hasLookAt = true;
    cand.lookAtX = pcx;
    cand.lookAtZ = pcz;
    cand.poiMemoryKey = poiKey;
    cand.intentLabel = 'Watching the pond';
  }

  // --------------------------------------------------------------------------
  // 8. BUILDINGS PASS: BAKERY/SMOKEHOUSE HEARTHS, CIVIC PLAZAS, & WATCH_WORK
  // --------------------------------------------------------------------------
  const watchTraitMult =
    traitMultiplier(temperament, secondaryTrait, 'CURIOUS', 2.0) *
    traitMultiplier(temperament, secondaryTrait, 'STEADFAST', 1.5);
  const plazaTraitMult =
    traitMultiplier(temperament, secondaryTrait, 'SOCIAL', 1.5) *
    traitMultiplier(temperament, secondaryTrait, 'BRISK', 1.25);
  const plazaPhaseMult = isDay ? 1.15 : isDawn ? 1.0 : isDusk ? 0.9 : 0.4;

  const canWatchWork = (isDay || isDawn) && !isNightOrDusk;
  const watchStartIdx = candidateCount;
  let watchCount = 0;

  for (let i = 0; i < state.tiles.length; i += 1) {
    const tile = state.tiles[i]!;
    const b = tile.building;
    if (!b) continue;

    // 8a. Warm Bakery & Smokehouse hearths at DUSK/NIGHT, plus civic plazas
    if (
      tile.terrain === 'GRASS' &&
      (b.type === 'TOWN_HALL' ||
        b.type === 'COTTAGE' ||
        b.type === 'BAKERY' ||
        b.type === 'SMOKEHOUSE')
    ) {
      const isWarmHearthBuilding = b.type === 'BAKERY' || b.type === 'SMOKEHOUSE';
      const isNightHearth = isWarmHearthBuilding && isNightOrDusk;
      // Avoid duplicating own home porch as a generic SCENIC stop
      if (b.id !== emittedHomeId || isNightHearth) {
        const front = findBuildingPickupCoord(state, b);
        if (isWalkableForVillager(state, front.row, front.col)) {
          const bCx = (b.microCol + buildingFootprintWidth(b) * 0.5) * CELL_WORLD_SIZE;
          const bCz = (b.microRow + buildingFootprintHeight(b) * 0.5) * CELL_WORLD_SIZE;

          if (isNightHearth) {
            const hearthSpot =
              findHearthRingCellZeroGc(
                state,
                front.row,
                front.col,
                rollSeed + i * 19,
                occupiedHearthCells,
              ) ?? front;
            const poiKey = `HEARTH:${b.id}`;
            const novelty = getMemoryNoveltyMultiplier(memory, poiKey);
            const weight =
              3.9 *
              hearthTraitMult *
              distanceWeight(curX, curZ, hearthSpot.row, hearthSpot.col) *
              novelty;

            const cand = allocCandidate();
            cand.kind = 'HEARTH';
            cand.destRow = hearthSpot.row;
            cand.destCol = hearthSpot.col;
            cand.weight = weight;
            cand.hasLookAt = true;
            cand.lookAtX = bCx;
            cand.lookAtZ = bCz;
            cand.poiMemoryKey = poiKey;
            cand.intentLabel =
              b.type === 'BAKERY' ? 'Warming by the Bakery' : 'Warming by the Smokehouse';
          } else {
            const poiKey = `SCENIC:plaza_${b.id}`;
            const novelty = getMemoryNoveltyMultiplier(memory, poiKey);
            const lateDawnPlazaBoost = isLateDawn && b.type === 'TOWN_HALL' ? 2.0 : 1.0;
            const landmarkBase =
              b.type === 'TOWN_HALL'
                ? isMayor
                  ? 3.1
                  : 1.45
                : b.type === 'BAKERY'
                  ? 1.25
                  : b.type === 'SMOKEHOUSE'
                    ? 1.05
                    : 1.0;
            const weight =
              landmarkBase *
              lateDawnPlazaBoost *
              plazaPhaseMult *
              plazaTraitMult *
              distanceWeight(curX, curZ, front.row, front.col) *
              novelty;

            const cand = allocCandidate();
            cand.kind = 'SCENIC';
            cand.destRow = front.row;
            cand.destCol = front.col;
            cand.weight = weight;
            cand.hasLookAt = true;
            cand.lookAtX = bCx;
            cand.lookAtZ = bCz;
            cand.poiMemoryKey = poiKey;
            cand.intentLabel =
              b.type === 'TOWN_HALL'
                ? isMayor
                  ? 'Checking Town Hall square'
                  : 'Visiting Town Hall plaza'
                : b.type === 'BAKERY'
                  ? 'Smelling fresh bread'
                  : b.type === 'SMOKEHOUSE'
                    ? 'Passing the Smokehouse'
                    : 'Strolling past the cottages';
          }
        }
      }
    } else if (isMayor && (isDay || isDawn) && !isNightOrDusk && isBuildingOperational(b)) {
      scratchCivicBuildings.push(b);
    }

    // 8a-well. Pleasant village-square Town Well landmark stroll (`>= 1.5u` outer ring so well curb stays clear)
    if (tile.terrain === 'GRASS' && b.type === 'TOWN_WELL' && isBuildingOperational(b)) {
      const bCx = (b.microCol + buildingFootprintWidth(b) * 0.5) * CELL_WORLD_SIZE;
      const bCz = (b.microRow + buildingFootprintHeight(b) * 0.5) * CELL_WORLD_SIZE;
      const centerR = Math.floor(bCz / CELL_WORLD_SIZE);
      const centerC = Math.floor(bCx / CELL_WORLD_SIZE);
      let wellSpotR = -1;
      let wellSpotC = -1;
      const startIdx = (rollSeed + i * 23) & 7;
      const ringOffsets: readonly [number, number][] = [
        [4, 0],
        [4, 2],
        [0, 4],
        [-4, 2],
        [-4, 0],
        [-4, -2],
        [0, -4],
        [4, -2],
      ];
      for (let k = 0; k < ringOffsets.length; k += 1) {
        const off = ringOffsets[(startIdx + k) % ringOffsets.length]!;
        const cr = centerR + off[0];
        const cc = centerC + off[1];
        const wx = (cc + 0.5) * CELL_WORLD_SIZE;
        const wz = (cr + 0.5) * CELL_WORLD_SIZE;
        if (Math.hypot(wx - bCx, wz - bCz) >= 1.5 && isWalkableForVillager(state, cr, cc)) {
          wellSpotR = cr;
          wellSpotC = cc;
          break;
        }
      }
      if (wellSpotR >= 0) {
        const poiKey = `SCENIC:well_${b.id}`;
        const novelty = getMemoryNoveltyMultiplier(memory, poiKey);
        const weight =
          1.2 *
          plazaPhaseMult *
          plazaTraitMult *
          distanceWeight(curX, curZ, wellSpotR, wellSpotC) *
          novelty;
        const cand = allocCandidate();
        cand.kind = 'SCENIC';
        cand.destRow = wellSpotR;
        cand.destCol = wellSpotC;
        cand.weight = weight;
        cand.hasLookAt = true;
        cand.lookAtX = bCx;
        cand.lookAtZ = bCz;
        cand.poiMemoryKey = poiKey;
        cand.intentLabel = 'Strolling by the Town Well';
      }
    }

    // 8b. Watch Work (`WATCH_WORK`): scaffolds, busy workshops, lively livestock pens
    if (canWatchWork && b.type !== 'TOWN_HALL' && b.type !== 'COTTAGE' && b.type !== 'TOWN_WELL') {
      if (watchedBuildingIds.has(b.id)) continue;

      const isScaffold = b.isUnderConstruction;
      const isLivelyPen =
        isLivestockBuildingType(b.type) && (b.livestock?.animals.length ?? 0) > 0;
      const isBusyWork =
        !isScaffold && b.assignedWorkers > 0 && !isBuildingWorkerPaused(state, b);
      if (!isScaffold && !isLivelyPen && !isBusyWork) continue;

      const spot = getBuildingSpectatorSpot(state, b);
      if (!spot) continue;
      const sr = Math.floor(spot.z / CELL_WORLD_SIZE);
      const sc = Math.floor(spot.x / CELL_WORLD_SIZE);
      if (!isWalkableForVillager(state, sr, sc)) continue;

      const poiKey = `WATCH_WORK:${b.id}`;
      const novelty = getMemoryNoveltyMultiplier(memory, poiKey);
      const rawPriority = isScaffold ? 2.4 : isLivelyPen ? 1.55 : 1.3;
      const penNatureBonus = isLivelyPen
        ? traitMultiplier(temperament, secondaryTrait, 'NATURE_LOVER', 1.35)
        : 1.0;
      const mayorInspectBonus = isMayor ? 1.35 : 1.0;

      const lateDawnWatchBoost = isLateDawn ? 1.6 : 1.0;
      const weight =
        1.5 *
        rawPriority *
        lateDawnWatchBoost *
        watchTraitMult *
        penNatureBonus *
        mayorInspectBonus *
        distanceWeight(curX, curZ, sr, sc) *
        novelty;

      const cand = allocCandidate();
      cand.kind = 'WATCH_WORK';
      cand.destRow = sr;
      cand.destCol = sc;
      cand.weight = weight;
      cand.hasLookAt = true;
      cand.lookAtX = spot.lookX;
      cand.lookAtZ = spot.lookZ;
      cand.watchBuildingId = b.id;
      cand.poiMemoryKey = poiKey;
      cand.intentLabel = isScaffold
        ? 'Watching the builders'
        : isLivelyPen
          ? 'Admiring the livestock'
          : isMayor
            ? `Inspecting the ${BUILDING_DEFINITIONS[b.type].displayName}`
            : `Watching the ${BUILDING_DEFINITIONS[b.type].displayName}`;
      watchCount += 1;
    }
  }

  // Soft crowding normalization across many active workshops while preserving exact trait ratios
  if (watchCount > 1) {
    const watchScale = 1 / Math.sqrt(watchCount);
    for (let i = watchStartIdx; i < candidateCount; i += 1) {
      const c = candidatePool[i]!;
      if (c.kind === 'WATCH_WORK') {
        c.weight *= watchScale;
      }
    }
  }

  // Mayor daytime civic inspection of depots/granaries/farms (up to 2 sampled stops)
  if (isMayor && scratchCivicBuildings.length > 0) {
    const sampleCount = Math.min(2, scratchCivicBuildings.length);
    for (let k = 0; k < sampleCount; k += 1) {
      const b = scratchCivicBuildings[(Math.abs(rollSeed) + k * 5) % scratchCivicBuildings.length]!;
      const front = findBuildingPickupCoord(state, b);
      if (!isWalkableForVillager(state, front.row, front.col)) continue;

      const poiKey = `SCENIC:inspect_${b.id}`;
      const novelty = getMemoryNoveltyMultiplier(memory, poiKey);
      const bCx = (b.microCol + buildingFootprintWidth(b) * 0.5) * CELL_WORLD_SIZE;
      const bCz = (b.microRow + buildingFootprintHeight(b) * 0.5) * CELL_WORLD_SIZE;

      const cand = allocCandidate();
      cand.kind = 'SCENIC';
      cand.destRow = front.row;
      cand.destCol = front.col;
      cand.weight = 1.65 * distanceWeight(curX, curZ, front.row, front.col) * novelty;
      cand.hasLookAt = true;
      cand.lookAtX = bCx;
      cand.lookAtZ = bCz;
      cand.poiMemoryKey = poiKey;
      cand.intentLabel = `Inspecting the ${BUILDING_DEFINITIONS[b.type].displayName}`;
    }
  }

  // --------------------------------------------------------------------------
  // 9. BROWSE TRAVELING CART (`BROWSE_CART`)
  // Daytime / Dawn while travelingMerchant & merchantAnchor exist, < 4 active browsers.
  // Boosted at DAWN (2.2x late dawn) and for CURIOUS / SOCIAL.
  // --------------------------------------------------------------------------
  if (
    (isDay || isDawn) &&
    !isNightOrDusk &&
    state.travelingMerchant !== null &&
    state.travelingMerchant !== undefined &&
    merchantAnchor !== null &&
    activeBrowsersCount < 4
  ) {
    const cartSpot = findBrowseCartSpot(
      state,
      bounds,
      merchantAnchor.x,
      merchantAnchor.z,
      rollSeed,
      claimedCartCells,
    );
    if (cartSpot) {
      const poiKey = 'BROWSE_CART:merchant';
      const novelty = getMemoryNoveltyMultiplier(memory, poiKey);
      const phaseMult = isLateDawn ? 2.2 : isDawn ? 1.6 : 1.05;
      const traitM =
        traitMultiplier(temperament, secondaryTrait, 'CURIOUS', 1.85) *
        traitMultiplier(temperament, secondaryTrait, 'SOCIAL', 1.65);
      const chronoM = isDawn && chronotype === 'EARLY_BIRD' ? 1.2 : 1.0;

      const cand = allocCandidate();
      cand.kind = 'BROWSE_CART';
      cand.destRow = cartSpot.row;
      cand.destCol = cartSpot.col;
      cand.weight =
        2.5 *
        phaseMult *
        traitM *
        chronoM *
        distanceWeight(curX, curZ, cartSpot.row, cartSpot.col) *
        novelty;
      cand.hasLookAt = true;
      cand.lookAtX = merchantAnchor.x;
      cand.lookAtZ = merchantAnchor.z;
      cand.poiMemoryKey = poiKey;
      cand.intentLabel = 'Browsing the Seed Wagon';
    }
  }

  // --------------------------------------------------------------------------
  // 10. ROAD STROLLS (`DIRT_PATH` / `COBBLE_PATH`) & OPEN MEADOW FALLBACK
  // Boosted for BRISK & SOCIAL.
  // --------------------------------------------------------------------------
  if (scratchRoadKeys.length > 0) {
    const sampleCount = Math.min(8, scratchRoadKeys.length);
    const roadPhase = isDay ? 1.15 : isDawn ? 1.0 : isDusk ? 0.85 : 0.45;
    const roadTrait =
      traitMultiplier(temperament, secondaryTrait, 'BRISK', 1.8) *
      traitMultiplier(temperament, secondaryTrait, 'SOCIAL', 1.3);
    const roadChrono = isNight && chronotype === 'NIGHT_OWL' ? 1.45 : 1.0;
    const roadSplit = 1 / Math.max(1, Math.min(3.5, sampleCount * 0.45));

    for (let k = 0; k < sampleCount; k += 1) {
      const key = scratchRoadKeys[(Math.abs(rollSeed) + k * 7) % scratchRoadKeys.length]!;
      const coord = parsePathKeyCoords(key);
      if (!coord || !isWalkableForVillager(state, coord.row, coord.col)) continue;

      const pType = state.paths[key];
      const cobbleBonus = pType === 'COBBLE_PATH' ? 1.15 : 1.0;
      const poiKey = `SCENIC:road_${Math.floor(coord.row / 4)}_${Math.floor(coord.col / 4)}`;
      const novelty = getMemoryNoveltyMultiplier(memory, poiKey);

      const cand = allocCandidate();
      cand.kind = 'SCENIC';
      cand.destRow = coord.row;
      cand.destCol = coord.col;
      cand.weight =
        1.75 *
        cobbleBonus *
        roadPhase *
        roadTrait *
        roadChrono *
        roadSplit *
        distanceWeight(curX, curZ, coord.row, coord.col) *
        novelty;
      cand.poiMemoryKey = poiKey;
      cand.intentLabel =
        pType === 'COBBLE_PATH' ? 'Strolling the cobble lane' : 'Walking the village path';
    }
  }

  // Open meadow fallback so villagers always have pleasant destinations in sparse towns
  if (candidateCount < 3) {
    const spanR = Math.max(1, bounds.grassMaxMicroRow - bounds.grassMinMicroRow + 1);
    const spanC = Math.max(1, bounds.grassMaxMicroCol - bounds.grassMinMicroCol + 1);
    for (let tries = 0; tries < 12; tries += 1) {
      const r =
        bounds.grassMinMicroRow +
        Math.floor(deterministicUnit(rollSeed + tries, tries, 311) * spanR);
      const c =
        bounds.grassMinMicroCol +
        Math.floor(deterministicUnit(tries, rollSeed + tries, 419) * spanC);
      if (!isWalkableForVillager(state, r, c)) continue;

      const poiKey = `SCENIC:meadow_${Math.floor(r / 4)}_${Math.floor(c / 4)}`;
      const novelty = getMemoryNoveltyMultiplier(memory, poiKey);

      const cand = allocCandidate();
      cand.kind = 'SCENIC';
      cand.destRow = r;
      cand.destCol = c;
      cand.weight =
        (effectiveNightOrDusk ? 0.45 : 0.75) *
        distanceWeight(curX, curZ, r, c) *
        novelty;
      cand.poiMemoryKey = poiKey;
      cand.intentLabel = 'Strolling the meadow';
      if (candidateCount >= 4) break;
    }
  }

  if (candidateCount === 0) {
    resetScratchBuffers();
    return null;
  }

  // Optional neighborhood soft tether (used by off-duty Haulers so they stay near their depot district)
  if (tetherAnchor && tetherAnchor.softRadius > 0) {
    for (let i = 0; i < candidateCount; i += 1) {
      const c = candidatePool[i]!;
      const cx = (c.destCol + 0.5) * CELL_WORLD_SIZE;
      const cz = (c.destRow + 0.5) * CELL_WORLD_SIZE;
      const d = Math.hypot(cx - tetherAnchor.x, cz - tetherAnchor.z);
      if (d > tetherAnchor.softRadius) {
        c.weight *= 0.25;
      }
    }
  }

  // --------------------------------------------------------------------------
  // WEIGHTED DETERMINISTIC UTILITY ROLL
  // --------------------------------------------------------------------------
  let totalWeight = 0;
  for (let i = 0; i < candidateCount; i += 1) {
    const w = candidatePool[i]!.weight;
    if (w > 0 && Number.isFinite(w)) {
      totalWeight += w;
    }
  }
  if (totalWeight <= 1e-6) {
    const fallbackResult = materializeCandidate(candidatePool[0]!);
    resetScratchBuffers();
    return fallbackResult;
  }

  let pick =
    deterministicUnit(rollSeed, Math.floor(curX * 13 + curZ * 17), 881) * totalWeight;
  let chosenIdx = candidateCount - 1;
  for (let i = 0; i < candidateCount; i += 1) {
    const w = candidatePool[i]!.weight;
    if (!(w > 0 && Number.isFinite(w))) continue;
    pick -= w;
    if (pick <= 0) {
      chosenIdx = i;
      break;
    }
  }

  const result = materializeCandidate(candidatePool[chosenIdx]!);
  resetScratchBuffers();
  return result;
}
