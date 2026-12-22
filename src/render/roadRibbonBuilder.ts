import * as THREE from 'three';
import {
  CELL_WORLD_SIZE,
  GROUND_OBSTACLE_SPECS,
  PATH_DEFINITIONS,
  SUBDIVISIONS_PER_PLOT,
  buildingFootprintHeight,
  buildingFootprintWidth,
  isBuildingOperational,
  isTwoByTwoPathType,
  pathFootprintHeight,
  pathFootprintWidth,
  type BuildingType,
  type PathType,
  type PlacedBuilding,
  type TownState,
} from '../core';
import { createQuackMaterial, type QuackSharedUniforms } from './quackShader';

export interface RoadRibbonBundle {
  readonly group: THREE.Group;
  readonly dispose: () => void;
}

interface ParsedRoadCell {
  readonly row: number;
  readonly col: number;
  readonly kind: 1 | 2; // 1 = DIRT_PATH, 2 = COBBLE_PATH
}

interface GeometryBuffers {
  readonly positions: number[];
  readonly normals: number[];
  readonly colors: number[];
  readonly matProps: number[];
  readonly indices: number[];
}

const DIRT_BASE_Y = 0.0145;
const DIRT_EDGE_Y = 0.001;
const DIRT_MELD_OVERLAP = 0.06;
const COBBLE_BASE_Y = 0.0155;
const COBBLE_EDGE_Y = 0.001;
const ROAD_SECTOR_SHIFT = 3; // 8x8 micro-cell sectors (<= 16 2x2 roads per sector for <3ms incremental edits)

// Asset #13 Locked Option 1: Pure Sunlit Packed-Earth Trail palette (100% pure earth — ZERO green verge!)
const DIRT_DEEP_COLOR = new THREE.Color(0xae8755);
const DIRT_MID_COLOR = new THREE.Color(0xc19b66);
const DIRT_WARM_COLOR = new THREE.Color(0xcea974);
const DIRT_EDGE_BEVEL = new THREE.Color(0x987549);

// Simplified Storybook Flagstone Road (calmer, wider, low-contrast flagstones — ZERO green verge!)
const COBBLE_BED_A = new THREE.Color(0x948c7e);
const COBBLE_BED_B = new THREE.Color(0xa0988a);
const COBBLE_EDGE_BEVEL = new THREE.Color(0x7a7367);
const COBBLE_STONE_PALETTE = [
  new THREE.Color(0xc6beb0),
  new THREE.Color(0xbfb7a8),
  new THREE.Color(0xcdc5b6),
  new THREE.Color(0xb8b2a6),
  new THREE.Color(0xc4bba9),
];
const COBBLE_VORONOI_SPACING = 0.42;
const COBBLE_VORONOI_JITTER = 0.18;
const COBBLE_VORONOI_INSET = 0.011;
const COBBLE_STONE_RELIEF = 0.0046;
const COBBLE_STONE_BEVEL = 0.11;
const COBBLE_VORONOI_SALT = 1932;

// Reusable zero-allocation scratch buffers
const TMP_COL = new THREE.Color();
const TMP_SKIRT_COL = new THREE.Color();
const TMP_NB = {
  n: false,
  s: false,
  w: false,
  e: false,
  nw: false,
  ne: false,
  sw: false,
  se: false,
};
const TMP_MELD = {
  n: false,
  s: false,
  w: false,
  e: false,
  nw: false,
  ne: false,
  sw: false,
  se: false,
};

function smoothstep(e0: number, e1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - e0) / Math.max(1e-6, e1 - e0)));
  return t * t * (3 - 2 * t);
}

function packCellKey(row: number, col: number): number {
  return ((row & 0xfff) << 12) | (col & 0xfff);
}

function packSectorKey(sr: number, sc: number): number {
  return ((sr & 0xfff) << 12) | (sc & 0xfff);
}

function isRoadPathType(type: PathType | undefined): type is 'DIRT_PATH' | 'COBBLE_PATH' {
  return type !== undefined && PATH_DEFINITIONS[type].isRoad;
}

function surfaceNoise(wx: number, wz: number): number {
  return (
    0.5 +
    0.28 * Math.sin(wx * 2.7 + wz * 2.1) +
    0.22 * Math.cos(wx * 5.9 - wz * 4.7)
  );
}

function createEmptyBuffers(): GeometryBuffers {
  return {
    positions: [],
    normals: [],
    colors: [],
    matProps: [],
    indices: [],
  };
}

function pushVertex(
  buf: GeometryBuffers,
  x: number,
  y: number,
  z: number,
  nx: number,
  ny: number,
  nz: number,
  col: THREE.Color,
  occlusion = 0.04,
  sheen = 0.08,
): number {
  const idx = buf.positions.length / 3;
  buf.positions.push(x, y, z);
  buf.normals.push(nx, ny, nz);
  buf.colors.push(col.r, col.g, col.b);
  buf.matProps.push(occlusion, sheen);
  return idx;
}

interface NeighborMask {
  n: boolean;
  s: boolean;
  w: boolean;
  e: boolean;
  nw: boolean;
  ne: boolean;
  sw: boolean;
  se: boolean;
}

function fillNeighborMask(
  roadMap: ReadonlyMap<number, 1 | 2>,
  mr: number,
  mc: number,
  out: NeighborMask,
): void {
  out.n = mr > 0 && roadMap.has(packCellKey(mr - 1, mc));
  out.s = roadMap.has(packCellKey(mr + 1, mc));
  out.w = mc > 0 && roadMap.has(packCellKey(mr, mc - 1));
  out.e = roadMap.has(packCellKey(mr, mc + 1));
  out.nw = mr > 0 && mc > 0 && roadMap.has(packCellKey(mr - 1, mc - 1));
  out.ne = mr > 0 && roadMap.has(packCellKey(mr - 1, mc + 1));
  out.sw = mc > 0 && roadMap.has(packCellKey(mr + 1, mc - 1));
  out.se = roadMap.has(packCellKey(mr + 1, mc + 1));
}

function fillMeldMask(
  meldCells: ReadonlySet<number>,
  mr: number,
  mc: number,
  out: NeighborMask,
): number {
  out.n = mr > 0 && meldCells.has(packCellKey(mr - 1, mc));
  out.s = meldCells.has(packCellKey(mr + 1, mc));
  out.w = mc > 0 && meldCells.has(packCellKey(mr, mc - 1));
  out.e = meldCells.has(packCellKey(mr, mc + 1));
  out.nw = mr > 0 && mc > 0 && meldCells.has(packCellKey(mr - 1, mc - 1));
  out.ne = mr > 0 && meldCells.has(packCellKey(mr - 1, mc + 1));
  out.sw = mc > 0 && meldCells.has(packCellKey(mr + 1, mc - 1));
  out.se = meldCells.has(packCellKey(mr + 1, mc + 1));
  return (
    (out.n ? 1 : 0) |
    (out.s ? 2 : 0) |
    (out.w ? 4 : 0) |
    (out.e ? 8 : 0) |
    (out.nw ? 16 : 0) |
    (out.ne ? 32 : 0) |
    (out.sw ? 64 : 0) |
    (out.se ? 128 : 0)
  );
}

/**
 * Asset #13 (Locked Option 1 — Clean Sunlit Packed-Earth Trail):
 * - Extends 100% to exact `[mc * 0.5, (mc + 1) * 0.5] × [mr * 0.5, (mr + 1) * 0.5]` tile bounds (`inset = 0.0`).
 * - Melds seamlessly up against adjacent roads, buildings, fences/walls/gates/props, trees, obstacles & rim plots
 *   with ZERO green moat strip (and tucks `DIRT_MELD_OVERLAP` flush underneath adjacent non-road skirts).
 * - Open-meadow edges keep full bounds with a tight soft grass feather right at the outer tile rim (`y = 0.001 -> 0.013`).
 */
