import {
  extractMerchantTownContext,
  generateTravelingMerchantVisit,
  spawnInitialNatureFinds,
} from './activePlay';
import {
  CELL_WORLD_SIZE,
  DAY_DURATION_SECONDS,
  DEFAULT_START_WORLD_CLOCK_SECONDS,
  DEFAULT_WORLD_SEED,
  GROUND_OBSTACLE_SPECS,
  OBSTACLE_REGROWTH_TARGET_DENSITY,
  POND_MAX_FISH,
  POND_SIZE_SPECS,
  STARTING_INVENTORY,
  STARTING_PANTRY_RATIONS,
  STARTING_SEED_POUCH,
  SUBDIVISIONS_PER_PLOT,
  TOWN_HALL_START_COL,
  TOWN_HALL_START_ROW,
  TREE_REGROWTH_CLEARANCE_CELLS,
  TREE_REGROWTH_TARGET_DENSITY,
} from './constants';
import {
  buildingFootprintHeight,
  buildingFootprintWidth,
  pathKey,
} from './coords';
import {
  isTwoByOnePathType,
  pathFootprintHeight,
  pathFootprintWidth,
} from './pathfinding';
import type {
  GridCoord,
  GridTile,
  GroundObstacle,
  GroundObstacleKind,
  MapSector,
  NaturalPond,
  PathType,
  PlacedBuilding,
  PondShapeProfile,
  PondSize,
  TerrainType,
  TownState,
  TreeGrowthStage,
  TreeSpecies,
  WildTree,
} from './types';

/**
 * Minimum micro-cell buffer between any natural pond cell and the outer
 * southern / eastern wooden border fence (`1.5u` clean bank margin).
 */
export const POND_CLIFF_EDGE_BUFFER_CELLS = 3;

/**
 * Minimum micro-cell buffer between any natural pond cell and the inner
 * NE / NW forest rim border (`1.0u` clean bank margin).
 */
export const POND_HILLSIDE_BUFFER_CELLS = 2;

/** Minimum Euclidean distance (micro-cells) from Town Hall center for ponds. */
export const POND_TOWN_HALL_CLEARANCE_CELLS = 8;

/** Maximum simultaneous procedural natural ponds across the full `12×12` island. */
export const MAX_ISLAND_PONDS = 6;

/** Probability (`65%`) of spawning 1 new procedural pond on town creation & each TH expansion. */
export const EXPANSION_POND_SPAWN_CHANCE = 0.65;

/**
 * Progressive island grass grid dimension across Town Hall Levels 1..10 (`+1` plot per TH upgrade)
 * paired with the L-shaped single-row outer hillside rim (`RIM_QUARRY_TO_CAMP_RATIO = 2:3`, `40%` ROCK / `60%` FOREST):
 * - TH1:   3×3 grass (  9 plots) +  7 rim ( 4F /  3R) =  16 plots (micro 10..49)
 * - TH2:   4×4 grass ( 16 plots) +  9 rim ( 5F /  4R) =  25 plots (micro 10..59)
 * - TH3:   5×5 grass ( 25 plots) + 11 rim ( 7F /  4R) =  36 plots (micro 10..69)
 * - TH4:   6×6 grass ( 36 plots) + 13 rim ( 8F /  5R) =  49 plots (micro 10..79)
 * - TH5:   7×7 grass ( 49 plots) + 15 rim ( 9F /  6R) =  64 plots (micro 10..89)
 * - TH6:   8×8 grass ( 64 plots) + 17 rim (10F /  7R) =  81 plots (micro 10..99)
 * - TH7:   9×9 grass ( 81 plots) + 19 rim (11F /  8R) = 100 plots (micro 10..109)
 * - TH8:  10×10 grass (100 plots) + 21 rim (13F /  8R) = 121 plots (micro 10..119)
 * - TH9:  11×11 grass (121 plots) + 23 rim (14F /  9R) = 144 plots (micro 10..129)
 * - TH10: 12×12 grass (144 plots) + 25 rim (15F / 10R) = 169 plots (micro 10..139)
 */
const GRASS_SIZE_BY_TH: readonly number[] = [
  0, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12,
];

export function grassSizeForLevel(townHallLevel: number): number {
  const lv = Math.max(1, Math.min(10, Math.floor(townHallLevel)));
  return GRASS_SIZE_BY_TH[lv] ?? 12;
}

/**
 * Target Quarry (`ROCK`) to Logging Camp (`FOREST`) plot ratio along the single
 * L-shaped outer hillside rim (`2 : 3`, i.e. `40%` ROCK and `60%` FOREST).
 * - TH1 ( 7 rim): 3 ROCK / 4 FOREST
 * - TH2 ( 9 rim): 4 ROCK / 5 FOREST
 * - TH3 (11 rim): 4 ROCK / 7 FOREST
 * - TH4 (13 rim): 5 ROCK / 8 FOREST
 * - TH5 (15 rim): 6 ROCK / 9 FOREST
 * - TH6 (17 rim): 7 ROCK / 10 FOREST
 * - TH7 (19 rim): 8 ROCK / 11 FOREST
 * - TH8 (21 rim): 8 ROCK / 13 FOREST
 * - TH9 (23 rim): 9 ROCK / 14 FOREST
 * - TH10(25 rim): 10 ROCK / 15 FOREST
 */
export const RIM_QUARRY_TO_CAMP_RATIO = 2 / 3;

/** Target share (`2/5 = 40%`) of total outer-rim plots assigned to `ROCK` (Quarry). */
export const RIM_ROCK_SHARE =
  RIM_QUARRY_TO_CAMP_RATIO / (1 + RIM_QUARRY_TO_CAMP_RATIO);

/**
 * Returns `true` iff macro `(row, col)` belongs to the single allowed outer rim row
 * (`row === 1, col >= 1` or `col === 1, row >= 1`). Deeper forested rows (`row <= 0`
 * or `col <= 0`) are strictly forbidden.
 */
export function isOuterRimCoord(row: number, col: number): boolean {
  return (row === 1 && col >= 1) || (col === 1 && row >= 1);
}

/**
 * Computes the target number of `ROCK` (Quarry) plots for a single-row outer rim
 * containing `totalRimPlots` plots according to `RIM_QUARRY_TO_CAMP_RATIO` (`2:3`, `40%` ROCK).
 *
 * Across TH1..TH10 (`7, 9, 11, 13, 15, 17, 19, 21, 23, 25` rim plots):
 * - TH1  ( 7 rim):  3 ROCK /  4 FOREST
 * - TH2  ( 9 rim):  4 ROCK /  5 FOREST
 * - TH3  (11 rim):  4 ROCK /  7 FOREST
 * - TH4  (13 rim):  5 ROCK /  8 FOREST
 * - TH5  (15 rim):  6 ROCK /  9 FOREST
 * - TH6  (17 rim):  7 ROCK / 10 FOREST
 * - TH7  (19 rim):  8 ROCK / 11 FOREST
 * - TH8  (21 rim):  8 ROCK / 13 FOREST
 * - TH9  (23 rim):  9 ROCK / 14 FOREST
 * - TH10 (25 rim): 10 ROCK / 15 FOREST
 */
export function targetRockCountForRimPlots(totalRimPlots: number): number {
  if (totalRimPlots <= 0) return 0;
  return Math.max(
    1,
    Math.min(totalRimPlots, Math.round(totalRimPlots * RIM_ROCK_SHARE)),
  );
}

interface RimSlotCoord {
  readonly row: number;
  readonly col: number;
  readonly sector: MapSector;
}

/**
 * Assigns `ROCK` (Quarry) vs `FOREST` (Logging Camp) terrain for newly added plots
 * along the single outer rim row, dynamically calculating the needed `ROCK` count
 * from `RIM_QUARRY_TO_CAMP_RATIO` against all existing rim plots while balancing
 * NE/NW wings and avoiding adjacent rock clusters.
 */
export function assignNewRimPlotTerrains(
  existingRimTiles: readonly GridTile[],
  newRimCoords: readonly RimSlotCoord[],
  worldSeed: number,
  expansionStep: number,
): GridTile[] {
  if (newRimCoords.length === 0) return [];

  const validExisting = existingRimTiles.filter((t) =>
    isOuterRimCoord(t.row, t.col),
  );
  const assigned = new Map<string, TerrainType>();
  let existingRock = 0;
  let neRock = 0;
  let nwRock = 0;

  for (const t of validExisting) {
    assigned.set(`${t.row}_${t.col}`, t.terrain);
    if (t.terrain === 'ROCK') {
      existingRock += 1;
      if (t.row === 1 && t.col >= 2) neRock += 1;
      else if (t.col === 1 && t.row >= 2) nwRock += 1;
    }
  }

  const totalRim = validExisting.length + newRimCoords.length;
  const rocksNeeded = Math.max(
    0,
    Math.min(
      newRimCoords.length,
      targetRockCountForRimPlots(totalRim) - existingRock,
    ),
  );

  const resultTerrain = new Map<string, TerrainType>();
  for (const coord of newRimCoords) {
    const k = `${coord.row}_${coord.col}`;
    resultTerrain.set(k, 'FOREST');
    assigned.set(k, 'FOREST');
  }

  const adjacentRockCount = (r: number, c: number): number => {
    let adj = 0;
    if (r === 1 && c >= 2) {
      if (assigned.get(`1_${c - 1}`) === 'ROCK') adj += 1;
      if (assigned.get(`1_${c + 1}`) === 'ROCK') adj += 1;
    } else if (c === 1 && r >= 2) {
      if (assigned.get(`${r - 1}_1`) === 'ROCK') adj += 1;
      if (assigned.get(`${r + 1}_1`) === 'ROCK') adj += 1;
    }
    return adj;
  };

  const hasRockAtDistance2 = (r: number, c: number): boolean => {
    if (r === 1 && c >= 2) {
      return (
        assigned.get(`1_${c - 2}`) === 'ROCK' ||
        assigned.get(`1_${c + 2}`) === 'ROCK'
      );
    }
    if (c === 1 && r >= 2) {
      return (
        assigned.get(`${r - 2}_1`) === 'ROCK' ||
        assigned.get(`${r + 2}_1`) === 'ROCK'
      );
    }
    return false;
  };

  for (let pick = 0; pick < rocksNeeded; pick += 1) {
    const remaining = newRimCoords.filter(
      (coord) => resultTerrain.get(`${coord.row}_${coord.col}`) === 'FOREST',
    );
    if (remaining.length === 0) break;

    const nonCorner = remaining.filter(
      (coord) => !(coord.row === 1 && coord.col === 1),
    );
    const pool = nonCorner.length > 0 ? nonCorner : remaining;

    let best: RimSlotCoord = pool[0]!;
    let bestScore = Number.NEGATIVE_INFINITY;

    for (const cand of pool) {
      const isNE = cand.row === 1 && cand.col >= 2;
      const wingRocks = isNE ? neRock : nwRock;
      const otherWingRocks = isNE ? nwRock : neRock;

      let score = 0;
      if (wingRocks < otherWingRocks) score += 1000;
      else if (wingRocks > otherWingRocks) score -= 1000;

      score -= adjacentRockCount(cand.row, cand.col) * 200;
      if (!hasRockAtDistance2(cand.row, cand.col)) score += 15;

      const tieBreak = deterministicUnit32(
        cand.row,
        cand.col,
        (worldSeed ^
          Math.imul(expansionStep, 7919) ^
          Math.imul(pick + 1, 104729)) >>>
          0,
      );
      score += tieBreak;

      if (score > bestScore) {
        bestScore = score;
        best = cand;
      }
    }

    const bestKey = `${best.row}_${best.col}`;
    resultTerrain.set(bestKey, 'ROCK');
    assigned.set(bestKey, 'ROCK');
    if (best.row === 1 && best.col >= 2) neRock += 1;
    else if (best.col === 1 && best.row >= 2) nwRock += 1;
  }

  return newRimCoords.map((coord) => ({
    row: coord.row,
    col: coord.col,
    terrain: resultTerrain.get(`${coord.row}_${coord.col}`) ?? 'FOREST',
    sector: coord.sector,
    building: null,
  }));
}

