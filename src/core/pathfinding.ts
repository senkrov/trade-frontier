import {
  CELL_WORLD_SIZE,
  GROUND_OBSTACLE_SPECS,
  HAULER_ACTION_PAUSE_SECONDS,
  HAULER_SPEED_EMPTY,
  HAULER_SPEED_LADEN,
  MIN_HAULER_LEG_SECONDS,
  PATH_DEFINITIONS,
  SUBDIVISIONS_PER_PLOT,
  isRimBuildingType,
} from './constants';
import {
  buildingFootprintHeight,
  buildingFootprintWidth,
  computeMapMicroBounds,
  pathKey,
} from './coords';
import type {
  GridCoord,
  GridTile,
  GroundObstacle,
  NaturalPond,
  PathType,
  PlacedBuilding,
  TownState,
  WildTree,
} from './types';

/** Admissible minimum step cost matching `COBBLE_PATH` (`1 / 1.25 = 0.80`) & `DIRT_PATH` (`1 / 1.15 ≈ 0.87`). */
export const COBBLE_STEP_COST = 0.80;
export const DIRT_STEP_COST = 0.87;
const SQRT2 = Math.SQRT2;

const DIRECTIONS_8: readonly (readonly [number, number])[] = [
  [-1, 0],
  [1, 0],
  [0, -1],
  [0, 1],
  [-1, -1],
  [-1, 1],
  [1, -1],
  [1, 1],
];

export function getTileAt(
  state: TownState,
  row: number,
  col: number,
): GridTile | undefined {
  return state.tiles.find((t) => t.row === row && t.col === col);
}

export interface ResolvedPath {
  readonly type: PathType;
  readonly anchorRow: number;
  readonly anchorCol: number;
  readonly rotated: boolean;
}

export function isTwoByOnePathType(type: PathType): boolean {
  const def = PATH_DEFINITIONS[type];
  return def.footprintWidth === 2 && def.footprintHeight === 1;
}

export function isTwoByTwoPathType(type: PathType): boolean {
  const def = PATH_DEFINITIONS[type];
  return def.footprintWidth === 2 && def.footprintHeight === 2;
}

/** Snaps any micro-grid coordinate onto the clean `1.0u` (`2×2` subunit) road grid. */
export function snapRoadCoord(microRow: number, microCol: number): GridCoord {
  return {
    row: Math.floor(microRow / 2) * 2,
    col: Math.floor(microCol / 2) * 2,
  };
}

export function pathFootprintWidth(type: PathType, rotated = false): number {
  const def = PATH_DEFINITIONS[type];
  return rotated && def.rotatable ? def.footprintHeight : def.footprintWidth;
}

export function pathFootprintHeight(type: PathType, rotated = false): number {
  const def = PATH_DEFINITIONS[type];
  return rotated && def.rotatable ? def.footprintWidth : def.footprintHeight;
}

export const MAX_SAFE_GRID_COORD = 10_000;

export function isValidGridCoordInt(value: number): boolean {
  return Number.isSafeInteger(value) && value >= 0 && value <= MAX_SAFE_GRID_COORD;
}

export function getResolvedPathAt(
  state: TownState,
  microRow: number,
  microCol: number,
): ResolvedPath | undefined {
  if (!isValidGridCoordInt(microRow) || !isValidGridCoordInt(microCol)) return undefined;
  const directKey = pathKey(microRow, microCol);
  const directType = Object.hasOwn(state.paths, directKey)
    ? state.paths[directKey]
    : undefined;
  if (directType !== undefined) {
    const rotated =
      isTwoByOnePathType(directType) && Boolean(state.pathRotations?.[directKey]);
    return {
      type: directType,
      anchorRow: microRow,
      anchorCol: microCol,
      rotated,
    };
  }

  if (microCol > 0) {
    const leftKey = pathKey(microRow, microCol - 1);
    const leftType = Object.hasOwn(state.paths, leftKey)
      ? state.paths[leftKey]
      : undefined;
    if (leftType !== undefined) {
      if (isTwoByTwoPathType(leftType)) {
        return {
          type: leftType,
          anchorRow: microRow,
          anchorCol: microCol - 1,
          rotated: false,
        };
      }
      if (isTwoByOnePathType(leftType) && !state.pathRotations?.[leftKey]) {
        return {
          type: leftType,
          anchorRow: microRow,
          anchorCol: microCol - 1,
          rotated: false,
        };
      }
    }
  }

  if (microRow > 0) {
    const upKey = pathKey(microRow - 1, microCol);
    const upType = Object.hasOwn(state.paths, upKey)
      ? state.paths[upKey]
      : undefined;
    if (upType !== undefined) {
      if (isTwoByTwoPathType(upType)) {
        return {
          type: upType,
          anchorRow: microRow - 1,
          anchorCol: microCol,
          rotated: false,
        };
      }
      if (isTwoByOnePathType(upType) && Boolean(state.pathRotations?.[upKey])) {
        return {
          type: upType,
          anchorRow: microRow - 1,
          anchorCol: microCol,
          rotated: true,
        };
      }
    }
  }

  if (microRow > 0 && microCol > 0) {
    const diagKey = pathKey(microRow - 1, microCol - 1);
    const diagType = Object.hasOwn(state.paths, diagKey)
      ? state.paths[diagKey]
      : undefined;
    if (diagType !== undefined && isTwoByTwoPathType(diagType)) {
      return {
        type: diagType,
        anchorRow: microRow - 1,
        anchorCol: microCol - 1,
        rotated: false,
      };
    }
  }

  return undefined;
}

export function getPathAt(
  state: TownState,
  microRow: number,
  microCol: number,
): PathType | undefined {
  return getResolvedPathAt(state, microRow, microCol)?.type;
}

export function getBuildingAtMicro(
  state: TownState,
  microRow: number,
  microCol: number,
): PlacedBuilding | undefined {
  for (const tile of state.tiles) {
    const b = tile.building;
    if (!b) continue;
    const fh = buildingFootprintHeight(b);
    const fw = buildingFootprintWidth(b);
    if (
      microRow >= b.microRow &&
      microRow < b.microRow + fh &&
      microCol >= b.microCol &&
      microCol < b.microCol + fw
    ) {
      return b;
    }
  }
  return undefined;
}

export function getBuildingById(
  state: TownState,
  buildingId: string,
): PlacedBuilding | undefined {
  return state.tiles.find((t) => t.building?.id === buildingId)?.building ?? undefined;
}

export function isCellOccupiedByBuilding(
  state: TownState,
  microRow: number,
  microCol: number,
  excludeBuildingId?: string | ReadonlySet<string>,
): boolean {
  for (const tile of state.tiles) {
    const b = tile.building;
    if (!b) continue;
    if (
      excludeBuildingId !== undefined &&
      (typeof excludeBuildingId === 'string'
        ? b.id === excludeBuildingId
        : excludeBuildingId.has(b.id))
    ) {
      continue;
    }
    const fh = buildingFootprintHeight(b);
    const fw = buildingFootprintWidth(b);
    if (
      microRow >= b.microRow &&
      microRow < b.microRow + fh &&
      microCol >= b.microCol &&
      microCol < b.microCol + fw
    ) {
      return true;
    }
  }
  return false;
}

export function getWildTreeAtMicro(
  state: TownState,
  microRow: number,
  microCol: number,
): WildTree | undefined {
  return state.wildTrees.find(
    (t) =>
      microRow >= t.microRow &&
      microRow <= t.microRow + 1 &&
      microCol >= t.microCol &&
      microCol <= t.microCol + 1,
  );
}

export function getGroundObstacleAtMicro(
  state: TownState,
  microRow: number,
  microCol: number,
): GroundObstacle | undefined {
  return state.groundObstacles.find((o) => {
    const size = GROUND_OBSTACLE_SPECS[o.kind].footprintSize;
    return (
      microRow >= o.microRow &&
      microRow < o.microRow + size &&
      microCol >= o.microCol &&
      microCol < o.microCol + size
    );
  });
}

export function getPondAtMicro(
  state: TownState,
  microRow: number,
  microCol: number,
): NaturalPond | undefined {
  return state.ponds.find((pond) =>
    pond.cells.some((c) => c.row === microRow && c.col === microCol),
  );
}

export function isCellOccupiedByWildObstacle(
  state: TownState,
  microRow: number,
  microCol: number,
): boolean {
  return (
    getWildTreeAtMicro(state, microRow, microCol) !== undefined ||
    getGroundObstacleAtMicro(state, microRow, microCol) !== undefined ||
    getPondAtMicro(state, microRow, microCol) !== undefined
  );
}

export interface ApproachCandidate {
  readonly row: number;
  readonly col: number;
  /** Optional tie-break penalty in cell-steps (e.g., `+0.35` on diagonal tree corners to prefer flat faces). */
  readonly tieBreakPenalty?: number;
}

function computeMicroPathTravelCost(
  state: TownState,
  path: readonly GridCoord[],
): number {
  if (path.length <= 1) return 0;
  let cost = 0;
  for (let i = 1; i < path.length; i += 1) {
    const a = path[i - 1]!;
    const b = path[i]!;
    const dr = Math.abs(b.row - a.row);
    const dc = Math.abs(b.col - a.col);
    const stepLen = dr === 1 && dc === 1 ? Math.SQRT2 : Math.hypot(dr, dc);
    const speedMult = pathSpeedMultiplierAt(state, b.row, b.col);
    cost += stepLen / Math.max(0.5, speedMult);
  }
  return cost;
}

/**
 * Intelligently chooses the shortest A*-reachable unobstructed approach cell from `from`
 * among `candidates` surrounding any side (N/S/E/W + corners) of a tree, obstacle, pond,
 * or building perimeter.
 *
 * - Returns immediately (`0` A* calls) if `from` is already one of the walkable candidates.
 * - Uses a 1-call A* fast path when the directly facing side is unobstructed.
 * - Whenever fences, walls, ponds, or buildings force a detour, evaluates diverse compass
 *   sectors (N/S/E/W) so villagers naturally approach and operate from the shortest open side.
 */
