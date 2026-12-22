import { GROUND_OBSTACLE_SPECS, PATH_DEFINITIONS } from './constants';
import {
  buildingFootprintHeight,
  buildingFootprintWidth,
  computeMapMicroBounds,
} from './coords';
import { pathFootprintHeight, pathFootprintWidth } from './pathfinding';
import type { PathType, TownState } from './types';

export type AdaptivePatternStyle =
  | 'STORYBOOK_CLASSIC'
  | 'ORGANIC_WOODLAND'
  | 'GUILD_MEDALLION';

export const ADAPTIVE_PATTERN_STYLES: readonly AdaptivePatternStyle[] = [
  'STORYBOOK_CLASSIC',
  'ORGANIC_WOODLAND',
  'GUILD_MEDALLION',
];

export type RoadSurfaceKind = 1 | 2; // 1 = DIRT_PATH, 2 = COBBLE_PATH

export type EmergentNaturalZone =
  | 'NONE'
  | 'WILDFLOWER_GLADE'
  | 'WOODLAND_GROVE'
  | 'PONDSIDE_BANK'
  | 'ENCLOSED_GARDEN'
  | 'HOMESTEAD_VERGE';

export const EMERGENT_NATURAL_ZONES: readonly EmergentNaturalZone[] = [
  'NONE',
  'WILDFLOWER_GLADE',
  'WOODLAND_GROVE',
  'PONDSIDE_BANK',
  'ENCLOSED_GARDEN',
  'HOMESTEAD_VERGE',
];

export interface TerrainSandboxInput {
  readonly gridRows: number;
  readonly gridCols: number;
  readonly worldSeed: number;
  readonly roads: ReadonlyMap<number, RoadSurfaceKind>;
  readonly borders: ReadonlySet<number>; // fences, stone walls, hedges
  readonly gates: ReadonlySet<number>;
  readonly trees: readonly { readonly row: number; readonly col: number }[]; // 2x2 wild trees anchored at (row, col)
  readonly pondCells: ReadonlySet<number>;
  readonly buildings: readonly {
    readonly row: number;
    readonly col: number;
    readonly width: number;
    readonly height: number;
    readonly kind?: string;
  }[];
  readonly playableBounds?: {
    readonly minRow: number;
    readonly maxRow: number;
    readonly minCol: number;
    readonly maxCol: number;
  };
  readonly obstacles?: ReadonlySet<number>;
}

export function packMicroKey(row: number, col: number): number {
  return ((row & 0xfff) << 12) | (col & 0xfff);
}

export function unpackMicroRow(key: number): number {
  return key >>> 12;
}

export function unpackMicroCol(key: number): number {
  return key & 0xfff;
}

export const MASK8_N = 1;
export const MASK8_S = 2;
export const MASK8_W = 4;
export const MASK8_E = 8;
export const MASK8_NW = 16;
export const MASK8_NE = 32;
export const MASK8_SW = 64;
export const MASK8_SE = 128;

export type RoadMorphRole =
  | 'TRAIL_END'
  | 'TRAIL_STRAIGHT'
  | 'TRAIL_CURVE'
  | 'JUNCTION'
  | 'PLAZA_EDGE'
  | 'PLAZA_CORE';

export interface RoadCellTopology {
  readonly key: number;
  readonly row: number;
  readonly col: number;
  readonly kind: RoadSurfaceKind;
  readonly componentId: number;
  readonly componentArea: number;
  readonly centroidRow: number;
  readonly centroidCol: number;
  readonly maxInteriorDepth: number;
  readonly interiorDepth: number; // Chebyshev/BFS distance to nearest non-same-kind boundary (1 = outer border, >=2 = interior, >=3 = deep plaza core)
  readonly plazaRadiusNorm: number; // [0..1] normalized radial distance from plaza centroid (1 on non-plaza trails)
  readonly sameKindMask8: number; // bits 0..7: N,S,W,E,NW,NE,SW,SE of same kind in input.roads
  readonly anyRoadMask8: number; // bits 0..7: N,S,W,E,NW,NE,SW,SE of any road/gate
  readonly effectiveSameKindMask8: number; // bits 0..7 including contextual gate/doorstep/pocket bridges
  readonly effectiveAnyRoadMask8: number; // bits 0..7 including all contextual bridges
  readonly dirtNeighborMask8: number; // bits 0..7 of neighboring Dirt cells (for smooth Dirt<->Cobble feathering)
  readonly cobbleNeighborMask8: number; // bits 0..7 of neighboring Cobble cells
  readonly meldMask8: number; // adjacent buildings/borders/gates/trees/ponds for seamless edge tuck
  readonly cardinalDegree: number;
  readonly flowX: number; // normalized local path tangent / boundary-parallel direction X
  readonly flowZ: number; // normalized local path tangent / boundary-parallel direction Z
  readonly role: RoadMorphRole;
  readonly patternSeed: number; // stable spatial + component hash for natural non-repeating detail
  readonly isContextualBridge?: boolean;
}

export interface NaturalCellZoneInfo {
  readonly key: number;
  readonly row: number;
  readonly col: number;
  readonly zone: EmergentNaturalZone;
  readonly intensity: number; // [0..1] smooth falloff for organic edge feathering
  readonly interiorDepth: number; // 1 on zone/enclosure border, >=2 inside grouped interior
  readonly enclosureWallMask8: number; // adjacent border/building walls (excluding gates) for perimeter flower beds
  readonly centroidRow: number;
  readonly centroidCol: number;
  readonly clusterId: number;
  readonly clusterArea: number;
  readonly patternSeed: number;
}

export interface TerrainRegionAnalysis {
  readonly roadCells: ReadonlyMap<number, RoadCellTopology>;
  readonly contextualRoadCells: ReadonlyMap<number, RoadCellTopology>;
  readonly roadComponentCount: number;
  readonly plazaComponentCount: number;
  readonly naturalZones: ReadonlyMap<number, NaturalCellZoneInfo>;
  readonly zoneCounts: Readonly<Record<EmergentNaturalZone, number>>;
}

const DIR8_OFFSETS: readonly (readonly [number, number, number])[] = [
  [-1, 0, MASK8_N],
  [1, 0, MASK8_S],
  [0, -1, MASK8_W],
  [0, 1, MASK8_E],
  [-1, -1, MASK8_NW],
  [-1, 1, MASK8_NE],
  [1, -1, MASK8_SW],
  [1, 1, MASK8_SE],
];

const DIR4_OFFSETS: readonly (readonly [number, number])[] = [
  [-1, 0],
  [1, 0],
  [0, -1],
  [0, 1],
];

const PLAZA_MIN_COMPONENT_AREA = 12;
const PLAZA_MIN_INTERIOR_DEPTH = 2;

const PONDSIDE_MAX_DIST = 2.6;
const PONDSIDE_MAX_DIST_SQ = PONDSIDE_MAX_DIST * PONDSIDE_MAX_DIST;
const TREE_GROVE_CLUSTER_DIST = 7.0;
const TREE_GROVE_CLUSTER_DIST_SQ =
  TREE_GROVE_CLUSTER_DIST * TREE_GROVE_CLUSTER_DIST;
const GROVE_FIELD_THRESHOLD = 0.24;
const ENCLOSED_MIN_GRASS_CELLS = 4;
const ENCLOSED_MAX_POCKET_CELLS = 180;
const ENCLOSED_MIN_WALLED_PERIMETER_RATIO = 0.65;
const WILDFLOWER_MIN_OBSTACLE_DIST = 2.0;
const WILDFLOWER_MIN_GLADE_AREA = 20;

const ZONE_NONE_ID = 0;
const ZONE_WILDFLOWER_ID = 1;
const ZONE_GROVE_ID = 2;
const ZONE_PONDSIDE_ID = 3;
const ZONE_GARDEN_ID = 4;
const ZONE_HOMESTEAD_ID = 5;

const ID_TO_ZONE: readonly EmergentNaturalZone[] = [
  'NONE',
  'WILDFLOWER_GLADE',
  'WOODLAND_GROVE',
  'PONDSIDE_BANK',
  'ENCLOSED_GARDEN',
  'HOMESTEAD_VERGE',
];

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function smoothstep01(t: number): number {
  const c = clamp01(t);
  return c * c * (3 - 2 * c);
}