function generateInitialTh1BaseTiles(worldSeed: number): GridTile[] {
  const maxGrass = 1 + grassSizeForLevel(1); // 7 (6×6 grass: 2..7)
  const tiles: GridTile[] = [];

  // 1. Grassy Town Meadow (rows 2..7, cols 2..7)
  for (let r = 2; r <= maxGrass; r += 1) {
    for (let c = 2; c <= maxGrass; c += 1) {
      tiles.push({
        row: r,
        col: c,
        terrain: 'GRASS',
        sector: 'CENTER_TOWN',
        building: null,
      });
    }
  }

  // 2. Single Outer Forest / Rock Hillside Rim (strictly row 1 & col 1 only)
  const initialRimCoords: RimSlotCoord[] = [];
  for (let c = 1; c <= maxGrass; c += 1) {
    initialRimCoords.push({
      row: 1,
      col: c,
      sector: c === 1 ? 'NORTHWEST_FOREST' : 'NORTHEAST_FOREST',
    });
  }
  for (let r = 2; r <= maxGrass; r += 1) {
    initialRimCoords.push({
      row: r,
      col: 1,
      sector: 'NORTHWEST_FOREST',
    });
  }

  tiles.push(...assignNewRimPlotTerrains([], initialRimCoords, worldSeed, 1));
  return tiles;
}

/**
 * Generates the base terrain layout for a given Town Hall level (`1..10`) using
 * ratio-calculated Quarry-to-Camp spawning along the single outer rim row
 * (`row === 1` and `col === 1` only — never deeper forested rows).
 */
export function generateBaseTilesForLevel(
  townHallLevel: number,
  worldSeed = DEFAULT_WORLD_SEED,
): GridTile[] {
  const th1Tiles = generateInitialTh1BaseTiles(worldSeed >>> 0);
  const lv = Math.max(1, Math.min(10, Math.floor(townHallLevel)));
  if (lv <= 1) return th1Tiles;
  return expandTilesForLevel(th1Tiles, lv, worldSeed >>> 0);
}

/**
 * Expands `currentTiles` ring-by-ring up to `newLevel`, preserving every existing
 * tile untouched and extending ONLY the single outer rim row at its ends
 * `(1, ringMax)` and `(ringMax, 1)` using ratio-calculated Quarry-to-Camp spawning.
 */
export function expandTilesForLevel(
  currentTiles: readonly GridTile[],
  newLevel: number,
  worldSeed = DEFAULT_WORLD_SEED,
): GridTile[] {
  const seed = worldSeed >>> 0;
  if (currentTiles.length === 0) {
    return generateBaseTilesForLevel(newLevel, seed);
  }

  const targetMax = 1 + grassSizeForLevel(newLevel);
  const tiles: GridTile[] = [...currentTiles];
  const existingKeys = new Set<string>();
  let currentMax = 1 + grassSizeForLevel(1);

  for (const t of tiles) {
    existingKeys.add(`${t.row}_${t.col}`);
    if (t.row > currentMax) currentMax = t.row;
    if (t.col > currentMax) currentMax = t.col;
  }

  for (let ringMax = currentMax + 1; ringMax <= targetMax; ringMax += 1) {
    // 1. Add newly unlocked outer L-strip of buildable GRASS
    for (let c = 2; c <= ringMax; c += 1) {
      const k = `${ringMax}_${c}`;
      if (!existingKeys.has(k)) {
        existingKeys.add(k);
        tiles.push({
          row: ringMax,
          col: c,
          terrain: 'GRASS',
          sector: 'CENTER_TOWN',
          building: null,
        });
      }
    }
    for (let r = 2; r < ringMax; r += 1) {
      const k = `${r}_${ringMax}`;
      if (!existingKeys.has(k)) {
        existingKeys.add(k);
        tiles.push({
          row: r,
          col: ringMax,
          terrain: 'GRASS',
          sector: 'CENTER_TOWN',
          building: null,
        });
      }
    }

    // 2. Extend ONLY the single outer rim row in-row at its two ends (never deeper rows)
    const newRimCoords: RimSlotCoord[] = [];
    if (!existingKeys.has(`1_${ringMax}`)) {
      newRimCoords.push({ row: 1, col: ringMax, sector: 'NORTHEAST_FOREST' });
    }
    if (!existingKeys.has(`${ringMax}_1`)) {
      newRimCoords.push({ row: ringMax, col: 1, sector: 'NORTHWEST_FOREST' });
    }

    if (newRimCoords.length > 0) {
      const existingRimTiles = tiles.filter((t) => isOuterRimCoord(t.row, t.col));
      const newRimTiles = assignNewRimPlotTerrains(
        existingRimTiles,
        newRimCoords,
        seed,
        ringMax,
      );
      for (const rt of newRimTiles) {
        existingKeys.add(`${rt.row}_${rt.col}`);
        tiles.push(rt);
      }
    }
  }

  return tiles;
}

export function deterministicHash32(a: number, b: number, salt = 0): number {
  let x =
    (Math.imul(a | 0, 374761393) ^
      Math.imul(b | 0, 668265263) ^
      Math.imul(salt | 0, 1442695041)) >>>
    0;
  x = Math.imul(x ^ (x >>> 13), 1274126177) >>> 0;
  return (x ^ (x >>> 16)) >>> 0;
}

export function deterministicUnit32(a: number, b: number, salt = 0): number {
  return (deterministicHash32(a, b, salt) % 100_000) / 100_000;
}

function smoothNoise2D(
  r: number,
  c: number,
  scale: number,
  salt: number,
): number {
  const fr = r / scale;
  const fc = c / scale;
  const r0 = Math.floor(fr);
  const c0 = Math.floor(fc);
  const tr = fr - r0;
  const tc = fc - c0;
  const ur = tr * tr * (3 - 2 * tr);
  const uc = tc * tc * (3 - 2 * tc);

  const v00 = deterministicUnit32(r0, c0, salt);
  const v10 = deterministicUnit32(r0 + 1, c0, salt);
  const v01 = deterministicUnit32(r0, c0 + 1, salt);
  const v11 = deterministicUnit32(r0 + 1, c0 + 1, salt);

  const a = v00 + (v10 - v00) * ur;
  const b = v01 + (v11 - v01) * ur;
  return a + (b - a) * uc;
}

/**
 * Verifies that every cell of a candidate pond lies strictly inside buildable GRASS
 * with at least `cliffEdgeBuffer` micro-cells of meadow remaining before the outer
 * southern/eastern floating-island cliffs, and `hillsideBuffer` micro-cells away from
 * the NE/NW sloping hillside toe.
 */
export function isPondWithinInlandSafeBuffer(
  cells: readonly (readonly [number, number] | GridCoord)[],
  allTiles: readonly GridTile[],
  cliffEdgeBuffer = POND_CLIFF_EDGE_BUFFER_CELLS,
  hillsideBuffer = POND_HILLSIDE_BUFFER_CELLS,
): boolean {
  if (cells.length === 0) return false;

  const grassPlotSet = new Set<string>();
  let minGrassMacroRow = Infinity;
  let maxGrassMacroRow = -Infinity;
  let minGrassMacroCol = Infinity;
  let maxGrassMacroCol = -Infinity;

  for (const t of allTiles) {
    if (t.terrain !== 'GRASS') continue;
    grassPlotSet.add(`${t.row}_${t.col}`);
    if (t.row < minGrassMacroRow) minGrassMacroRow = t.row;
    if (t.row > maxGrassMacroRow) maxGrassMacroRow = t.row;
    if (t.col < minGrassMacroCol) minGrassMacroCol = t.col;
    if (t.col > maxGrassMacroCol) maxGrassMacroCol = t.col;
  }

  if (!Number.isFinite(minGrassMacroRow)) return false;

  const minSafeRow = minGrassMacroRow * SUBDIVISIONS_PER_PLOT + hillsideBuffer;
  const minSafeCol = minGrassMacroCol * SUBDIVISIONS_PER_PLOT + hillsideBuffer;
  const maxSafeRow =
    (maxGrassMacroRow + 1) * SUBDIVISIONS_PER_PLOT - 1 - cliffEdgeBuffer;
  const maxSafeCol =
    (maxGrassMacroCol + 1) * SUBDIVISIONS_PER_PLOT - 1 - cliffEdgeBuffer;

  for (const rawCell of cells) {
    const r = Array.isArray(rawCell) ? rawCell[0] : (rawCell as GridCoord).row;
    const c = Array.isArray(rawCell) ? rawCell[1] : (rawCell as GridCoord).col;
    if (r < minSafeRow || c < minSafeCol || r > maxSafeRow || c > maxSafeCol) {
      return false;
    }

    const checkCoords: readonly [number, number][] = [
      [r, c],
      [r + cliffEdgeBuffer, c],
      [r, c + cliffEdgeBuffer],
      [r + cliffEdgeBuffer, c + cliffEdgeBuffer],
    ];
    for (const [cr, cc] of checkCoords) {
      const macroR = Math.floor(cr / SUBDIVISIONS_PER_PLOT);
      const macroC = Math.floor(cc / SUBDIVISIONS_PER_PLOT);
      if (!grassPlotSet.has(`${macroR}_${macroC}`)) return false;
    }
  }

  return true;
}

/**
 * Weighted deterministic roll choosing a pond size tier:
 * - `SMALL`  (58%, most likely)
 * - `MEDIUM` (32%, somewhat likely)
 * - `LARGE`  (10%, rare)
 */
export function rollWeightedPondSize(
  worldSeed: number,
  pondSerial: number,
  salt = 0,
): PondSize {
  const u = deterministicUnit32(
    worldSeed,
    pondSerial * 97 + 13,
    (0x51f15e5 ^ salt) >>> 0,
  );
  const smallCut = POND_SIZE_SPECS.SMALL.spawnWeight;
  const medCut = smallCut + POND_SIZE_SPECS.MEDIUM.spawnWeight;
  if (u < smallCut) return 'SMALL';
  if (u < medCut) return 'MEDIUM';
  return 'LARGE';
}

/**
 * Evaluates the continuous organic-circular radius `R(θ)` (in world units) at polar
 * angle `localAngle` in the pond's rotated local frame.
 * Combines 4 seeded low-frequency Fourier harmonics (`2θ..5θ`) with a gentle natural
 * cove indentation so every pond reads clearly circular yet uniquely hand-sculpted
 * (zero grid-staircase blobs and zero fake geometric circles).
 */
export function evaluatePondOrganicRadius(
  shape: PondShapeProfile,
  localAngle: number,
): number {
  const s = shape.shapeSeed >>> 0;
  const u = (k: number): number => deterministicUnit32(s, k, 7309);

  const a2 = 0.022 + u(1) * 0.046;
  const p2 = u(2) * Math.PI * 2;
  const a3 = 0.016 + u(3) * 0.032;
  const p3 = u(4) * Math.PI * 2;
  const a4 = 0.010 + u(5) * 0.022;
  const p4 = u(6) * Math.PI * 2;
  const a5 = 0.005 + u(7) * 0.013;
  const p5 = u(8) * Math.PI * 2;

  // One gentle asymmetric sheltered bay/cove (subtle on Medium/Large, whisper on Small)
  const coveAngle = u(9) * Math.PI * 2;
  const coveDepth =
    shape.baseRadius >= 2.0
      ? 0.042 + u(10) * 0.056
      : 0.012 + u(10) * 0.024;
  const coveWidth = 0.54 + u(11) * 0.24;
  const dAng = Math.atan2(
    Math.sin(localAngle - coveAngle),
    Math.cos(localAngle - coveAngle),
  );
  const cove = coveDepth * Math.exp(-(dAng * dAng) / (coveWidth * coveWidth));

  // Optional gentle secondary shoulder swell on Large ponds for natural shoreline interest
  const swellAngle = coveAngle + Math.PI * (0.68 + u(12) * 0.64);
  const swellAmp = shape.baseRadius >= 2.8 ? 0.024 + u(13) * 0.026 : 0;
  const dSwell = Math.atan2(
    Math.sin(localAngle - swellAngle),
    Math.cos(localAngle - swellAngle),
  );
  const swell = swellAmp * Math.exp(-(dSwell * dSwell) / 0.50);

  const rawMult =
    1 +
    a2 * Math.cos(2 * localAngle + p2) +
    a3 * Math.cos(3 * localAngle + p3) +
    a4 * Math.cos(4 * localAngle + p4) +
    a5 * Math.cos(5 * localAngle + p5) +
    swell -
    cove;

  const mult = Math.max(0.78, Math.min(1.20, rawMult));
  return shape.baseRadius * mult;
}