export function findBestApproachCell(
  state: TownState,
  from: GridCoord | undefined,
  candidates: readonly ApproachCandidate[],
  centerRow?: number,
  centerCol?: number,
): GridCoord | null {
  if (candidates.length === 0) return null;

  const dedup = new Map<string, ApproachCandidate>();
  for (let i = 0; i < candidates.length; i += 1) {
    const cand = candidates[i]!;
    if (!isWalkableForVillager(state, cand.row, cand.col)) continue;
    const key = `${cand.row}_${cand.col}`;
    const prev = dedup.get(key);
    if (!prev || (cand.tieBreakPenalty ?? 0) < (prev.tieBreakPenalty ?? 0)) {
      dedup.set(key, cand);
    }
  }
  const valid = Array.from(dedup.values());
  if (valid.length === 0) return null;

  if (!from) {
    valid.sort((a, b) => (a.tieBreakPenalty ?? 0) - (b.tieBreakPenalty ?? 0));
    return { row: valid[0]!.row, col: valid[0]!.col };
  }

  // Already standing on an unobstructed perimeter spot — operate right where we are!
  const standingMatch = dedup.get(`${from.row}_${from.col}`);
  if (standingMatch) {
    return { row: standingMatch.row, col: standingMatch.col };
  }

  const scored = valid
    .map((cand) => {
      const dist = Math.hypot(cand.row - from.row, cand.col - from.col);
      return {
        cand,
        dist,
        euclidScore: dist + (cand.tieBreakPenalty ?? 0),
      };
    })
    .sort((a, b) => a.euclidScore - b.euclidScore);

  // If `from` is inside a building plot (e.g. a worker stepping out of an upgrading building),
  // step straight out to the closest open edge cell without running A* from an unwalkable cell.
  if (!isWalkableForVillager(state, from.row, from.col)) {
    const first = scored[0]!.cand;
    return { row: first.row, col: first.col };
  }

  let cR = centerRow;
  let cC = centerCol;
  if (cR === undefined || cC === undefined) {
    let sumR = 0;
    let sumC = 0;
    for (let i = 0; i < valid.length; i += 1) {
      sumR += valid[i]!.row;
      sumC += valid[i]!.col;
    }
    cR = sumR / valid.length;
    cC = sumC / valid.length;
  }

  // Diversify test set: top 3 closest overall + closest in each compass sector (N/S/E/W)
  const testSet: typeof scored = [];
  const addedKeys = new Set<string>();
  const addItem = (entry: (typeof scored)[number]): void => {
    const key = `${entry.cand.row}_${entry.cand.col}`;
    if (addedKeys.has(key)) return;
    addedKeys.add(key);
    testSet.push(entry);
  };

  for (let i = 0; i < Math.min(3, scored.length); i += 1) {
    addItem(scored[i]!);
  }
  const bestBySector: ((typeof scored)[number] | null)[] = [null, null, null, null];
  for (let i = 0; i < scored.length; i += 1) {
    const entry = scored[i]!;
    const dr = entry.cand.row - cR;
    const dc = entry.cand.col - cC;
    const sector =
      Math.abs(dr) >= Math.abs(dc) ? (dr < 0 ? 0 : 1) : dc < 0 ? 2 : 3;
    if (!bestBySector[sector]) {
      bestBySector[sector] = entry;
    }
  }
  for (let s = 0; s < 4; s += 1) {
    const entry = bestBySector[s];
    if (entry) addItem(entry);
  }

  let bestCoord: GridCoord | null = null;
  let bestCost = Number.POSITIVE_INFINITY;

  for (let i = 0; i < testSet.length; i += 1) {
    const entry = testSet[i]!;
    const path = findMicroPath(state, from, entry.cand);
    if (path.length === 0) continue;
    const end = path[path.length - 1]!;
    if (end.row !== entry.cand.row || end.col !== entry.cand.col) continue;
    const travelCost = computeMicroPathTravelCost(state, path);
    const totalScore = travelCost + (entry.cand.tieBreakPenalty ?? 0);
    if (totalScore < bestCost) {
      bestCost = totalScore;
      bestCoord = { row: entry.cand.row, col: entry.cand.col };
    }
    // Fast-path exit when the closest facing side has an unobstructed direct route
    if (i === 0 && travelCost <= entry.dist + 1.25) {
      return bestCoord;
    }
  }

  if (bestCoord) return bestCoord;
  const fallback = scored[0]!.cand;
  return { row: fallback.row, col: fallback.col };
}

function findAdjacentWalkableCellForFootprint(
  state: TownState,
  microRow: number,
  microCol: number,
  size: number,
  from?: GridCoord,
): GridCoord | null {
  const maxR = microRow + size;
  const maxC = microCol + size;
  const candidates: ApproachCandidate[] = [];
  for (let r = microRow - 1; r <= maxR; r += 1) {
    for (let c = microCol - 1; c <= maxC; c += 1) {
      if (r >= microRow && r < maxR && c >= microCol && c < maxC) continue;
      if (!isWalkableForVillager(state, r, c)) continue;
      const isCorner =
        (r === microRow - 1 || r === maxR) && (c === microCol - 1 || c === maxC);
      candidates.push({
        row: r,
        col: c,
        // Gently prefer flat N/S/E/W trunk/rock faces on near ties while keeping corners usable
        tieBreakPenalty: isCorner ? 0.35 : 0,
      });
    }
  }
  const best = findBestApproachCell(
    state,
    from,
    candidates,
    microRow + (size - 1) * 0.5,
    microCol + (size - 1) * 0.5,
  );
  if (best) return best;
  return findNearestWalkableGrass(state, microRow, microCol);
}

export function findAdjacentWalkableCellForTree(
  state: TownState,
  tree: WildTree,
  from?: GridCoord,
): GridCoord | null {
  return findAdjacentWalkableCellForFootprint(state, tree.microRow, tree.microCol, 2, from);
}

export function findAdjacentWalkableCellForObstacle(
  state: TownState,
  obstacle: GroundObstacle,
  from?: GridCoord,
): GridCoord | null {
  return findAdjacentWalkableCellForFootprint(
    state,
    obstacle.microRow,
    obstacle.microCol,
    GROUND_OBSTACLE_SPECS[obstacle.kind].footprintSize,
    from,
  );
}

export function findAdjacentWalkableCellForPond(
  state: TownState,
  pond: NaturalPond,
  from?: GridCoord,
): GridCoord | null {
  const pondSet = new Set(pond.cells.map((c) => `${c.row}_${c.col}`));
  const candidates: ApproachCandidate[] = [];
  let sumR = 0;
  let sumC = 0;
  for (const cell of pond.cells) {
    sumR += cell.row;
    sumC += cell.col;
    for (const [dr, dc] of DIRECTIONS_8) {
      const r = cell.row + dr;
      const c = cell.col + dc;
      if (pondSet.has(`${r}_${c}`)) continue;
      if (!isWalkableForVillager(state, r, c)) continue;
      const isDiag = dr !== 0 && dc !== 0;
      candidates.push({
        row: r,
        col: c,
        tieBreakPenalty: isDiag ? 0.25 : 0,
      });
    }
  }
  const n = Math.max(1, pond.cells.length);
  const best = findBestApproachCell(state, from, candidates, sumR / n, sumC / n);
  if (best) return best;
  const anchor = pond.cells[0];
  return anchor ? findNearestWalkableGrass(state, anchor.row, anchor.col) : null;
}

/**
 * Movement speed multiplier for a villager walking on micro-grid cell `(microRow, microCol)`.
 * - `DIRT_PATH`: `1.15×` (`+15%`)
 * - `COBBLE_PATH`: `1.25×` (`+25%`)
 * - `WOOD_GATE` / `STONE_GATE` / grass: `1.00×`
 */
export function pathSpeedMultiplierAt(
  state: TownState,
  microRow: number,
  microCol: number,
): number {
  const path = getPathAt(state, microRow, microCol);
  return path ? PATH_DEFINITIONS[path].speedMultiplier : 1.0;
}

/**
 * Checks if a micro-cell is valid and walkable for villagers & haulers.
 * - `WOOD_GATE` and `STONE_GATE` are walkable (`blocksMovement: false`).
 * - `WOOD_FENCE`, `STONE_WALL`, `TRIMMED_HEDGE`, `WOOD_TORCH`, `WOOD_BENCH`, `STREET_LAMP` block movement.
 */
export function isWalkableForVillager(
  state: TownState,
  microRow: number,
  microCol: number,
): boolean {
  if (microRow < 0 || microCol < 0) return false;
  const macroR = Math.floor(microRow / SUBDIVISIONS_PER_PLOT);
  const macroC = Math.floor(microCol / SUBDIVISIONS_PER_PLOT);
  const tile = getTileAt(state, macroR, macroC);
  if (!tile || tile.terrain !== 'GRASS') return false;
  if (isCellOccupiedByBuilding(state, microRow, microCol)) return false;
  if (isCellOccupiedByWildObstacle(state, microRow, microCol)) return false;
  const path = getPathAt(state, microRow, microCol);
  if (path && PATH_DEFINITIONS[path].blocksMovement) return false;
  return true;
}

export function resolvePathRotation(
  state: TownState,
  microRow: number,
  microCol: number,
  pathType: PathType,
  rotated?: boolean,
): boolean {
  if (!isTwoByOnePathType(pathType)) return false;
  if (rotated !== undefined) return rotated;
  if (pathType === 'WOOD_GATE' || pathType === 'STONE_GATE' || pathType === 'STONE_ARCH_GATE') {
    const connectNS =
      doesWallConnectTo(state, microRow - 1, microCol) ||
      doesWallConnectTo(state, microRow + 2, microCol);
    const connectEW =
      doesWallConnectTo(state, microRow, microCol - 1) ||
      doesWallConnectTo(state, microRow, microCol + 2);
    return connectNS && !connectEW;
  }
  return false;
}

/**
 * Checks whether a path/border/prop tile (1×1 or 2×1) can be placed at micro-cell `(microRow, microCol)`.
 * Allows upgrading `DIRT_PATH -> COBBLE_PATH` in-place when `targetType === 'COBBLE_PATH'`.
 */