function appendDirtRibbonGridCell(
  buf: GeometryBuffers,
  mr: number,
  mc: number,
  nb: NeighborMask,
  meld: NeighborMask,
): void {
  const subs = 5;
  const cols = subs + 1;
  const baseVert = buf.positions.length / 3;
  const x0 = mc * CELL_WORLD_SIZE;
  const z0 = mr * CELL_WORLD_SIZE;

  const cN = nb.n || meld.n;
  const cS = nb.s || meld.s;
  const cW = nb.w || meld.w;
  const cE = nb.e || meld.e;
  const cNW = nb.nw || meld.nw;
  const cNE = nb.ne || meld.ne;
  const cSW = nb.sw || meld.sw;
  const cSE = nb.se || meld.se;

  // Flush non-road meld overlap flags (tucks cleanly under adjacent building/construct ground skirts without tearing road seams)
  const overlapN = meld.n && !nb.n;
  const overlapS = meld.s && !nb.s;
  const overlapW = meld.w && !nb.w;
  const overlapE = meld.e && !nb.e;

  for (let rz = 0; rz <= subs; rz += 1) {
    const v = rz / subs;
    for (let cx = 0; cx <= subs; cx += 1) {
      const u = cx / subs;
      let wx = x0 + u * CELL_WORLD_SIZE;
      let wz = z0 + v * CELL_WORLD_SIZE;

      if (overlapN && v === 0) {
        const pinW = nb.w && !(meld.nw && !nb.nw) ? u : 1;
        const pinE = nb.e && !(meld.ne && !nb.ne) ? 1 - u : 1;
        wz -= DIRT_MELD_OVERLAP * pinW * pinE;
      } else if (overlapS && v === 1) {
        const pinW = nb.w && !(meld.sw && !nb.sw) ? u : 1;
        const pinE = nb.e && !(meld.se && !nb.se) ? 1 - u : 1;
        wz += DIRT_MELD_OVERLAP * pinW * pinE;
      }
      if (overlapW && u === 0) {
        const pinN = nb.n && !(meld.nw && !nb.nw) ? v : 1;
        const pinS = nb.s && !(meld.sw && !nb.sw) ? 1 - v : 1;
        wx -= DIRT_MELD_OVERLAP * pinN * pinS;
      } else if (overlapE && u === 1) {
        const pinN = nb.n && !(meld.ne && !nb.ne) ? v : 1;
        const pinS = nb.s && !(meld.se && !nb.se) ? 1 - v : 1;
        wx += DIRT_MELD_OVERLAP * pinN * pinS;
      }

      // Continuous distance inward from exposed OPEN-MEADOW edges & concave open-meadow corners only
      let dMin = 1.0;
      if (!cN) dMin = Math.min(dMin, v);
      if (!cS) dMin = Math.min(dMin, 1 - v);
      if (!cW) dMin = Math.min(dMin, u);
      if (!cE) dMin = Math.min(dMin, 1 - u);
      if (cN && cW && !cNW) dMin = Math.min(dMin, Math.hypot(u, v));
      if (cN && cE && !cNE) dMin = Math.min(dMin, Math.hypot(1 - u, v));
      if (cS && cW && !cSW) dMin = Math.min(dMin, Math.hypot(u, 1 - v));
      if (cS && cE && !cSE) dMin = Math.min(dMin, Math.hypot(1 - u, 1 - v));

      const taper = smoothstep(0.0, 0.12, dMin);
      const y = DIRT_EDGE_Y + taper * (DIRT_BASE_Y - DIRT_EDGE_Y);

      const n = Math.max(0, Math.min(1, surfaceNoise(wx * 0.78, wz * 0.78)));
      const fine = 0.5 + 0.5 * Math.sin(wx * 6.4 - wz * 5.2);
      if (n < 0.5) {
        TMP_COL.copy(DIRT_DEEP_COLOR).lerp(DIRT_MID_COLOR, n * 2);
      } else {
        TMP_COL.copy(DIRT_MID_COLOR).lerp(DIRT_WARM_COLOR, (n - 0.5) * 2);
      }
      // Subtle sunlit compacted center trail warmth + natural mineral ochre mottling
      TMP_COL.lerp(DIRT_WARM_COLOR, smoothstep(0.18, 0.88, dMin) * 0.24);
      TMP_COL.lerp(DIRT_DEEP_COLOR, fine * 0.08);

      // Grounded packed-earth micro-bevel right at open exterior edges (100% pure earth — ZERO green outline!)
      const edgeBevel = 1 - smoothstep(0.0, 0.13, dMin);
      if (edgeBevel > 0.001) {
        TMP_COL.lerp(DIRT_EDGE_BEVEL, edgeBevel * 0.58);
      }

      pushVertex(buf, wx, y, wz, 0, 1, 0, TMP_COL, 0.04 + edgeBevel * 0.14, 0.05);
    }
  }

  for (let rz = 0; rz < subs; rz += 1) {
    for (let cx = 0; cx < subs; cx += 1) {
      const a = baseVert + rz * cols + cx;
      const b = baseVert + (rz + 1) * cols + cx;
      const c = baseVert + (rz + 1) * cols + (cx + 1);
      const d = baseVert + rz * cols + (cx + 1);
      buf.indices.push(a, b, c, a, c, d);
    }
  }
}

interface Vec2 {
  readonly x: number;
  readonly z: number;
}