/**
 * Continuous normalized radial distance from the pond center:
 * - `< 1.0`: inside the water surface
 * - `= 1.0`: exact organic waterline contour
 * - `1.0 .. 1.38`: smooth sloping mossy/pebble bank rim meeting flat meadow `y = 0`
 */
export function evaluatePondNormalizedDist(
  shape: PondShapeProfile,
  wx: number,
  wz: number,
): number {
  const dx = wx - shape.centerX;
  const dz = wz - shape.centerZ;
  const cosR = Math.cos(shape.rotation);
  const sinR = Math.sin(shape.rotation);
  const lx = dx * cosR + dz * sinR;
  const lz = (-dx * sinR + dz * cosR) / Math.max(0.72, shape.aspect);
  const r = Math.hypot(lx, lz);
  if (r <= 1e-6) return 0;
  const theta = Math.atan2(lz, lx);
  const organicR = evaluatePondOrganicRadius(shape, theta);
  return r / Math.max(0.25, organicR);
}

/**
 * Rasterizes a continuous `PondShapeProfile` into a guaranteed 4-connected set of
 * `0.5u` subunit `GridCoord` cells matching the exact visual shoreline (`d <= 1.0`).
 */
export function rasterizePondShapeCells(shape: PondShapeProfile): GridCoord[] {
  const maxReach = shape.baseRadius * 1.28 / Math.max(0.72, shape.aspect) + CELL_WORLD_SIZE;
  const minR = Math.floor((shape.centerZ - maxReach) / CELL_WORLD_SIZE);
  const maxR = Math.ceil((shape.centerZ + maxReach) / CELL_WORLD_SIZE);
  const minC = Math.floor((shape.centerX - maxReach) / CELL_WORLD_SIZE);
  const maxC = Math.ceil((shape.centerX + maxReach) / CELL_WORLD_SIZE);

  const rawSet = new Set<string>();
  const rawCells: GridCoord[] = [];
  for (let r = minR; r <= maxR; r += 1) {
    const wz = (r + 0.5) * CELL_WORLD_SIZE;
    for (let c = minC; c <= maxC; c += 1) {
      const wx = (c + 0.5) * CELL_WORLD_SIZE;
      if (evaluatePondNormalizedDist(shape, wx, wz) <= 1.0) {
        const k = `${r}_${c}`;
        rawSet.add(k);
        rawCells.push({ row: r, col: c });
      }
    }
  }
  if (rawCells.length === 0) return [];

  // Keep the largest 4-connected component (protects against any single stray diagonal cell)
  const visited = new Set<string>();
  let bestComp: GridCoord[] = [];
  const orth: readonly (readonly [number, number])[] = [
    [-1, 0],
    [1, 0],
    [0, -1],
    [0, 1],
  ];

  for (const start of rawCells) {
    const sk = `${start.row}_${start.col}`;
    if (visited.has(sk)) continue;
    const comp: GridCoord[] = [];
    const queue: GridCoord[] = [start];
    visited.add(sk);
    let head = 0;
    while (head < queue.length) {
      const cur = queue[head++]!;
      comp.push(cur);
      for (const [dr, dc] of orth) {
        const nr = cur.row + dr;
        const nc = cur.col + dc;
        const nk = `${nr}_${nc}`;
        if (!visited.has(nk) && rawSet.has(nk)) {
          visited.add(nk);
          queue.push({ row: nr, col: nc });
        }
      }
    }
    if (comp.length > bestComp.length) {
      bestComp = comp;
    }
  }

  bestComp.sort((a, b) => (a.row !== b.row ? a.row - b.row : a.col - b.col));
  return bestComp;
}

/**
 * Verifies that built structures (buildings or placed paths/fences/props in `builtStructureSet`)
 * neither encroach within `structureBufferCells` of any pond cell NOR encompass/surround
 * the candidate pond area (`>= 5` of 8 surrounding compass sectors occupied within 5.0u).
 */
function isOpenFromBuiltStructuresForPond(
  shape: PondShapeProfile,
  cells: readonly GridCoord[],
  builtStructureSet: ReadonlySet<string>,
  structureBufferCells: number,
): boolean {
  if (builtStructureSet.size === 0) return true;

  // 1. Direct clearance halo around every pond cell
  for (let i = 0; i < cells.length; i += 1) {
    const cell = cells[i]!;
    for (let dr = -structureBufferCells; dr <= structureBufferCells; dr += 1) {
      for (let dc = -structureBufferCells; dc <= structureBufferCells; dc += 1) {
        if (dr * dr + dc * dc > structureBufferCells * structureBufferCells + 1) continue;
        if (builtStructureSet.has(`${cell.row + dr}_${cell.col + dc}`)) {
          return false;
        }
      }
    }
  }

  // 2. Surrounding enclosure check (8 compass sectors extending 5.0u beyond shoreline)
  const sectorMask = new Uint8Array(8);
  const scanOuterR = shape.baseRadius + 5.0;
  const minR = Math.floor((shape.centerZ - scanOuterR) / CELL_WORLD_SIZE);
  const maxR = Math.ceil((shape.centerZ + scanOuterR) / CELL_WORLD_SIZE);
  const minC = Math.floor((shape.centerX - scanOuterR) / CELL_WORLD_SIZE);
  const maxC = Math.ceil((shape.centerX + scanOuterR) / CELL_WORLD_SIZE);
  const scanOuterSq = scanOuterR * scanOuterR;

  for (let r = minR; r <= maxR; r += 1) {
    const wz = (r + 0.5) * CELL_WORLD_SIZE;
    const dz = wz - shape.centerZ;
    for (let c = minC; c <= maxC; c += 1) {
      if (!builtStructureSet.has(`${r}_${c}`)) continue;
      const wx = (c + 0.5) * CELL_WORLD_SIZE;
      const dx = wx - shape.centerX;
      if (dx * dx + dz * dz > scanOuterSq) continue;
      const ang = Math.atan2(dz, dx);
      const norm = ((ang + Math.PI) / (Math.PI * 2)) * 8;
      const sector = Math.min(7, Math.max(0, Math.floor(norm)));
      sectorMask[sector] = 1;
    }
  }

  let occupiedSectors = 0;
  for (let s = 0; s < 8; s += 1) occupiedSectors += sectorMask[s]!;
  return occupiedSectors < 5;
}

/**
 * Generates one seeded, circular-organic natural pond (`SMALL`, `MEDIUM`, or `LARGE`)
 * using weighted rarity (`58%` Small, `32%` Medium, `10%` Large) with graceful size fallback
 * when nearby built structures or map edges restrict open space. Strictly obeys cliff edge
 * (`>= 8`), north rim (`>= 4`), Town Hall (`>= 14`), built-structure encompassing clearance,
 * and existing-pond separation buffers.
 */