export function canPlacePath(
  state: TownState,
  microRow: number,
  microCol: number,
  pathType: PathType,
  rotated?: boolean,
): boolean;
export function canPlacePath(
  state: TownState,
  microRow: number,
  microCol: number,
  ignoreMicroCoord?: GridCoord,
  targetType?: PathType,
  rotated?: boolean,
): boolean;
export function canPlacePath(
  state: TownState,
  microRow: number,
  microCol: number,
  pathTypeOrIgnore?: PathType | GridCoord,
  rotatedOrTargetType?: boolean | PathType,
  maybeRotated?: boolean,
): boolean {
  let ignoreMicroCoord: GridCoord | undefined;
  let targetType: PathType | undefined;
  let rotated: boolean | undefined;

  if (typeof pathTypeOrIgnore === 'string') {
    targetType = pathTypeOrIgnore;
    rotated = typeof rotatedOrTargetType === 'boolean' ? rotatedOrTargetType : undefined;
  } else {
    ignoreMicroCoord = pathTypeOrIgnore;
    targetType = typeof rotatedOrTargetType === 'string' ? rotatedOrTargetType : undefined;
    rotated = maybeRotated;
  }

  if (!isValidGridCoordInt(microRow) || !isValidGridCoordInt(microCol)) {
    return false;
  }

  const isRoad2x2 = targetType !== undefined && isTwoByTwoPathType(targetType);
  const anchorRow = isRoad2x2 ? Math.floor(microRow / 2) * 2 : microRow;
  const anchorCol = isRoad2x2 ? Math.floor(microCol / 2) * 2 : microCol;
  if (!isValidGridCoordInt(anchorRow) || !isValidGridCoordInt(anchorCol)) {
    return false;
  }

  const effectiveRotated = targetType
    ? resolvePathRotation(state, anchorRow, anchorCol, targetType, rotated)
    : false;
  const fw = targetType ? pathFootprintWidth(targetType, effectiveRotated) : 1;
  const fh = targetType ? pathFootprintHeight(targetType, effectiveRotated) : 1;

  for (let r = anchorRow; r < anchorRow + fh; r += 1) {
    for (let c = anchorCol; c < anchorCol + fw; c += 1) {
      if (r < 0 || c < 0) return false;
      const macroR = Math.floor(r / SUBDIVISIONS_PER_PLOT);
      const macroC = Math.floor(c / SUBDIVISIONS_PER_PLOT);
      const tile = getTileAt(state, macroR, macroC);
      if (!tile || tile.terrain !== 'GRASS') return false;
      if (isCellOccupiedByBuilding(state, r, c)) return false;
      if (isCellOccupiedByWildObstacle(state, r, c)) return false;

      const resolved = getResolvedPathAt(state, r, c);
      if (resolved === undefined) continue;
      if (
        ignoreMicroCoord &&
        resolved.anchorRow === ignoreMicroCoord.row &&
        resolved.anchorCol === ignoreMicroCoord.col
      ) {
        continue;
      }
      if (
        isRoad2x2 &&
        targetType === 'COBBLE_PATH' &&
        resolved.type === 'DIRT_PATH' &&
        resolved.anchorRow === anchorRow &&
        resolved.anchorCol === anchorCol
      ) {
        continue;
      }
      return false;
    }
  }
  return true;
}

export function isBuildingWallSocket(
  state: TownState,
  microRow: number,
  microCol: number,
): boolean {
  if (microRow < 0 || microCol < 0) return false;
  const b = getBuildingAtMicro(state, microRow, microCol);
  if (!b || b.isUnderConstruction) return false;
  const fw = buildingFootprintWidth(b);
  const fh = buildingFootprintHeight(b);
  const localU = b.rotated ? microCol - b.microCol : microRow - b.microRow;
  const localV = b.rotated
    ? fh - 1 - (microRow - b.microRow)
    : microCol - b.microCol;
  const maxU = (b.rotated ? fw : fh) - 1;
  const maxV = (b.rotated ? fh : fw) - 1;

  if (b.type === 'TOWN_HALL') {
    const onPerimeter =
      localU === 0 || localU === maxU || localV === 0 || localV === maxV;
    const isFrontGate = localU === maxU && (localV === 4 || localV === 5);
    return onPerimeter && !isFrontGate;
  }
  if (b.type === 'FARM_PLOT') {
    if (b.level <= 1) return false;
    const onPerimeter =
      localU === 0 || localU === maxU || localV === 0 || localV === maxV;
    const isSouthHarvestBay =
      (localU === maxU && localV >= maxV - 2) ||
      (localV === maxV && localU >= maxU - 2);
    return onPerimeter && !isSouthHarvestBay;
  }
  if (
    b.type === 'SHEEP_PASTURE' ||
    b.type === 'CHICKEN_COOP' ||
    b.type === 'COW_PASTURE' ||
    b.type === 'PIG_PEN'
  ) {
    const onPerimeter =
      localU === 0 || localU === maxU || localV === 0 || localV === maxV;
    const isFrontGate = localU === maxU && localV >= 2 && localV <= 4;
    const isSouthEastBay =
      (localU === maxU && localV >= 6) || (localV === maxV && localU >= 6);
    return onPerimeter && !isFrontGate && !isSouthEastBay;
  }
  if (
    b.type === 'WOOD_STORAGE' ||
    b.type === 'STONE_STORAGE' ||
    b.type === 'GRANARY_BARN'
  ) {
    if (b.level <= 3) return false;
    const onPerimeter =
      localU === 0 || localU === maxU || localV === 0 || localV === maxV;
    const isFrontEntry = localU === maxU && (localV === 2 || localV === 3);
    return onPerimeter && !isFrontEntry;
  }
  return false;
}

/**
 * Returns `true` when `(microRow, microCol)` lies immediately on the solid
 * wooden outer border fence along the active south (SE & SW) unlocked perimeter.
 */
export function isSouthBorderFenceCell(
  state: TownState,
  microRow: number,
  microCol: number,
): boolean {
  const bounds = computeMapMicroBounds(state);
  const onSeBorder =
    microCol === bounds.grassMaxMicroCol + 1 &&
    microRow >= bounds.grassMinMicroRow &&
    microRow <= bounds.grassMaxMicroRow;
  const onSwBorder =
    microRow === bounds.grassMaxMicroRow + 1 &&
    microCol >= bounds.grassMinMicroCol &&
    microCol <= bounds.grassMaxMicroCol;
  return onSeBorder || onSwBorder;
}

export type WallConnectionKind = 'none' | 'path' | 'building' | 'border';

function isCompatibleWallNeighbor(
  neighborType: PathType,
  sourceType?: PathType,
): boolean {
  if (!PATH_DEFINITIONS[neighborType].connectsAsWall) return false;
  // Living trimmed hedges only join with other trimmed hedges — never with wooden fences, stone walls, or gates.
  if (sourceType === 'TRIMMED_HEDGE') {
    return neighborType === 'TRIMMED_HEDGE';
  }
  if (neighborType === 'TRIMMED_HEDGE') {
    return false;
  }
  return true;
}

export function getWallConnectionKind(
  state: TownState,
  microRow: number,
  microCol: number,
  previewCoord?: GridCoord,
  previewType?: PathType,
  sourceType?: PathType,
): WallConnectionKind {
  if (microRow < 0 || microCol < 0) return 'none';
  if (
    previewCoord &&
    previewType &&
    isCompatibleWallNeighbor(previewType, sourceType) &&
    previewCoord.row === microRow &&
    previewCoord.col === microCol
  ) {
    return 'path';
  }
  const p = getPathAt(state, microRow, microCol);
  if (p && isCompatibleWallNeighbor(p, sourceType)) return 'path';
  if (sourceType === 'TRIMMED_HEDGE') return 'none';
  if (isBuildingWallSocket(state, microRow, microCol)) return 'building';
  if (isSouthBorderFenceCell(state, microRow, microCol)) return 'border';
  return 'none';
}

export function isBuildingPathSocket(
  state: TownState,
  microRow: number,
  microCol: number,
): boolean {
  if (microRow < 0 || microCol < 0) return false;
  const b = getBuildingAtMicro(state, microRow, microCol);
  if (!b || b.isUnderConstruction) return false;
  const fw = buildingFootprintWidth(b);
  const fh = buildingFootprintHeight(b);
  const localU = b.rotated ? microCol - b.microCol : microRow - b.microRow;
  const localV = b.rotated
    ? fh - 1 - (microRow - b.microRow)
    : microCol - b.microCol;
  const maxU = (b.rotated ? fw : fh) - 1;
  const midV = Math.floor((b.rotated ? fh : fw) / 2);
  if (b.type === 'TOWN_HALL') {
    return localU === 9 && localV >= 2 && localV <= 7;
  }
  return localU === maxU && (localV === midV - 1 || localV === midV);
}

export function doesWallConnectTo(
  state: TownState,
  microRow: number,
  microCol: number,
  previewCoord?: GridCoord,
  previewType?: PathType,
  sourceType?: PathType,
): boolean {
  return (
    getWallConnectionKind(
      state,
      microRow,
      microCol,
      previewCoord,
      previewType,
      sourceType,
    ) !== 'none'
  );
}

export function doesRoadConnectTo(
  state: TownState,
  microRow: number,
  microCol: number,
  previewCoord?: GridCoord,
  previewType?: PathType,
): boolean {
  if (microRow < 0 || microCol < 0) return false;
  if (
    previewCoord &&
    previewType &&
    PATH_DEFINITIONS[previewType].isRoad &&
    previewCoord.row === microRow &&
    previewCoord.col === microCol
  ) {
    return true;
  }
  const p = getPathAt(state, microRow, microCol);
  if (p && PATH_DEFINITIONS[p].isRoad) return true;
  return isBuildingPathSocket(state, microRow, microCol);
}

/**
 * Returns `true` for continuous chain-buildable road and border items (`PATH` and
 * `BORDER`) that expose directional extension arrows around the last placed tile,
 * and `false` for single-placement constructs (`GATE`, `LIGHTING`, `FURNITURE`).
 */