function voronoiHash2D(ix: number, iz: number, salt: number): number {
  let h =
    (Math.imul(ix | 0, 374761393) ^
      Math.imul(iz | 0, 668265263) ^
      Math.imul(salt | 0, 2147483647)) >>>
    0;
  h = Math.imul((h ^ (h >>> 13)) >>> 0, 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function clipPolyHalfplane(poly: readonly Vec2[], nx: number, nz: number, d: number): Vec2[] {
  const n = poly.length;
  if (n === 0) return [];
  const out: Vec2[] = [];
  for (let i = 0; i < n; i += 1) {
    const a = poly[i]!;
    const b = poly[(i + 1) % n]!;
    const da = nx * a.x + nz * a.z - d;
    const db = nx * b.x + nz * b.z - d;
    const inA = da <= 1e-7;
    const inB = db <= 1e-7;
    if (inA && inB) {
      out.push(b);
    } else if (inA && !inB) {
      const t = da / (da - db);
      out.push({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t });
    } else if (!inA && inB) {
      const t = da / (da - db);
      out.push({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t });
      out.push(b);
    }
  }
  return out;
}

function voronoiSeedPos(gx: number, gz: number): Vec2 {
  const rowShift = (gz & 1) !== 0 ? 0.42 : 0.0;
  const jx = (voronoiHash2D(gx, gz, COBBLE_VORONOI_SALT + 11) - 0.5) * 2.0 * COBBLE_VORONOI_JITTER;
  const jz = (voronoiHash2D(gx, gz, COBBLE_VORONOI_SALT + 29) - 0.5) * 2.0 * COBBLE_VORONOI_JITTER;
  return {
    x: (gx + 0.5 + rowShift + jx) * COBBLE_VORONOI_SPACING,
    z: (gz + 0.5 + jz) * COBBLE_VORONOI_SPACING,
  };
}

function computeVoronoiCellPoly(gx: number, gz: number, px: number, pz: number): Vec2[] {
  const r = COBBLE_VORONOI_SPACING * 1.15;
  let poly: Vec2[] = [
    { x: px - r, z: pz - r },
    { x: px + r, z: pz - r },
    { x: px + r, z: pz + r },
    { x: px - r, z: pz + r },
  ];
  for (let dz = -2; dz <= 2; dz += 1) {
    for (let dx = -2; dx <= 2; dx += 1) {
      if (dx === 0 && dz === 0) continue;
      const q = voronoiSeedPos(gx + dx, gz + dz);
      const vx = q.x - px;
      const vz = q.z - pz;
      const dist = Math.hypot(vx, vz);
      if (dist < 1e-5) continue;
      const nx = vx / dist;
      const nz = vz / dist;
      const mx = 0.5 * (px + q.x) - nx * COBBLE_VORONOI_INSET;
      const mz = 0.5 * (pz + q.z) - nz * COBBLE_VORONOI_INSET;
      poly = clipPolyHalfplane(poly, nx, nz, nx * mx + nz * mz);
      if (poly.length < 3) return [];
    }
  }
  return poly;
}

/**
 * Asset #19 (Locked Option 3B — Weathered Slate-Buff Flagstone Road):
 * Exact-bounds ash-earth mortar bed (`0.06u` flush tuck under adjacent structures/walls/gates/props,
 * tight meadow feather along open grass edges, zero green moat at Cobble<->Dirt seams).
 */
function appendCobbleBedGridCell(
  buf: GeometryBuffers,
  mr: number,
  mc: number,
  nb: NeighborMask,
  meld: NeighborMask,
): void {
  const subs = 4;
  const cols = subs + 1;
  const baseVert = buf.positions.length / 3;
  const x0 = mc * CELL_WORLD_SIZE;
  const z0 = mr * CELL_WORLD_SIZE;

  const cN = nb.n || meld.n;
  const cS = nb.s || meld.s;
  const cW = nb.w || meld.w;
  const cE = nb.e || meld.e;
  const cNW = nb.nw || meld.nw;
  const cNE = nb.ne || meld.ne;
  const cSW = nb.sw || meld.sw;
  const cSE = nb.se || meld.se;

  const overlapN = meld.n && !nb.n;
  const overlapS = meld.s && !nb.s;
  const overlapW = meld.w && !nb.w;
  const overlapE = meld.e && !nb.e;

  for (let rz = 0; rz <= subs; rz += 1) {
    const v = rz / subs;
    for (let cx = 0; cx <= subs; cx += 1) {
      const u = cx / subs;
      let wx = x0 + u * CELL_WORLD_SIZE;
      let wz = z0 + v * CELL_WORLD_SIZE;

      if (overlapN && v === 0) {
        const pinW = nb.w && !(meld.nw && !nb.nw) ? u : 1;
        const pinE = nb.e && !(meld.ne && !nb.ne) ? 1 - u : 1;
        wz -= DIRT_MELD_OVERLAP * pinW * pinE;
      } else if (overlapS && v === 1) {
        const pinW = nb.w && !(meld.sw && !nb.sw) ? u : 1;
        const pinE = nb.e && !(meld.se && !nb.se) ? 1 - u : 1;
        wz += DIRT_MELD_OVERLAP * pinW * pinE;
      }
      if (overlapW && u === 0) {
        const pinN = nb.n && !(meld.nw && !nb.nw) ? v : 1;
        const pinS = nb.s && !(meld.sw && !nb.sw) ? 1 - v : 1;
        wx -= DIRT_MELD_OVERLAP * pinN * pinS;
      } else if (overlapE && u === 1) {
        const pinN = nb.n && !(meld.ne && !nb.ne) ? v : 1;
        const pinS = nb.s && !(meld.se && !nb.se) ? 1 - v : 1;
        wx += DIRT_MELD_OVERLAP * pinN * pinS;
      }

      let dMin = 1.0;
      if (!cN) dMin = Math.min(dMin, v);
      if (!cS) dMin = Math.min(dMin, 1 - v);
      if (!cW) dMin = Math.min(dMin, u);
      if (!cE) dMin = Math.min(dMin, 1 - u);
      if (cN && cW && !cNW) dMin = Math.min(dMin, Math.hypot(u, v));
      if (cN && cE && !cNE) dMin = Math.min(dMin, Math.hypot(1 - u, v));
      if (cS && cW && !cSW) dMin = Math.min(dMin, Math.hypot(u, 1 - v));
      if (cS && cE && !cSE) dMin = Math.min(dMin, Math.hypot(1 - u, 1 - v));

      const taper = smoothstep(0.0, 0.10, dMin);
      const y = COBBLE_EDGE_Y + taper * (COBBLE_BASE_Y - COBBLE_EDGE_Y);

      const n = Math.max(
        0,
        Math.min(1, 0.5 + 0.30 * Math.sin(wx * 1.9 + wz * 1.6) + 0.20 * Math.cos(wx * 4.3 - wz * 3.7)),
      );
      TMP_COL.copy(COBBLE_BED_A).lerp(COBBLE_BED_B, n);

      // Grounded ash-mortar micro-bevel right at open exterior edges (100% pure stone mortar — ZERO green outline!)
      const edgeBevel = 1 - smoothstep(0.0, 0.11, dMin);
      if (edgeBevel > 0.001) {
        TMP_COL.lerp(COBBLE_EDGE_BEVEL, edgeBevel * 0.62);
      }

      pushVertex(buf, wx, y, wz, 0, 1, 0, TMP_COL, 0.06 + edgeBevel * 0.14, 0.05);
    }
  }

  for (let rz = 0; rz < subs; rz += 1) {
    for (let cx = 0; cx < subs; cx += 1) {
      const a = baseVert + rz * cols + cx;
      const b = baseVert + (rz + 1) * cols + cx;
      const c = baseVert + (rz + 1) * cols + (cx + 1);
      const d = baseVert + rz * cols + (cx + 1);
      buf.indices.push(a, b, c, a, c, d);
    }
  }
}

function appendExtrudedFlagstone(
  buf: GeometryBuffers,
  poly: readonly Vec2[],
  topY: number,
  topColor: THREE.Color,
): void {
  const n = poly.length;
  if (n < 3) return;

  let cx = 0;
  let cz = 0;
  for (let i = 0; i < n; i += 1) {
    cx += poly[i]!.x;
    cz += poly[i]!.z;
  }
  cx /= n;
  cz /= n;

  TMP_SKIRT_COL.copy(topColor).multiplyScalar(0.8);

  const centerIdx = pushVertex(buf, cx, topY, cz, 0, 1, 0, topColor, 0.03, 0.10);
  const s = 1 - COBBLE_STONE_BEVEL;
  for (let i = 0; i < n; i += 1) {
    const p = poly[i]!;
    const tx = cx + (p.x - cx) * s;
    const tz = cz + (p.z - cz) * s;
    pushVertex(buf, tx, topY, tz, 0, 1, 0, topColor, 0.03, 0.10);
  }
  const skirtBaseY = COBBLE_EDGE_Y + 0.001;
  for (let i = 0; i < n; i += 1) {
    const p = poly[i]!;
    const dx = p.x - cx;
    const dz = p.z - cz;
    const len = Math.hypot(dx, dz) || 1;
    // Softly sloped outward-upward bevel normal for clean sunlit flagstone edges
    const nx = (dx / len) * 0.52;
    const nz = (dz / len) * 0.52;
    const ny = 0.854;
    pushVertex(buf, p.x, skirtBaseY, p.z, nx, ny, nz, TMP_SKIRT_COL, 0.14, 0.06);
  }

  // poly is CCW in (x, z), so in Three.js Y-up right-handed coords:
  // upward +Y top fan = (center, top[nxt], top[i]); outward side quads = (t0, t1, b1), (t0, b1, b0).
  for (let i = 0; i < n; i += 1) {
    const nxt = (i + 1) % n;
    const t0 = centerIdx + 1 + i;
    const t1 = centerIdx + 1 + nxt;
    const b0 = centerIdx + 1 + n + i;
    const b1 = centerIdx + 1 + n + nxt;
    buf.indices.push(centerIdx, t1, t0);
    buf.indices.push(t0, t1, b1, t0, b1, b0);
  }
}

/**
 * Resolves unique deterministic ownership for a Voronoi seed whose cell `(seedRow, seedCol)`
 * is NOT a `COBBLE_PATH` cell, assigning it to the single closest cobble neighbor so boundary
 * flagstones fill 100% of every straight edge and corner with ZERO bare mortar wedges & ZERO duplicates.
 */
function isOwnedExternalCobbleSeed(
  px: number,
  pz: number,
  seedRow: number,
  seedCol: number,
  mr: number,
  mc: number,
  roadMap: ReadonlyMap<number, 1 | 2>,
): boolean {
  let bestR = -1;
  let bestC = -1;
  let bestD2 = Number.POSITIVE_INFINITY;
  for (let dr = -1; dr <= 1; dr += 1) {
    const rr = seedRow + dr;
    if (rr < 0) continue;
    const rz0 = rr * CELL_WORLD_SIZE;
    const rz1 = rz0 + CELL_WORLD_SIZE;
    const cz = pz < rz0 ? rz0 : pz > rz1 ? rz1 : pz;
    for (let dc = -1; dc <= 1; dc += 1) {
      if (dr === 0 && dc === 0) continue;
      const cc = seedCol + dc;
      if (cc < 0) continue;
      if (roadMap.get(packCellKey(rr, cc)) !== 2) continue;
      const rx0 = cc * CELL_WORLD_SIZE;
      const rx1 = rx0 + CELL_WORLD_SIZE;
      const cx = px < rx0 ? rx0 : px > rx1 ? rx1 : px;
      const dx = px - cx;
      const dz = pz - cz;
      const d2 = dx * dx + dz * dz;
      if (
        d2 < bestD2 - 1e-9 ||
        (Math.abs(d2 - bestD2) <= 1e-9 && (rr < bestR || (rr === bestR && cc < bestC)))
      ) {
        bestD2 = d2;
        bestR = rr;
        bestC = cc;
      }
    }
  }
  return bestR === mr && bestC === mc;
}

/**
 * Emits continuous world-space jittered Voronoi flagstones filling 100% of every `COBBLE_PATH`
 * micro-cell right up to the exact tile bounds (`0.005u` micro-bevel margin, zero bald verge!).
 * Adjacent `COBBLE_PATH` micro-cells never clip against each other — stones span invisibly across
 * tile & sector boundaries with zero seams and zero duplicates!
 */
function appendCobbleVoronoiStonesForCell(
  buf: GeometryBuffers,
  mr: number,
  mc: number,
  roadMap: ReadonlyMap<number, 1 | 2>,
  meldCells: ReadonlySet<number>,
): void {
  const x0 = mc * CELL_WORLD_SIZE;
  const z0 = mr * CELL_WORLD_SIZE;
  const x1 = x0 + CELL_WORLD_SIZE;
  const z1 = z0 + CELL_WORLD_SIZE;

  const kN = mr > 0 ? packCellKey(mr - 1, mc) : -1;
  const kS = packCellKey(mr + 1, mc);
  const kW = mc > 0 ? packCellKey(mr, mc - 1) : -1;
  const kE = packCellKey(mr, mc + 1);
  const kNW = mr > 0 && mc > 0 ? packCellKey(mr - 1, mc - 1) : -1;
  const kNE = mr > 0 ? packCellKey(mr - 1, mc + 1) : -1;
  const kSW = mc > 0 ? packCellKey(mr + 1, mc - 1) : -1;
  const kSE = packCellKey(mr + 1, mc + 1);

  const cobbleN = kN >= 0 && roadMap.get(kN) === 2;
  const cobbleS = roadMap.get(kS) === 2;
  const cobbleW = kW >= 0 && roadMap.get(kW) === 2;
  const cobbleE = roadMap.get(kE) === 2;
  const cobbleNW = kNW >= 0 && roadMap.get(kNW) === 2;
  const cobbleNE = kNE >= 0 && roadMap.get(kNE) === 2;
  const cobbleSW = kSW >= 0 && roadMap.get(kSW) === 2;
  const cobbleSE = roadMap.get(kSE) === 2;

  const meldN = kN >= 0 && meldCells.has(kN);
  const meldS = meldCells.has(kS);
  const meldW = kW >= 0 && meldCells.has(kW);
  const meldE = meldCells.has(kE);

  const minArea = COBBLE_VORONOI_SPACING * COBBLE_VORONOI_SPACING * 0.085;
  const invSqrt2 = Math.SQRT1_2;

  const gx0 = Math.floor(x0 / COBBLE_VORONOI_SPACING) - 2;
  const gx1 = Math.ceil(x1 / COBBLE_VORONOI_SPACING) + 2;
  const gz0 = Math.floor(z0 / COBBLE_VORONOI_SPACING) - 2;
  const gz1 = Math.ceil(z1 / COBBLE_VORONOI_SPACING) + 2;

  for (let gz = gz0; gz <= gz1; gz += 1) {
    for (let gx = gx0; gx <= gx1; gx += 1) {
      const seed = voronoiSeedPos(gx, gz);
      const px = seed.x;
      const pz = seed.z;
      const seedCol = Math.floor(px / CELL_WORLD_SIZE);
      const seedRow = Math.floor(pz / CELL_WORLD_SIZE);

      const isInternal = seedRow === mr && seedCol === mc;
      if (!isInternal) {
        if (Math.abs(seedRow - mr) > 1 || Math.abs(seedCol - mc) > 1) continue;
        // Skip seeds that already belong to another cobble cell
        if (seedRow >= 0 && seedCol >= 0 && roadMap.get(packCellKey(seedRow, seedCol)) === 2) continue;
        // Quick reach check before computing Voronoi polygon
        if (
          px < x0 - COBBLE_VORONOI_SPACING ||
          px > x1 + COBBLE_VORONOI_SPACING ||
          pz < z0 - COBBLE_VORONOI_SPACING ||
          pz > z1 + COBBLE_VORONOI_SPACING
        ) {
          continue;
        }
        if (!isOwnedExternalCobbleSeed(px, pz, seedRow, seedCol, mr, mc, roadMap)) continue;
      }

      let poly = computeVoronoiCellPoly(gx, gz, px, pz);
      if (poly.length < 3) continue;

      // Clip strictly against non-cobble edges (flush to exact bounds — ZERO bald outer verge!)
      if (!cobbleN) {
        const pad = meldN ? 0.004 : 0.005;
        poly = clipPolyHalfplane(poly, 0, -1, -(z0 + pad));
        if (poly.length < 3) continue;
      }
      if (!cobbleS) {
        const pad = meldS ? 0.004 : 0.005;
        poly = clipPolyHalfplane(poly, 0, 1, z1 - pad);
        if (poly.length < 3) continue;
      }
      if (!cobbleW) {
        const pad = meldW ? 0.004 : 0.005;
        poly = clipPolyHalfplane(poly, -1, 0, -(x0 + pad));
        if (poly.length < 3) continue;
      }
      if (!cobbleE) {
        const pad = meldE ? 0.004 : 0.005;
        poly = clipPolyHalfplane(poly, 1, 0, x1 - pad);
        if (poly.length < 3) continue;
      }

      // Guard concave inner corners so spanning stones never poke into a non-cobble diagonal cell
      if (cobbleN && cobbleW && !cobbleNW) {
        poly = clipPolyHalfplane(poly, -invSqrt2, -invSqrt2, -invSqrt2 * x0 - invSqrt2 * z0 - 0.004);
        if (poly.length < 3) continue;
      }
      if (cobbleN && cobbleE && !cobbleNE) {
        poly = clipPolyHalfplane(poly, invSqrt2, -invSqrt2, invSqrt2 * x1 - invSqrt2 * z0 - 0.004);
        if (poly.length < 3) continue;
      }
      if (cobbleS && cobbleW && !cobbleSW) {
        poly = clipPolyHalfplane(poly, -invSqrt2, invSqrt2, -invSqrt2 * x0 + invSqrt2 * z1 - 0.004);
        if (poly.length < 3) continue;
      }
      if (cobbleS && cobbleE && !cobbleSE) {
        poly = clipPolyHalfplane(poly, invSqrt2, invSqrt2, invSqrt2 * x1 + invSqrt2 * z1 - 0.004);
        if (poly.length < 3) continue;
      }

      // For externally-seeded border stones, also prevent lateral bleed into non-cobble neighbors of adjacent cobble cells
      if (!isInternal) {
        if (cobbleN && !cobbleNW && !cobbleW) {
          poly = clipPolyHalfplane(poly, -1, 0, -(x0 + 0.005));
          if (poly.length < 3) continue;
        }
        if (cobbleN && !cobbleNE && !cobbleE) {
          poly = clipPolyHalfplane(poly, 1, 0, x1 - 0.005);
          if (poly.length < 3) continue;
        }
        if (cobbleS && !cobbleSW && !cobbleW) {
          poly = clipPolyHalfplane(poly, -1, 0, -(x0 + 0.005));
          if (poly.length < 3) continue;
        }
        if (cobbleS && !cobbleSE && !cobbleE) {
          poly = clipPolyHalfplane(poly, 1, 0, x1 - 0.005);
          if (poly.length < 3) continue;
        }
      }

      if (poly.length >= 3) {
        const softened: Vec2[] = [];
        for (let i = 0; i < poly.length; i += 1) {
          const prev = poly[(i + poly.length - 1) % poly.length]!;
          const curr = poly[i]!;
          const next = poly[(i + 1) % poly.length]!;
          const e1 = Math.hypot(prev.x - curr.x, prev.z - curr.z);
          const e2 = Math.hypot(next.x - curr.x, next.z - curr.z);
          if (e1 < 0.025 || e2 < 0.025) {
            softened.push(curr);
            continue;
          }
          const cut = Math.min(0.14, 0.018 / Math.max(1e-4, Math.min(e1, e2)));
          softened.push({
            x: curr.x + (prev.x - curr.x) * cut,
            z: curr.z + (prev.z - curr.z) * cut,
          });
          softened.push({
            x: curr.x + (next.x - curr.x) * cut,
            z: curr.z + (next.z - curr.z) * cut,
          });
        }
        if (softened.length >= 3) poly = softened;
      }

      let twiceArea = 0;
      for (let i = 0; i < poly.length; i += 1) {
        const a = poly[i]!;
        const b = poly[(i + 1) % poly.length]!;
        twiceArea += a.x * b.z - b.x * a.z;
      }
      if (Math.abs(twiceArea) * 0.5 < minArea) continue;

      const hCol = voronoiHash2D(gx, gz, COBBLE_VORONOI_SALT + 71);
      const hHt = voronoiHash2D(gx, gz, COBBLE_VORONOI_SALT + 97);
      const drift = 0.5 + 0.5 * Math.sin(px * 0.9 + pz * 0.7);
      const baseStone =
        COBBLE_STONE_PALETTE[Math.floor(hCol * COBBLE_STONE_PALETTE.length) % COBBLE_STONE_PALETTE.length]!;
      TMP_COL.copy(baseStone).lerp(COBBLE_STONE_PALETTE[0]!, drift * 0.22);

      const topY = COBBLE_BASE_Y + COBBLE_STONE_RELIEF * (0.72 + hHt * 0.55);
      appendExtrudedFlagstone(buf, poly, topY, TMP_COL);
    }
  }
}

function buildGeometryFromBuffers(buf: GeometryBuffers): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(buf.positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(buf.normals, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(buf.colors, 3));
  geometry.setAttribute('aMaterialProps', new THREE.Float32BufferAttribute(buf.matProps, 2));
  geometry.setIndex(buf.indices);
  return geometry;
}

export function createSharedRoadMaterial(
  sharedUniforms: QuackSharedUniforms,
): THREE.ShaderMaterial {
  return createQuackMaterial({
    kind: 'road',
    sharedUniforms,
    vertexColors: true,
    // Slope-scaled `polygonOffsetFactor: -1` produces zoom-dependent forward depth bias
    // `352 / (zoom * rtHeight)` in True Isometric Ortho projection that buries FARM_PLOT
    // tilled soil beds (`y = 0.023–0.029`) and livestock pen mud/dust patches when zoomed out,
    // whereas constant `polygonOffsetFactor: 0, polygonOffsetUnits: -2` cleanly breaks ties
    // with the `y = 0.000` meadow surface without zoom drift.
    polygonOffset: true,
    polygonOffsetFactor: 0,
    polygonOffsetUnits: -2,
  });
}

function isWalkableGateType(type: PathType): boolean {
  return type === 'WOOD_GATE' || type === 'STONE_GATE' || type === 'STONE_ARCH_GATE';
}

function isPlazaPocketFixture(type: PathType): boolean {
  return (
    type === 'STREET_LAMP' ||
    type === 'WOOD_TORCH' ||
    type === 'WOOD_BENCH' ||
    type === 'WOOD_FENCE' ||
    type === 'STONE_WALL'
  );
}

/**
 * Returns the seamless full-bounds (`10×10` micro-cell) ground road-ribbon kind under an
 * operational `TOWN_HALL`:
 * - `Lv.1–5` (`T1–T3`): `1` (`DIRT_PATH` packed-earth civic clearing)
 * - `Lv.6–10` (`T4–T5`): `2` (`COBBLE_PATH` continuous Voronoi flagstone civic square)
 */
export function townHallGroundRoadKind(level: number): 1 | 2 {
  return level >= 6 ? 2 : 1;
}

/**
 * Returns the seamless full-bounds ground road-ribbon kind under operational plots that
 * share the continuous packed-earth or stone-paved world surface (`RoadRibbon_Dirt` /
 * `RoadRibbon_Cobble`), or `null` for meadow-grass / rim buildings.
 *
 * - `TOWN_HALL`: `Lv.1–5` -> `1` (Dirt), `Lv.6–10` -> `2` (Stone)
 * - `CHICKEN_COOP`, `PIG_PEN`: `Lv.1–10` -> `1` (Dirt); `FARM_PLOT` stays `null` (lush meadow grass between beds!)
 * - `WOOD_STORAGE`, `STONE_STORAGE`, `GRANARY_BARN`: `Lv.1–7` (`T1–T4`) -> `1` (Dirt),
 *   `Lv.8–10` (`T5`) -> `2` (Stone)
 */
export function buildingGroundRoadKind(
  type: BuildingType,
  level: number,
): 1 | 2 | null {
  switch (type) {
    case 'TOWN_HALL':
      return townHallGroundRoadKind(level);
    case 'CHICKEN_COOP':
    case 'PIG_PEN':
      return 1;
    case 'WOOD_STORAGE':
    case 'STONE_STORAGE':
    case 'GRANARY_BARN':
      return level >= 8 ? 2 : 1;
    default:
      return null;
  }
}

/**
 * Village-core cottages and workshops that stay on cozy natural meadow grass when standalone
 * and smoothly adopt a full-footprint seamless Dirt (`1`) or Stone (`2`) apron whenever an
 * adjacent `DIRT_PATH` or `COBBLE_PATH` meets their footprint edge.
 */
export const ROAD_REACTIVE_APRON_BUILDINGS: ReadonlySet<BuildingType> = new Set<BuildingType>([
  'TOWN_WELL',
  'COTTAGE',
  'WINDMILL',
  'BAKERY',
  'SAWMILL',
  'STONEMASON',
  'LOOM',
  'DAIRY',
  'SMOKEHOUSE',
]);

function collectPlacedRoadCellsMap(state: TownState): Map<number, 1 | 2> {
  const placedRoadMap = new Map<number, 1 | 2>();
  for (const [key, pathType] of Object.entries(state.paths)) {
    if (!isRoadPathType(pathType)) continue;
    const sep = key.indexOf('_');
    if (sep <= 0) continue;
    const row = Number(key.slice(0, sep));
    const col = Number(key.slice(sep + 1));
    if (!Number.isInteger(row) || !Number.isInteger(col) || row < 0 || col < 0) continue;
    const kind: 1 | 2 = pathType === 'DIRT_PATH' ? 1 : 2;
    const span = isTwoByTwoPathType(pathType) ? 2 : 1;
    for (let dr = 0; dr < span; dr += 1) {
      for (let dc = 0; dc < span; dc += 1) {
        placedRoadMap.set(packCellKey(row + dr, col + dc), kind);
      }
    }
  }
  return placedRoadMap;
}

/**
 * Scans the 1-cell orthogonal ring around `(b.microRow, b.microCol, fw, fh)` in `baseRoadMap`
 * (or built directly from `state.paths` if omitted) and returns:
 * - `2` if any adjacent `COBBLE_PATH` touches the footprint
 * - `1` if any adjacent `DIRT_PATH` touches the footprint
 * - `null` otherwise.
 */
export function buildingAdjacentRoadKind(
  state: TownState,
  b: PlacedBuilding,
  baseRoadMap?: ReadonlyMap<string, 1 | 2> | ReadonlyMap<number, 1 | 2>,
): 1 | 2 | null {
  if (!Number.isInteger(b.microRow) || !Number.isInteger(b.microCol) || b.microRow < 0 || b.microCol < 0) {
    return null;
  }
  const roadLookup = baseRoadMap ?? collectPlacedRoadCellsMap(state);
  if (roadLookup.size === 0) return null;

  const firstKey = roadLookup.keys().next().value;
  const isStringKeyed = typeof firstKey === 'string';
  const lookup = isStringKeyed
    ? (r: number, c: number) => (roadLookup as ReadonlyMap<string, 1 | 2>).get(`${r}_${c}`)
    : (r: number, c: number) => (roadLookup as ReadonlyMap<number, 1 | 2>).get(packCellKey(r, c));

  const fw = buildingFootprintWidth(b);
  const fh = buildingFootprintHeight(b);
  let best: 1 | 2 | null = null;

  const sample = (r: number, c: number): void => {
    if (r < 0 || c < 0) return;
    const rk = lookup(r, c);
    if (rk === 2) best = 2;
    else if (rk === 1 && best === null) best = 1;
  };

  for (let dc = 0; dc < fw; dc += 1) {
    sample(b.microRow - 1, b.microCol + dc);
    if (best === 2) return 2;
    sample(b.microRow + fh, b.microCol + dc);
    if (best === 2) return 2;
  }
  for (let dr = 0; dr < fh; dr += 1) {
    sample(b.microRow + dr, b.microCol - 1);
    if (best === 2) return 2;
    sample(b.microRow + dr, b.microCol + fw);
    if (best === 2) return 2;
  }

  return best;
}

/**
 * Returns the contextual Pass-C road-ribbon apron kind (`1` Dirt, `2` Stone) stamped under an
 * operational building, or `null` when no contextual apron override applies:
 * - `TOWN_HALL` (Lv.1–5): returns `2` when an adjacent `COBBLE_PATH` touches its civic square.
 * - `ROAD_REACTIVE_APRON_BUILDINGS`: returns `2` if touching `COBBLE_PATH`, `1` if touching
 *   `DIRT_PATH`, or `null` when standalone on natural meadow grass.
 */
export function buildingContextualApronKind(
  state: TownState,
  b: PlacedBuilding,
  baseRoadMap?: ReadonlyMap<string, 1 | 2> | ReadonlyMap<number, 1 | 2>,
): 1 | 2 | null {
  if (!isBuildingOperational(b)) return null;
  if (b.type === 'TOWN_HALL') {
    if (buildingGroundRoadKind(b.type, b.level) === 2) return null;
    return buildingAdjacentRoadKind(state, b, baseRoadMap) === 2 ? 2 : null;
  }
  if (!ROAD_REACTIVE_APRON_BUILDINGS.has(b.type)) return null;
  return buildingAdjacentRoadKind(state, b, baseRoadMap);
}

/**
 * Returns `true` when a building's baked `Mat_GroundNoOutline_Path` mesh (`userData.isBakedDirtPatch`)
 * should be hidden because Pass C supplies a full-footprint continuous Dirt or Stone apron underneath.
 */
export function shouldSuppressBakedDirtForBuilding(
  state: TownState,
  b: PlacedBuilding,
  adjKind?: 1 | 2 | null,
): boolean {
  if (!isBuildingOperational(b)) return false;
  if (!ROAD_REACTIVE_APRON_BUILDINGS.has(b.type)) return false;
  const resolved = adjKind !== undefined ? adjKind : buildingAdjacentRoadKind(state, b);
  return resolved !== null;
}

function collectRoadCellsMap(state: TownState): Map<number, 1 | 2> {
  const placedRoadMap = collectPlacedRoadCellsMap(state);
  const baseRoadMap = new Map<number, 1 | 2>(placedRoadMap);

  // Operational full-ground plots (Town Hall, Farm Plots, Chicken Coops, Pig Pens, and Storage Yards)
  // populate their exact full micro-cell footprint directly inside baseRoadMap so adjacent plots,
  // connected roads, gates, and corner fixtures weld into ONE continuous seamless ground mesh.
  for (const tile of state.tiles) {
    const b = tile.building;
    if (!b || !isBuildingOperational(b)) continue;
    const kind = buildingGroundRoadKind(b.type, b.level);
    if (kind === null) continue;
    if (!Number.isInteger(b.microRow) || !Number.isInteger(b.microCol) || b.microRow < 0 || b.microCol < 0) {
      continue;
    }
    const fw = buildingFootprintWidth(b);
    const fh = buildingFootprintHeight(b);
    for (let dr = 0; dr < fh; dr += 1) {
      for (let dc = 0; dc < fw; dc += 1) {
        const packed = packCellKey(b.microRow + dr, b.microCol + dc);
        if (!baseRoadMap.has(packed)) {
          baseRoadMap.set(packed, kind);
        }
      }
    }
  }

  const roadMap = new Map<number, 1 | 2>(baseRoadMap);
  if (baseRoadMap.size === 0) return roadMap;

  // Contextual Pass A: Walkable Gates touching any Dirt or Stone road/plot continue the paving cleanly through the gate threshold!
  for (const [key, pathType] of Object.entries(state.paths)) {
    if (!isWalkableGateType(pathType)) continue;
    const sep = key.indexOf('_');
    if (sep <= 0) continue;
    const row = Number(key.slice(0, sep));
    const col = Number(key.slice(sep + 1));
    if (!Number.isInteger(row) || !Number.isInteger(col) || row < 0 || col < 0) continue;
    const rot = Boolean(state.pathRotations?.[key]);
    const pfw = pathFootprintWidth(pathType, rot);
    const pfh = pathFootprintHeight(pathType, rot);

    let bestKind: 1 | 2 | null = null;
    for (let dr = 0; dr < pfh; dr += 1) {
      for (let dc = 0; dc < pfw; dc += 1) {
        const rr = row + dr;
        const cc = col + dc;
        const nbCoords: readonly [number, number][] = [
          [rr - 1, cc],
          [rr + 1, cc],
          [rr, cc - 1],
          [rr, cc + 1],
        ];
        for (const [nr, nc] of nbCoords) {
          if (nr < 0 || nc < 0) continue;
          const rk = baseRoadMap.get(packCellKey(nr, nc));
          if (rk !== undefined && (bestKind === null || rk > bestKind)) bestKind = rk;
        }
      }
    }
    if (bestKind !== null) {
      for (let dr = 0; dr < pfh; dr += 1) {
        for (let dc = 0; dc < pfw; dc += 1) {
          roadMap.set(packCellKey(row + dr, col + dc), bestKind);
        }
      }
    }
  }

  // Contextual Pass B: Corner-pocket Lamps, Torches, Benches, Fences & Walls bounded on >= 2 distinct
  // orthogonal sides by paving (evaluated strictly against Pass-A paving so outer fence runs never cascade!)
  // inherit flush paving underneath — zero stray trapped grass slivers between plots and paths!
  const passARoadMap = new Map<number, 1 | 2>(roadMap);
  for (const [key, pathType] of Object.entries(state.paths)) {
    if (!isPlazaPocketFixture(pathType)) continue;
    const sep = key.indexOf('_');
    if (sep <= 0) continue;
    const row = Number(key.slice(0, sep));
    const col = Number(key.slice(sep + 1));
    if (!Number.isInteger(row) || !Number.isInteger(col) || row < 0 || col < 0) continue;
    const rot = Boolean(state.pathRotations?.[key]);
    const pfw = pathFootprintWidth(pathType, rot);
    const pfh = pathFootprintHeight(pathType, rot);

    let hasN = false;
    let hasS = false;
    let hasW = false;
    let hasE = false;
    let bestKind: 1 | 2 | null = null;

    const sampleSide = (nr: number, nc: number): boolean => {
      if (nr < 0 || nc < 0) return false;
      const rk = passARoadMap.get(packCellKey(nr, nc));
      if (rk === undefined) return false;
      if (bestKind === null || rk > bestKind) bestKind = rk;
      return true;
    };

    for (let dc = 0; dc < pfw; dc += 1) {
      if (sampleSide(row - 1, col + dc)) hasN = true;
      if (sampleSide(row + pfh, col + dc)) hasS = true;
    }
    for (let dr = 0; dr < pfh; dr += 1) {
      if (sampleSide(row + dr, col - 1)) hasW = true;
      if (sampleSide(row + dr, col + pfw)) hasE = true;
    }

    const distinctSides = (hasN ? 1 : 0) + (hasS ? 1 : 0) + (hasW ? 1 : 0) + (hasE ? 1 : 0);
    if (distinctSides >= 2 && bestKind !== null) {
      for (let dr = 0; dr < pfh; dr += 1) {
        for (let dc = 0; dc < pfw; dc += 1) {
          roadMap.set(packCellKey(row + dr, col + dc), bestKind);
        }
      }
    }
  }

  // Contextual Pass C: Seamless road-reactive aprons for Town Hall (Lv.1-5 Stone upgrade when
  // touching COBBLE_PATH) and village-core cottages & workshops (full-footprint Dirt or Stone
  // apron whenever an adjacent road touches their footprint edge; cozy grass when standalone).
  if (placedRoadMap.size > 0) {
    for (const tile of state.tiles) {
      const b = tile.building;
      if (!b) continue;
      const apronKind = buildingContextualApronKind(state, b, placedRoadMap);
      if (apronKind === null) continue;
      const fw = buildingFootprintWidth(b);
      const fh = buildingFootprintHeight(b);
      for (let dr = 0; dr < fh; dr += 1) {
        for (let dc = 0; dc < fw; dc += 1) {
          roadMap.set(packCellKey(b.microRow + dr, b.microCol + dc), apronKind);
        }
      }
    }
  }

  return roadMap;
}

function collectMeldCellsSet(
  state: TownState,
  roadMap: ReadonlyMap<number, 1 | 2>,
): Set<number> {
  const meld = new Set<number>();

  // 1. Placed buildings & playable rim resource plots (FOREST / ROCK)
  for (const tile of state.tiles) {
    if (tile.building) {
      const b = tile.building;
      const fw = buildingFootprintWidth(b);
      const fh = buildingFootprintHeight(b);
      for (let dr = 0; dr < fh; dr += 1) {
        for (let dc = 0; dc < fw; dc += 1) {
          const packed = packCellKey(b.microRow + dr, b.microCol + dc);
          if (!roadMap.has(packed)) {
            meld.add(packed);
          }
        }
      }
    } else if (tile.terrain === 'FOREST' || tile.terrain === 'ROCK') {
      const r0 = tile.row * SUBDIVISIONS_PER_PLOT;
      const c0 = tile.col * SUBDIVISIONS_PER_PLOT;
      for (let dr = 0; dr < SUBDIVISIONS_PER_PLOT; dr += 1) {
        for (let dc = 0; dc < SUBDIVISIONS_PER_PLOT; dc += 1) {
          meld.add(packCellKey(r0 + dr, c0 + dc));
        }
      }
    }
  }

  // 2. Non-road constructs (fences, stone walls, unpaved gates, hedges, benches, torches, lamps)
  for (const [key, pathType] of Object.entries(state.paths)) {
    if (isRoadPathType(pathType)) continue;
    const sep = key.indexOf('_');
    if (sep <= 0) continue;
    const row = Number(key.slice(0, sep));
    const col = Number(key.slice(sep + 1));
    if (!Number.isInteger(row) || !Number.isInteger(col) || row < 0 || col < 0) continue;
    const rot = Boolean(state.pathRotations?.[key]);
    const pfw = pathFootprintWidth(pathType, rot);
    const pfh = pathFootprintHeight(pathType, rot);
    for (let dr = 0; dr < pfh; dr += 1) {
      for (let dc = 0; dc < pfw; dc += 1) {
        const packed = packCellKey(row + dr, col + dc);
        if (!roadMap.has(packed)) {
          meld.add(packed);
        }
      }
    }
  }

  // 3. Wild trees (2x2), ground obstacles (1x1 or 2x2), and pond shoreline cells
  for (const tree of state.wildTrees) {
    for (let dr = 0; dr < 2; dr += 1) {
      for (let dc = 0; dc < 2; dc += 1) {
        meld.add(packCellKey(tree.microRow + dr, tree.microCol + dc));
      }
    }
  }
  for (const obs of state.groundObstacles) {
    const fp = GROUND_OBSTACLE_SPECS[obs.kind].footprintSize;
    for (let dr = 0; dr < fp; dr += 1) {
      for (let dc = 0; dc < fp; dc += 1) {
        meld.add(packCellKey(obs.microRow + dr, obs.microCol + dc));
      }
    }
  }
  for (const pond of state.ponds) {
    for (const c of pond.cells) {
      meld.add(packCellKey(c.row, c.col));
    }
  }

  return meld;
}

interface SectorMeshes {
  dirtMesh: THREE.Mesh | null;
  cobbleMesh: THREE.Mesh | null;
}

/**
 * Sector-chunked incremental road ribbon manager (`8x8` micro-cell sectors + persistent shared
 * `ShaderMaterial`): placing or removing a road tile or adjacent building/resource rebuilds ONLY
 * the 1-2 touched sectors in < 1ms with zero shader recompilation or full-town geometry teardown!
 */
export class RoadRibbonSystem {
  public readonly group = new THREE.Group();
  private readonly sharedMaterial: THREE.ShaderMaterial;
  private readonly sectors = new Map<number, SectorMeshes>();
  private prevRoadStateMap = new Map<number, number>();
  private lastRebuiltSectorCount = 0;

  constructor(sharedUniforms: QuackSharedUniforms) {
    this.group.name = 'RoadRibbons';
    this.sharedMaterial = createSharedRoadMaterial(sharedUniforms);
  }

  public get rebuiltSectorCount(): number {
    return this.lastRebuiltSectorCount;
  }

  public sync(state: TownState, forceRebuild = false): void {
    const nextRoadMap = collectRoadCellsMap(state);
    const meldCells = nextRoadMap.size > 0 ? collectMeldCellsSet(state, nextRoadMap) : new Set<number>();
    const nextRoadStateMap = new Map<number, number>();
    for (const [packed, kind] of nextRoadMap) {
      const r = packed >>> 12;
      const c = packed & 0xfff;
      const meldBits = fillMeldMask(meldCells, r, c, TMP_MELD);
      nextRoadStateMap.set(packed, kind | (meldBits << 2));
    }

    const dirtySectors = new Set<number>();

    const markCellHalo = (packed: number): void => {
      const r = packed >>> 12;
      const c = packed & 0xfff;
      const sr0 = Math.max(0, (r - 1) >> ROAD_SECTOR_SHIFT);
      const sr1 = (r + 1) >> ROAD_SECTOR_SHIFT;
      const sc0 = Math.max(0, (c - 1) >> ROAD_SECTOR_SHIFT);
      const sc1 = (c + 1) >> ROAD_SECTOR_SHIFT;
      for (let sr = sr0; sr <= sr1; sr += 1) {
        for (let sc = sc0; sc <= sc1; sc += 1) {
          dirtySectors.add(packSectorKey(sr, sc));
        }
      }
    };

    if (forceRebuild) {
      for (const sk of this.sectors.keys()) dirtySectors.add(sk);
      for (const packed of nextRoadStateMap.keys()) {
        const r = packed >>> 12;
        const c = packed & 0xfff;
        dirtySectors.add(packSectorKey(r >> ROAD_SECTOR_SHIFT, c >> ROAD_SECTOR_SHIFT));
      }
    } else {
      for (const [packed, sigVal] of nextRoadStateMap) {
        const prevSig = this.prevRoadStateMap.get(packed);
        if (prevSig === undefined) {
          markCellHalo(packed);
        } else if (prevSig !== sigVal) {
          // If road kind changed, mark 1-cell halo; if only meld mask changed, rebuild this cell's sector
          if ((prevSig & 3) !== (sigVal & 3)) {
            markCellHalo(packed);
          } else {
            const r = packed >>> 12;
            const c = packed & 0xfff;
            dirtySectors.add(packSectorKey(r >> ROAD_SECTOR_SHIFT, c >> ROAD_SECTOR_SHIFT));
          }
        }
      }
      for (const packed of this.prevRoadStateMap.keys()) {
        if (!nextRoadStateMap.has(packed)) {
          markCellHalo(packed);
        }
      }
    }

    this.prevRoadStateMap = nextRoadStateMap;
    this.lastRebuiltSectorCount = dirtySectors.size;
    if (dirtySectors.size === 0) return;

    // Group only cells that live inside dirty sectors
    const cellsByDirtySector = new Map<number, ParsedRoadCell[]>();
    for (const sk of dirtySectors) {
      cellsByDirtySector.set(sk, []);
    }
    for (const [packed, kind] of nextRoadMap) {
      const row = packed >>> 12;
      const col = packed & 0xfff;
      const sk = packSectorKey(row >> ROAD_SECTOR_SHIFT, col >> ROAD_SECTOR_SHIFT);
      const bucket = cellsByDirtySector.get(sk);
      if (bucket) {
        bucket.push({ row, col, kind });
      }
    }

    for (const [sk, cells] of cellsByDirtySector) {
      const existing = this.sectors.get(sk);
      if (existing) {
        if (existing.dirtMesh) {
          this.group.remove(existing.dirtMesh);
          existing.dirtMesh.geometry.dispose();
        }
        if (existing.cobbleMesh) {
          this.group.remove(existing.cobbleMesh);
          existing.cobbleMesh.geometry.dispose();
        }
        this.sectors.delete(sk);
      }

      if (cells.length === 0) continue;

      const dirtBuf = createEmptyBuffers();
      const cobbleBuf = createEmptyBuffers();

      for (let i = 0; i < cells.length; i += 1) {
        const cell = cells[i]!;
        fillNeighborMask(nextRoadMap, cell.row, cell.col, TMP_NB);
        fillMeldMask(meldCells, cell.row, cell.col, TMP_MELD);
        if (cell.kind === 1) {
          appendDirtRibbonGridCell(dirtBuf, cell.row, cell.col, TMP_NB, TMP_MELD);
        } else {
          appendCobbleBedGridCell(cobbleBuf, cell.row, cell.col, TMP_NB, TMP_MELD);
          appendCobbleVoronoiStonesForCell(cobbleBuf, cell.row, cell.col, nextRoadMap, meldCells);
        }
      }

      let dirtMesh: THREE.Mesh | null = null;
      let cobbleMesh: THREE.Mesh | null = null;

      if (dirtBuf.indices.length > 0) {
        const geo = buildGeometryFromBuffers(dirtBuf);
        dirtMesh = new THREE.Mesh(geo, this.sharedMaterial);
        dirtMesh.name = `RoadRibbon_Dirt_${sk}`;
        dirtMesh.castShadow = false;
        dirtMesh.receiveShadow = false;
        this.group.add(dirtMesh);
      }
      if (cobbleBuf.indices.length > 0) {
        const geo = buildGeometryFromBuffers(cobbleBuf);
        cobbleMesh = new THREE.Mesh(geo, this.sharedMaterial);
        cobbleMesh.name = `RoadRibbon_Cobble_${sk}`;
        cobbleMesh.castShadow = false;
        cobbleMesh.receiveShadow = false;
        this.group.add(cobbleMesh);
      }

      if (dirtMesh || cobbleMesh) {
        this.sectors.set(sk, { dirtMesh, cobbleMesh });
      }
    }
  }

  public clear(): void {
    for (const entry of this.sectors.values()) {
      if (entry.dirtMesh) {
        this.group.remove(entry.dirtMesh);
        entry.dirtMesh.geometry.dispose();
      }
      if (entry.cobbleMesh) {
        this.group.remove(entry.cobbleMesh);
        entry.cobbleMesh.geometry.dispose();
      }
    }
    this.sectors.clear();
    this.prevRoadStateMap.clear();
    this.lastRebuiltSectorCount = 0;
  }

  public dispose(): void {
    this.clear();
    this.sharedMaterial.dispose();
  }
}

/**
 * Builds continuous, neighbor-connected Dirt Path and Cobblestone Path ribbon meshes
 * (`<= 2` draw calls total) for all `DIRT_PATH` and `COBBLE_PATH` subunit cells.
 */
export function buildRoadRibbonMeshes(
  state: TownState,
  sharedUniforms: QuackSharedUniforms,
): RoadRibbonBundle {
  const group = new THREE.Group();
  group.name = 'RoadRibbons';

  const roadMap = collectRoadCellsMap(state);
  const meldCells = roadMap.size > 0 ? collectMeldCellsSet(state, roadMap) : new Set<number>();
  const dirtBuf = createEmptyBuffers();
  const cobbleBuf = createEmptyBuffers();

  for (const [packed, kind] of roadMap) {
    const row = packed >>> 12;
    const col = packed & 0xfff;
    fillNeighborMask(roadMap, row, col, TMP_NB);
    fillMeldMask(meldCells, row, col, TMP_MELD);
    if (kind === 1) {
      appendDirtRibbonGridCell(dirtBuf, row, col, TMP_NB, TMP_MELD);
    } else {
      appendCobbleBedGridCell(cobbleBuf, row, col, TMP_NB, TMP_MELD);
      appendCobbleVoronoiStonesForCell(cobbleBuf, row, col, roadMap, meldCells);
    }
  }

  const disposables: { dispose: () => void }[] = [];
  const mat = createSharedRoadMaterial(sharedUniforms);
  let usedMat = false;

  if (dirtBuf.indices.length > 0) {
    const geo = buildGeometryFromBuffers(dirtBuf);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = 'RoadRibbon_Dirt';
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    group.add(mesh);
    disposables.push(geo);
    usedMat = true;
  }

  if (cobbleBuf.indices.length > 0) {
    const geo = buildGeometryFromBuffers(cobbleBuf);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = 'RoadRibbon_Cobble';
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    group.add(mesh);
    disposables.push(geo);
    usedMat = true;
  }

  if (usedMat) {
    disposables.push(mat);
  } else {
    mat.dispose();
  }

  return {
    group,
    dispose: () => {
      for (const item of disposables) {
        item.dispose();
      }
    },
  };
}