export function generateProceduralPond(params: {
  readonly anchorRegionGrassTiles: readonly GridTile[];
  readonly allTiles: readonly GridTile[];
  readonly existingPonds: readonly NaturalPond[];
  readonly blockedCellSet: ReadonlySet<string>;
  readonly noOverlapCellSet?: ReadonlySet<string>;
  readonly occupiedWildernessSet?: ReadonlySet<string>;
  readonly worldSeed: number;
  readonly pondSerial: number;
  readonly isExpansion?: boolean;
  readonly preferredSize?: PondSize;
  readonly strictSize?: boolean;
}): NaturalPond | null {
  const {
    anchorRegionGrassTiles,
    allTiles,
    existingPonds,
    blockedCellSet,
    noOverlapCellSet,
    occupiedWildernessSet,
    worldSeed,
    pondSerial,
    isExpansion = false,
    preferredSize,
    strictSize = false,
  } = params;

  const thCenterR =
    TOWN_HALL_START_ROW * SUBDIVISIONS_PER_PLOT + SUBDIVISIONS_PER_PLOT * 0.5;
  const thCenterC =
    TOWN_HALL_START_COL * SUBDIVISIONS_PER_PLOT + SUBDIVISIONS_PER_PLOT * 0.5;

  // Build pond separation buffer (4 subunits around existing ponds)
  const existingPondBuffer = new Set<string>();
  for (const pond of existingPonds) {
    for (const cell of pond.cells) {
      for (let dr = -4; dr <= 4; dr += 1) {
        for (let dc = -4; dc <= 4; dc += 1) {
          existingPondBuffer.add(`${cell.row + dr}_${cell.col + dc}`);
        }
      }
    }
  }

  // Light 1-cell clearance around open non-building lanes (e.g., starter South Gate lanes)
  // so pond water stays neatly off the lane without applying a 3-cell building wall halo
  const noOverlapMarginSet = new Set<string>();
  if (noOverlapCellSet && noOverlapCellSet.size > 0) {
    for (const rawKey of noOverlapCellSet) {
      const sep = rawKey.indexOf('_');
      if (sep <= 0) continue;
      const lr = Number(rawKey.slice(0, sep));
      const lc = Number(rawKey.slice(sep + 1));
      if (!Number.isInteger(lr) || !Number.isInteger(lc)) continue;
      for (let dr = -1; dr <= 1; dr += 1) {
        for (let dc = -1; dc <= 1; dc += 1) {
          noOverlapMarginSet.add(`${lr + dr}_${lc + dc}`);
        }
      }
    }
  }

  // Track newly unlocked grass plots so expansion ponds stay anchored along the new frontier
  const anchorMacroSet = new Set<string>();
  for (const tile of anchorRegionGrassTiles) {
    if (tile.terrain === 'GRASS') {
      anchorMacroSet.add(`${tile.row}_${tile.col}`);
    }
  }
  if (anchorMacroSet.size === 0) return null;

  // Compute safe inland grass bounds across all currently unlocked tiles
  let minGrassMacroRow = Infinity;
  let maxGrassMacroRow = -Infinity;
  let minGrassMacroCol = Infinity;
  let maxGrassMacroCol = -Infinity;
  for (const t of allTiles) {
    if (t.terrain !== 'GRASS') continue;
    if (t.row < minGrassMacroRow) minGrassMacroRow = t.row;
    if (t.row > maxGrassMacroRow) maxGrassMacroRow = t.row;
    if (t.col < minGrassMacroCol) minGrassMacroCol = t.col;
    if (t.col > maxGrassMacroCol) maxGrassMacroCol = t.col;
  }
  if (!Number.isFinite(minGrassMacroRow)) return null;

  const minSafeRow = minGrassMacroRow * SUBDIVISIONS_PER_PLOT + POND_HILLSIDE_BUFFER_CELLS;
  const minSafeCol = minGrassMacroCol * SUBDIVISIONS_PER_PLOT + POND_HILLSIDE_BUFFER_CELLS;
  const maxSafeRow =
    (maxGrassMacroRow + 1) * SUBDIVISIONS_PER_PLOT - 1 - POND_CLIFF_EDGE_BUFFER_CELLS;
  const maxSafeCol =
    (maxGrassMacroCol + 1) * SUBDIVISIONS_PER_PLOT - 1 - POND_CLIFF_EDGE_BUFFER_CELLS;

  const saltBase = (worldSeed ^ Math.imul(pondSerial + 1, 2654435761)) >>> 0;
  const initialSize = preferredSize ?? rollWeightedPondSize(worldSeed, pondSerial);
  const sizeChain: PondSize[] = strictSize
    ? [initialSize]
    : initialSize === 'LARGE'
      ? ['LARGE', 'MEDIUM', 'SMALL']
      : initialSize === 'MEDIUM'
        ? ['MEDIUM', 'SMALL']
        : ['SMALL'];

  // Collect candidate centers cleanly (on TH expansion, anchor strictly in the newly unlocked strip
  // — up to 1 cell inward for Large ponds — so expansion ponds NEVER pop up backwards inside the
  // player's already-cleared older yard!)
  const candidateCenters: GridCoord[] = [];
  const frontierMinRow = maxGrassMacroRow * SUBDIVISIONS_PER_PLOT - 1;
  const frontierMinCol = maxGrassMacroCol * SUBDIVISIONS_PER_PLOT - 1;

  for (let mr = minSafeRow + 2; mr <= maxSafeRow - 2; mr += 1) {
    for (let mc = minSafeCol + 2; mc <= maxSafeCol - 2; mc += 1) {
      if (isExpansion) {
        if (mr < frontierMinRow && mc < frontierMinCol) continue;
      } else {
        const macroKey = `${Math.floor(mr / SUBDIVISIONS_PER_PLOT)}_${Math.floor(mc / SUBDIVISIONS_PER_PLOT)}`;
        if (!anchorMacroSet.has(macroKey)) continue;
      }
      const key = `${mr}_${mc}`;
      if (
        blockedCellSet.has(key) ||
        noOverlapMarginSet.has(key) ||
        existingPondBuffer.has(key) ||
        occupiedWildernessSet?.has(key)
      ) {
        continue;
      }
      if (
        Math.hypot(mr - thCenterR, mc - thCenterC) <
        POND_TOWN_HALL_CLEARANCE_CELLS + 2.5
      ) {
        continue;
      }
      candidateCenters.push({ row: mr, col: mc });
    }
  }

  if (candidateCenters.length === 0) return null;

  for (let tierIdx = 0; tierIdx < sizeChain.length; tierIdx += 1) {
    const tier = sizeChain[tierIdx]!;
    const spec = POND_SIZE_SPECS[tier];
    const minCenterMarginCells = Math.ceil(spec.minRadiusWorld / CELL_WORLD_SIZE);
    const tierSalt = (saltBase ^ Math.imul(tierIdx + 1, 1597334677)) >>> 0;

    // Filter candidate centers that have room inside safe inland bounds for this tier's radius
    const tierCenters = candidateCenters.filter((pt) => {
      if (
        pt.row < minSafeRow + minCenterMarginCells - 1 ||
        pt.col < minSafeCol + minCenterMarginCells - 1 ||
        pt.row > maxSafeRow - minCenterMarginCells + 1 ||
        pt.col > maxSafeCol - minCenterMarginCells + 1
      ) {
        return false;
      }
      if (
        Math.hypot(pt.row - thCenterR, pt.col - thCenterC) <
        POND_TOWN_HALL_CLEARANCE_CELLS + minCenterMarginCells * 0.72
      ) {
        return false;
      }
      return true;
    });
    if (tierCenters.length === 0) continue;

    // For initial starter ponds, balance across all 4 quadrants around Town Hall (25% each)
    // so asymmetric cliff/hillside margins don't cluster starter ponds in the NW corner.
    const centerGroups: GridCoord[][] = [];
    if (!isExpansion) {
      const quadrants: [GridCoord[], GridCoord[], GridCoord[], GridCoord[]] = [[], [], [], []];
      for (let i = 0; i < tierCenters.length; i += 1) {
        const pt = tierCenters[i]!;
        const qIdx = (pt.row >= thCenterR ? 2 : 0) + (pt.col >= thCenterC ? 1 : 0);
        quadrants[qIdx]!.push(pt);
      }
      const order = [0, 1, 2, 3];
      for (let i = order.length - 1; i > 0; i -= 1) {
        const j = deterministicHash32(worldSeed >>> 0, pondSerial * 43 + tierIdx * 11 + i, 0x51554144) % (i + 1);
        const tmp = order[i]!;
        order[i] = order[j]!;
        order[j] = tmp;
      }
      for (const qIdx of order) {
        if (quadrants[qIdx]!.length > 0) centerGroups.push(quadrants[qIdx]!);
      }
    } else {
      centerGroups.push(tierCenters);
    }

    for (let groupIdx = 0; groupIdx < centerGroups.length; groupIdx += 1) {
      const groupCenters = centerGroups[groupIdx]!;
      const groupSalt = (tierSalt ^ Math.imul(groupIdx + 1, 2246822519)) >>> 0;
      const maxAttempts = isExpansion
        ? Math.min(48, groupCenters.length)
        : groupCenters.length;
      const startOffset =
        deterministicHash32(pondSerial, tierIdx * 31 + groupIdx * 13 + 7, groupSalt) %
        groupCenters.length;
      for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
        const idx =
          attempt < 48
            ? deterministicHash32(attempt, pondSerial * 29 + tierIdx * 7 + 3, groupSalt) %
              groupCenters.length
            : (startOffset + attempt) % groupCenters.length;
        const anchor = groupCenters[idx]!;

        const shapeSeed = deterministicHash32(
          anchor.row * 131 + attempt,
          anchor.col * 197 + pondSerial,
          groupSalt ^ 0x9e3779b9,
        );
        const rUnit = deterministicUnit32(shapeSeed, 11, 4127);
        const aspectUnit = deterministicUnit32(shapeSeed, 23, 4129);
        const rotUnit = deterministicUnit32(shapeSeed, 37, 4133);
        const jitterX = (deterministicUnit32(shapeSeed, 41, 4139) - 0.5) * 0.34;
        const jitterZ = (deterministicUnit32(shapeSeed, 43, 4153) - 0.5) * 0.34;

        const baseRadius =
          spec.minRadiusWorld + rUnit * (spec.maxRadiusWorld - spec.minRadiusWorld);
        const aspect = 0.87 + aspectUnit * 0.13; // 0.87..1.00 — unmistakably circular with natural ovality
        const rotation = rotUnit * Math.PI * 2;

        const shape: PondShapeProfile = {
          centerX: (anchor.col + 0.5) * CELL_WORLD_SIZE + jitterX,
          centerZ: (anchor.row + 0.5) * CELL_WORLD_SIZE + jitterZ,
          baseRadius: Math.round(baseRadius * 1000) / 1000,
          aspect: Math.round(aspect * 1000) / 1000,
          rotation: Math.round(rotation * 1000) / 1000,
          shapeSeed,
        };

        const cells = rasterizePondShapeCells(shape);
        if (cells.length < spec.minCells || cells.length > spec.maxCells) continue;
        if (!isPondWithinInlandSafeBuffer(cells, allTiles)) continue;

        let cellsClear = true;
        let touchesFrontier = !isExpansion;
        for (let i = 0; i < cells.length; i += 1) {
          const cell = cells[i]!;
          const k = `${cell.row}_${cell.col}`;
          if (
            blockedCellSet.has(k) ||
            noOverlapMarginSet.has(k) ||
            existingPondBuffer.has(k) ||
            occupiedWildernessSet?.has(k)
          ) {
            cellsClear = false;
            break;
          }
          if (
            Math.hypot(cell.row - thCenterR, cell.col - thCenterC) <
            POND_TOWN_HALL_CLEARANCE_CELLS
          ) {
            cellsClear = false;
            break;
          }
          if (!touchesFrontier) {
            // Expansion pond must lie strictly inside the newly unlocked frontier plots
            const cellMacroKey = `${Math.floor(cell.row / SUBDIVISIONS_PER_PLOT)}_${Math.floor(cell.col / SUBDIVISIONS_PER_PLOT)}`;
            if (anchorMacroSet.has(cellMacroKey)) {
              touchesFrontier = true;
            }
          }
        }
        if (!cellsClear || !touchesFrontier) continue;

        if (
          !isOpenFromBuiltStructuresForPond(
            shape,
            cells,
            blockedCellSet,
            spec.structureBufferCells,
          )
        ) {
          continue;
        }

        return {
          id: `pond_${pondSerial}_${anchor.row}_${anchor.col}`,
          name: spec.displayName,
          size: tier,
          shape,
          cells,
          fillDurationSeconds: spec.fillSeconds,
          clearingJob: null,
          fishAvailable: POND_MAX_FISH,
          fishRegenElapsedSeconds: 0,
          fishingCooldownRemainingSeconds: 0,
        };
      }
    }
  }

  return null;
}

function chooseWildTreeSpecies(
  mr: number,
  mc: number,
  nearNorthRim: boolean,
  worldSeed: number,
): TreeSpecies {
  const h = deterministicUnit32(mr, mc, worldSeed ^ 41);
  if (nearNorthRim) {
    if (h < 0.52) return 'PINE';
    if (h < 0.84) return 'OAK';
    return 'BIRCH';
  }
  if (h < 0.48) return 'OAK';
  if (h < 0.78) return 'PINE';
  return 'BIRCH';
}

function chooseWildTreeStage(
  mr: number,
  mc: number,
  groveDensity: number,
  worldSeed: number,
): TreeGrowthStage {
  const h = deterministicUnit32(mr, mc, worldSeed ^ 83);
  if (groveDensity > 0.68 && h < 0.30) return 'ANCIENT';
  if (h < 0.25) return 'SAPLING';
  if (h < 0.78) return 'MATURE';
  return 'ANCIENT';
}

function chooseGroundObstacleKind(
  mr: number,
  mc: number,
  nearNorthRim: boolean,
  worldSeed: number,
): GroundObstacleKind {
  const h = deterministicUnit32(mr, mc, worldSeed ^ 733);
  if (nearNorthRim) {
    if (h < 0.26) return 'FIELD_STONE';
    if (h < 0.48) return 'MOSSY_BOULDER';
    if (h < 0.76) return 'BRAMBLES';
    return 'DENSE_SHRUB';
  }
  if (h < 0.34) return 'BRAMBLES';
  if (h < 0.62) return 'DENSE_SHRUB';
  if (h < 0.84) return 'FIELD_STONE';
  return 'MOSSY_BOULDER';
}

export interface PopulateWildernessOptions {
  readonly isInitialSpawn: boolean;
  readonly worldSeed: number;
  readonly existingPonds?: readonly NaturalPond[];
  readonly existingTrees?: readonly WildTree[];
  readonly existingGroundObstacles?: readonly GroundObstacle[];
  readonly blockedCellSet?: ReadonlySet<string>;
  readonly pondBlockedCellSet?: ReadonlySet<string>;
  readonly pondNoOverlapCellSet?: ReadonlySet<string>;
  readonly thExpansionLevel?: number;
}

/**
 * Populates procedural ponds, 3-species × 3-stage wild trees (`OAK`, `PINE`, `BIRCH`),
 * and 4 clearable ground obstacles (`BRAMBLES`, `DENSE_SHRUB`, `FIELD_STONE`, `MOSSY_BOULDER`)
 * across a given set of grass macro plots.
 */