export function isDirectionalChainPathType(type: PathType): boolean {
  const cat = PATH_DEFINITIONS[type].category;
  return cat === 'PATH' || cat === 'BORDER';
}

/**
 * Returns `true` when tapping an occupied cell (`existingType`) while placing
 * `activeType` should move the directional chain anchor to that cell for clean
 * branching corners/intersections instead of placing or upgrading:
 * - `'PATH'`: only when `existingType === activeType` (so tapping `DIRT_PATH` with
 *   `COBBLE_PATH` returns `false` and upgrades the road tile in-place).
 * - `'BORDER'`: whenever `PATH_DEFINITIONS[existingType].connectsAsWall` is `true`
 *   (any fence, wall, hedge, or gate).
 */
export function canBranchPathFromTile(
  activeType: PathType,
  existingType: PathType | undefined,
): boolean {
  if (!isDirectionalChainPathType(activeType) || existingType === undefined) {
    return false;
  }
  const activeDef = PATH_DEFINITIONS[activeType];
  if (activeDef.category === 'PATH') {
    return existingType === activeType;
  }
  return PATH_DEFINITIONS[existingType].connectsAsWall;
}

export function validDirectionalPathGhostCoords(
  state: TownState,
  anchor: GridCoord,
  targetType?: PathType,
): GridCoord[] {
  const isRoad2x2 = targetType !== undefined && isTwoByTwoPathType(targetType);
  const base = isRoad2x2 ? snapRoadCoord(anchor.row, anchor.col) : anchor;
  const step = isRoad2x2 ? 2 : 1;
  const dirs: GridCoord[] = [
    { row: base.row - step, col: base.col },
    { row: base.row, col: base.col + step },
    { row: base.row + step, col: base.col },
    { row: base.row, col: base.col - step },
  ];
  return dirs.filter((c) => canPlacePath(state, c.row, c.col, undefined, targetType));
}

export function findSouthCornerEntryCoord(
  state: TownState,
  building: PlacedBuilding,
): GridCoord {
  return findBuildingPickupCoord(state, building);
}

/**
 * Finds the best walkable meadow cell right at a building's loading apron / front
 * threshold (or the meadow foot of the hillside stepping stones for rim Quarries
 * and Logging Camps). Checks the preferred front edge first, then all remaining
 * perimeter cells around the building before falling back to `findNearestWalkableGrass`.
 */
export function findBuildingPickupCoord(
  state: TownState,
  building: PlacedBuilding,
  from?: GridCoord,
): GridCoord {
  const fh = buildingFootprintHeight(building);
  const fw = buildingFootprintWidth(building);
  const minR = building.microRow;
  const maxR = building.microRow + fh - 1;
  const minC = building.microCol;
  const maxC = building.microCol + fw - 1;
  const midR = minR + Math.floor(fh / 2);
  const midC = minC + Math.floor(fw / 2);

  const preferred: GridCoord[] = [];
  if (isRimBuildingType(building.type)) {
    const isNeRim = building.row === 1 && building.col >= 2;
    const isNwRim = building.col === 1 && building.row >= 2;
    if (isNeRim) {
      // Foot of NE hillside stepping stones along south edge (row = maxR + 1)
      preferred.push(
        { row: maxR + 1, col: midC },
        { row: maxR + 1, col: midC + 1 },
        { row: maxR + 1, col: midC - 1 },
        { row: maxR + 1, col: maxC },
        { row: maxR + 1, col: minC },
        { row: maxR + 1, col: maxC + 1 },
      );
    } else if (isNwRim) {
      // Foot of NW hillside stepping stones along east edge (col = maxC + 1)
      preferred.push(
        { row: midR, col: maxC + 1 },
        { row: midR + 1, col: maxC + 1 },
        { row: midR - 1, col: maxC + 1 },
        { row: maxR, col: maxC + 1 },
        { row: minR, col: maxC + 1 },
        { row: maxR + 1, col: maxC + 1 },
      );
    } else {
      // Corner rim plot (1, 1) -> SE corner meadow apron
      preferred.push(
        { row: maxR + 1, col: maxC + 1 },
        { row: maxR + 1, col: maxC },
        { row: maxR, col: maxC + 1 },
      );
    }
  } else if (building.rotated) {
    // Rotated SE-facing doorway (east edge col = maxC + 1)
    preferred.push(
      { row: midR, col: maxC + 1 },
      { row: maxR, col: maxC + 1 },
      { row: Math.max(minR, midR - 1), col: maxC + 1 },
      { row: maxR + 1, col: maxC + 1 },
      { row: maxR + 1, col: midC },
    );
  } else {
    // Default SW-facing doorway (south edge row = maxR + 1)
    preferred.push(
      { row: maxR + 1, col: midC },
      { row: maxR + 1, col: maxC },
      { row: maxR + 1, col: Math.max(minC, midC - 1) },
      { row: maxR + 1, col: maxC + 1 },
      { row: midR, col: maxC + 1 },
    );
  }

  // Prefer walkable front-apron cells (picking nearest to `from` among adjacent front candidates)
  let bestFront: GridCoord | null = null;
  let bestFrontDistSq = Number.POSITIVE_INFINITY;
  for (const cand of preferred) {
    if (!isWalkableForVillager(state, cand.row, cand.col)) continue;
    if (!from) return cand;
    const dr = cand.row - from.row;
    const dc = cand.col - from.col;
    const dSq = dr * dr + dc * dc;
    if (dSq < bestFrontDistSq) {
      bestFrontDistSq = dSq;
      bestFront = cand;
    }
  }
  if (bestFront) return bestFront;

  // Otherwise check the entire 1-cell ring around the footprint
  let bestPerimeter: GridCoord | null = null;
  let bestPerimDistSq = Number.POSITIVE_INFINITY;
  const refR = from?.row ?? maxR + 1;
  const refC = from?.col ?? midC;
  for (let r = minR - 1; r <= maxR + 1; r += 1) {
    for (let c = minC - 1; c <= maxC + 1; c += 1) {
      if (r >= minR && r <= maxR && c >= minC && c <= maxC) continue;
      if (!isWalkableForVillager(state, r, c)) continue;
      const dr = r - refR;
      const dc = c - refC;
      const dSq = dr * dr + dc * dc;
      if (dSq < bestPerimDistSq) {
        bestPerimDistSq = dSq;
        bestPerimeter = { row: r, col: c };
      }
    }
  }
  if (bestPerimeter) return bestPerimeter;

  return (
    findNearestWalkableGrass(state, maxR + 1, midC) ?? {
      row: Math.max(0, maxR + 1),
      col: Math.max(0, midC),
    }
  );
}

/**
 * Computes exact travel duration (seconds) along a micro-grid A* polyline,
 * honoring per-cell road multipliers (`1.15×` Dirt Path, `1.25×` Cobblestone Path).
 */
export function computePathTravelSeconds(
  state: TownState,
  path: readonly GridCoord[],
  baseSpeed: number,
): number {
  if (path.length <= 1 || baseSpeed <= 0) return 0;
  let totalSec = 0;
  for (let i = 1; i < path.length; i += 1) {
    const a = path[i - 1]!;
    const b = path[i]!;
    const dist = Math.hypot(b.row - a.row, b.col - a.col) * CELL_WORLD_SIZE;
    if (dist <= 0) continue;
    const multA = pathSpeedMultiplierAt(state, a.row, a.col);
    const multB = pathSpeedMultiplierAt(state, b.row, b.col);
    const stepSpeed = baseSpeed * ((multA + multB) * 0.5);
    totalSec += dist / Math.max(0.1, stepSpeed);
  }
  return totalSec;
}

export interface HaulerLegPlan {
  readonly startCoord: GridCoord;
  readonly destCoord: GridCoord;
  readonly path: readonly GridCoord[];
  readonly durationSeconds: number;
}

/**
 * Computes the exact authoritative A* path and travel duration (seconds) for one
 * Specialist Hauler leg between two buildings, shared identically by the pure
 * simulation engine (`src/core/simulation.ts`), Cloudflare Worker, and 3D Hauler AI.
 */
export function computeHaulerLegPlan(
  state: TownState,
  fromBuilding: PlacedBuilding,
  toBuilding: PlacedBuilding,
  carryingLoad: boolean,
): HaulerLegPlan {
  const toCenter: GridCoord = {
    row: toBuilding.microRow + Math.floor(buildingFootprintHeight(toBuilding) / 2),
    col: toBuilding.microCol + Math.floor(buildingFootprintWidth(toBuilding) / 2),
  };
  const fromCenter: GridCoord = {
    row: fromBuilding.microRow + Math.floor(buildingFootprintHeight(fromBuilding) / 2),
    col: fromBuilding.microCol + Math.floor(buildingFootprintWidth(fromBuilding) / 2),
  };
  const startCoord = findBuildingPickupCoord(state, fromBuilding, toCenter);
  const destCoord = findBuildingPickupCoord(state, toBuilding, fromCenter);
  const path = findMicroPath(state, startCoord, destCoord, { isHauler: true });
  const baseSpeed = carryingLoad ? HAULER_SPEED_LADEN : HAULER_SPEED_EMPTY;
  const walkSec = computePathTravelSeconds(state, path, baseSpeed);
  // If walls completely seal off the destination so A* returned a partial fallback path,
  // add a slow off-road traversal penalty for the unreached gap so sealing a building never speeds up hauling.
  const endCell = path.length > 0 ? path[path.length - 1]! : startCoord;
  const unreachedDist =
    Math.hypot(destCoord.row - endCell.row, destCoord.col - endCell.col) * CELL_WORLD_SIZE;
  const unreachedPenalty = unreachedDist > 0 ? unreachedDist / (baseSpeed * 0.5) : 0;
  const durationSeconds = Math.max(
    MIN_HAULER_LEG_SECONDS,
    Math.round((walkSec + unreachedPenalty + HAULER_ACTION_PAUSE_SECONDS) * 100) / 100,
  );
  return {
    startCoord,
    destCoord,
    path,
    durationSeconds,
  };
}