/** Pure deterministic 32-bit unsigned integer spatial hash. */
export function deterministicRegionHash(
  row: number,
  col: number,
  seed: number,
): number {
  let h =
    (Math.imul(row | 0, 374761393) ^
      Math.imul(col | 0, 668265263) ^
      Math.imul(seed | 0, 2147483647)) >>>
    0;
  h = Math.imul((h ^ (h >>> 13)) >>> 0, 1274126177) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

/** Pure deterministic `[0, 1)` unit float from spatial hash. */
export function deterministicRegionUnit(
  row: number,
  col: number,
  seed: number,
): number {
  return deterministicRegionHash(row, col, seed) / 4294967296;
}

/** Smooth 2D value noise in `[0, 1]` for organic glade & grove intensity modulation. */
export function regionValueNoise2D(
  x: number,
  y: number,
  scale: number,
  seed: number,
): number {
  const sx = x / Math.max(1e-4, scale);
  const sy = y / Math.max(1e-4, scale);
  const x0 = Math.floor(sx);
  const y0 = Math.floor(sy);
  const fx = sx - x0;
  const fy = sy - y0;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const v00 = deterministicRegionUnit(y0, x0, seed);
  const v10 = deterministicRegionUnit(y0, x0 + 1, seed);
  const v01 = deterministicRegionUnit(y0 + 1, x0, seed);
  const v11 = deterministicRegionUnit(y0 + 1, x0 + 1, seed);
  const a = v00 + (v10 - v00) * ux;
  const b = v01 + (v11 - v01) * ux;
  return a + (b - a) * uy;
}

interface RoadComponentInfo {
  readonly id: number;
  readonly kind: RoadSurfaceKind;
  readonly keys: readonly number[];
  readonly maxInteriorDepth: number;
  readonly isPlaza: boolean;
  readonly centroidRow: number;
  readonly centroidCol: number;
  readonly maxPlazaRadius: number;
  readonly componentSeed: number;
}

/**
 * Synthesizes pure contextual road bridge cells (`contextualRoadCells`) that never mutate
 * `input.roads`, welding village roads seamlessly across:
 * 1) Walkable gate clusters touching any road cell;
 * 2) Building front doorstep spurs (1-2 open grass micro-cells in front of a building's
 *    centered South stoop when a road runs directly past);
 * 3) Trapped 1x1 grass pinholes bounded on >= 3 cardinal sides by road/gate paving.
 */
function synthesizeContextualBridgeKinds(
  input: TerrainSandboxInput,
  nonRoadObstacles: ReadonlySet<number>,
): Map<number, RoadSurfaceKind> {
  const bridges = new Map<number, RoadSurfaceKind>();
  const roads = input.roads;
  if (roads.size === 0) return bridges;

  const lookupRoadOrBridge = (r: number, c: number): RoadSurfaceKind | undefined => {
    if (r < 0 || c < 0 || r > 0xfff || c > 0xfff) return undefined;
    const k = packMicroKey(r, c);
    return roads.get(k) ?? bridges.get(k);
  };

  // Pass A: Walkable gate clusters touching any road inherit highest adjacent RoadSurfaceKind
  if (input.gates.size > 0) {
    const sortedGates = Array.from(input.gates).sort((a, b) => a - b);
    const visited = new Set<number>();
    for (let i = 0; i < sortedGates.length; i += 1) {
      const startKey = sortedGates[i]!;
      if (visited.has(startKey)) continue;
      const cluster: number[] = [startKey];
      visited.add(startKey);
      let bestKind: RoadSurfaceKind | undefined;

      for (let q = 0; q < cluster.length; q += 1) {
        const gk = cluster[q]!;
        const gr = unpackMicroRow(gk);
        const gc = unpackMicroCol(gk);
        for (let d = 0; d < 4; d += 1) {
          const off = DIR4_OFFSETS[d]!;
          const nr = gr + off[0];
          const nc = gc + off[1];
          if (nr < 0 || nc < 0 || nr > 0xfff || nc > 0xfff) continue;
          const nk = packMicroKey(nr, nc);
          const rk = roads.get(nk);
          if (rk !== undefined && (bestKind === undefined || rk > bestKind)) {
            bestKind = rk;
          }
          if (input.gates.has(nk) && !visited.has(nk)) {
            visited.add(nk);
            cluster.push(nk);
          }
        }
      }

      if (bestKind !== undefined) {
        for (let c = 0; c < cluster.length; c += 1) {
          const gk = cluster[c]!;
          if (!roads.has(gk)) {
            bridges.set(gk, bestKind);
          }
        }
      }
    }
  }

  // Pass B: Building front doorstep spurs (1-2 open micro-cells South of centered stoop)
  for (let i = 0; i < input.buildings.length; i += 1) {
    const b = input.buildings[i]!;
    if (b.width < 4 || b.height < 4) continue;
    const stoopRow = b.row + b.height;
    if (stoopRow < 0 || stoopRow >= input.gridRows) continue;
    const spurWidth = b.width >= 6 ? 2 : 2;
    const c0 = b.col + Math.floor((b.width - spurWidth) * 0.5);
    const c1 = c0 + spurWidth - 1;
    if (c0 < 0 || c1 >= input.gridCols) continue;

    // Check if road already directly touches the centered stoop
    let alreadyConnected = true;
    for (let cc = c0; cc <= c1; cc += 1) {
      if (lookupRoadOrBridge(stoopRow, cc) === undefined) {
        alreadyConnected = false;
        break;
      }
    }
    if (alreadyConnected) continue;

    for (let span = 1; span <= 2; span += 1) {
      const targetRoadRow = stoopRow + span;
      if (targetRoadRow >= input.gridRows) break;
      let bestRoadKind: RoadSurfaceKind | undefined;
      for (let cc = c0; cc <= c1; cc += 1) {
        const rk = lookupRoadOrBridge(targetRoadRow, cc);
        if (rk !== undefined && (bestRoadKind === undefined || rk > bestRoadKind)) {
          bestRoadKind = rk;
        }
      }
      if (bestRoadKind === undefined) continue;

      let clear = true;
      for (let dr = 0; dr < span && clear; dr += 1) {
        for (let cc = c0; cc <= c1; cc += 1) {
          const pk = packMicroKey(stoopRow + dr, cc);
          if (nonRoadObstacles.has(pk)) {
            clear = false;
            break;
          }
        }
      }
      if (clear) {
        for (let dr = 0; dr < span; dr += 1) {
          for (let cc = c0; cc <= c1; cc += 1) {
            const pk = packMicroKey(stoopRow + dr, cc);
            if (!roads.has(pk)) {
              bridges.set(pk, bestRoadKind);
            }
          }
        }
        break;
      }
    }
  }

  // Pass C: 1-cell trapped grass pinholes bounded on >= 3 cardinal sides by road/bridge cells
  const candidatePinholes = new Set<number>();
  const seedKeys = [
    ...Array.from(roads.keys()),
    ...Array.from(bridges.keys()),
  ].sort((a, b) => a - b);
  for (let i = 0; i < seedKeys.length; i += 1) {
    const sk = seedKeys[i]!;
    const sr = unpackMicroRow(sk);
    const sc = unpackMicroCol(sk);
    for (let d = 0; d < 4; d += 1) {
      const off = DIR4_OFFSETS[d]!;
      const nr = sr + off[0];
      const nc = sc + off[1];
      if (nr < 0 || nc < 0 || nr >= input.gridRows || nc >= input.gridCols) {
        continue;
      }
      const nk = packMicroKey(nr, nc);
      if (!roads.has(nk) && !bridges.has(nk) && !nonRoadObstacles.has(nk)) {
        candidatePinholes.add(nk);
      }
    }
  }

  const sortedCandidates = Array.from(candidatePinholes).sort((a, b) => a - b);
  for (let i = 0; i < sortedCandidates.length; i += 1) {
    const pk = sortedCandidates[i]!;
    const pr = unpackMicroRow(pk);
    const pc = unpackMicroCol(pk);
    let deg = 0;
    let dirtVotes = 0;
    let cobbleVotes = 0;
    for (let d = 0; d < 4; d += 1) {
      const off = DIR4_OFFSETS[d]!;
      const rk =
        roads.get(packMicroKey(pr + off[0], pc + off[1])) ??
        bridges.get(packMicroKey(pr + off[0], pc + off[1]));
      if (rk !== undefined) {
        deg += 1;
        if (rk === 2) cobbleVotes += 1;
        else dirtVotes += 1;
      }
    }
    if (deg >= 3) {
      bridges.set(pk, cobbleVotes >= dirtVotes ? 2 : 1);
    }
  }

  return bridges;
}

function buildMeldSet(input: TerrainSandboxInput): Set<number> {
  const meld = new Set<number>();
  for (const k of input.borders) meld.add(k);
  for (const k of input.gates) meld.add(k);
  for (const k of input.pondCells) meld.add(k);
  for (let i = 0; i < input.trees.length; i += 1) {
    const t = input.trees[i]!;
    for (let dr = 0; dr < 2; dr += 1) {
      for (let dc = 0; dc < 2; dc += 1) {
        const rr = t.row + dr;
        const cc = t.col + dc;
        if (rr >= 0 && cc >= 0 && rr <= 0xfff && cc <= 0xfff) {
          meld.add(packMicroKey(rr, cc));
        }
      }
    }
  }
  for (let i = 0; i < input.buildings.length; i += 1) {
    const b = input.buildings[i]!;
    for (let dr = 0; dr < b.height; dr += 1) {
      for (let dc = 0; dc < b.width; dc += 1) {
        const rr = b.row + dr;
        const cc = b.col + dc;
        if (rr >= 0 && cc >= 0 && rr <= 0xfff && cc <= 0xfff) {
          meld.add(packMicroKey(rr, cc));
        }
      }
    }
  }
  return meld;
}

/**
 * Identifies walkable gate cells that bridge or touch road cells of a specific `RoadSurfaceKind`
 * so trail arms and connected components flow naturally across gated road thresholds.
 */
function computeGateRoadTouchMasks(
  roads: ReadonlyMap<number, RoadSurfaceKind>,
  gates: ReadonlySet<number>,
): Map<number, number> {
  // Bit 1 (value 2) = touches Dirt (1), Bit 2 (value 4) = touches Cobble (2)
  const gateTouch = new Map<number, number>();
  if (gates.size === 0 || roads.size === 0) return gateTouch;

  // Propagate road-kind contact across multi-cell (2x1 / 1x2) gate footprints via small BFS
  const sortedGates = Array.from(gates).sort((a, b) => a - b);
  const visited = new Set<number>();

  for (let i = 0; i < sortedGates.length; i += 1) {
    const startKey = sortedGates[i]!;
    if (visited.has(startKey)) continue;
    const cluster: number[] = [startKey];
    visited.add(startKey);
    let touchMask = 0;

    for (let q = 0; q < cluster.length; q += 1) {
      const gk = cluster[q]!;
      const gr = unpackMicroRow(gk);
      const gc = unpackMicroCol(gk);
      for (let d = 0; d < 4; d += 1) {
        const off = DIR4_OFFSETS[d]!;
        const nr = gr + off[0];
        const nc = gc + off[1];
        if (nr < 0 || nc < 0 || nr > 0xfff || nc > 0xfff) continue;
        const nk = packMicroKey(nr, nc);
        const rk = roads.get(nk);
        if (rk === 1) touchMask |= 2;
        else if (rk === 2) touchMask |= 4;
        if (gates.has(nk) && !visited.has(nk)) {
          visited.add(nk);
          cluster.push(nk);
        }
      }
    }

    if (touchMask !== 0) {
      for (let c = 0; c < cluster.length; c += 1) {
        gateTouch.set(cluster[c]!, touchMask);
      }
    }
  }

  return gateTouch;
}

function measureCardinalReach(
  row: number,
  col: number,
  dRow: number,
  dCol: number,
  kind: RoadSurfaceKind,
  roads: ReadonlyMap<number, RoadSurfaceKind>,
  gateTouch: ReadonlyMap<number, number>,
  maxSteps = 4,
): number {
  const kindBit = kind === 1 ? 2 : 4;
  let reach = 0;
  for (let step = 1; step <= maxSteps; step += 1) {
    const nr = row + dRow * step;
    const nc = col + dCol * step;
    if (nr < 0 || nc < 0 || nr > 0xfff || nc > 0xfff) break;
    const nk = packMicroKey(nr, nc);
    const rk = roads.get(nk);
    if (rk === kind) {
      reach += 1;
      continue;
    }
    const gt = gateTouch.get(nk) ?? 0;
    if ((gt & kindBit) !== 0) {
      reach += 1;
      continue;
    }
    break;
  }
  return reach;
}

function classifyTrailRoleAndFlow(
  row: number,
  col: number,
  kind: RoadSurfaceKind,
  sameKindMask8: number,
  roads: ReadonlyMap<number, RoadSurfaceKind>,
  gateTouch: ReadonlyMap<number, number>,
): { readonly role: RoadMorphRole; readonly flowX: number; readonly flowZ: number } {
  const hasN = (sameKindMask8 & MASK8_N) !== 0;
  const hasS = (sameKindMask8 & MASK8_S) !== 0;
  const hasW = (sameKindMask8 & MASK8_W) !== 0;
  const hasE = (sameKindMask8 & MASK8_E) !== 0;
  const hasNW = (sameKindMask8 & MASK8_NW) !== 0;
  const hasNE = (sameKindMask8 & MASK8_NE) !== 0;
  const hasSW = (sameKindMask8 & MASK8_SW) !== 0;
  const hasSE = (sameKindMask8 & MASK8_SE) !== 0;

  // True when cell participates in a 2x2 road block (standard 2-subunits-wide Trade Frontier paths)
  const inTwoByTwo =
    (hasN && hasW && hasNW) ||
    (hasN && hasE && hasNE) ||
    (hasS && hasW && hasSW) ||
    (hasS && hasE && hasSE);

  const reachN = measureCardinalReach(row, col, -1, 0, kind, roads, gateTouch, 4);
  const reachS = measureCardinalReach(row, col, 1, 0, kind, roads, gateTouch, 4);
  const reachW = measureCardinalReach(row, col, 0, -1, kind, roads, gateTouch, 4);
  const reachE = measureCardinalReach(row, col, 0, 1, kind, roads, gateTouch, 4);

  const armThreshold = inTwoByTwo ? 2 : 1;
  const armN = reachN >= armThreshold;
  const armS = reachS >= armThreshold;
  const armW = reachW >= armThreshold;
  const armE = reachE >= armThreshold;
  const armCount =
    (armN ? 1 : 0) + (armS ? 1 : 0) + (armW ? 1 : 0) + (armE ? 1 : 0);

  // 3+ macro arms -> T-junction or 4-way crossroad
  if (armCount >= 3) {
    const spanWE = reachW + reachE;
    const spanNS = reachN + reachS;
    if (spanWE >= spanNS) {
      return { role: 'JUNCTION', flowX: 1, flowZ: 0 };
    }
    return { role: 'JUNCTION', flowX: 0, flowZ: 1 };
  }

  // 2 macro arms -> either straight run (opposite arms) or 90° bend (perpendicular arms)
  if (armCount === 2) {
    if (armW && armE) {
      return { role: 'TRAIL_STRAIGHT', flowX: 1, flowZ: 0 };
    }
    if (armN && armS) {
      return { role: 'TRAIL_STRAIGHT', flowX: 0, flowZ: 1 };
    }

    // Perpendicular macro arms -> TRAIL_CURVE with smooth quarter-circle arc tangent
    // Pivot sits at the inner concave corner of the 2x2 (or 1x1) bend
    let pivotR = row + 0.5;
    let pivotC = col + 0.5;
    if (inTwoByTwo) {
      if (armS && armE) {
        pivotR = hasN ? row + 1 : row + 2;
        pivotC = hasW ? col + 1 : col + 2;
      } else if (armS && armW) {
        pivotR = hasN ? row + 1 : row + 2;
        pivotC = hasE ? col : col - 1;
      } else if (armN && armE) {
        pivotR = hasS ? row : row - 1;
        pivotC = hasW ? col + 1 : col + 2;
      } else if (armN && armW) {
        pivotR = hasS ? row : row - 1;
        pivotC = hasE ? col : col - 1;
      }
    } else {
      pivotR = row + (armS ? 1 : 0);
      pivotC = col + (armE ? 1 : 0);
    }

    const dx = col + 0.5 - pivotC;
    const dz = row + 0.5 - pivotR;
    const len = Math.hypot(dx, dz);
    if (len > 1e-5) {
      // Tangent perpendicular to radius vector around concave corner pivot
      let tx = -dz / len;
      let tz = dx / len;
      // Canonicalize tangent sign for consistent running-bond orientation
      if (tx < -1e-5 || (Math.abs(tx) <= 1e-5 && tz < 0)) {
        tx = -tx;
        tz = -tz;
      }
      return { role: 'TRAIL_CURVE', flowX: tx, flowZ: tz };
    }
    return {
      role: 'TRAIL_CURVE',
      flowX: Math.SQRT1_2,
      flowZ: (armN && armE) || (armS && armW) ? -Math.SQRT1_2 : Math.SQRT1_2,
    };
  }

  // 1 macro arm: outer dead-end cap vs inner half of an end 2x2 stamp
  if (armCount === 1) {
    if (armE) {
      // Inner column of a 2x2 west end-stamp (`reachW === 1`) continues straight into the trail;
      // true outer dead-end edge (`reachW === 0`) is TRAIL_END.
      return {
        role: reachW >= 1 ? 'TRAIL_STRAIGHT' : 'TRAIL_END',
        flowX: 1,
        flowZ: 0,
      };
    }
    if (armW) {
      return {
        role: reachE >= 1 ? 'TRAIL_STRAIGHT' : 'TRAIL_END',
        flowX: 1,
        flowZ: 0,
      };
    }
    if (armS) {
      return {
        role: reachN >= 1 ? 'TRAIL_STRAIGHT' : 'TRAIL_END',
        flowX: 0,
        flowZ: 1,
      };
    }
    return {
      role: reachS >= 1 ? 'TRAIL_STRAIGHT' : 'TRAIL_END',
      flowX: 0,
      flowZ: 1,
    };
  }

  // 0 macro arms (e.g., isolated single 2x2 or 1x1 stamp, or tight 1-cell diagonal step)
  const spanWE = reachW + reachE;
  const spanNS = reachN + reachS;
  if (spanWE > spanNS) {
    return { role: 'TRAIL_END', flowX: 1, flowZ: 0 };
  }
  if (spanNS > spanWE) {
    return { role: 'TRAIL_END', flowX: 0, flowZ: 1 };
  }
  return { role: 'TRAIL_END', flowX: 1, flowZ: 0 };
}

function computePlazaFlow(
  row: number,
  col: number,
  role: 'PLAZA_EDGE' | 'PLAZA_CORE',
  sameKindMask8: number,
  centroidRow: number,
  centroidCol: number,
): { readonly flowX: number; readonly flowZ: number } {
  if (role === 'PLAZA_EDGE') {
    // Outward normal points toward missing same-kind neighbors; tangent runs parallel to boundary
    let outX = 0;
    let outZ = 0;
    for (let i = 0; i < 8; i += 1) {
      const off = DIR8_OFFSETS[i]!;
      if ((sameKindMask8 & off[2]) === 0) {
        const w = i < 4 ? 1.0 : 0.5;
        outX += off[1] * w;
        outZ += off[0] * w;
      }
    }
    const len = Math.hypot(outX, outZ);
    if (len > 1e-5) {
      let tx = -outZ / len;
      let tz = outX / len;
      if (tx < -1e-5 || (Math.abs(tx) <= 1e-5 && tz < 0)) {
        tx = -tx;
        tz = -tz;
      }
      return { flowX: tx, flowZ: tz };
    }
  }

  // Concentric ring tangent around plaza centroid
  const rx = col - centroidCol;
  const rz = row - centroidRow;
  const rLen = Math.hypot(rx, rz);
  if (rLen > 1e-5) {
    return { flowX: -rz / rLen, flowZ: rx / rLen };
  }
  return { flowX: 1, flowZ: 0 };
}

function analyzeRoadTopology(
  input: TerrainSandboxInput,
  meldSet: ReadonlySet<number>,
): {
  readonly roadCells: Map<number, RoadCellTopology>;
  readonly contextualRoadCells: Map<number, RoadCellTopology>;
  readonly roadComponentCount: number;
  readonly plazaComponentCount: number;
} {
  const roadCells = new Map<number, RoadCellTopology>();
  const contextualRoadCells = new Map<number, RoadCellTopology>();
  const roads = input.roads;
  if (roads.size === 0) {
    return {
      roadCells,
      contextualRoadCells,
      roadComponentCount: 0,
      plazaComponentCount: 0,
    };
  }

  // Non-walkable obstacles that doorstep spurs / pinhole bridges must never overwrite
  const nonRoadObstacles = new Set<number>();
  for (const k of input.borders) nonRoadObstacles.add(k);
  for (const k of input.gates) nonRoadObstacles.add(k);
  for (const k of input.pondCells) nonRoadObstacles.add(k);
  for (let i = 0; i < input.trees.length; i += 1) {
    const t = input.trees[i]!;
    for (let dr = 0; dr < 2; dr += 1) {
      for (let dc = 0; dc < 2; dc += 1) {
        if (t.row + dr >= 0 && t.col + dc >= 0) {
          nonRoadObstacles.add(packMicroKey(t.row + dr, t.col + dc));
        }
      }
    }
  }
  for (let i = 0; i < input.buildings.length; i += 1) {
    const b = input.buildings[i]!;
    for (let dr = 0; dr < b.height; dr += 1) {
      for (let dc = 0; dc < b.width; dc += 1) {
        if (b.row + dr >= 0 && b.col + dc >= 0) {
          nonRoadObstacles.add(packMicroKey(b.row + dr, b.col + dc));
        }
      }
    }
  }

  const contextualBridgeKinds = synthesizeContextualBridgeKinds(
    input,
    nonRoadObstacles,
  );
  const lookupEffectiveKind = (nk: number): RoadSurfaceKind | undefined =>
    roads.get(nk) ?? contextualBridgeKinds.get(nk);

  // Deterministic row-major order across all road keys (`packMicroKey` sorts by row, then col!)
  const sortedRoadKeys = Array.from(roads.keys()).sort((a, b) => a - b);
  const gateTouch = computeGateRoadTouchMasks(roads, input.gates);

  // 1. Multi-source 8-way BFS for exact Chebyshev interiorDepth on every road cell
  const interiorDepthMap = new Map<number, number>();
  const bfsQueue: number[] = [];

  for (let i = 0; i < sortedRoadKeys.length; i += 1) {
    const key = sortedRoadKeys[i]!;
    const kind = roads.get(key)!;
    const r = unpackMicroRow(key);
    const c = unpackMicroCol(key);
    let touchesBoundary = false;
    for (let d = 0; d < 8; d += 1) {
      const off = DIR8_OFFSETS[d]!;
      const nr = r + off[0];
      const nc = c + off[1];
      if (nr < 0 || nc < 0 || nr > 0xfff || nc > 0xfff) {
        touchesBoundary = true;
        break;
      }
      if (roads.get(packMicroKey(nr, nc)) !== kind) {
        touchesBoundary = true;
        break;
      }
    }
    if (touchesBoundary) {
      interiorDepthMap.set(key, 1);
      bfsQueue.push(key);
    }
  }

  for (let head = 0; head < bfsQueue.length; head += 1) {
    const key = bfsQueue[head]!;
    const kind = roads.get(key)!;
    const nextDepth = interiorDepthMap.get(key)! + 1;
    const r = unpackMicroRow(key);
    const c = unpackMicroCol(key);
    for (let d = 0; d < 8; d += 1) {
      const off = DIR8_OFFSETS[d]!;
      const nr = r + off[0];
      const nc = c + off[1];
      if (nr < 0 || nc < 0 || nr > 0xfff || nc > 0xfff) continue;
      const nk = packMicroKey(nr, nc);
      if (roads.get(nk) === kind && !interiorDepthMap.has(nk)) {
        interiorDepthMap.set(nk, nextDepth);
        bfsQueue.push(nk);
      }
    }
  }

  // 2. Connected components of same-kind road cells (bridging walkable gates touching same kind)
  const visitedRoad = new Set<number>();
  const gateVisitedByComp = new Map<number, number>();
  const components: RoadComponentInfo[] = [];
  const cellToComponent = new Map<number, RoadComponentInfo>();
  let plazaComponentCount = 0;

  for (let i = 0; i < sortedRoadKeys.length; i += 1) {
    const startKey = sortedRoadKeys[i]!;
    if (visitedRoad.has(startKey)) continue;

    const kind = roads.get(startKey)!;
    const kindGateBit = kind === 1 ? 2 : 4;
    const compId = components.length + 1;
    const compRoadKeys: number[] = [];
    const traverseQueue: number[] = [startKey];
    visitedRoad.add(startKey);

    for (let q = 0; q < traverseQueue.length; q += 1) {
      const currKey = traverseQueue[q]!;
      if (roads.get(currKey) === kind) {
        compRoadKeys.push(currKey);
      }
      const cr = unpackMicroRow(currKey);
      const cc = unpackMicroCol(currKey);
      for (let d = 0; d < 4; d += 1) {
        const off = DIR4_OFFSETS[d]!;
        const nr = cr + off[0];
        const nc = cc + off[1];
        if (nr < 0 || nc < 0 || nr > 0xfff || nc > 0xfff) continue;
        const nk = packMicroKey(nr, nc);
        if (roads.get(nk) === kind) {
          if (!visitedRoad.has(nk)) {
            visitedRoad.add(nk);
            traverseQueue.push(nk);
          }
        } else if (
          ((gateTouch.get(nk) ?? 0) & kindGateBit) !== 0 &&
          gateVisitedByComp.get(nk) !== compId
        ) {
          gateVisitedByComp.set(nk, compId);
          traverseQueue.push(nk);
        }
      }
    }

    compRoadKeys.sort((a, b) => a - b);

    let maxDepth = 1;
    let sumAllR = 0;
    let sumAllC = 0;
    for (let k = 0; k < compRoadKeys.length; k += 1) {
      const rk = compRoadKeys[k]!;
      const d = interiorDepthMap.get(rk) ?? 1;
      if (d > maxDepth) maxDepth = d;
      sumAllR += unpackMicroRow(rk);
      sumAllC += unpackMicroCol(rk);
    }

    const isPlaza =
      compRoadKeys.length >= PLAZA_MIN_COMPONENT_AREA &&
      maxDepth >= PLAZA_MIN_INTERIOR_DEPTH;
    if (isPlaza) {
      plazaComponentCount += 1;
    }

    // If component is a plaza (possibly with a narrow road tail attached), compute centroid
    // over plaza cells (PLAZA_CORE + adjacent PLAZA_EDGE) so sunburst medallions center cleanly
    // inside the plaza while updating deterministically on every added/deleted plaza tile.
    let centroidRow = sumAllR / compRoadKeys.length;
    let centroidCol = sumAllC / compRoadKeys.length;
    let maxPlazaRadius = 1.5;
    if (isPlaza) {
      let sumPlazaR = 0;
      let sumPlazaC = 0;
      let plazaCellCount = 0;
      const plazaBodyKeys: number[] = [];
      for (let k = 0; k < compRoadKeys.length; k += 1) {
        const rk = compRoadKeys[k]!;
        const r = unpackMicroRow(rk);
        const c = unpackMicroCol(rk);
        const depth = interiorDepthMap.get(rk) ?? 1;
        let inPlazaBody = depth >= 2;
        if (!inPlazaBody) {
          for (let d = 0; d < 8; d += 1) {
            const off = DIR8_OFFSETS[d]!;
            const nr = r + off[0];
            const nc = c + off[1];
            if (nr < 0 || nc < 0 || nr > 0xfff || nc > 0xfff) continue;
            const nk = packMicroKey(nr, nc);
            if (roads.get(nk) === kind && (interiorDepthMap.get(nk) ?? 1) >= 2) {
              inPlazaBody = true;
              break;
            }
          }
        }
        if (inPlazaBody) {
          sumPlazaR += r;
          sumPlazaC += c;
          plazaCellCount += 1;
          plazaBodyKeys.push(rk);
        }
      }
      if (plazaCellCount > 0) {
        centroidRow = sumPlazaR / plazaCellCount;
        centroidCol = sumPlazaC / plazaCellCount;
        let maxR = 1.0;
        for (let p = 0; p < plazaBodyKeys.length; p += 1) {
          const pk = plazaBodyKeys[p]!;
          const dist = Math.hypot(
            unpackMicroRow(pk) - centroidRow,
            unpackMicroCol(pk) - centroidCol,
          );
          if (dist + 0.65 > maxR) maxR = dist + 0.65;
        }
        maxPlazaRadius = maxR;
      }
    }

    const anchorKey = compRoadKeys[0]!;
    const componentSeed = deterministicRegionHash(
      unpackMicroRow(anchorKey) ^ (compRoadKeys.length << 4),
      unpackMicroCol(anchorKey) ^ (kind << 8),
      input.worldSeed ^ 0x51a7a9,
    );

    const compInfo: RoadComponentInfo = {
      id: compId,
      kind,
      keys: compRoadKeys,
      maxInteriorDepth: maxDepth,
      isPlaza,
      centroidRow,
      centroidCol,
      maxPlazaRadius,
      componentSeed,
    };
    components.push(compInfo);
    for (let k = 0; k < compRoadKeys.length; k += 1) {
      cellToComponent.set(compRoadKeys[k]!, compInfo);
    }
  }

  // 3. Emit per-cell RoadCellTopology
  for (let i = 0; i < sortedRoadKeys.length; i += 1) {
    const key = sortedRoadKeys[i]!;
    const row = unpackMicroRow(key);
    const col = unpackMicroCol(key);
    const kind = roads.get(key)!;
    const comp = cellToComponent.get(key)!;
    const interiorDepth = interiorDepthMap.get(key) ?? 1;

    let sameKindMask8 = 0;
    let anyRoadMask8 = 0;
    let effectiveSameKindMask8 = 0;
    let effectiveAnyRoadMask8 = 0;
    let dirtNeighborMask8 = 0;
    let cobbleNeighborMask8 = 0;
    let meldMask8 = 0;
    let cardinalDegree = 0;
    let touchesPlazaCore = false;

    for (let d = 0; d < 8; d += 1) {
      const off = DIR8_OFFSETS[d]!;
      const nr = row + off[0];
      const nc = col + off[1];
      if (nr < 0 || nc < 0 || nr > 0xfff || nc > 0xfff) continue;
      const bit = off[2];
      const nk = packMicroKey(nr, nc);
      const nbRoadKind = roads.get(nk);
      const effRoadKind = lookupEffectiveKind(nk);

      if (effRoadKind !== undefined) {
        effectiveAnyRoadMask8 |= bit;
        if (effRoadKind === kind) effectiveSameKindMask8 |= bit;
        if (effRoadKind === 1) dirtNeighborMask8 |= bit;
        else cobbleNeighborMask8 |= bit;
      }

      if (nbRoadKind !== undefined) {
        anyRoadMask8 |= bit;
        if (nbRoadKind === kind) {
          sameKindMask8 |= bit;
          if (d < 4) cardinalDegree += 1;
          if ((interiorDepthMap.get(nk) ?? 1) >= 2) {
            touchesPlazaCore = true;
          }
        }
      } else if (input.gates.has(nk)) {
        anyRoadMask8 |= bit;
      }
      if (meldSet.has(nk) && nbRoadKind === undefined) {
        meldMask8 |= bit;
      }
    }

    let role: RoadMorphRole;
    let flowX: number;
    let flowZ: number;

    if (comp.isPlaza && interiorDepth >= PLAZA_MIN_INTERIOR_DEPTH) {
      role = 'PLAZA_CORE';
      const pf = computePlazaFlow(
        row,
        col,
        'PLAZA_CORE',
        sameKindMask8,
        comp.centroidRow,
        comp.centroidCol,
      );
      flowX = pf.flowX;
      flowZ = pf.flowZ;
    } else if (comp.isPlaza && touchesPlazaCore) {
      role = 'PLAZA_EDGE';
      const pf = computePlazaFlow(
        row,
        col,
        'PLAZA_EDGE',
        sameKindMask8,
        comp.centroidRow,
        comp.centroidCol,
      );
      flowX = pf.flowX;
      flowZ = pf.flowZ;
    } else {
      const tf = classifyTrailRoleAndFlow(
        row,
        col,
        kind,
        sameKindMask8,
        roads,
        gateTouch,
      );
      role = tf.role;
      flowX = tf.flowX;
      flowZ = tf.flowZ;
    }

    const isPlazaCell = role === 'PLAZA_CORE' || role === 'PLAZA_EDGE';
    const plazaRadiusNorm = isPlazaCell
      ? clamp01(
          Math.hypot(row - comp.centroidRow, col - comp.centroidCol) /
            Math.max(1.0, comp.maxPlazaRadius),
        )
      : 1.0;

    const patternSeed = deterministicRegionHash(
      row,
      col,
      input.worldSeed ^ (comp.componentSeed & 0x7fffffff),
    );

    roadCells.set(key, {
      key,
      row,
      col,
      kind,
      componentId: comp.id,
      componentArea: comp.keys.length,
      centroidRow: comp.centroidRow,
      centroidCol: comp.centroidCol,
      maxInteriorDepth: comp.maxInteriorDepth,
      interiorDepth,
      plazaRadiusNorm,
      sameKindMask8,
      anyRoadMask8,
      effectiveSameKindMask8,
      effectiveAnyRoadMask8,
      dirtNeighborMask8,
      cobbleNeighborMask8,
      meldMask8,
      cardinalDegree,
      flowX,
      flowZ,
      role,
      patternSeed,
    });
  }

  // 4. Emit contextual bridge cells (walkable gates, building doorstep spurs, 3-sided pocket fills)
  const sortedBridgeKeys = Array.from(contextualBridgeKinds.keys()).sort(
    (a, b) => a - b,
  );
  for (let i = 0; i < sortedBridgeKeys.length; i += 1) {
    const key = sortedBridgeKeys[i]!;
    const row = unpackMicroRow(key);
    const col = unpackMicroCol(key);
    const kind = contextualBridgeKinds.get(key)!;

    let effectiveSameKindMask8 = 0;
    let effectiveAnyRoadMask8 = 0;
    let dirtNeighborMask8 = 0;
    let cobbleNeighborMask8 = 0;
    let meldMask8 = 0;
    let cardinalDegree = 0;
    let bestAnchorTopo: RoadCellTopology | null = null;

    for (let d = 0; d < 8; d += 1) {
      const off = DIR8_OFFSETS[d]!;
      const nr = row + off[0];
      const nc = col + off[1];
      if (nr < 0 || nc < 0 || nr > 0xfff || nc > 0xfff) continue;
      const bit = off[2];
      const nk = packMicroKey(nr, nc);
      const effKind = lookupEffectiveKind(nk);
      if (effKind !== undefined) {
        effectiveAnyRoadMask8 |= bit;
        if (effKind === kind) {
          effectiveSameKindMask8 |= bit;
          if (d < 4) cardinalDegree += 1;
        }
        if (effKind === 1) dirtNeighborMask8 |= bit;
        else cobbleNeighborMask8 |= bit;
      }
      if (d < 4 && !bestAnchorTopo) {
        const nbTopo = roadCells.get(nk);
        if (nbTopo && nbTopo.kind === kind) {
          bestAnchorTopo = nbTopo;
        }
      }
      if (meldSet.has(nk) && effKind === undefined) {
        meldMask8 |= bit;
      }
    }

    // Walkable gate bridge cells tuck flush underneath their gate posts/fences on non-road sides
    const isGateBridge = input.gates.has(key);
    const finalMeldMask = isGateBridge
      ? (0xff ^ effectiveAnyRoadMask8) & 0xff
      : meldMask8;

    const hasNS =
      (effectiveSameKindMask8 & (MASK8_N | MASK8_S)) !== 0 ||
      (finalMeldMask & (MASK8_N | MASK8_S)) !== 0;
    const hasWE =
      (effectiveSameKindMask8 & (MASK8_W | MASK8_E)) !== 0 ||
      (finalMeldMask & (MASK8_W | MASK8_E)) !== 0;

    const flowX = bestAnchorTopo
      ? bestAnchorTopo.flowX
      : hasWE && !hasNS
        ? 1
        : 0;
    const flowZ = bestAnchorTopo
      ? bestAnchorTopo.flowZ
      : hasWE && !hasNS
        ? 0
        : 1;

    contextualRoadCells.set(key, {
      key,
      row,
      col,
      kind,
      componentId: bestAnchorTopo ? bestAnchorTopo.componentId : 0,
      componentArea: bestAnchorTopo ? bestAnchorTopo.componentArea : 2,
      centroidRow: bestAnchorTopo ? bestAnchorTopo.centroidRow : row,
      centroidCol: bestAnchorTopo ? bestAnchorTopo.centroidCol : col,
      maxInteriorDepth: 1,
      interiorDepth: 1,
      plazaRadiusNorm: 1.0,
      sameKindMask8: effectiveSameKindMask8,
      anyRoadMask8: effectiveAnyRoadMask8,
      effectiveSameKindMask8,
      effectiveAnyRoadMask8,
      dirtNeighborMask8,
      cobbleNeighborMask8,
      meldMask8: finalMeldMask,
      cardinalDegree,
      flowX,
      flowZ,
      role: 'TRAIL_STRAIGHT',
      patternSeed: deterministicRegionHash(row, col, input.worldSeed ^ 0x6a7e1),
      isContextualBridge: true,
    });
  }

  return {
    roadCells,
    contextualRoadCells,
    roadComponentCount: components.length,
    plazaComponentCount,
  };
}

function analyzeEmergentNaturalZones(input: TerrainSandboxInput): {
  readonly naturalZones: Map<number, NaturalCellZoneInfo>;
  readonly zoneCounts: Record<EmergentNaturalZone, number>;
} {
  const rows = Math.max(0, input.gridRows | 0);
  const cols = Math.max(0, input.gridCols | 0);
  const totalCells = rows * cols;
  const naturalZones = new Map<number, NaturalCellZoneInfo>();
  const zoneCounts: Record<EmergentNaturalZone, number> = {
    NONE: totalCells,
    WILDFLOWER_GLADE: 0,
    WOODLAND_GROVE: 0,
    PONDSIDE_BANK: 0,
    ENCLOSED_GARDEN: 0,
    HOMESTEAD_VERGE: 0,
  };

  if (rows === 0 || cols === 0) {
    return { naturalZones, zoneCounts };
  }

  // Occupancy masks over [0..rows-1] x [0..cols-1]
  // bit 1: road, bit 2: building, bit 4: pond, bit 8: border, bit 16: gate, bit 32: tree (2x2)
  const occ = new Uint8Array(totalCells);

  for (const key of input.roads.keys()) {
    const r = unpackMicroRow(key);
    const c = unpackMicroCol(key);
    if (r < rows && c < cols) occ[r * cols + c]! |= 1;
  }
  for (let i = 0; i < input.buildings.length; i += 1) {
    const b = input.buildings[i]!;
    const r0 = Math.max(0, b.row);
    const r1 = Math.min(rows, b.row + b.height);
    const c0 = Math.max(0, b.col);
    const c1 = Math.min(cols, b.col + b.width);
    for (let r = r0; r < r1; r += 1) {
      for (let c = c0; c < c1; c += 1) {
        occ[r * cols + c]! |= 2;
      }
    }
  }
  for (const key of input.pondCells) {
    const r = unpackMicroRow(key);
    const c = unpackMicroCol(key);
    if (r < rows && c < cols) occ[r * cols + c]! |= 4;
  }
  for (const key of input.borders) {
    const r = unpackMicroRow(key);
    const c = unpackMicroCol(key);
    if (r < rows && c < cols) occ[r * cols + c]! |= 8;
  }
  for (const key of input.gates) {
    const r = unpackMicroRow(key);
    const c = unpackMicroCol(key);
    if (r < rows && c < cols) occ[r * cols + c]! |= 16;
  }
  for (let i = 0; i < input.trees.length; i += 1) {
    const t = input.trees[i]!;
    for (let dr = 0; dr < 2; dr += 1) {
      const r = t.row + dr;
      if (r < 0 || r >= rows) continue;
      for (let dc = 0; dc < 2; dc += 1) {
        const c = t.col + dc;
        if (c < 0 || c >= cols) continue;
        occ[r * cols + c]! |= 32;
      }
    }
  }

  const minPlayableR = Math.max(0, input.playableBounds?.minRow ?? 0);
  const maxPlayableR = Math.min(rows - 1, input.playableBounds?.maxRow ?? rows - 1);
  const minPlayableC = Math.max(0, input.playableBounds?.minCol ?? 0);
  const maxPlayableC = Math.min(cols - 1, input.playableBounds?.maxCol ?? cols - 1);
  if (input.playableBounds) {
    for (let r = 0; r < rows; r += 1) {
      const rOutside = r < minPlayableR || r > maxPlayableR;
      const rowOff = r * cols;
      for (let c = 0; c < cols; c += 1) {
        if (rOutside || c < minPlayableC || c > maxPlayableC) {
          occ[rowOff + c]! |= 64;
        }
      }
    }
  }

  // Eligible open grass cell: not road (1), building (2), pond (4), border (8), gate (16), or non-playable rim (64).
  // Note: ground under wild tree canopies (bit 32 only) IS eligible for WOODLAND_GROVE / ENCLOSED_GARDEN
  // so forest duff & clover carpets flow seamlessly around tree trunks, while sunny WILDFLOWER_GLADE
  // requires distance >= 2 from trees as well.
  const NON_GRASS_MASK = 1 | 2 | 4 | 8 | 16 | 64;
  const ENCLOSURE_WALL_MASK = 2 | 8 | 16; // buildings + borders + gates

  const zoneIdGrid = new Uint8Array(totalCells);
  const intensityGrid = new Float32Array(totalCells);

  // -------------------------------------------------------------------------
  // 1. ENCLOSED_GARDEN: Flood-fill pockets bounded by borders + gates + buildings
  // -------------------------------------------------------------------------
  if (
    input.borders.size > 0 ||
    input.gates.size > 0 ||
    input.buildings.length > 0
  ) {
    const pocketVisited = new Uint8Array(totalCells);
    const pocketQueue = new Int32Array(totalCells);

    for (let startIdx = 0; startIdx < totalCells; startIdx += 1) {
      if (pocketVisited[startIdx] !== 0) continue;
      if ((occ[startIdx]! & (ENCLOSURE_WALL_MASK | 64)) !== 0) {
        pocketVisited[startIdx] = 1;
        continue;
      }

      let head = 0;
      let tail = 0;
      pocketQueue[tail] = startIdx;
      tail += 1;
      pocketVisited[startIdx] = 1;

      let touchesMapRim = false;
      let openGrassCount = 0;
      let walledPerimeterEdges = 0;
      let totalPerimeterEdges = 0;

      while (head < tail) {
        const idx = pocketQueue[head]!;
        head += 1;
        if ((occ[idx]! & NON_GRASS_MASK) === 0) {
          openGrassCount += 1;
        }
        const r = Math.floor(idx / cols);
        const c = idx - r * cols;
        if (
          r <= minPlayableR ||
          r >= maxPlayableR ||
          c <= minPlayableC ||
          c >= maxPlayableC
        ) {
          touchesMapRim = true;
        }

        for (let d = 0; d < 4; d += 1) {
          const off = DIR4_OFFSETS[d]!;
          const nr = r + off[0];
          const nc = c + off[1];
          if (
            nr < minPlayableR ||
            nr > maxPlayableR ||
            nc < minPlayableC ||
            nc > maxPlayableC
          ) {
            touchesMapRim = true;
            totalPerimeterEdges += 1;
            continue;
          }
          const nIdx = nr * cols + nc;
          if ((occ[nIdx]! & ENCLOSURE_WALL_MASK) !== 0) {
            totalPerimeterEdges += 1;
            walledPerimeterEdges += 1;
            continue;
          }
          if (pocketVisited[nIdx] === 0) {
            pocketVisited[nIdx] = 1;
            pocketQueue[tail] = nIdx;
            tail += 1;
          }
        }
      }

      const pocketArea = tail;
      const walledRatio =
        totalPerimeterEdges > 0
          ? walledPerimeterEdges / totalPerimeterEdges
          : 0;

      if (
        openGrassCount >= ENCLOSED_MIN_GRASS_CELLS &&
        pocketArea <= ENCLOSED_MAX_POCKET_CELLS &&
        (!touchesMapRim || walledRatio >= ENCLOSED_MIN_WALLED_PERIMETER_RATIO)
      ) {
        for (let i = 0; i < tail; i += 1) {
          const idx = pocketQueue[i]!;
          if ((occ[idx]! & NON_GRASS_MASK) !== 0) continue;
          const r = Math.floor(idx / cols);
          const c = idx - r * cols;
          let touchesWall = false;
          for (let d = 0; d < 4; d += 1) {
            const off = DIR4_OFFSETS[d]!;
            const nr = r + off[0];
            const nc = c + off[1];
            if (
              nr >= 0 &&
              nr < rows &&
              nc >= 0 &&
              nc < cols &&
              (occ[nr * cols + nc]! & ENCLOSURE_WALL_MASK) !== 0
            ) {
              touchesWall = true;
              break;
            }
          }
          zoneIdGrid[idx] = ZONE_GARDEN_ID;
          intensityGrid[idx] = touchesWall ? 0.76 : 0.96;
        }
      }
    }
  }

  // -------------------------------------------------------------------------
  // 2. PONDSIDE_BANK: Open grass cells within Euclidean distance <= 2.6 of pondCells
  // -------------------------------------------------------------------------
  if (input.pondCells.size > 0) {
    const minPondDistSq = new Float32Array(totalCells);
    minPondDistSq.fill(1e9);

    for (const key of input.pondCells) {
      const pr = unpackMicroRow(key);
      const pc = unpackMicroCol(key);
      if (pr < -3 || pr >= rows + 3 || pc < -3 || pc >= cols + 3) continue;

      // Only shoreline pond cells (touching at least one non-pond neighbor) can be closest to grass
      let isShore = false;
      for (let d = 0; d < 4; d += 1) {
        const off = DIR4_OFFSETS[d]!;
        const nr = pr + off[0];
        const nc = pc + off[1];
        if (
          nr < 0 ||
          nc < 0 ||
          nr > 0xfff ||
          nc > 0xfff ||
          !input.pondCells.has(packMicroKey(nr, nc))
        ) {
          isShore = true;
          break;
        }
      }
      if (!isShore) continue;

      const rMin = Math.max(0, pr - 3);
      const rMax = Math.min(rows - 1, pr + 3);
      const cMin = Math.max(0, pc - 3);
      const cMax = Math.min(cols - 1, pc + 3);
      for (let r = rMin; r <= rMax; r += 1) {
        const dr = r - pr;
        const dr2 = dr * dr;
        const rowOff = r * cols;
        for (let c = cMin; c <= cMax; c += 1) {
          const dc = c - pc;
          const d2 = dr2 + dc * dc;
          if (d2 <= PONDSIDE_MAX_DIST_SQ && d2 < minPondDistSq[rowOff + c]!) {
            minPondDistSq[rowOff + c] = d2;
          }
        }
      }
    }

    for (let idx = 0; idx < totalCells; idx += 1) {
      if ((occ[idx]! & NON_GRASS_MASK) !== 0) continue;
      if (zoneIdGrid[idx] !== ZONE_NONE_ID) continue;
      const d2 = minPondDistSq[idx]!;
      if (d2 <= PONDSIDE_MAX_DIST_SQ) {
        const dist = Math.sqrt(d2);
        const t = (PONDSIDE_MAX_DIST - dist) / (PONDSIDE_MAX_DIST - 1.0);
        zoneIdGrid[idx] = ZONE_PONDSIDE_ID;
        intensityGrid[idx] = 0.22 + 0.78 * smoothstep01(t);
      }
    }
  }

  // -------------------------------------------------------------------------
  // 3. WOODLAND_GROVE: Canopy/root metaball merge across grouped wild trees (<= 7 cells)
  // -------------------------------------------------------------------------
  if (input.trees.length > 0) {
    const treeCount = input.trees.length;
    const groveNeighborCounts = new Int32Array(treeCount);
    for (let i = 0; i < treeCount; i += 1) {
      const ti = input.trees[i]!;
      const cri = ti.row + 0.5;
      const cci = ti.col + 0.5;
      for (let j = i + 1; j < treeCount; j += 1) {
        const tj = input.trees[j]!;
        const dr = cri - (tj.row + 0.5);
        const dc = cci - (tj.col + 0.5);
        if (dr * dr + dc * dc <= TREE_GROVE_CLUSTER_DIST_SQ) {
          groveNeighborCounts[i]! += 1;
          groveNeighborCounts[j]! += 1;
        }
      }
    }

    const groveField = new Float32Array(totalCells);
    for (let i = 0; i < treeCount; i += 1) {
      const t = input.trees[i]!;
      const cr = t.row + 0.5;
      const cc = t.col + 0.5;
      const nbCount = groveNeighborCounts[i]!;
      const isGrouped = nbCount >= 1;
      const radius = isGrouped
        ? Math.min(5.35, 4.75 + Math.min(3, nbCount - 1) * 0.2)
        : 2.15;
      const radiusSq = radius * radius;
      const peakWeight = isGrouped ? 0.96 : 0.52;
      const reach = Math.ceil(radius);

      const rMin = Math.max(0, Math.floor(cr - reach));
      const rMax = Math.min(rows - 1, Math.ceil(cr + reach));
      const cMin = Math.max(0, Math.floor(cc - reach));
      const cMax = Math.min(cols - 1, Math.ceil(cc + reach));

      for (let r = rMin; r <= rMax; r += 1) {
        const dr = r - cr;
        const dr2 = dr * dr;
        const rowOff = r * cols;
        for (let c = cMin; c <= cMax; c += 1) {
          const dc = c - cc;
          const d2 = dr2 + dc * dc;
          if (d2 >= radiusSq) continue;
          const falloff = 1 - d2 / radiusSq;
          groveField[rowOff + c]! += peakWeight * falloff * falloff;
        }
      }
    }

    for (let idx = 0; idx < totalCells; idx += 1) {
      if ((occ[idx]! & NON_GRASS_MASK) !== 0) continue;
      if (zoneIdGrid[idx] !== ZONE_NONE_ID) continue;
      const g = groveField[idx]!;
      if (g >= GROVE_FIELD_THRESHOLD) {
        const norm = clamp01((g - GROVE_FIELD_THRESHOLD) / 0.88);
        zoneIdGrid[idx] = ZONE_GROVE_ID;
        intensityGrid[idx] = 0.26 + 0.74 * smoothstep01(norm);
      }
    }
  }

  // -------------------------------------------------------------------------
  // 4. HOMESTEAD_VERGE: Open grass nestled near >= 2 buildings (<=3 & <=5) or 1-cell apron
  // -------------------------------------------------------------------------
  if (input.buildings.length > 0) {
    const bCount = input.buildings.length;
    for (let r = 0; r < rows; r += 1) {
      const rowOff = r * cols;
      for (let c = 0; c < cols; c += 1) {
        const idx = rowOff + c;
        if ((occ[idx]! & NON_GRASS_MASK) !== 0) continue;
        if (zoneIdGrid[idx] !== ZONE_NONE_ID) continue;

        let d1Sq = 1e9;
        let d2Sq = 1e9;
        for (let i = 0; i < bCount; i += 1) {
          const b = input.buildings[i]!;
          const br1 = b.row + b.height - 1;
          const bc1 = b.col + b.width - 1;
          const dr = r < b.row ? b.row - r : r > br1 ? r - br1 : 0;
          if (dr > 5) continue;
          const dc = c < b.col ? b.col - c : c > bc1 ? c - bc1 : 0;
          if (dc > 5) continue;
          const dSq = dr * dr + dc * dc;
          if (dSq < d1Sq) {
            d2Sq = d1Sq;
            d1Sq = dSq;
          } else if (dSq < d2Sq) {
            d2Sq = dSq;
          }
        }

        if (d1Sq <= 9.0 && d2Sq <= 25.0) {
          const d1 = Math.sqrt(d1Sq);
          const d2 = Math.sqrt(d2Sq);
          const t1 = clamp01((3.35 - d1) / 2.35);
          const t2 = clamp01((5.35 - d2) / 4.35);
          zoneIdGrid[idx] = ZONE_HOMESTEAD_ID;
          intensityGrid[idx] = 0.30 + 0.70 * Math.sqrt(t1 * t2);
        } else if (d1Sq <= 1.0) {
          zoneIdGrid[idx] = ZONE_HOMESTEAD_ID;
          intensityGrid[idx] = 0.56;
        }
      }
    }
  }

  // -------------------------------------------------------------------------
  // 5. WILDFLOWER_GLADE: Contiguous sunny meadow (>= 20 cells at distance >= 2 from obstacles)
  // -------------------------------------------------------------------------
  // Obstacle mask for sunny glade clearance: roads (1) | buildings (2) | ponds (4) | borders (8) | gates (16) | trees (32)
  const ALL_OBSTACLE_MASK = 1 | 2 | 4 | 8 | 16 | 32;
  const sunnyCandidate = new Uint8Array(totalCells);

  for (let r = 0; r < rows; r += 1) {
    const rowOff = r * cols;
    for (let c = 0; c < cols; c += 1) {
      const idx = rowOff + c;
      if ((occ[idx]! & ALL_OBSTACLE_MASK) !== 0) continue;
      if (zoneIdGrid[idx] !== ZONE_NONE_ID) continue;

      // Check Euclidean distance >= 2.0 (`dr*dr + dc*dc < 4` -> immediate 8-neighbors have dist 1 or sqrt(2) < 2)
      let nearObstacle = false;
      const r0 = Math.max(0, r - 1);
      const r1 = Math.min(rows - 1, r + 1);
      const c0 = Math.max(0, c - 1);
      const c1 = Math.min(cols - 1, c + 1);
      for (let nr = r0; nr <= r1 && !nearObstacle; nr += 1) {
        const nOff = nr * cols;
        for (let nc = c0; nc <= c1; nc += 1) {
          if ((occ[nOff + nc]! & ALL_OBSTACLE_MASK) !== 0) {
            nearObstacle = true;
            break;
          }
        }
      }
      if (!nearObstacle) {
        sunnyCandidate[idx] = 1;
      }
    }
  }

  // Multi-source 4-way BFS distance into sunny candidate cells for smooth wildflower edge feathering
  const sunnyDepth = new Int16Array(totalCells);
  const bfs = new Int32Array(totalCells);
  let bfsHead = 0;
  let bfsTail = 0;

  for (let idx = 0; idx < totalCells; idx += 1) {
    if (sunnyCandidate[idx] === 0) continue;
    const r = Math.floor(idx / cols);
    const c = idx - r * cols;
    let onGladeRim = false;
    for (let d = 0; d < 4; d += 1) {
      const off = DIR4_OFFSETS[d]!;
      const nr = r + off[0];
      const nc = c + off[1];
      if (
        nr >= 0 &&
        nr < rows &&
        nc >= 0 &&
        nc < cols &&
        sunnyCandidate[nr * cols + nc] === 0
      ) {
        onGladeRim = true;
        break;
      }
    }
    if (onGladeRim) {
      sunnyDepth[idx] = 1;
      bfs[bfsTail] = idx;
      bfsTail += 1;
    }
  }

  while (bfsHead < bfsTail) {
    const idx = bfs[bfsHead]!;
    bfsHead += 1;
    const nextD = sunnyDepth[idx]! + 1;
    const r = Math.floor(idx / cols);
    const c = idx - r * cols;
    for (let d = 0; d < 4; d += 1) {
      const off = DIR4_OFFSETS[d]!;
      const nr = r + off[0];
      const nc = c + off[1];
      if (nr < 0 || nr >= rows || nc < 0 || nc >= cols) continue;
      const nIdx = nr * cols + nc;
      if (sunnyCandidate[nIdx] === 1 && sunnyDepth[nIdx] === 0) {
        sunnyDepth[nIdx] = nextD;
        bfs[bfsTail] = nIdx;
        bfsTail += 1;
      }
    }
  }

  // Flood-fill sunnyCandidate into contiguous glades; keep glades with area >= 20
  const sunVisited = new Uint8Array(totalCells);
  for (let startIdx = 0; startIdx < totalCells; startIdx += 1) {
    if (sunnyCandidate[startIdx] === 0 || sunVisited[startIdx] !== 0) continue;
    let head = 0;
    let tail = 0;
    bfs[tail] = startIdx;
    tail += 1;
    sunVisited[startIdx] = 1;

    while (head < tail) {
      const idx = bfs[head]!;
      head += 1;
      const r = Math.floor(idx / cols);
      const c = idx - r * cols;
      for (let d = 0; d < 4; d += 1) {
        const off = DIR4_OFFSETS[d]!;
        const nr = r + off[0];
        const nc = c + off[1];
        if (nr < 0 || nr >= rows || nc < 0 || nc >= cols) continue;
        const nIdx = nr * cols + nc;
        if (sunnyCandidate[nIdx] === 1 && sunVisited[nIdx] === 0) {
          sunVisited[nIdx] = 1;
          bfs[tail] = nIdx;
          tail += 1;
        }
      }
    }

    if (tail >= WILDFLOWER_MIN_GLADE_AREA) {
      for (let i = 0; i < tail; i += 1) {
        const idx = bfs[i]!;
        const r = Math.floor(idx / cols);
        const c = idx - r * cols;
        // If entire map is obstacle-free, sunnyDepth may remain 0 -> deep sunny meadow
        const depth = sunnyDepth[idx] === 0 ? 5 : sunnyDepth[idx]!;
        const edgeRamp = smoothstep01(
          (depth + WILDFLOWER_MIN_OBSTACLE_DIST - 1.5) / 3.5,
        );
        const drift = regionValueNoise2D(
          c + 0.5,
          r + 0.5,
          4.2,
          input.worldSeed ^ 0x7711df,
        );
        zoneIdGrid[idx] = ZONE_WILDFLOWER_ID;
        intensityGrid[idx] = clamp01(
          (0.38 + 0.62 * edgeRamp) * (0.76 + 0.24 * drift),
        );
      }
    }
  }

  // -------------------------------------------------------------------------
  // 6. Label 4-connected zone clusters & emit NaturalCellZoneInfo
  // -------------------------------------------------------------------------
  const SOLID_WALL_NO_GATE_MASK = 2 | 8; // buildings + borders (excluding walkable gates bit 16)
  const clusterVisited = new Uint8Array(totalCells);
  const zoneInteriorDepth = new Int16Array(totalCells);
  const depthQueue = new Int32Array(totalCells);
  let nextClusterId = 1;
  let activeCellTotal = 0;

  for (let startIdx = 0; startIdx < totalCells; startIdx += 1) {
    const zId = zoneIdGrid[startIdx]!;
    if (zId === ZONE_NONE_ID || clusterVisited[startIdx] !== 0) continue;

    const clusterId = nextClusterId;
    nextClusterId += 1;
    let head = 0;
    let tail = 0;
    bfs[tail] = startIdx;
    tail += 1;
    clusterVisited[startIdx] = 1;

    let sumR = 0;
    let sumC = 0;
    let dHead = 0;
    let dTail = 0;

    while (head < tail) {
      const idx = bfs[head]!;
      head += 1;
      const r = Math.floor(idx / cols);
      const c = idx - r * cols;
      sumR += r;
      sumC += c;

      let touchesClusterBoundary = false;
      for (let d = 0; d < 4; d += 1) {
        const off = DIR4_OFFSETS[d]!;
        const nr = r + off[0];
        const nc = c + off[1];
        if (nr < 0 || nr >= rows || nc < 0 || nc >= cols) {
          touchesClusterBoundary = true;
          continue;
        }
        const nIdx = nr * cols + nc;
        if (zoneIdGrid[nIdx] !== zId) {
          touchesClusterBoundary = true;
          continue;
        }
        if (clusterVisited[nIdx] === 0) {
          clusterVisited[nIdx] = 1;
          bfs[tail] = nIdx;
          tail += 1;
        }
      }

      if (touchesClusterBoundary) {
        zoneInteriorDepth[idx] = 1;
        depthQueue[dTail] = idx;
        dTail += 1;
      }
    }

    while (dHead < dTail) {
      const idx = depthQueue[dHead]!;
      dHead += 1;
      const nextDepth = zoneInteriorDepth[idx]! + 1;
      const r = Math.floor(idx / cols);
      const c = idx - r * cols;
      for (let d = 0; d < 4; d += 1) {
        const off = DIR4_OFFSETS[d]!;
        const nr = r + off[0];
        const nc = c + off[1];
        if (nr < 0 || nr >= rows || nc < 0 || nc >= cols) continue;
        const nIdx = nr * cols + nc;
        if (zoneIdGrid[nIdx] === zId && zoneInteriorDepth[nIdx] === 0) {
          zoneInteriorDepth[nIdx] = nextDepth;
          depthQueue[dTail] = nIdx;
          dTail += 1;
        }
      }
    }

    const clusterArea = tail;
    const centroidRow = sumR / Math.max(1, clusterArea);
    const centroidCol = sumC / Math.max(1, clusterArea);
    const zone = ID_TO_ZONE[zId]!;
    zoneCounts[zone] += clusterArea;
    activeCellTotal += clusterArea;

    const anchorIdx = bfs[0]!;
    const anchorR = Math.floor(anchorIdx / cols);
    const anchorC = anchorIdx - anchorR * cols;
    const clusterSalt = deterministicRegionHash(
      anchorR ^ (zId << 9),
      anchorC ^ (clusterArea << 3),
      input.worldSeed ^ 0x3a91c5,
    );

    for (let i = 0; i < tail; i += 1) {
      const idx = bfs[i]!;
      const row = Math.floor(idx / cols);
      const col = idx - row * cols;
      const key = packMicroKey(row, col);
      let enclosureWallMask8 = 0;
      for (let d = 0; d < 8; d += 1) {
        const off = DIR8_OFFSETS[d]!;
        const nr = row + off[0];
        const nc = col + off[1];
        if (nr < 0 || nr >= rows || nc < 0 || nc >= cols) continue;
        if ((occ[nr * cols + nc]! & SOLID_WALL_NO_GATE_MASK) !== 0) {
          enclosureWallMask8 |= off[2];
        }
      }
      const patternSeed = deterministicRegionHash(
        row,
        col,
        input.worldSeed ^ (clusterSalt & 0x7fffffff),
      );
      naturalZones.set(key, {
        key,
        row,
        col,
        zone,
        intensity: clamp01(intensityGrid[idx]!),
        interiorDepth: Math.max(1, zoneInteriorDepth[idx]!),
        enclosureWallMask8,
        centroidRow,
        centroidCol,
        clusterId,
        clusterArea,
        patternSeed,
      });
    }
  }

  zoneCounts.NONE = Math.max(0, totalCells - activeCellTotal);
  return { naturalZones, zoneCounts };
}

/**
 * Pure deterministic `O(N)` terrain morphology & emergent natural zone analyzer.
 */
export function analyzeTerrainRegions(
  input: TerrainSandboxInput,
): TerrainRegionAnalysis {
  const meldSet = buildMeldSet(input);
  const roadResult = analyzeRoadTopology(input, meldSet);
  const zoneResult = analyzeEmergentNaturalZones(input);

  return {
    roadCells: roadResult.roadCells,
    contextualRoadCells: roadResult.contextualRoadCells,
    roadComponentCount: roadResult.roadComponentCount,
    plazaComponentCount: roadResult.plazaComponentCount,
    naturalZones: zoneResult.naturalZones,
    zoneCounts: zoneResult.zoneCounts,
  };
}

function isRoadPath(type: PathType | undefined): type is 'DIRT_PATH' | 'COBBLE_PATH' {
  return type === 'DIRT_PATH' || type === 'COBBLE_PATH';
}

/**
 * Converts a full authoritative `TownState` into a `TerrainSandboxInput` snapshot
 * for live region inspection and adaptive terrain rendering.
 */
export function buildSandboxInputFromTownState(
  state: TownState,
): TerrainSandboxInput {
  const bounds = computeMapMicroBounds(state);
  const gridRows = Math.max(1, bounds.maxMicroRow + 1);
  const gridCols = Math.max(1, bounds.maxMicroCol + 1);

  const roads = new Map<number, RoadSurfaceKind>();
  const borders = new Set<number>();
  const gates = new Set<number>();

  for (const [rawKey, pathType] of Object.entries(state.paths)) {
    const def = PATH_DEFINITIONS[pathType];
    if (!def) continue;
    const sep = rawKey.indexOf('_');
    if (sep <= 0) continue;
    const row = Number(rawKey.slice(0, sep));
    const col = Number(rawKey.slice(sep + 1));
    if (!Number.isInteger(row) || !Number.isInteger(col) || row < 0 || col < 0) {
      continue;
    }
    const rotated = Boolean(state.pathRotations?.[rawKey]);
    const pfw = pathFootprintWidth(pathType, rotated);
    const pfh = pathFootprintHeight(pathType, rotated);

    if (isRoadPath(pathType)) {
      const kind: RoadSurfaceKind = pathType === 'DIRT_PATH' ? 1 : 2;
      for (let dr = 0; dr < pfh; dr += 1) {
        for (let dc = 0; dc < pfw; dc += 1) {
          roads.set(packMicroKey(row + dr, col + dc), kind);
        }
      }
    } else if (def.category === 'BORDER') {
      for (let dr = 0; dr < pfh; dr += 1) {
        for (let dc = 0; dc < pfw; dc += 1) {
          borders.add(packMicroKey(row + dr, col + dc));
        }
      }
    } else if (def.category === 'GATE') {
      for (let dr = 0; dr < pfh; dr += 1) {
        for (let dc = 0; dc < pfw; dc += 1) {
          gates.add(packMicroKey(row + dr, col + dc));
        }
      }
    }
  }

  const trees = state.wildTrees.map((t) => ({
    row: t.microRow,
    col: t.microCol,
  }));

  const pondCells = new Set<number>();
  for (let i = 0; i < state.ponds.length; i += 1) {
    const pond = state.ponds[i]!;
    for (let j = 0; j < pond.cells.length; j += 1) {
      const cell = pond.cells[j]!;
      if (cell.row >= 0 && cell.col >= 0) {
        pondCells.add(packMicroKey(cell.row, cell.col));
      }
    }
  }

  const buildings: {
    readonly row: number;
    readonly col: number;
    readonly width: number;
    readonly height: number;
    readonly kind?: string;
  }[] = [];

  for (let i = 0; i < state.tiles.length; i += 1) {
    const b = state.tiles[i]!.building;
    if (!b) continue;
    if (
      !Number.isInteger(b.microRow) ||
      !Number.isInteger(b.microCol) ||
      b.microRow < 0 ||
      b.microCol < 0
    ) {
      continue;
    }
    buildings.push({
      row: b.microRow,
      col: b.microCol,
      width: buildingFootprintWidth(b),
      height: buildingFootprintHeight(b),
      kind: b.type,
    });
  }

  const obstacles = new Set<number>();
  for (let i = 0; i < state.groundObstacles.length; i += 1) {
    const obs = state.groundObstacles[i]!;
    const spec = GROUND_OBSTACLE_SPECS[obs.kind];
    const fp = spec ? spec.footprintSize : 1;
    for (let dr = 0; dr < fp; dr += 1) {
      for (let dc = 0; dc < fp; dc += 1) {
        if (obs.microRow + dr >= 0 && obs.microCol + dc >= 0) {
          obstacles.add(packMicroKey(obs.microRow + dr, obs.microCol + dc));
        }
      }
    }
  }

  return {
    gridRows,
    gridCols,
    worldSeed: state.worldSeed,
    roads,
    borders,
    gates,
    trees,
    pondCells,
    buildings,
    playableBounds: {
      minRow: bounds.grassMinMicroRow,
      maxRow: bounds.grassMaxMicroRow,
      minCol: bounds.grassMinMicroCol,
      maxCol: bounds.grassMaxMicroCol,
    },
    obstacles,
  };
}