export function generateWildernessForGrassTiles(
  grassTilesToPopulate: readonly GridTile[],
  allTiles: readonly GridTile[],
  options: PopulateWildernessOptions,
): {
  readonly wildTrees: WildTree[];
  readonly groundObstacles: GroundObstacle[];
  readonly ponds: NaturalPond[];
} {
  const {
    isInitialSpawn,
    worldSeed,
    existingPonds = [],
    existingTrees = [],
    existingGroundObstacles = [],
    blockedCellSet = new Set<string>(),
    pondBlockedCellSet,
    pondNoOverlapCellSet,
    thExpansionLevel = 1,
  } = options;

  const ponds: NaturalPond[] = [...existingPonds];

  // Track existing wilderness (trees + obstacles) so expansion ponds never silently overwrite them
  const occupiedWildernessSet = new Set<string>();
  for (const t of existingTrees) {
    for (let dr = 0; dr < 2; dr += 1) {
      for (let dc = 0; dc < 2; dc += 1) {
        occupiedWildernessSet.add(`${t.microRow + dr}_${t.microCol + dc}`);
      }
    }
  }
  for (const o of existingGroundObstacles) {
    const size = GROUND_OBSTACLE_SPECS[o.kind].footprintSize;
    for (let dr = 0; dr < size; dr += 1) {
      for (let dc = 0; dc < size; dc += 1) {
        occupiedWildernessSet.add(`${o.microRow + dr}_${o.microCol + dc}`);
      }
    }
  }

  // 1. Seeded Procedural Ponds — guarantee EXACTLY 1 starter pond on TH1 (persists unless filled in).
  if (isInitialSpawn) {
    if (ponds.length === 0 && ponds.length < MAX_ISLAND_PONDS) {
      const firstPond = generateProceduralPond({
        anchorRegionGrassTiles: grassTilesToPopulate,
        allTiles,
        existingPonds: ponds,
        blockedCellSet: pondBlockedCellSet ?? blockedCellSet,
        noOverlapCellSet: pondNoOverlapCellSet,
        occupiedWildernessSet,
        worldSeed,
        pondSerial: ponds.length + 1,
        isExpansion: false,
      });
      if (firstPond) ponds.push(firstPond);
    }
  } else if (ponds.length < MAX_ISLAND_PONDS) {
    const expansionRoll = deterministicUnit32(worldSeed, thExpansionLevel, 2909);
    if (expansionRoll < EXPANSION_POND_SPAWN_CHANCE) {
      const newPond = generateProceduralPond({
        anchorRegionGrassTiles: grassTilesToPopulate,
        allTiles,
        existingPonds: ponds,
        blockedCellSet,
        occupiedWildernessSet,
        worldSeed,
        pondSerial: ponds.length + 1,
        isExpansion: true,
      });
      if (newPond) ponds.push(newPond);
    }
  }

  const pondCellSet = new Set<string>();
  const pondBankSet = new Set<string>();
  for (const pond of ponds) {
    for (const cell of pond.cells) {
      pondCellSet.add(`${cell.row}_${cell.col}`);
    }
  }
  for (const pond of ponds) {
    for (const cell of pond.cells) {
      for (let dr = -4; dr <= 4; dr += 1) {
        for (let dc = -4; dc <= 4; dc += 1) {
          if (dr === 0 && dc === 0) continue;
          const k = `${cell.row + dr}_${cell.col + dc}`;
          if (!pondCellSet.has(k)) pondBankSet.add(k);
        }
      }
    }
  }

  const grassPlotSet = new Set<string>();
  let grassMinMacroRow = Infinity;
  let grassMinMacroCol = Infinity;
  for (const t of allTiles) {
    if (t.terrain !== 'GRASS') continue;
    grassPlotSet.add(`${t.row}_${t.col}`);
    if (t.row < grassMinMacroRow) grassMinMacroRow = t.row;
    if (t.col < grassMinMacroCol) grassMinMacroCol = t.col;
  }
  const grassMinMicroRow = Number.isFinite(grassMinMacroRow)
    ? grassMinMacroRow * SUBDIVISIONS_PER_PLOT
    : 0;
  const grassMinMicroCol = Number.isFinite(grassMinMacroCol)
    ? grassMinMacroCol * SUBDIVISIONS_PER_PLOT
    : 0;

  const isInsideGrass = (r: number, c: number): boolean =>
    r >= 0 &&
    c >= 0 &&
    grassPlotSet.has(
      `${Math.floor(r / SUBDIVISIONS_PER_PLOT)}_${Math.floor(c / SUBDIVISIONS_PER_PLOT)}`,
    );

  const trees: WildTree[] = [...existingTrees];
  const obstacles: GroundObstacle[] = [...existingGroundObstacles];
  const occupiedTreeSet = new Set<string>();
  for (const t of existingTrees) {
    for (let dr = 0; dr < 2; dr += 1) {
      for (let dc = 0; dc < 2; dc += 1) {
        occupiedTreeSet.add(`${t.microRow + dr}_${t.microCol + dc}`);
      }
    }
  }
  const occupiedObstacleSet = new Set<string>();
  for (const o of existingGroundObstacles) {
    const size = GROUND_OBSTACLE_SPECS[o.kind].footprintSize;
    for (let dr = 0; dr < size; dr += 1) {
      for (let dc = 0; dc < size; dc += 1) {
        occupiedObstacleSet.add(`${o.microRow + dr}_${o.microCol + dc}`);
      }
    }
  }

  const thCenterR =
    TOWN_HALL_START_ROW * SUBDIVISIONS_PER_PLOT + SUBDIVISIONS_PER_PLOT * 0.5;
  const thCenterC =
    TOWN_HALL_START_COL * SUBDIVISIONS_PER_PLOT + SUBDIVISIONS_PER_PLOT * 0.5;

  const treeNeighborMin = isInitialSpawn ? -2 : -1;
  const treeNeighborMax = isInitialSpawn ? 3 : 2;
  const hasCloseTreeNeighbor = (r: number, c: number): boolean => {
    for (let dr = treeNeighborMin; dr <= treeNeighborMax; dr += 1) {
      for (let dc = treeNeighborMin; dc <= treeNeighborMax; dc += 1) {
        if (occupiedTreeSet.has(`${r + dr}_${c + dc}`)) return true;
      }
    }
    return false;
  };

  const hasCloseObstacleNeighbor = (r: number, c: number, size: number): boolean => {
    const pad = isInitialSpawn ? 2 : 1;
    for (let dr = -pad; dr < size + pad; dr += 1) {
      for (let dc = -pad; dc < size + pad; dc += 1) {
        if (occupiedObstacleSet.has(`${r + dr}_${c + dc}`)) return true;
      }
    }
    return false;
  };

  const canOccupyFootprint = (r: number, c: number, size: number): boolean => {
    for (let dr = 0; dr < size; dr += 1) {
      for (let dc = 0; dc < size; dc += 1) {
        const cr = r + dr;
        const cc = c + dc;
        if (!isInsideGrass(cr, cc)) return false;
        const k = `${cr}_${cc}`;
        if (
          pondCellSet.has(k) ||
          occupiedTreeSet.has(k) ||
          occupiedObstacleSet.has(k) ||
          blockedCellSet.has(k)
        ) {
          return false;
        }
      }
    }
    return true;
  };

  const starterTreeCap = isInitialSpawn ? 8 : Number.POSITIVE_INFINITY;
  const starterObsCap = isInitialSpawn ? 4 : Number.POSITIVE_INFINITY;
  const starterClearingRadius = isInitialSpawn ? 9.2 : 8.0;
  const densityScale = isInitialSpawn ? 0.52 : 0.78;
  const obsDensityScale = isInitialSpawn ? 0.48 : 0.72;
  let addedTrees = 0;
  let addedObstacles = 0;
  const fallbackTreeCandidates: GridCoord[] = [];
  const fallbackObsCandidates: GridCoord[] = [];

  const isStarterGateLane = (mr: number, mc: number): boolean =>
    (mr >= thCenterR - 1 && mr <= thCenterR && mc >= thCenterC + 5) ||
    (mc >= thCenterC - 1 && mc <= thCenterC && mr >= thCenterR + 5);

  const footprintTouchesGateLane = (mr: number, mc: number, size: number): boolean => {
    for (let dr = 0; dr < size; dr += 1) {
      for (let dc = 0; dc < size; dc += 1) {
        if (isStarterGateLane(mr + dr, mc + dc)) return true;
      }
    }
    return false;
  };

  for (const tile of grassTilesToPopulate) {
    if (tile.terrain !== 'GRASS') continue;
    const baseR = tile.row * SUBDIVISIONS_PER_PLOT;
    const baseC = tile.col * SUBDIVISIONS_PER_PLOT;

    for (let dr = 0; dr < SUBDIVISIONS_PER_PLOT; dr += 1) {
      for (let dc = 0; dc < SUBDIVISIONS_PER_PLOT; dc += 1) {
        const mr = baseR + dr;
        const mc = baseC + dc;
        const key = `${mr}_${mc}`;

        if (
          pondCellSet.has(key) ||
          occupiedTreeSet.has(key) ||
          occupiedObstacleSet.has(key) ||
          blockedCellSet.has(key)
        ) {
          continue;
        }

        // Open central clearing around Town Hall with gentle wavy edge
        const distFromTh = Math.hypot(mr - thCenterR, mc - thCenterC);
        const edgeJitter = (smoothNoise2D(mr, mc, 5.6, worldSeed ^ 19) - 0.5) * 2.4;
        if (distFromTh < starterClearingRadius + edgeJitter) continue;

        // Keep both straight 1.0u (2-subunit) starter lanes from Town Hall to the SE & SW South Gates open
        if (isStarterGateLane(mr, mc)) {
          continue;
        }

        const nearPond = pondBankSet.has(key);
        const nearNorthRim = mr < grassMinMicroRow + 10 || mc < grassMinMicroCol + 10;

        const groveNoise =
          smoothNoise2D(mr, mc, 11.0, worldSeed ^ 101) * 0.68 +
          smoothNoise2D(mr, mc, 5.2, worldSeed ^ 211) * 0.32;
        const roll = deterministicUnit32(mr, mc, worldSeed ^ 307);

        let treeProb = 0;
        if (nearPond) {
          treeProb = (groveNoise > 0.38 ? 0.22 : 0.1) * 0.25 * densityScale;
        } else if (groveNoise > 0.56) {
          treeProb = 0.26 * 0.25 * densityScale;
        } else if (groveNoise > 0.44) {
          treeProb = 0.08 * 0.25 * densityScale;
        } else if (nearNorthRim) {
          treeProb = 0.14 * 0.25 * densityScale;
        }

        if (
          addedTrees < starterTreeCap &&
          !hasCloseTreeNeighbor(mr, mc) &&
          !footprintTouchesGateLane(mr, mc, 2) &&
          canOccupyFootprint(mr, mc, 2)
        ) {
          if (isInitialSpawn) fallbackTreeCandidates.push({ row: mr, col: mc });
          if (roll < treeProb) {
            const species = chooseWildTreeSpecies(mr, mc, nearNorthRim, worldSeed);
            const stage = chooseWildTreeStage(mr, mc, groveNoise, worldSeed);
            const variantSeed = deterministicHash32(mr, mc, worldSeed ^ 509);
            trees.push({
              id: `tree_${mr}_${mc}`,
              species,
              stage,
              microRow: mr,
              microCol: mc,
              growthSecondsElapsed: 0,
              variantSeed,
              clearingJob: null,
            });
            addedTrees += 1;
            for (let tr = 0; tr < 2; tr += 1) {
              for (let tc = 0; tc < 2; tc += 1) {
                occupiedTreeSet.add(`${mr + tr}_${mc + tc}`);
              }
            }
            continue;
          }
        }

        // Scatter clearable brush & field stones/boulders (lighter, airy spacing on starter town)
        if (addedObstacles < starterObsCap) {
          const obsRoll = deterministicUnit32(mr, mc, worldSeed ^ 613);
          const obsProb =
            (nearNorthRim ? 0.065 : nearPond ? 0.045 : 0.04) * 0.25 * obsDensityScale;
          const kind = chooseGroundObstacleKind(mr, mc, nearNorthRim, worldSeed);
          const size = GROUND_OBSTACLE_SPECS[kind].footprintSize;
          if (
            !hasCloseObstacleNeighbor(mr, mc, size) &&
            !footprintTouchesGateLane(mr, mc, size) &&
            canOccupyFootprint(mr, mc, size)
          ) {
            if (isInitialSpawn) fallbackObsCandidates.push({ row: mr, col: mc });
            if (obsRoll < obsProb) {
              obstacles.push({
                id: `obs_${mr}_${mc}`,
                kind,
                microRow: mr,
                microCol: mc,
                variantSeed: deterministicHash32(mr, mc, worldSeed ^ 887),
                clearingJob: null,
              });
              addedObstacles += 1;
              for (let or = 0; or < size; or += 1) {
                for (let oc = 0; oc < size; oc += 1) {
                  occupiedObstacleSet.add(`${mr + or}_${mc + oc}`);
                }
              }
            }
          }
        }
      }
    }
  }

  // On TH1 starter town, guarantee a scenic minimum of 5 trees (with >=1 Sapling) and 2 obstacles
  // so no seed feels barren while staying well under the 8-tree / 4-obstacle clutter caps!
  if (isInitialSpawn) {
    const minStarterTrees = 5;
    if (addedTrees < minStarterTrees && fallbackTreeCandidates.length > 0) {
      const step = Math.max(1, Math.floor(fallbackTreeCandidates.length / 11));
      const start = deterministicHash32(worldSeed, 17, 0x54524545) % fallbackTreeCandidates.length;
      for (let i = 0; i < fallbackTreeCandidates.length && addedTrees < minStarterTrees; i += 1) {
        const pt = fallbackTreeCandidates[(start + i * step) % fallbackTreeCandidates.length]!;
        if (hasCloseTreeNeighbor(pt.row, pt.col) || !canOccupyFootprint(pt.row, pt.col, 2)) continue;
        const nearNorthRim = pt.row < grassMinMicroRow + 10 || pt.col < grassMinMicroCol + 10;
        const species = chooseWildTreeSpecies(pt.row, pt.col, nearNorthRim, worldSeed);
        const stage = addedTrees === 0 ? 'SAPLING' : chooseWildTreeStage(pt.row, pt.col, 0.5, worldSeed);
        trees.push({
          id: `tree_${pt.row}_${pt.col}`,
          species,
          stage,
          microRow: pt.row,
          microCol: pt.col,
          growthSecondsElapsed: 0,
          variantSeed: deterministicHash32(pt.row, pt.col, worldSeed ^ 509),
          clearingJob: null,
        });
        addedTrees += 1;
        for (let tr = 0; tr < 2; tr += 1) {
          for (let tc = 0; tc < 2; tc += 1) {
            occupiedTreeSet.add(`${pt.row + tr}_${pt.col + tc}`);
          }
        }
      }
    }

    // Ensure at least one starter tree is a SAPLING so natural growth is visible early on
    if (trees.length > 0 && !trees.some((t) => t.stage === 'SAPLING')) {
      const first = trees[0]!;
      trees[0] = { ...first, stage: 'SAPLING', growthSecondsElapsed: 0 };
    }

    const minStarterObs = 2;
    if (addedObstacles < minStarterObs && fallbackObsCandidates.length > 0) {
      const step = Math.max(1, Math.floor(fallbackObsCandidates.length / 9));
      const start = deterministicHash32(worldSeed, 29, 0x4f425354) % fallbackObsCandidates.length;
      for (let i = 0; i < fallbackObsCandidates.length && addedObstacles < minStarterObs; i += 1) {
        const pt = fallbackObsCandidates[(start + i * step) % fallbackObsCandidates.length]!;
        const nearNorthRim = pt.row < grassMinMicroRow + 10 || pt.col < grassMinMicroCol + 10;
        const kind = chooseGroundObstacleKind(pt.row, pt.col, nearNorthRim, worldSeed);
        const size = GROUND_OBSTACLE_SPECS[kind].footprintSize;
        if (
          hasCloseObstacleNeighbor(pt.row, pt.col, size) ||
          footprintTouchesGateLane(pt.row, pt.col, size) ||
          !canOccupyFootprint(pt.row, pt.col, size)
        ) {
          continue;
        }
        obstacles.push({
          id: `obs_${pt.row}_${pt.col}`,
          kind,
          microRow: pt.row,
          microCol: pt.col,
          variantSeed: deterministicHash32(pt.row, pt.col, worldSeed ^ 887),
          clearingJob: null,
        });
        addedObstacles += 1;
        for (let or = 0; or < size; or += 1) {
          for (let oc = 0; oc < size; oc += 1) {
            occupiedObstacleSet.add(`${pt.row + or}_${pt.col + oc}`);
          }
        }
      }
    }
  }

  return { wildTrees: trees, groundObstacles: obstacles, ponds };
}