export function findNearestWalkableGrass(
  state: TownState,
  targetRow: number,
  targetCol: number,
): GridCoord | null {
  const bounds = computeMapMicroBounds(state);
  let bestCoord: GridCoord | null = null;
  let bestDistSq = Number.POSITIVE_INFINITY;

  for (let r = bounds.grassMinMicroRow; r <= bounds.grassMaxMicroRow; r += 1) {
    for (let c = bounds.grassMinMicroCol; c <= bounds.grassMaxMicroCol; c += 1) {
      if (!isWalkableForVillager(state, r, c)) continue;
      const dr = r - targetRow;
      const dc = c - targetCol;
      const distSq = dr * dr + dc * dc;
      if (distSq < bestDistSq) {
        bestDistSq = distSq;
        bestCoord = { row: r, col: c };
      }
    }
  }
  return bestCoord;
}

export interface MicroPathOptions {
  readonly isHauler?: boolean;
}

export interface WalkabilityGrid {
  readonly minR: number;
  readonly maxR: number;
  readonly minC: number;
  readonly maxC: number;
  readonly grassMinR: number;
  readonly grassMaxR: number;
  readonly grassMinC: number;
  readonly grassMaxC: number;
  readonly stride: number;
  readonly rows: number;
  readonly cellCount: number;
  readonly walkable: Uint8Array;
  readonly roadTier: Uint8Array;
  readonly buildingTileIdx: Int16Array;
  readonly hasCobblePaths: boolean;
  readonly hasDirtPaths: boolean;
  // Reusable A* scratch buffers (zero per-search allocation)
  readonly gScore: Float64Array;
  readonly parent: Int32Array;
  readonly seenStamp: Uint32Array;
  stamp: number;
  heapIdx: Int32Array;
  heapF: Float64Array;
  heapG: Float64Array;
}

export function buildWalkabilityGrid(
  state: TownState,
  extraPoints?: readonly GridCoord[],
): WalkabilityGrid {
  const bounds = computeMapMicroBounds(state);
  let minR = bounds.minMicroRow;
  let maxR = bounds.maxMicroRow;
  let minC = bounds.minMicroCol;
  let maxC = bounds.maxMicroCol;
  if (extraPoints) {
    for (let i = 0; i < extraPoints.length; i += 1) {
      const p = extraPoints[i]!;
      if (p.row < minR) minR = p.row;
      if (p.row > maxR) maxR = p.row;
      if (p.col < minC) minC = p.col;
      if (p.col > maxC) maxC = p.col;
    }
  }
  const stride = maxC - minC + 1;
  const rows = maxR - minR + 1;
  const cellCount = rows * stride;

  const walkable = new Uint8Array(cellCount);
  const roadTier = new Uint8Array(cellCount);
  const buildingTileIdx = new Int16Array(cellCount);
  buildingTileIdx.fill(-1);

  const inGrid = (r: number, c: number): boolean =>
    r >= minR && r <= maxR && c >= minC && c <= maxC;

  // Stamp GRASS macro plots directly into `walkable` (no string Set allocation)
  for (let i = 0; i < state.tiles.length; i += 1) {
    const tile = state.tiles[i]!;
    if (tile.terrain !== 'GRASS') continue;
    const baseR = tile.row * SUBDIVISIONS_PER_PLOT;
    const baseC = tile.col * SUBDIVISIONS_PER_PLOT;
    const r0 = Math.max(minR, baseR);
    const r1 = Math.min(maxR, baseR + SUBDIVISIONS_PER_PLOT - 1);
    const c0 = Math.max(minC, baseC);
    const c1 = Math.min(maxC, baseC + SUBDIVISIONS_PER_PLOT - 1);
    for (let r = r0; r <= r1; r += 1) {
      const rowOff = (r - minR) * stride - minC;
      for (let c = c0; c <= c1; c += 1) {
        walkable[rowOff + c] = 1;
      }
    }
  }

  for (let i = 0; i < state.tiles.length; i += 1) {
    const b = state.tiles[i]!.building;
    if (!b) continue;
    const fh = buildingFootprintHeight(b);
    const fw = buildingFootprintWidth(b);
    const r0 = Math.max(minR, b.microRow);
    const r1 = Math.min(maxR, b.microRow + fh - 1);
    const c0 = Math.max(minC, b.microCol);
    const c1 = Math.min(maxC, b.microCol + fw - 1);
    for (let r = r0; r <= r1; r += 1) {
      const rowOff = (r - minR) * stride - minC;
      for (let c = c0; c <= c1; c += 1) {
        walkable[rowOff + c] = 0;
        buildingTileIdx[rowOff + c] = i;
      }
    }
  }

  for (let i = 0; i < state.wildTrees.length; i += 1) {
    const tree = state.wildTrees[i]!;
    for (let dr = 0; dr < 2; dr += 1) {
      const r = tree.microRow + dr;
      if (r < minR || r > maxR) continue;
      const rowOff = (r - minR) * stride - minC;
      for (let dc = 0; dc < 2; dc += 1) {
        const c = tree.microCol + dc;
        if (c >= minC && c <= maxC) walkable[rowOff + c] = 0;
      }
    }
  }

  for (let i = 0; i < state.groundObstacles.length; i += 1) {
    const obs = state.groundObstacles[i]!;
    const size = GROUND_OBSTACLE_SPECS[obs.kind].footprintSize;
    for (let dr = 0; dr < size; dr += 1) {
      const r = obs.microRow + dr;
      if (r < minR || r > maxR) continue;
      const rowOff = (r - minR) * stride - minC;
      for (let dc = 0; dc < size; dc += 1) {
        const c = obs.microCol + dc;
        if (c >= minC && c <= maxC) walkable[rowOff + c] = 0;
      }
    }
  }

  for (let i = 0; i < state.ponds.length; i += 1) {
    const cells = state.ponds[i]!.cells;
    for (let j = 0; j < cells.length; j += 1) {
      const cell = cells[j]!;
      if (inGrid(cell.row, cell.col)) {
        walkable[(cell.row - minR) * stride + (cell.col - minC)] = 0;
      }
    }
  }

  let hasCobblePaths = false;
  let hasDirtPaths = false;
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
    const def = PATH_DEFINITIONS[pType];
    const rotated = isTwoByOnePathType(pType) && Boolean(pathRots?.[key]);
    const fw = pathFootprintWidth(pType, rotated);
    const fh = pathFootprintHeight(pType, rotated);
    for (let dr = 0; dr < fh; dr += 1) {
      const cr = r + dr;
      if (cr < minR || cr > maxR) continue;
      const rowOff = (cr - minR) * stride - minC;
      for (let dc = 0; dc < fw; dc += 1) {
        const cc = c + dc;
        if (cc < minC || cc > maxC) continue;
        const idx = rowOff + cc;
        if (def.blocksMovement) {
          walkable[idx] = 0;
        } else if (walkable[idx] === 1 && def.isRoad) {
          if (pType === 'COBBLE_PATH') {
            roadTier[idx] = 2;
            hasCobblePaths = true;
          } else {
            roadTier[idx] = 1;
            hasDirtPaths = true;
          }
        }
      }
    }
  }

  const initHeapCap = Math.min(cellCount, 512);
  return {
    minR,
    maxR,
    minC,
    maxC,
    grassMinR: bounds.grassMinMicroRow,
    grassMaxR: bounds.grassMaxMicroRow,
    grassMinC: bounds.grassMinMicroCol,
    grassMaxC: bounds.grassMaxMicroCol,
    stride,
    rows,
    cellCount,
    walkable,
    roadTier,
    buildingTileIdx,
    hasCobblePaths,
    hasDirtPaths,
    gScore: new Float64Array(cellCount),
    parent: new Int32Array(cellCount),
    seenStamp: new Uint32Array(cellCount),
    stamp: 0,
    heapIdx: new Int32Array(initHeapCap),
    heapF: new Float64Array(initHeapCap),
    heapG: new Float64Array(initHeapCap),
  };
}

export function markWalkabilityGridRectBlocked(
  grid: WalkabilityGrid,
  microRow: number,
  microCol: number,
  size: number,
): void {
  for (let dr = 0; dr < size; dr += 1) {
    const r = microRow + dr;
    if (r < grid.minR || r > grid.maxR) continue;
    const rowOff = (r - grid.minR) * grid.stride - grid.minC;
    for (let dc = 0; dc < size; dc += 1) {
      const c = microCol + dc;
      if (c >= grid.minC && c <= grid.maxC) {
        grid.walkable[rowOff + c] = 0;
        grid.roadTier[rowOff + c] = 0;
      }
    }
  }
}

export function isWalkableInGrid(
  grid: WalkabilityGrid,
  microRow: number,
  microCol: number,
): boolean {
  if (
    microRow < grid.minR ||
    microRow > grid.maxR ||
    microCol < grid.minC ||
    microCol > grid.maxC
  ) {
    return false;
  }
  return grid.walkable[(microRow - grid.minR) * grid.stride + (microCol - grid.minC)] === 1;
}

function findNearestWalkableGrassInGrid(
  grid: WalkabilityGrid,
  targetRow: number,
  targetCol: number,
): GridCoord | null {
  let bestR = -1;
  let bestC = -1;
  let bestDistSq = Number.POSITIVE_INFINITY;
  const r0 = Math.max(grid.minR, grid.grassMinR);
  const r1 = Math.min(grid.maxR, grid.grassMaxR);
  const c0 = Math.max(grid.minC, grid.grassMinC);
  const c1 = Math.min(grid.maxC, grid.grassMaxC);

  for (let r = r0; r <= r1; r += 1) {
    const dr = r - targetRow;
    const drSq = dr * dr;
    if (drSq > bestDistSq) continue;
    const rowOff = (r - grid.minR) * grid.stride - grid.minC;
    for (let c = c0; c <= c1; c += 1) {
      if (grid.walkable[rowOff + c] !== 1) continue;
      const dc = c - targetCol;
      const distSq = drSq + dc * dc;
      if (distSq < bestDistSq) {
        bestDistSq = distSq;
        bestR = r;
        bestC = c;
      }
    }
  }
  return bestR >= 0 ? { row: bestR, col: bestC } : null;
}