function addPathsToBlockedSet(
  paths: Readonly<Record<string, PathType>>,
  pathRotations: Readonly<Record<string, boolean>> | undefined,
  blockedCells: Set<string>,
): void {
  for (const [key, pType] of Object.entries(paths)) {
    const sep = key.indexOf('_');
    if (sep <= 0) continue;
    const r = Number(key.slice(0, sep));
    const c = Number(key.slice(sep + 1));
    if (!Number.isInteger(r) || !Number.isInteger(c)) continue;
    const rotated = isTwoByOnePathType(pType) && Boolean(pathRotations?.[key]);
    const fw = pathFootprintWidth(pType, rotated);
    const fh = pathFootprintHeight(pType, rotated);
    for (let dr = 0; dr < fh; dr += 1) {
      for (let dc = 0; dc < fw; dc += 1) {
        blockedCells.add(`${r + dr}_${c + dc}`);
      }
    }
  }
}

export type OutskirtsRegrowthState = Pick<
  TownState,
  | 'worldSeed'
  | 'tiles'
  | 'paths'
  | 'pathRotations'
  | 'wildTrees'
  | 'groundObstacles'
  | 'ponds'
  | 'regrowthRollCount'
>;

export type OutskirtsRegrowthResult =
  | { readonly kind: 'tree'; readonly tree: WildTree }
  | { readonly kind: 'obstacle'; readonly obstacle: GroundObstacle };

interface OutskirtsRegrowthContext {
  readonly grassMinMicroRow: number;
  readonly grassMinMicroCol: number;
  readonly untamedGrassCells: number;
  readonly valid1x1: Int32Array;
  readonly valid1x1Count: number;
  readonly valid2x2: Int32Array;
  readonly valid2x2Count: number;
}

function collectOutskirtsRegrowthContext(
  state: OutskirtsRegrowthState,
): OutskirtsRegrowthContext {
  let maxMacroRow = 0;
  let maxMacroCol = 0;
  let grassTileCount = 0;
  let grassMinMacroRow = Infinity;
  let grassMinMacroCol = Infinity;
  for (let i = 0; i < state.tiles.length; i += 1) {
    const t = state.tiles[i]!;
    if (t.row > maxMacroRow) maxMacroRow = t.row;
    if (t.col > maxMacroCol) maxMacroCol = t.col;
    if (t.terrain === 'GRASS') {
      grassTileCount += 1;
      if (t.row < grassMinMacroRow) grassMinMacroRow = t.row;
      if (t.col < grassMinMacroCol) grassMinMacroCol = t.col;
    }
  }
  const macroStride = maxMacroCol + 2;
  const grassPlotBits = new Uint8Array((maxMacroRow + 2) * macroStride);

  const clearance = TREE_REGROWTH_CLEARANCE_CELLS - 1; // >= 4 cells away -> no blocker within |d| <= 3
  const pad = clearance + 4;
  const gridRows = (maxMacroRow + 2) * SUBDIVISIONS_PER_PLOT + pad * 2;
  const gridCols = (maxMacroCol + 2) * SUBDIVISIONS_PER_PLOT + pad * 2;
  const rawBlocked = new Uint8Array(gridRows * gridCols);
  const clearBlocked = new Uint8Array(gridRows * gridCols);
  const markBlocked = (r: number, c: number): void => {
    const gr = r + pad;
    const gc = c + pad;
    if (gr >= clearance && gr < gridRows - clearance && gc >= clearance && gc < gridCols - clearance) {
      const centerIdx = gr * gridCols + gc;
      if (rawBlocked[centerIdx] !== 0) return;
      rawBlocked[centerIdx] = 1;
      for (let kr = -clearance; kr <= clearance; kr += 1) {
        const rowOff = (gr + kr) * gridCols + gc;
        for (let kc = -clearance; kc <= clearance; kc += 1) {
          clearBlocked[rowOff + kc] = 1;
        }
      }
    }
  };

  for (let i = 0; i < state.tiles.length; i += 1) {
    const t = state.tiles[i]!;
    if (t.terrain === 'GRASS') {
      grassPlotBits[t.row * macroStride + t.col] = 1;
    }
    const b = t.building;
    if (!b) continue;
    const fw = buildingFootprintWidth(b);
    const fh = buildingFootprintHeight(b);
    for (let r = b.microRow; r < b.microRow + fh; r += 1) {
      for (let c = b.microCol; c < b.microCol + fw; c += 1) {
        markBlocked(r, c);
      }
    }
  }

  const paths = state.paths;
  const pathRots = state.pathRotations;
  for (const key in paths) {
    if (!Object.hasOwn(paths, key)) continue;
    const pType = paths[key]!;
    const sep = key.indexOf('_');
    if (sep <= 0) continue;
    const r = Number(key.slice(0, sep));
    const c = Number(key.slice(sep + 1));
    if (!Number.isInteger(r) || !Number.isInteger(c)) continue;
    const rotated = isTwoByOnePathType(pType) && Boolean(pathRots?.[key]);
    const fw = pathFootprintWidth(pType, rotated);
    const fh = pathFootprintHeight(pType, rotated);
    for (let dr = 0; dr < fh; dr += 1) {
      for (let dc = 0; dc < fw; dc += 1) {
        markBlocked(r + dr, c + dc);
      }
    }
  }

  for (let i = 0; i < state.ponds.length; i += 1) {
    const cells = state.ponds[i]!.cells;
    for (let j = 0; j < cells.length; j += 1) {
      const cell = cells[j]!;
      markBlocked(cell.row, cell.col);
    }
  }
  for (let i = 0; i < state.wildTrees.length; i += 1) {
    const tree = state.wildTrees[i]!;
    markBlocked(tree.microRow, tree.microCol);
    markBlocked(tree.microRow, tree.microCol + 1);
    markBlocked(tree.microRow + 1, tree.microCol);
    markBlocked(tree.microRow + 1, tree.microCol + 1);
  }
  let obstacleAreaCells = 0;
  for (let i = 0; i < state.groundObstacles.length; i += 1) {
    const obs = state.groundObstacles[i]!;
    const size = GROUND_OBSTACLE_SPECS[obs.kind].footprintSize;
    obstacleAreaCells += size * size;
    for (let dr = 0; dr < size; dr += 1) {
      for (let dc = 0; dc < size; dc += 1) {
        markBlocked(obs.microRow + dr, obs.microCol + dc);
      }
    }
  }

  const grassMinMicroRow = Number.isFinite(grassMinMacroRow)
    ? grassMinMacroRow * SUBDIVISIONS_PER_PLOT
    : 0;
  const grassMinMicroCol = Number.isFinite(grassMinMacroCol)
    ? grassMinMacroCol * SUBDIVISIONS_PER_PLOT
    : 0;

  const isInsideGrass = (r: number, c: number): boolean => {
    if (r < 0 || c < 0) return false;
    const pr = Math.floor(r / SUBDIVISIONS_PER_PLOT);
    const pc = Math.floor(c / SUBDIVISIONS_PER_PLOT);
    return pr <= maxMacroRow && pc <= maxMacroCol && grassPlotBits[pr * macroStride + pc] === 1;
  };

  const maxCells = grassTileCount * SUBDIVISIONS_PER_PLOT * SUBDIVISIONS_PER_PLOT;
  const valid1x1 = new Int32Array(maxCells);
  const valid2x2 = new Int32Array(maxCells);
  let valid1x1Count = 0;
  let valid2x2Count = 0;
  let untamedGrassCells = state.wildTrees.length * 4 + obstacleAreaCells;

  for (let i = 0; i < state.tiles.length; i += 1) {
    const tile = state.tiles[i]!;
    if (tile.terrain !== 'GRASS') continue;
    const baseR = tile.row * SUBDIVISIONS_PER_PLOT;
    const baseC = tile.col * SUBDIVISIONS_PER_PLOT;
    for (let dr = 0; dr < SUBDIVISIONS_PER_PLOT; dr += 1) {
      const mr = baseR + dr;
      const gr = mr + pad;
      const rowOff = gr * gridCols;
      for (let dc = 0; dc < SUBDIVISIONS_PER_PLOT; dc += 1) {
        const mc = baseC + dc;
        const gc = mc + pad;

        const idx = rowOff + gc;
        if (clearBlocked[idx] === 0) {
          untamedGrassCells += 1;
          const packed = (mr << 16) | (mc & 0xffff);
          valid1x1[valid1x1Count++] = packed;

          // Verify all 4 cells [mr..mr+1, mc..mc+1] of a 2×2 sapling/obstacle are GRASS and meet clearance
          // (union of four [-clearance..+clearance] neighborhoods equals [-clearance..+clearance+1]^2!)
          if (
            clearBlocked[idx + 1] === 0 &&
            clearBlocked[idx + gridCols] === 0 &&
            clearBlocked[idx + gridCols + 1] === 0 &&
            isInsideGrass(mr, mc) &&
            isInsideGrass(mr + 1, mc) &&
            isInsideGrass(mr, mc + 1) &&
            isInsideGrass(mr + 1, mc + 1)
          ) {
            valid2x2[valid2x2Count++] = packed;
          }
        }
      }
    }
  }

  return {
    grassMinMicroRow,
    grassMinMicroCol,
    untamedGrassCells,
    valid1x1,
    valid1x1Count,
    valid2x2,
    valid2x2Count,
  };
}

function trySproutWildTreeFromContext(
  state: OutskirtsRegrowthState,
  ctx: OutskirtsRegrowthContext,
): WildTree | null {
  if (ctx.valid2x2Count === 0) return null;
  const treeDensity = (state.wildTrees.length * 4) / Math.max(1, ctx.untamedGrassCells);
  if (treeDensity >= TREE_REGROWTH_TARGET_DENSITY) return null;

  const pickIdx =
    deterministicHash32(state.worldSeed, state.regrowthRollCount, 919) %
    ctx.valid2x2Count;
  const packed = ctx.valid2x2[pickIdx]!;
  const cellR = packed >> 16;
  const cellC = packed & 0xffff;
  const nearNorthRim =
    cellR < ctx.grassMinMicroRow + 10 || cellC < ctx.grassMinMicroCol + 10;
  const species = chooseWildTreeSpecies(
    cellR,
    cellC,
    nearNorthRim,
    (state.worldSeed ^ (state.regrowthRollCount * 131)) >>> 0,
  );
  const variantSeed = deterministicHash32(
    cellR,
    cellC,
    (state.worldSeed ^ state.regrowthRollCount ^ 1777) >>> 0,
  );

  // Passive tree spawns ALWAYS begin as the smallest SAPLING and grow over time if left untouched.
  return {
    id: `tree_${cellR}_${cellC}_r${state.regrowthRollCount}`,
    species,
    stage: 'SAPLING',
    microRow: cellR,
    microCol: cellC,
    growthSecondsElapsed: 0,
    variantSeed,
    clearingJob: null,
  };
}

function trySpawnObstacleFromContext(
  state: OutskirtsRegrowthState,
  ctx: OutskirtsRegrowthContext,
): GroundObstacle | null {
  let obsArea = 0;
  for (let i = 0; i < state.groundObstacles.length; i += 1) {
    const sz = GROUND_OBSTACLE_SPECS[state.groundObstacles[i]!.kind].footprintSize;
    obsArea += sz * sz;
  }
  const obsDensity = obsArea / Math.max(1, ctx.untamedGrassCells);
  if (obsDensity >= OBSTACLE_REGROWTH_TARGET_DENSITY) return null;
  if (ctx.valid1x1Count === 0) return null;

  const pickSeed = (state.worldSeed ^ (state.regrowthRollCount * 193)) >>> 0;
  const probeIdx =
    deterministicHash32(state.worldSeed, state.regrowthRollCount, 1291) %
    ctx.valid1x1Count;
  const probePacked = ctx.valid1x1[probeIdx]!;
  const probeR = probePacked >> 16;
  const probeC = probePacked & 0xffff;
  const nearNorthRim =
    probeR < ctx.grassMinMicroRow + 10 ||
    probeC < ctx.grassMinMicroCol + 10;

  let kind = chooseGroundObstacleKind(
    probeR,
    probeC,
    nearNorthRim,
    pickSeed,
  );
  let size = GROUND_OBSTACLE_SPECS[kind].footprintSize;

  let cellR: number;
  let cellC: number;
  if (size === 2) {
    if (ctx.valid2x2Count > 0) {
      const idx2 =
        deterministicHash32(state.worldSeed, state.regrowthRollCount, 1453) %
        ctx.valid2x2Count;
      const packed2 = ctx.valid2x2[idx2]!;
      cellR = packed2 >> 16;
      cellC = packed2 & 0xffff;
    } else {
      // Fall back cleanly to a 1×1 variant when only 1×1 outskirts gaps remain
      kind = kind === 'MOSSY_BOULDER' ? 'FIELD_STONE' : 'BRAMBLES';
      size = 1;
      cellR = probeR;
      cellC = probeC;
    }
  } else {
    cellR = probeR;
    cellC = probeC;
  }

  return {
    id: `obs_${cellR}_${cellC}_r${state.regrowthRollCount}`,
    kind,
    microRow: cellR,
    microCol: cellC,
    variantSeed: deterministicHash32(
      cellR,
      cellC,
      (state.worldSeed ^ state.regrowthRollCount ^ 2333) >>> 0,
    ),
    clearingJob: null,
  };
}

/**
 * Deterministically executes one passive outskirts wild-tree regrowth check:
 * If wild tree density on untamed grass is below target, sprouts `1` new `2×2`
 * `SAPLING` (`OAK`, `PINE`, or `BIRCH`) on an empty `GRASS` footprint buffered
 * `>= 4` subunit cells from every building, path/border/prop, pond, tree, and obstacle.
 */
export function rollOutskirtsWildTreeRegrowth(
  state: OutskirtsRegrowthState,
): WildTree | null {
  const ctx = collectOutskirtsRegrowthContext(state);
  return trySproutWildTreeFromContext(state, ctx);
}

/**
 * Deterministically executes one passive outskirts natural ground-obstacle check:
 * Spawns `1` clearable brush or stone obstacle buffered `>= 4` cells from town structures.
 */
export function rollOutskirtsObstacleRegrowth(
  state: OutskirtsRegrowthState,
): GroundObstacle | null {
  const ctx = collectOutskirtsRegrowthContext(state);
  return trySpawnObstacleFromContext(state, ctx);
}

/**
 * Unified passive wilderness timer roll: spawns either a brand-new `SAPLING` tree (62% weight;
 * always starts at smallest stage and grows `SAPLING -> MATURE -> ANCIENT` if untouched) OR a
 * natural brush/stone ground obstacle (38% weight), falling back if one category is at density cap.
 * Ponds NEVER passively respawn once filled in.
 */
export function rollOutskirtsNaturalRegrowth(
  state: OutskirtsRegrowthState,
  opts?: { readonly fastProbe?: boolean },
): OutskirtsRegrowthResult | null {
  let grassTileCount = 0;
  for (let i = 0; i < state.tiles.length; i += 1) {
    if (state.tiles[i]!.terrain === 'GRASS') grassTileCount += 1;
  }
  const maxUntamed = grassTileCount * SUBDIVISIONS_PER_PLOT * SUBDIVISIONS_PER_PLOT;
  if (maxUntamed <= 0) return null;
  let obsArea = 0;
  for (let i = 0; i < state.groundObstacles.length; i += 1) {
    const sz = GROUND_OBSTACLE_SPECS[state.groundObstacles[i]!.kind].footprintSize;
    obsArea += sz * sz;
  }
  const treesFull = (state.wildTrees.length * 4) / maxUntamed >= TREE_REGROWTH_TARGET_DENSITY;
  const obsFull = obsArea / maxUntamed >= OBSTACLE_REGROWTH_TARGET_DENSITY;
  if (treesFull && obsFull) {
    return null;
  }

  // O(1) fast random grass-cell probe used by Worker `fastOffline` catch-up (avoids allocating
  // a 140x140 Uint8Array + Int32Array(14400) just to place 1 sapling or boulder!).
  if (opts?.fastProbe) {
    const grassTiles: GridTile[] = [];
    for (let i = 0; i < state.tiles.length; i += 1) {
      const t = state.tiles[i]!;
      if (t.terrain === 'GRASS' && !t.building) grassTiles.push(t);
    }
    if (grassTiles.length === 0) return null;
    const roll = state.regrowthRollCount;
    const seed = state.worldSeed >>> 0;
    const wantTree = !treesFull && (obsFull || deterministicUnit32(seed, roll, 0x52454752) < 0.62);
    for (let attempt = 0; attempt < 24; attempt += 1) {
      const gt = grassTiles[deterministicHash32(seed, roll * 31 + attempt * 17, 0x50524754) % grassTiles.length]!;
      const r = gt.row * SUBDIVISIONS_PER_PLOT + (deterministicHash32(seed, attempt * 13 + roll, 0x50524752) % 8);
      const c = gt.col * SUBDIVISIONS_PER_PLOT + (deterministicHash32(seed, attempt * 19 + roll, 0x50524743) % 8);
      let blocked = false;
      for (let i = 0; i < state.wildTrees.length; i += 1) {
        const wt = state.wildTrees[i]!;
        if (Math.abs(wt.microRow - r) <= 4 && Math.abs(wt.microCol - c) <= 4) { blocked = true; break; }
      }
      if (blocked) continue;
      for (let i = 0; i < state.groundObstacles.length; i += 1) {
        const ob = state.groundObstacles[i]!;
        if (Math.abs(ob.microRow - r) <= 3 && Math.abs(ob.microCol - c) <= 3) { blocked = true; break; }
      }
      if (blocked) continue;
      for (let i = 0; i < state.ponds.length && !blocked; i += 1) {
        const cells = state.ponds[i]!.cells;
        for (let j = 0; j < cells.length; j += 1) {
          const pc = cells[j]!;
          if (Math.abs(pc.row - r) <= 2 && Math.abs(pc.col - c) <= 2) { blocked = true; break; }
        }
      }
      if (blocked) continue;
      if (state.paths[`${r}_${c}`] || state.paths[`${r + 1}_${c + 1}`]) continue;
      if (wantTree) {
        const species = chooseWildTreeSpecies(r, c, r < 30 || c < 30, (seed ^ (roll * 131)) >>> 0);
        return {
          kind: 'tree',
          tree: {
            id: `tree_${r}_${c}_r${roll}`,
            species,
            stage: 'SAPLING',
            microRow: r,
            microCol: c,
            growthSecondsElapsed: 0,
            variantSeed: deterministicHash32(r, c, (seed ^ roll ^ 1777) >>> 0),
            clearingJob: null,
          },
        };
      }
      const kind = chooseGroundObstacleKind(r, c, r < 30 || c < 30, (seed ^ (roll * 193)) >>> 0);
      return {
        kind: 'obstacle',
        obstacle: {
          id: `obs_${kind.toLowerCase()}_${r}_${c}_r${roll}`,
          kind,
          microRow: r,
          microCol: c,
          variantSeed: deterministicHash32(r, c, (seed ^ roll ^ 2111) >>> 0),
          clearingJob: null,
        },
      };
    }
    return null;
  }

  const ctx = collectOutskirtsRegrowthContext(state);
  const preferTree =
    deterministicUnit32(state.worldSeed >>> 0, state.regrowthRollCount, 0x52454752) < 0.62;

  if (preferTree) {
    const tree = trySproutWildTreeFromContext(state, ctx);
    if (tree) return { kind: 'tree', tree };
    const obstacle = trySpawnObstacleFromContext(state, ctx);
    if (obstacle) return { kind: 'obstacle', obstacle };
    return null;
  }

  const obstacle = trySpawnObstacleFromContext(state, ctx);
  if (obstacle) return { kind: 'obstacle', obstacle };
  const tree = trySproutWildTreeFromContext(state, ctx);
  if (tree) return { kind: 'tree', tree };
  return null;
}