function computePathTravelCostInGrid(
  grid: WalkabilityGrid,
  path: readonly GridCoord[],
): number {
  if (path.length <= 1) return 0;
  let cost = 0;
  for (let i = 1; i < path.length; i += 1) {
    const a = path[i - 1]!;
    const b = path[i]!;
    const dr = Math.abs(b.row - a.row);
    const dc = Math.abs(b.col - a.col);
    const stepLen = dr === 1 && dc === 1 ? SQRT2 : Math.hypot(dr, dc);
    let speedMult = 1.0;
    if (b.row >= grid.minR && b.row <= grid.maxR && b.col >= grid.minC && b.col <= grid.maxC) {
      const tier = grid.roadTier[(b.row - grid.minR) * grid.stride + (b.col - grid.minC)]!;
      if (tier === 2) speedMult = 1.25;
      else if (tier === 1) speedMult = 1.15;
    }
    cost += stepLen / speedMult;
  }
  return cost;
}

export function computePathTravelSecondsInGrid(
  grid: WalkabilityGrid,
  path: readonly GridCoord[],
  baseSpeed: number,
): number {
  if (path.length <= 1 || baseSpeed <= 0) return 0;
  let totalSec = 0;
  for (let i = 1; i < path.length; i += 1) {
    const a = path[i - 1]!;
    const b = path[i]!;
    const dist = Math.hypot(b.row - a.row, b.col - a.col) * CELL_WORLD_SIZE;
    if (dist <= 0) continue;
    let multA = 1.0;
    if (a.row >= grid.minR && a.row <= grid.maxR && a.col >= grid.minC && a.col <= grid.maxC) {
      const tA = grid.roadTier[(a.row - grid.minR) * grid.stride + (a.col - grid.minC)]!;
      if (tA === 2) multA = 1.25;
      else if (tA === 1) multA = 1.15;
    }
    let multB = 1.0;
    if (b.row >= grid.minR && b.row <= grid.maxR && b.col >= grid.minC && b.col <= grid.maxC) {
      const tB = grid.roadTier[(b.row - grid.minR) * grid.stride + (b.col - grid.minC)]!;
      if (tB === 2) multB = 1.25;
      else if (tB === 1) multB = 1.15;
    }
    const stepSpeed = baseSpeed * ((multA + multB) * 0.5);
    totalSec += dist / Math.max(0.1, stepSpeed);
  }
  return totalSec;
}

export function findBuildingPickupCoordInGrid(
  grid: WalkabilityGrid,
  state: TownState,
  building: PlacedBuilding,
  from?: GridCoord,
): GridCoord {
  const fh = buildingFootprintHeight(building);
  const fw = buildingFootprintWidth(building);
  const minR = building.microRow;
  const maxR = building.microRow + fh - 1;
  const minC = building.microCol;
  const maxC = building.microCol + fw - 1;
  const midR = minR + Math.floor(fh / 2);
  const midC = minC + Math.floor(fw / 2);

  const preferred: GridCoord[] = [];
  if (isRimBuildingType(building.type)) {
    const isNeRim = building.row === 1 && building.col >= 2;
    const isNwRim = building.col === 1 && building.row >= 2;
    if (isNeRim) {
      preferred.push(
        { row: maxR + 1, col: midC },
        { row: maxR + 1, col: midC + 1 },
        { row: maxR + 1, col: midC - 1 },
        { row: maxR + 1, col: maxC },
        { row: maxR + 1, col: minC },
        { row: maxR + 1, col: maxC + 1 },
      );
    } else if (isNwRim) {
      preferred.push(
        { row: midR, col: maxC + 1 },
        { row: midR + 1, col: maxC + 1 },
        { row: midR - 1, col: maxC + 1 },
        { row: maxR, col: maxC + 1 },
        { row: minR, col: maxC + 1 },
        { row: maxR + 1, col: maxC + 1 },
      );
    } else {
      preferred.push(
        { row: maxR + 1, col: maxC + 1 },
        { row: maxR + 1, col: maxC },
        { row: maxR, col: maxC + 1 },
      );
    }
  } else if (building.rotated) {
    preferred.push(
      { row: midR, col: maxC + 1 },
      { row: maxR, col: maxC + 1 },
      { row: Math.max(minR, midR - 1), col: maxC + 1 },
      { row: maxR + 1, col: maxC + 1 },
      { row: maxR + 1, col: midC },
    );
  } else {
    preferred.push(
      { row: maxR + 1, col: midC },
      { row: maxR + 1, col: maxC },
      { row: maxR + 1, col: Math.max(minC, midC - 1) },
      { row: maxR + 1, col: maxC + 1 },
      { row: midR, col: maxC + 1 },
    );
  }

  let bestFront: GridCoord | null = null;
  let bestFrontDistSq = Number.POSITIVE_INFINITY;
  for (let i = 0; i < preferred.length; i += 1) {
    const cand = preferred[i]!;
    if (!isWalkableInGrid(grid, cand.row, cand.col)) continue;
    if (!from) return cand;
    const dr = cand.row - from.row;
    const dc = cand.col - from.col;
    const dSq = dr * dr + dc * dc;
    if (dSq < bestFrontDistSq) {
      bestFrontDistSq = dSq;
      bestFront = cand;
    }
  }
  if (bestFront) return bestFront;

  let bestPerimeter: GridCoord | null = null;
  let bestPerimDistSq = Number.POSITIVE_INFINITY;
  const refR = from?.row ?? maxR + 1;
  const refC = from?.col ?? midC;
  for (let r = minR - 1; r <= maxR + 1; r += 1) {
    for (let c = minC - 1; c <= maxC + 1; c += 1) {
      if (r >= minR && r <= maxR && c >= minC && c <= maxC) continue;
      if (!isWalkableInGrid(grid, r, c)) continue;
      const dr = r - refR;
      const dc = c - refC;
      const dSq = dr * dr + dc * dc;
      if (dSq < bestPerimDistSq) {
        bestPerimDistSq = dSq;
        bestPerimeter = { row: r, col: c };
      }
    }
  }
  if (bestPerimeter) return bestPerimeter;

  return (
    findNearestWalkableGrassInGrid(grid, maxR + 1, midC) ??
    findNearestWalkableGrass(state, maxR + 1, midC) ?? {
      row: Math.max(0, maxR + 1),
      col: Math.max(0, midC),
    }
  );
}

export function findBestApproachCellWithGrid(
  grid: WalkabilityGrid,
  state: TownState,
  from: GridCoord | undefined,
  candidates: readonly ApproachCandidate[],
  centerRow?: number,
  centerCol?: number,
): GridCoord | null {
  if (candidates.length === 0) return null;

  const dedup = new Map<number, ApproachCandidate>();
  for (let i = 0; i < candidates.length; i += 1) {
    const cand = candidates[i]!;
    if (!isWalkableInGrid(grid, cand.row, cand.col)) continue;
    const key = ((cand.row & 0xffff) << 16) | (cand.col & 0xffff);
    const prev = dedup.get(key);
    if (!prev || (cand.tieBreakPenalty ?? 0) < (prev.tieBreakPenalty ?? 0)) {
      dedup.set(key, cand);
    }
  }
  const valid = Array.from(dedup.values());
  if (valid.length === 0) return null;

  if (!from) {
    valid.sort((a, b) => (a.tieBreakPenalty ?? 0) - (b.tieBreakPenalty ?? 0));
    return { row: valid[0]!.row, col: valid[0]!.col };
  }

  const standingMatch = dedup.get(((from.row & 0xffff) << 16) | (from.col & 0xffff));
  if (standingMatch) {
    return { row: standingMatch.row, col: standingMatch.col };
  }

  const scored = valid
    .map((cand) => {
      const dist = Math.hypot(cand.row - from.row, cand.col - from.col);
      return { cand, dist, euclidScore: dist + (cand.tieBreakPenalty ?? 0) };
    })
    .sort((a, b) => a.euclidScore - b.euclidScore);

  if (!isWalkableInGrid(grid, from.row, from.col)) {
    const first = scored[0]!.cand;
    return { row: first.row, col: first.col };
  }

  let cR = centerRow;
  let cC = centerCol;
  if (cR === undefined || cC === undefined) {
    let sumR = 0;
    let sumC = 0;
    for (let i = 0; i < valid.length; i += 1) {
      sumR += valid[i]!.row;
      sumC += valid[i]!.col;
    }
    cR = sumR / valid.length;
    cC = sumC / valid.length;
  }

  const testSet: typeof scored = [];
  const addedKeys = new Set<number>();
  const addItem = (entry: (typeof scored)[number]): void => {
    const key = ((entry.cand.row & 0xffff) << 16) | (entry.cand.col & 0xffff);
    if (addedKeys.has(key)) return;
    addedKeys.add(key);
    testSet.push(entry);
  };

  for (let i = 0; i < Math.min(3, scored.length); i += 1) {
    addItem(scored[i]!);
  }
  const bestBySector: ((typeof scored)[number] | null)[] = [null, null, null, null];
  for (let i = 0; i < scored.length; i += 1) {
    const entry = scored[i]!;
    const dr = entry.cand.row - cR;
    const dc = entry.cand.col - cC;
    const sector = Math.abs(dr) >= Math.abs(dc) ? (dr < 0 ? 0 : 1) : dc < 0 ? 2 : 3;
    if (!bestBySector[sector]) bestBySector[sector] = entry;
  }
  for (let s = 0; s < 4; s += 1) {
    const entry = bestBySector[s];
    if (entry) addItem(entry);
  }

  let bestCoord: GridCoord | null = null;
  let bestCost = Number.POSITIVE_INFINITY;

  for (let i = 0; i < testSet.length; i += 1) {
    const entry = testSet[i]!;
    const path = findMicroPathWithGrid(grid, state, from, entry.cand);
    if (path.length === 0) continue;
    const end = path[path.length - 1]!;
    if (end.row !== entry.cand.row || end.col !== entry.cand.col) continue;
    const travelCost = computePathTravelCostInGrid(grid, path);
    const totalScore = travelCost + (entry.cand.tieBreakPenalty ?? 0);
    if (totalScore < bestCost) {
      bestCost = totalScore;
      bestCoord = { row: entry.cand.row, col: entry.cand.col };
    }
    if (i === 0 && travelCost <= entry.dist + 1.25) {
      return bestCoord;
    }
  }

  if (bestCoord) return bestCoord;
  const fallback = scored[0]!.cand;
  return { row: fallback.row, col: fallback.col };
}