/**
 * Expands tiles AND populates only newly uncovered grass plots with fresh wilderness
 * trees, ground clearables, and the `65%` procedural pond roll when Town Hall upgrades.
 */
export function expandTownMapForLevel(
  state: Pick<
    TownState,
    | 'worldSeed'
    | 'tiles'
    | 'paths'
    | 'pathRotations'
    | 'wildTrees'
    | 'groundObstacles'
    | 'ponds'
  >,
  newLevel: number,
  populateNewWilderness = true,
): {
  readonly tiles: GridTile[];
  readonly wildTrees: readonly WildTree[];
  readonly groundObstacles: readonly GroundObstacle[];
  readonly ponds: readonly NaturalPond[];
} {
  const existingKeys = new Set(state.tiles.map((t) => `${t.row}_${t.col}`));
  const expandedTiles = expandTilesForLevel(state.tiles, newLevel, state.worldSeed);
  if (!populateNewWilderness) {
    return {
      tiles: expandedTiles,
      wildTrees: state.wildTrees,
      groundObstacles: state.groundObstacles,
      ponds: state.ponds,
    };
  }

  const newlyUnlockedGrass = expandedTiles.filter(
    (t) => t.terrain === 'GRASS' && !existingKeys.has(`${t.row}_${t.col}`),
  );
  if (newlyUnlockedGrass.length === 0) {
    return {
      tiles: expandedTiles,
      wildTrees: state.wildTrees,
      groundObstacles: state.groundObstacles,
      ponds: state.ponds,
    };
  }

  const blockedCellSet = new Set<string>();
  addPathsToBlockedSet(state.paths, state.pathRotations, blockedCellSet);
  for (const t of expandedTiles) {
    const b = t.building;
    if (!b) continue;
    const fw = buildingFootprintWidth(b);
    const fh = buildingFootprintHeight(b);
    for (let dr = 0; dr < fh; dr += 1) {
      for (let dc = 0; dc < fw; dc += 1) {
        blockedCellSet.add(pathKey(b.microRow + dr, b.microCol + dc));
      }
    }
  }

  const wilderness = generateWildernessForGrassTiles(
    newlyUnlockedGrass,
    expandedTiles,
    {
      isInitialSpawn: false,
      worldSeed: state.worldSeed,
      existingPonds: state.ponds,
      existingTrees: state.wildTrees,
      existingGroundObstacles: state.groundObstacles,
      blockedCellSet,
      thExpansionLevel: newLevel,
    },
  );

  return {
    tiles: expandedTiles,
    wildTrees: wilderness.wildTrees,
    groundObstacles: wilderness.groundObstacles,
    ponds: wilderness.ponds,
  };
}

/** Starter micro-grid coordinates for the permanent movable `4×4` Town Well on host tile `(2, 4)`. */
export const TOWN_WELL_START_MICRO_ROW = 26;
export const TOWN_WELL_START_MICRO_COL = 44;

export interface InitialTownOptions {
  readonly worldSeed?: number;
  readonly initialTrueTimestampMillis?: number;
  readonly clockSource?: string;
  readonly isNtpSynced?: boolean;
  readonly worldClockSeconds?: number;
  /** Defaults to `true`: spawns procedural ponds, 3×3 wild trees & 4 brush/rock obstacles. */
  readonly populateWilderness?: boolean;
}

/**
 * Generates a fresh Day-1 Town Hall Level 1 town state:
 * - `3×3` meadow (`9` grass plots) + `7` NE/NW rim plots (`4 Forest / 3 Rock`) = `16` plots.
 * - `Town Hall Lv.1` dead-center at macro `(3, 3)` (`micro 30..39`, center `17.5, 17.5`), `2` starter villagers (Mayor + Frontier Guide).
 * - Both straight `1.0u` lanes from Town Hall to the SE & SW South Gates start clear of wilderness.
 * - Starting inventory (`STARTING_INVENTORY`): `100 Wood / 50 Stone / 18 Wheat / 6 Flour / 2 Bread / 90 Town Food / 5 Wheat Seeds`.
 */
export function generateInitialTownState(
  options: InitialTownOptions = {},
): TownState {
  const worldSeed = (options.worldSeed ?? DEFAULT_WORLD_SEED) >>> 0;
  const baseTiles = generateBaseTilesForLevel(1, worldSeed);

  const tiles: GridTile[] = baseTiles.map((tile) => {
    if (tile.row === TOWN_HALL_START_ROW && tile.col === TOWN_HALL_START_COL) {
      const townHall: PlacedBuilding = {
        id: `b_town_hall_${TOWN_HALL_START_ROW}_${TOWN_HALL_START_COL}`,
        type: 'TOWN_HALL',
        row: TOWN_HALL_START_ROW,
        col: TOWN_HALL_START_COL,
        level: 1,
        assignedWorkers: 0,
        customName: 'Town Hall Lv.1',
        productionProgress: 0,
        storedItems: {},
        cycleSecondsElapsed: 0,
        microRow: TOWN_HALL_START_ROW * SUBDIVISIONS_PER_PLOT,
        microCol: TOWN_HALL_START_COL * SUBDIVISIONS_PER_PLOT,
        rotated: false,
        isUnderConstruction: false,
        constructionSecondsRemaining: 0,
        constructionSecondsTotal: 0,
        isUpgrading: false,
        craftQueue: [],
        haulerTrip: null,
      };
      return { ...tile, building: townHall };
    }
    if (tile.row === 2 && tile.col === 4) {
      const townWell: PlacedBuilding = {
        id: 'b_town_well_2_4',
        type: 'TOWN_WELL',
        row: 2,
        col: 4,
        level: 1,
        assignedWorkers: 0,
        customName: 'Town Well',
        productionProgress: 0,
        storedItems: {},
        cycleSecondsElapsed: 0,
        microRow: TOWN_WELL_START_MICRO_ROW,
        microCol: TOWN_WELL_START_MICRO_COL,
        rotated: false,
        isUnderConstruction: false,
        constructionSecondsRemaining: 0,
        constructionSecondsTotal: 0,
        isUpgrading: false,
      };
      return { ...tile, building: townWell };
    }
    return tile;
  });

  // Protect Town Hall footprint (`30..39`), Town Well (`26..29, 44..47`), and both straight 1.0u TH1 lanes to the SE & SW South Gates.
  // Keep built-structure cells separate from empty grass gate lanes for pond placement so starter ponds
  // distribute symmetrically across all 4 quadrants without touching either gate lane.
  const starterBuildingCells = new Set<string>();
  const starterGateLaneCells = new Set<string>();
  const starterBlockedCells = new Set<string>();
  const thMicroR = TOWN_HALL_START_ROW * SUBDIVISIONS_PER_PLOT;
  const thMicroC = TOWN_HALL_START_COL * SUBDIVISIONS_PER_PLOT;
  for (let dr = 0; dr < SUBDIVISIONS_PER_PLOT; dr += 1) {
    for (let dc = 0; dc < SUBDIVISIONS_PER_PLOT; dc += 1) {
      const k = pathKey(thMicroR + dr, thMicroC + dc);
      starterBuildingCells.add(k);
      starterBlockedCells.add(k);
    }
  }
  for (let dr = 0; dr < 4; dr += 1) {
    for (let dc = 0; dc < 4; dc += 1) {
      const k = pathKey(TOWN_WELL_START_MICRO_ROW + dr, TOWN_WELL_START_MICRO_COL + dc);
      starterBuildingCells.add(k);
      starterBlockedCells.add(k);
    }
  }
  const maxGrassMicro = (1 + grassSizeForLevel(1) + 1) * SUBDIVISIONS_PER_PLOT - 1; // 49
  const gateLaneA = thMicroR + Math.floor(SUBDIVISIONS_PER_PLOT / 2) - 1; // 34
  const gateLaneB = gateLaneA + 1; // 35
  // SE gate lane (`row 34..35, col 40..49`)
  for (let c = thMicroC + SUBDIVISIONS_PER_PLOT; c <= maxGrassMicro; c += 1) {
    const ka = pathKey(gateLaneA, c);
    const kb = pathKey(gateLaneB, c);
    starterGateLaneCells.add(ka);
    starterGateLaneCells.add(kb);
    starterBlockedCells.add(ka);
    starterBlockedCells.add(kb);
  }
  // SW gate lane (`col 34..35, row 40..49`)
  for (let r = thMicroR + SUBDIVISIONS_PER_PLOT; r <= maxGrassMicro; r += 1) {
    const ka = pathKey(r, gateLaneA);
    const kb = pathKey(r, gateLaneB);
    starterGateLaneCells.add(ka);
    starterGateLaneCells.add(kb);
    starterBlockedCells.add(ka);
    starterBlockedCells.add(kb);
  }

  const shouldPopulate = options.populateWilderness ?? true;
  const wilderness = shouldPopulate
    ? generateWildernessForGrassTiles(tiles, tiles, {
        isInitialSpawn: true,
        worldSeed,
        blockedCellSet: starterBlockedCells,
        pondBlockedCellSet: starterBuildingCells,
        pondNoOverlapCellSet: starterGateLaneCells,
        thExpansionLevel: 1,
      })
    : { wildTrees: [], groundObstacles: [], ponds: [] };

  const initialFinds = shouldPopulate
    ? spawnInitialNatureFinds(
        {
          worldSeed,
          tiles,
          paths: {},
          wildTrees: wilderness.wildTrees,
          groundObstacles: wilderness.groundObstacles,
          ponds: wilderness.ponds,
        },
        starterBlockedCells,
      )
    : { natureFinds: [], natureFindRollCount: 0 };

  const startClock =
    options.worldClockSeconds ?? DEFAULT_START_WORLD_CLOCK_SECONDS;
  const initialInventory = { ...STARTING_INVENTORY };
  const initialMerchant =
    startClock < DAY_DURATION_SECONDS
      ? generateTravelingMerchantVisit(
          worldSeed,
          1,
          1,
          0,
          undefined,
          extractMerchantTownContext({
            tiles,
            inventory: initialInventory,
            ponds: wilderness.ponds,
          }),
        )
      : null;

  return {
    worldSeed,
    tiles,
    pantryRations: STARTING_PANTRY_RATIONS,
    inventory: initialInventory,
    seedPouch: { ...STARTING_SEED_POUCH },
    lastTrueTimestampMillis: options.initialTrueTimestampMillis ?? 0,
    lastClockSource: options.clockSource ?? 'Server Clock',
    isNtpSynced: options.isNtpSynced ?? false,
    totalTicks: 0,
    paths: {},
    foodConsumptionRemainderSeconds: 0,
    regrowthRemainderSeconds: 0,
    regrowthRollCount: 0,
    worldClockSeconds: startClock,
    dayNumber: 1,
    wildTrees: wilderness.wildTrees,
    groundObstacles: wilderness.groundObstacles,
    ponds: wilderness.ponds,
    travelingMerchant: initialMerchant,
    merchantLastRolledDay: 1,
    natureFinds: initialFinds.natureFinds,
    natureFindRemainderSeconds: 0,
    natureFindRollCount: initialFinds.natureFindRollCount,
    nextBuildingSerial: 1,
    harvestSerial: 0,
  };
}