export function findMicroPathWithGrid(
  grid: WalkabilityGrid,
  state: TownState,
  start: GridCoord,
  destination: GridCoord,
  options: MicroPathOptions = {},
): GridCoord[] {
  const isHauler = options.isHauler ?? false;
  const { minR, maxR, minC, maxC, stride, walkable, roadTier, gScore, parent, seenStamp } = grid;

  let effectiveDestination: GridCoord;
  if (isWalkableInGrid(grid, destination.row, destination.col)) {
    effectiveDestination = destination;
  } else {
    let destBuilding: PlacedBuilding | undefined;
    if (
      destination.row >= minR &&
      destination.row <= maxR &&
      destination.col >= minC &&
      destination.col <= maxC
    ) {
      const tileIdx = grid.buildingTileIdx[(destination.row - minR) * stride + (destination.col - minC)]!;
      if (tileIdx >= 0) destBuilding = state.tiles[tileIdx]?.building ?? undefined;
    }
    if (destBuilding) {
      effectiveDestination = findBuildingPickupCoordInGrid(grid, state, destBuilding);
    } else {
      const nearest = findNearestWalkableGrassInGrid(grid, destination.row, destination.col);
      if (!nearest) return [];
      effectiveDestination = nearest;
    }
  }

  if (start.row === effectiveDestination.row && start.col === effectiveDestination.col) {
    return [{ row: start.row, col: start.col }];
  }

  if (
    start.row < minR ||
    start.row > maxR ||
    start.col < minC ||
    start.col > maxC ||
    effectiveDestination.row < minR ||
    effectiveDestination.row > maxR ||
    effectiveDestination.col < minC ||
    effectiveDestination.col > maxC
  ) {
    const expanded = buildWalkabilityGrid(state, [start, effectiveDestination]);
    return findMicroPathWithGrid(expanded, state, start, effectiveDestination, options);
  }

  // Advance monotonic search stamp so we never zero/fill `gScore` or `parent` per call
  if (grid.stamp >= 0xffff_fffe) {
    seenStamp.fill(0);
    grid.stamp = 0;
  }
  const stamp = (grid.stamp += 1);

  const destRow = effectiveDestination.row;
  const destCol = effectiveDestination.col;
  const startIdx = (start.row - minR) * stride + (start.col - minC);
  const goalIdx = (destRow - minR) * stride + (destCol - minC);
  const minStepCost = grid.hasCobblePaths
    ? COBBLE_STEP_COST
    : grid.hasDirtPaths
      ? DIRT_STEP_COST
      : isHauler
        ? 0.95
        : 1.0;
  const hOctile = (r: number, c: number): number => {
    const dr = r >= destRow ? r - destRow : destRow - r;
    const dc = c >= destCol ? c - destCol : destCol - c;
    return minStepCost * (dr >= dc ? dr + (SQRT2 - 1) * dc : dc + (SQRT2 - 1) * dr);
  };

  let heapIdx = grid.heapIdx;
  let heapF = grid.heapF;
  let heapG = grid.heapG;
  let heapSize = 0;

  const heapPush = (idx: number, g: number, f: number): void => {
    if (heapSize >= heapIdx.length) {
      const nextCap = heapIdx.length * 2;
      const nIdx = new Int32Array(nextCap);
      const nF = new Float64Array(nextCap);
      const nG = new Float64Array(nextCap);
      nIdx.set(heapIdx);
      nF.set(heapF);
      nG.set(heapG);
      heapIdx = grid.heapIdx = nIdx;
      heapF = grid.heapF = nF;
      heapG = grid.heapG = nG;
    }
    let i = heapSize++;
    while (i > 0) {
      const p = (i - 1) >> 1;
      const pf = heapF[p]!;
      const pg = heapG[p]!;
      const pidx = heapIdx[p]!;
      if (f > pf || (f === pf && (g > pg || (g === pg && idx >= pidx)))) break;
      heapIdx[i] = pidx;
      heapF[i] = pf;
      heapG[i] = pg;
      i = p;
    }
    heapIdx[i] = idx;
    heapF[i] = f;
    heapG[i] = g;
  };

  seenStamp[startIdx] = stamp;
  gScore[startIdx] = 0;
  parent[startIdx] = -1;
  heapPush(startIdx, 0, hOctile(start.row, start.col));

  let found = false;
  let bestFallbackIdx = -1;
  let bestFallbackDistSq = Number.POSITIVE_INFINITY;

  while (heapSize > 0) {
    const currIdx = heapIdx[0]!;
    const currG = heapG[0]!;
    heapSize -= 1;
    if (heapSize > 0) {
      const lastIdx = heapIdx[heapSize]!;
      const lastF = heapF[heapSize]!;
      const lastG = heapG[heapSize]!;
      let i = 0;
      while (true) {
        const left = (i << 1) + 1;
        if (left >= heapSize) break;
        const right = left + 1;
        let small = left;
        let sf = heapF[left]!;
        let sg = heapG[left]!;
        let sidx = heapIdx[left]!;
        if (right < heapSize) {
          const rf = heapF[right]!;
          const rg = heapG[right]!;
          const ridx = heapIdx[right]!;
          if (rf < sf || (rf === sf && (rg < sg || (rg === sg && ridx < sidx)))) {
            small = right;
            sf = rf;
            sg = rg;
            sidx = ridx;
          }
        }
        if (lastF < sf || (lastF === sf && (lastG < sg || (lastG === sg && lastIdx <= sidx)))) {
          break;
        }
        heapIdx[i] = sidx;
        heapF[i] = sf;
        heapG[i] = sg;
        i = small;
      }
      heapIdx[i] = lastIdx;
      heapF[i] = lastF;
      heapG[i] = lastG;
    }

    if (seenStamp[currIdx] === stamp && currG > gScore[currIdx]!) continue;

    if (currIdx === goalIdx) {
      found = true;
      break;
    }

    const currLocalR = (currIdx / stride) | 0;
    const currRow = currLocalR + minR;
    const currCol = currIdx - currLocalR * stride + minC;

    if (currIdx !== startIdx) {
      const dr = currRow - destRow;
      const dc = currCol - destCol;
      const distSq = dr * dr + dc * dc;
      if (distSq < bestFallbackDistSq) {
        bestFallbackDistSq = distSq;
        bestFallbackIdx = currIdx;
      }
    }

    const currWalkable = walkable[currIdx] === 1;

    for (let d = 0; d < 8; d += 1) {
      const dir = DIRECTIONS_8[d]!;
      const dr = dir[0];
      const dc = dir[1];
      const nr = currRow + dr;
      const nc = currCol + dc;
      if (nr < minR || nr > maxR || nc < minC || nc > maxC) continue;
      const nextIdx = (nr - minR) * stride + (nc - minC);
      if (nextIdx !== startIdx && walkable[nextIdx] !== 1) continue;

      const isDiagonal = d >= 4;
      if (isDiagonal) {
        if (!currWalkable) continue;
        const orth1 = currIdx + dr * stride;
        const orth2 = currIdx + dc;
        if (walkable[orth1] !== 1 || walkable[orth2] !== 1) continue;
      }

      const distMult = isDiagonal ? SQRT2 : 1.0;
      const rt = roadTier[nextIdx]!;
      let baseStepCost: number;
      if (rt === 2) {
        baseStepCost = COBBLE_STEP_COST;
      } else if (rt === 1) {
        baseStepCost = DIRT_STEP_COST;
      } else if (isHauler) {
        const isSeparatorLine =
          nr % SUBDIVISIONS_PER_PLOT === 0 ||
          nr % SUBDIVISIONS_PER_PLOT === SUBDIVISIONS_PER_PLOT - 1 ||
          nc % SUBDIVISIONS_PER_PLOT === 0 ||
          nc % SUBDIVISIONS_PER_PLOT === SUBDIVISIONS_PER_PLOT - 1;
        baseStepCost = isSeparatorLine ? 0.95 : 1.05;
      } else {
        baseStepCost = 1.0;
      }

      const tentativeG = currG + baseStepCost * distMult;
      const prevG = seenStamp[nextIdx] === stamp ? gScore[nextIdx]! : Number.POSITIVE_INFINITY;
      if (tentativeG + 1e-9 < prevG) {
        seenStamp[nextIdx] = stamp;
        gScore[nextIdx] = tentativeG;
        parent[nextIdx] = currIdx;
        heapPush(nextIdx, tentativeG, tentativeG + hOctile(nr, nc));
      }
    }
  }

  const endIdx = found ? goalIdx : bestFallbackIdx;
  if (endIdx < 0) return [];

  const path: GridCoord[] = [];
  let cursor = endIdx;
  while (cursor >= 0) {
    const lr = (cursor / stride) | 0;
    path.push({ row: lr + minR, col: cursor - lr * stride + minC });
    cursor = parent[cursor]!;
  }
  path.reverse();
  return path;
}

/**
 * Single-pass exact multi-goal A* from `start` to any walkable perimeter cell in
 * `[boxMinR..boxMaxR] × [boxMinC..boxMaxC]` with optional per-cell tie-break penalties.
 * Returns the winning cell and optimal path in 1 search instead of up to 7 separate A* runs.
 */
export function findMicroPathToGoalsInGrid(
  grid: WalkabilityGrid,
  start: GridCoord,
  goals: readonly ApproachCandidate[],
  boxMinR: number,
  boxMaxR: number,
  boxMinC: number,
  boxMaxC: number,
): { readonly coord: GridCoord; readonly path: GridCoord[] } | null {
  if (goals.length === 0) return null;
  const { minR, maxR, minC, maxC, stride, walkable, roadTier, gScore, parent, seenStamp } = grid;
  if (start.row < minR || start.row > maxR || start.col < minC || start.col > maxC) {
    return null;
  }

  const goalPenaltyByIdx = new Map<number, number>();
  for (let i = 0; i < goals.length; i += 1) {
    const g = goals[i]!;
    if (g.row < minR || g.row > maxR || g.col < minC || g.col > maxC) continue;
    const idx = (g.row - minR) * stride + (g.col - minC);
    if (walkable[idx] !== 1) continue;
    const pen = g.tieBreakPenalty ?? 0;
    const prev = goalPenaltyByIdx.get(idx);
    if (prev === undefined || pen < prev) {
      goalPenaltyByIdx.set(idx, pen);
    }
  }
  if (goalPenaltyByIdx.size === 0) return null;

  const startIdx = (start.row - minR) * stride + (start.col - minC);
  if (goalPenaltyByIdx.has(startIdx)) {
    return { coord: { row: start.row, col: start.col }, path: [{ row: start.row, col: start.col }] };
  }

  if (grid.stamp >= 0xffff_fffe) {
    seenStamp.fill(0);
    grid.stamp = 0;
  }
  const stamp = (grid.stamp += 1);

  const minStepCost = grid.hasCobblePaths
    ? COBBLE_STEP_COST
    : grid.hasDirtPaths
      ? DIRT_STEP_COST
      : 1.0;
  const hBox = (r: number, c: number): number => {
    const dr = r < boxMinR ? boxMinR - r : r > boxMaxR ? r - boxMaxR : 0;
    const dc = c < boxMinC ? boxMinC - c : c > boxMaxC ? c - boxMaxC : 0;
    return minStepCost * (dr >= dc ? dr + (SQRT2 - 1) * dc : dc + (SQRT2 - 1) * dr);
  };

  let heapIdx = grid.heapIdx;
  let heapF = grid.heapF;
  let heapG = grid.heapG;
  let heapSize = 0;
  const heapPush = (idx: number, g: number, f: number): void => {
    if (heapSize >= heapIdx.length) {
      const nextCap = heapIdx.length * 2;
      const nIdx = new Int32Array(nextCap);
      const nF = new Float64Array(nextCap);
      const nG = new Float64Array(nextCap);
      nIdx.set(heapIdx);
      nF.set(heapF);
      nG.set(heapG);
      heapIdx = grid.heapIdx = nIdx;
      heapF = grid.heapF = nF;
      heapG = grid.heapG = nG;
    }
    let i = heapSize++;
    while (i > 0) {
      const p = (i - 1) >> 1;
      const pf = heapF[p]!;
      const pg = heapG[p]!;
      const pidx = heapIdx[p]!;
      if (f > pf || (f === pf && (g > pg || (g === pg && idx >= pidx)))) break;
      heapIdx[i] = pidx;
      heapF[i] = pf;
      heapG[i] = pg;
      i = p;
    }
    heapIdx[i] = idx;
    heapF[i] = f;
    heapG[i] = g;
  };

  seenStamp[startIdx] = stamp;
  gScore[startIdx] = 0;
  parent[startIdx] = -1;
  heapPush(startIdx, 0, hBox(start.row, start.col));

  let bestGoalIdx = -1;
  let bestScore = Number.POSITIVE_INFINITY;

  while (heapSize > 0) {
    const currF = heapF[0]!;
    if (currF >= bestScore) break;
    const currIdx = heapIdx[0]!;
    const currG = heapG[0]!;
    heapSize -= 1;
    if (heapSize > 0) {
      const lastIdx = heapIdx[heapSize]!;
      const lastF = heapF[heapSize]!;
      const lastG = heapG[heapSize]!;
      let i = 0;
      while (true) {
        const left = (i << 1) + 1;
        if (left >= heapSize) break;
        const right = left + 1;
        let small = left;
        let sf = heapF[left]!;
        let sg = heapG[left]!;
        let sidx = heapIdx[left]!;
        if (right < heapSize) {
          const rf = heapF[right]!;
          const rg = heapG[right]!;
          const ridx = heapIdx[right]!;
          if (rf < sf || (rf === sf && (rg < sg || (rg === sg && ridx < sidx)))) {
            small = right;
            sf = rf;
            sg = rg;
            sidx = ridx;
          }
        }
        if (lastF < sf || (lastF === sf && (lastG < sg || (lastG === sg && lastIdx <= sidx)))) {
          break;
        }
        heapIdx[i] = sidx;
        heapF[i] = sf;
        heapG[i] = sg;
        i = small;
      }
      heapIdx[i] = lastIdx;
      heapF[i] = lastF;
      heapG[i] = lastG;
    }

    if (seenStamp[currIdx] === stamp && currG > gScore[currIdx]!) continue;

    const pen = goalPenaltyByIdx.get(currIdx);
    if (pen !== undefined) {
      const total = currG + pen;
      if (total < bestScore) {
        bestScore = total;
        bestGoalIdx = currIdx;
      }
    }

    const currLocalR = (currIdx / stride) | 0;
    const currRow = currLocalR + minR;
    const currCol = currIdx - currLocalR * stride + minC;
    const currWalkable = walkable[currIdx] === 1;

    for (let d = 0; d < 8; d += 1) {
      const dir = DIRECTIONS_8[d]!;
      const dr = dir[0];
      const dc = dir[1];
      const nr = currRow + dr;
      const nc = currCol + dc;
      if (nr < minR || nr > maxR || nc < minC || nc > maxC) continue;
      const nextIdx = (nr - minR) * stride + (nc - minC);
      if (nextIdx !== startIdx && walkable[nextIdx] !== 1) continue;

      const isDiagonal = d >= 4;
      if (isDiagonal) {
        if (!currWalkable) continue;
        const orth1 = currIdx + dr * stride;
        const orth2 = currIdx + dc;
        if (walkable[orth1] !== 1 || walkable[orth2] !== 1) continue;
      }

      const rt = roadTier[nextIdx]!;
      const baseStepCost =
        rt === 2 ? COBBLE_STEP_COST : rt === 1 ? DIRT_STEP_COST : 1.0;
      const tentativeG = currG + baseStepCost * (isDiagonal ? SQRT2 : 1.0);
      const prevG = seenStamp[nextIdx] === stamp ? gScore[nextIdx]! : Number.POSITIVE_INFINITY;
      if (tentativeG + 1e-9 < prevG) {
        seenStamp[nextIdx] = stamp;
        gScore[nextIdx] = tentativeG;
        parent[nextIdx] = currIdx;
        const nf = tentativeG + hBox(nr, nc);
        if (nf < bestScore) {
          heapPush(nextIdx, tentativeG, nf);
        }
      }
    }
  }

  if (bestGoalIdx < 0) return null;
  const path: GridCoord[] = [];
  let cursor = bestGoalIdx;
  while (cursor >= 0) {
    const lr = (cursor / stride) | 0;
    path.push({ row: lr + minR, col: cursor - lr * stride + minC });
    cursor = parent[cursor]!;
  }
  path.reverse();
  const lrEnd = (bestGoalIdx / stride) | 0;
  return {
    coord: { row: lrEnd + minR, col: bestGoalIdx - lrEnd * stride + minC },
    path,
  };
}

export function computeHaulerLegPlanWithGrid(
  grid: WalkabilityGrid,
  state: TownState,
  fromBuilding: PlacedBuilding,
  toBuilding: PlacedBuilding,
  carryingLoad: boolean,
): HaulerLegPlan {
  const toCenter: GridCoord = {
    row: toBuilding.microRow + Math.floor(buildingFootprintHeight(toBuilding) / 2),
    col: toBuilding.microCol + Math.floor(buildingFootprintWidth(toBuilding) / 2),
  };
  const fromCenter: GridCoord = {
    row: fromBuilding.microRow + Math.floor(buildingFootprintHeight(fromBuilding) / 2),
    col: fromBuilding.microCol + Math.floor(buildingFootprintWidth(fromBuilding) / 2),
  };
  const startCoord = findBuildingPickupCoordInGrid(grid, state, fromBuilding, toCenter);
  const destCoord = findBuildingPickupCoordInGrid(grid, state, toBuilding, fromCenter);
  const path = findMicroPathWithGrid(grid, state, startCoord, destCoord, { isHauler: true });
  const baseSpeed = carryingLoad ? HAULER_SPEED_LADEN : HAULER_SPEED_EMPTY;
  const walkSec = computePathTravelSecondsInGrid(grid, path, baseSpeed);
  const endCell = path.length > 0 ? path[path.length - 1]! : startCoord;
  const unreachedDist =
    Math.hypot(destCoord.row - endCell.row, destCoord.col - endCell.col) * CELL_WORLD_SIZE;
  const unreachedPenalty = unreachedDist > 0 ? unreachedDist / (baseSpeed * 0.5) : 0;
  const durationSeconds = Math.max(
    MIN_HAULER_LEG_SECONDS,
    Math.round((walkSec + unreachedPenalty + HAULER_ACTION_PAUSE_SECONDS) * 100) / 100,
  );
  return {
    startCoord,
    destCoord,
    path,
    durationSeconds,
  };
}

/**
 * Explicit micro-grid A* pathfinding:
 * - 8-way movement with strict no-corner-cutting
 * - Prefers `COBBLE_PATH` (`0.80`) over `DIRT_PATH` (`0.87`) over grass (`1.00`)
 * - Passes through `WOOD_GATE` & `STONE_GATE`; blocked by fences, walls, hedges, torches, lamps, benches
 * - Dynamically sized to `TH1..TH10` map bounds
 */
export function findMicroPath(
  state: TownState,
  start: GridCoord,
  destination: GridCoord,
  options: MicroPathOptions = {},
): GridCoord[] {
  const grid = buildWalkabilityGrid(state, [start, destination]);
  return findMicroPathWithGrid(grid, state, start, destination, options);
}
