import * as THREE from 'three';
import { CELL_WORLD_SIZE, type TownState } from '../core';
import {
  MASK8_E,
  MASK8_N,
  MASK8_NE,
  MASK8_NW,
  MASK8_S,
  MASK8_SE,
  MASK8_SW,
  MASK8_W,
  analyzeTerrainRegions,
  buildSandboxInputFromTownState,
  deterministicRegionUnit,
  packMicroKey,
  regionValueNoise2D,
  unpackMicroCol,
  unpackMicroRow,
  type AdaptivePatternStyle,
  type EmergentNaturalZone,
  type NaturalCellZoneInfo,
  type RoadCellTopology,
  type RoadSurfaceKind,
  type TerrainRegionAnalysis,
  type TerrainSandboxInput,
} from '../core/terrainRegions';
import { fbm2D, valueNoise2D } from './islandBuilder';
import { createQuackMaterial, type QuackSharedUniforms } from './quackShader';

const SECTOR_SHIFT = 3; // 8x8 micro-cells (4.0u x 4.0u) per sector for <3ms incremental edits

const DIRT_BASE_Y = 0.0142;
const DIRT_COURTYARD_Y = 0.0156;
const DIRT_EDGE_Y = 0.001;
const COBBLE_BASE_Y = 0.0148;
const COBBLE_EDGE_Y = 0.001;
const MELD_OVERLAP = 0.058;

// Normalized UV radius (`0.44 * 0.5u = 0.22u` world radius) for smooth convex outer path corners
const CORNER_FILLET_UV = 0.44;
const CORNER_FILLET_WORLD = CORNER_FILLET_UV * CELL_WORLD_SIZE;

const ZONE_CARPET_PEAK_Y = 0.0062;
const ZONE_CARPET_EDGE_Y = 0.0005;

// Base sunlit frontier meadow anchors (`islandBuilder.ts` #62af4c + Architect Lab plinth #63ad4c -> #4b8d3f)
const BASE_MEADOW_COLOR = new THREE.Color(0x62af4c);
const LIVE_SUNLIT_GLADE = new THREE.Color(0x6ab952);
const LIVE_WARM_CLEARING = new THREE.Color(0x72c058);
const LIVE_LUSH_CLOVER = new THREE.Color(0x55a045);
const PLINTH_CENTER_COLOR = new THREE.Color(0x63ad4c);
const PLINTH_EDGE_COLOR = new THREE.Color(0x4b8d3f);

function sampleBaseMeadowColor(
  wx: number,
  wz: number,
  gridRows: number,
  gridCols: number,
  useLiveIslandMeadow: boolean,
  out: THREE.Color,
): void {
  if (useLiveIslandMeadow) {
    const macroGlade = fbm2D(wx, wz, 8.8, 113);
    const detailPatch = valueNoise2D(wx, wz, 3.2, 277);
    if (macroGlade > 0.54) {
      const tGlade = Math.max(0, Math.min(1, (macroGlade - 0.54) / 0.3));
      const sGlade = tGlade * tGlade * (3 - 2 * tGlade);
      out
        .copy(BASE_MEADOW_COLOR)
        .lerp(LIVE_SUNLIT_GLADE, sGlade * 0.72)
        .lerp(LIVE_WARM_CLEARING, Math.max(0, detailPatch - 0.65) * 0.24);
    } else {
      const tBase = Math.max(0, Math.min(1, (macroGlade - 0.22) / 0.32));
      const sBase = tBase * tBase * (3 - 2 * tBase);
      out.copy(LIVE_LUSH_CLOVER).lerp(BASE_MEADOW_COLOR, sBase);
    }
    return;
  }
  if (gridRows > 0 && gridCols > 0 && gridRows <= 64 && gridCols <= 64) {
    const worldW = gridCols * CELL_WORLD_SIZE;
    const worldH = gridRows * CELL_WORLD_SIZE;
    const half = Math.max(0.5, (Math.max(worldW, worldH) + 0.4) * 0.5);
    const edgeT = Math.min(
      1,
      Math.max(Math.abs(wx - worldW * 0.5), Math.abs(wz - worldH * 0.5)) / half,
    );
    out.copy(PLINTH_CENTER_COLOR).lerp(PLINTH_EDGE_COLOR, edgeT * 0.72);
    return;
  }
  out.copy(BASE_MEADOW_COLOR);
}

// ---------------------------------------------------------------------------
// Clean, Cohesive Storybook Palettes (Zero Dirt Rocks, Simplified Low-Contrast Cobbles)
// ---------------------------------------------------------------------------

// 1. STORYBOOK_CLASSIC — Warm Sunlit Trodden Earth & Simplified Cushion Flagstones
const CLASSIC_DIRT_DEEP = new THREE.Color(0xb28b58);
const CLASSIC_DIRT_MID = new THREE.Color(0xc49e69);
const CLASSIC_DIRT_WARM = new THREE.Color(0xd5b27d);
const CLASSIC_DIRT_SUN_COURT = new THREE.Color(0xdfc08e);
const CLASSIC_DIRT_BEVEL = new THREE.Color(0x987448);

const CLASSIC_MORTAR_A = new THREE.Color(0x9a9182);
const CLASSIC_MORTAR_B = new THREE.Color(0xa69d8e);
const CLASSIC_MORTAR_BEVEL = new THREE.Color(0x827a6c);
const CLASSIC_COURT_CENTER_TINT = new THREE.Color(0xdad0bc);
const CLASSIC_COURT_RING_TINT = new THREE.Color(0xcfc0a5);
const CLASSIC_COBBLE_PALETTE = [
  new THREE.Color(0xc9c0b0),
  new THREE.Color(0xc1b8a8),
  new THREE.Color(0xd1c8b8),
  new THREE.Color(0xbab3a6),
  new THREE.Color(0xc7bca9),
];

// 2. ORGANIC_WOODLAND — Soft Loam Trail & Plump Rounded Stepping Cobbles
const WOODLAND_DIRT_DEEP = new THREE.Color(0x8b6744);
const WOODLAND_DIRT_MID = new THREE.Color(0xa07a54);
const WOODLAND_DIRT_WARM = new THREE.Color(0xb69068);
const WOODLAND_DIRT_SUN_COURT = new THREE.Color(0xc39f76);
const WOODLAND_MOSS_VERGE = new THREE.Color(0x5c8943);
const WOODLAND_DIRT_BEVEL = new THREE.Color(0x765739);

const WOODLAND_MOSS_BED_A = new THREE.Color(0x638949);
const WOODLAND_MOSS_BED_B = new THREE.Color(0x768959);
const WOODLAND_MOSS_BEVEL = new THREE.Color(0x4c7039);
const WOODLAND_COBBLE_PALETTE = [
  new THREE.Color(0xbab5a8),
  new THREE.Color(0xc4bdb0),
  new THREE.Color(0xaeb3a8),
  new THREE.Color(0xc9c1b1),
];

// 3. GUILD_MEDALLION — Warm Ochre Walk & Clean Large Limestone Slabs / Simple Court Ring
const GUILD_DIRT_DEEP = new THREE.Color(0xb88256);
const GUILD_DIRT_MID = new THREE.Color(0xca9568);
const GUILD_DIRT_WARM = new THREE.Color(0xdbaa7d);
const GUILD_DIRT_SUN_COURT = new THREE.Color(0xe4b88d);
const GUILD_DIRT_BEVEL = new THREE.Color(0x9c6c45);

const GUILD_MORTAR_A = new THREE.Color(0x9e9688);
const GUILD_MORTAR_B = new THREE.Color(0xaba394);
const GUILD_MORTAR_BEVEL = new THREE.Color(0x857e71);
const GUILD_LIMESTONE_CREAM = new THREE.Color(0xd9d0be);
const GUILD_LIMESTONE_SOFT = new THREE.Color(0xcfc5b2);
const GUILD_SANDSTONE_WARM = new THREE.Color(0xcfb894);
const GUILD_SLATE_ACCENT = new THREE.Color(0x96a3ae);
const GUILD_SLAB_PALETTE = [
  new THREE.Color(0xd2c8b6),
  new THREE.Color(0xd9d0be),
  new THREE.Color(0xc9bfa9),
  new THREE.Color(0xcfc3ad),
];

// Emergent Grouped Natural Zone Palettes (Fresh, Vibrant, Zero Muddy Stains)
const ZONE_PONDSIDE_SHORE = new THREE.Color(0x88b464);
const ZONE_PONDSIDE_MINT = new THREE.Color(0x479e50);
const ZONE_GROVE_MOSS = new THREE.Color(0x3a813b);
const ZONE_GROVE_CANOPY = new THREE.Color(0x4a9342);
const ZONE_GARDEN_BORDER = new THREE.Color(0x45983e);
const ZONE_GARDEN_STRIPE_A = new THREE.Color(0x55ab47);
const ZONE_GARDEN_STRIPE_B = new THREE.Color(0x74c85a);
const ZONE_HOMESTEAD_LAWN = new THREE.Color(0x68b64e);
const ZONE_HOMESTEAD_CLOVER = new THREE.Color(0x5aa646);
const ZONE_GLADE_SUNLIT = new THREE.Color(0x69b84e);
const ZONE_GLADE_RIBBON = new THREE.Color(0x7cc85b);

// 3D Micro-Flora Colors
const CLOVER_LEAF_A = new THREE.Color(0x499e42);
const CLOVER_LEAF_B = new THREE.Color(0x67bc51);
const GRASS_TUFT_BASE = new THREE.Color(0x4b9941);
const GRASS_TUFT_TIP = new THREE.Color(0x76c759);
const FERN_FROND_BASE = new THREE.Color(0x3c863b);
const FERN_FROND_TIP = new THREE.Color(0x7bc454);
const MOSS_CUSHION_A = new THREE.Color(0x488e3d);
const MOSS_CUSHION_B = new THREE.Color(0x65ad49);
const SEDGE_BLADE_A = new THREE.Color(0x3a8845);
const SEDGE_BLADE_B = new THREE.Color(0x6cb858);

const FLOWER_BUTTERCUP = new THREE.Color(0xf4d259);
const FLOWER_DAISY = new THREE.Color(0xf4f0e4);
const FLOWER_LAVENDER = new THREE.Color(0xb19bf0);
const FLOWER_SOFT_ROSE = new THREE.Color(0xeb98a8);

interface Vec2 {
  readonly x: number;
  readonly z: number;
}

interface GeometryBuffers {
  readonly positions: number[];
  readonly normals: number[];
  readonly colors: number[];
  readonly matProps: number[]; // 4 floats per vertex: (occlusion, sheen, windStrength, windHeightRef)
  readonly indices: number[];
}

interface SectorBundle {
  roadMesh: THREE.Mesh | null;
  zoneMesh: THREE.Mesh | null;
  tuftMesh: THREE.Mesh | null;
}

export interface AdaptiveTerrainRendererOptions {
  readonly renderRoads?: boolean;
  readonly showEmergentZones?: boolean;
  readonly showMicroDetails?: boolean;
}

export interface AdaptiveTerrainUpdateOptions {
  readonly style?: AdaptivePatternStyle;
  readonly showEmergentZones?: boolean;
  readonly showMicroDetails?: boolean;
  readonly forceRebuild?: boolean;
  readonly terrainHeightAt?: (wx: number, wz: number) => number;
}

const TMP_C1 = new THREE.Color();
const TMP_C2 = new THREE.Color();
const TMP_C3 = new THREE.Color();
const TMP_SKIRT = new THREE.Color();
const TMP_VERT_OUT = { wx: 0, wz: 0, dGrass: 1 };

const ROUND_CLIP_ANGLES: readonly [number, number][] = [
  [Math.cos(Math.PI * 0.125), Math.sin(Math.PI * 0.125)],
  [Math.SQRT1_2, Math.SQRT1_2],
  [Math.cos(Math.PI * 0.375), Math.sin(Math.PI * 0.375)],
];

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function smoothstep(e0: number, e1: number, x: number): number {
  const t = clamp((x - e0) / Math.max(1e-6, e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
}

function packSectorKey(sr: number, sc: number): number {
  return ((sr & 0xfff) << 12) | (sc & 0xfff);
}

function fnvMix(hash: number, value: number): number {
  let h = (hash ^ (value & 0xffff)) >>> 0;
  h = Math.imul(h, 16777619) >>> 0;
  h = (h ^ ((value >>> 16) & 0xffff)) >>> 0;
  return Math.imul(h, 16777619) >>> 0;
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
  windStrength = 0.0,
  windHeightRef = 0.3,
): number {
  const idx = buf.positions.length / 3;
  buf.positions.push(x, y, z);
  buf.normals.push(nx, ny, nz);
  buf.colors.push(col.r, col.g, col.b);
  buf.matProps.push(occlusion, sheen, windStrength, windHeightRef);
  return idx;
}

function buildGeometry(buf: GeometryBuffers): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(buf.positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(buf.normals, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(buf.colors, 3));
  geo.setAttribute('aMaterialProps', new THREE.Float32BufferAttribute(buf.matProps, 4));
  geo.setIndex(buf.indices);
  geo.computeBoundingSphere();
  return geo;
}

function clipPolyHalfplane(
  poly: readonly Vec2[],
  nx: number,
  nz: number,
  d: number,
): Vec2[] {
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

function polygonSignedAreaXZ(poly: readonly Vec2[]): number {
  let twiceArea = 0;
  const n = poly.length;
  for (let i = 0; i < n; i += 1) {
    const a = poly[i]!;
    const b = poly[(i + 1) % n]!;
    twiceArea += a.x * b.z - b.x * a.z;
  }
  return twiceArea * 0.5;
}

/**
 * Softens sharp polygon corners via one Chaikin corner-chamfer pass (`ratio` in `[0.16..0.30]`),
 * turning angular cells into calm, plump storybook cushion stones while preserving convexity.
 */
function softenConvexPolygonCorners(
  poly: readonly Vec2[],
  ratio = 0.22,
): Vec2[] {
  const n = poly.length;
  if (n < 3) return [];
  const keep = 1 - ratio;
  const out: Vec2[] = [];
  for (let i = 0; i < n; i += 1) {
    const prev = poly[(i - 1 + n) % n]!;
    const curr = poly[i]!;
    const next = poly[(i + 1) % n]!;
    out.push({
      x: curr.x * keep + prev.x * ratio,
      z: curr.z * keep + prev.z * ratio,
    });
    out.push({
      x: curr.x * keep + next.x * ratio,
      z: curr.z * keep + next.z * ratio,
    });
  }
  return out;
}

function scalePolygonAroundCentroid(
  poly: readonly Vec2[],
  scale: number,
): Vec2[] {
  const n = poly.length;
  if (n < 3 || Math.abs(scale - 1) < 1e-4) return [...poly];
  let cx = 0;
  let cz = 0;
  for (let i = 0; i < n; i += 1) {
    cx += poly[i]!.x;
    cz += poly[i]!.z;
  }
  cx /= n;
  cz /= n;
  return poly.map((p) => ({
    x: cx + (p.x - cx) * scale,
    z: cz + (p.z - cz) * scale,
  }));
}

/**
 * Extrudes any convex 2D polygon in `(x, z)` with a soft beveled top cap and subtle low-contrast skirt.
 */
function appendExtrudedPolygon(
  buf: GeometryBuffers,
  rawPoly: readonly Vec2[],
  topY: number,
  skirtBaseY: number,
  topColor: THREE.Color,
  bevelRatio = 0.16,
  sheen = 0.09,
  topOcclusion = 0.025,
  skirtDarken = 0.87,
): void {
  const n = rawPoly.length;
  if (n < 3) return;
  const signedArea = polygonSignedAreaXZ(rawPoly);
  if (Math.abs(signedArea) < 1e-6) return;

  const poly = signedArea > 0 ? rawPoly : [...rawPoly].reverse();

  let cx = 0;
  let cz = 0;
  for (let i = 0; i < n; i += 1) {
    cx += poly[i]!.x;
    cz += poly[i]!.z;
  }
  cx /= n;
  cz /= n;

  TMP_SKIRT.copy(topColor).multiplyScalar(skirtDarken);

  const centerIdx = pushVertex(
    buf,
    cx,
    topY,
    cz,
    0,
    1,
    0,
    topColor,
    topOcclusion,
    sheen,
  );
  const s = 1 - bevelRatio;
  for (let i = 0; i < n; i += 1) {
    const p = poly[i]!;
    pushVertex(
      buf,
      cx + (p.x - cx) * s,
      topY,
      cz + (p.z - cz) * s,
      0,
      1,
      0,
      topColor,
      topOcclusion,
      sheen,
    );
  }
  for (let i = 0; i < n; i += 1) {
    const p = poly[i]!;
    const dx = p.x - cx;
    const dz = p.z - cz;
    const len = Math.hypot(dx, dz) || 1;
    const nx = (dx / len) * 0.45;
    const nz = (dz / len) * 0.45;
    const ny = 0.893;
    pushVertex(buf, p.x, skirtBaseY, p.z, nx, ny, nz, TMP_SKIRT, 0.09, sheen * 0.6);
  }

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

function makeBoxPoly(
  cx: number,
  cz: number,
  halfLen: number,
  halfWid: number,
  ux: number,
  uz: number,
): Vec2[] {
  const vx = -uz;
  const vz = ux;
  return [
    { x: cx - ux * halfLen - vx * halfWid, z: cz - uz * halfLen - vz * halfWid },
    { x: cx + ux * halfLen - vx * halfWid, z: cz + uz * halfLen - vz * halfWid },
    { x: cx + ux * halfLen + vx * halfWid, z: cz + uz * halfLen + vz * halfWid },
    { x: cx - ux * halfLen + vx * halfWid, z: cz - uz * halfLen + vz * halfWid },
  ];
}

function makeNGonPoly(
  cx: number,
  cz: number,
  rx: number,
  rz: number,
  sides: number,
  rotRad: number,
): Vec2[] {
  const out: Vec2[] = [];
  const cosR = Math.cos(rotRad);
  const sinR = Math.sin(rotRad);
  for (let i = 0; i < sides; i += 1) {
    const a = (i / sides) * Math.PI * 2;
    const lx = Math.cos(a) * rx;
    const lz = Math.sin(a) * rz;
    out.push({
      x: cx + lx * cosR - lz * sinR,
      z: cz + lx * sinR + lz * cosR,
    });
  }
  return out;
}

// ---------------------------------------------------------------------------
// 3D Micro-Flora Helpers (Grass Blades, Clover, Wildflowers, Ferns, Reeds)
// ---------------------------------------------------------------------------

function appendDoubleSidedBlade(
  buf: GeometryBuffers,
  baseX: number,
  baseY: number,
  baseZ: number,
  dirX: number,
  dirZ: number,
  width: number,
  height: number,
  lean: number,
  baseCol: THREE.Color,
  tipCol: THREE.Color,
  windStrength = 0.022,
): void {
  const perpX = -dirZ * width * 0.5;
  const perpZ = dirX * width * 0.5;
  const tipX = baseX + dirX * lean;
  const tipY = baseY + height;
  const tipZ = baseZ + dirZ * lean;

  const nfX = dirX * 0.28;
  const nfZ = dirZ * 0.28;
  const nfY = 0.918;
  const f0 = pushVertex(
    buf,
    baseX - perpX,
    baseY,
    baseZ - perpZ,
    nfX,
    nfY,
    nfZ,
    baseCol,
    0.12,
    0.04,
    windStrength,
    0.26,
  );
  const f1 = pushVertex(
    buf,
    baseX + perpX,
    baseY,
    baseZ + perpZ,
    nfX,
    nfY,
    nfZ,
    baseCol,
    0.12,
    0.04,
    windStrength,
    0.26,
  );
  const f2 = pushVertex(
    buf,
    tipX,
    tipY,
    tipZ,
    nfX * 0.5,
    0.96,
    nfZ * 0.5,
    tipCol,
    0.02,
    0.06,
    windStrength,
    0.26,
  );
  buf.indices.push(f0, f2, f1);

  const b0 = pushVertex(
    buf,
    baseX + perpX,
    baseY,
    baseZ + perpZ,
    -nfX,
    nfY,
    -nfZ,
    baseCol,
    0.12,
    0.04,
    windStrength,
    0.26,
  );
  const b1 = pushVertex(
    buf,
    baseX - perpX,
    baseY,
    baseZ - perpZ,
    -nfX,
    nfY,
    -nfZ,
    baseCol,
    0.12,
    0.04,
    windStrength,
    0.26,
  );
  const b2 = pushVertex(
    buf,
    tipX,
    tipY,
    tipZ,
    -nfX * 0.5,
    0.96,
    -nfZ * 0.5,
    tipCol,
    0.02,
    0.06,
    windStrength,
    0.26,
  );
  buf.indices.push(b0, b2, b1);
}

function appendLowPolyDome(
  buf: GeometryBuffers,
  cx: number,
  baseY: number,
  cz: number,
  rx: number,
  rz: number,
  height: number,
  sides: number,
  rotRad: number,
  topCol: THREE.Color,
  rimCol: THREE.Color,
  windStrength = 0.0,
): void {
  const apexIdx = pushVertex(
    buf,
    cx,
    baseY + height,
    cz,
    0,
    1,
    0,
    topCol,
    0.02,
    0.05,
    windStrength,
    0.3,
  );
  const cosR = Math.cos(rotRad);
  const sinR = Math.sin(rotRad);
  for (let i = 0; i < sides; i += 1) {
    const a = (i / sides) * Math.PI * 2;
    const lx = Math.cos(a) * rx;
    const lz = Math.sin(a) * rz;
    const wx = cx + lx * cosR - lz * sinR;
    const wz = cz + lx * sinR + lz * cosR;
    const dx = wx - cx;
    const dz = wz - cz;
    const len = Math.hypot(dx, dz) || 1;
    pushVertex(
      buf,
      wx,
      baseY,
      wz,
      (dx / len) * 0.55,
      0.835,
      (dz / len) * 0.55,
      rimCol,
      0.16,
      0.04,
      windStrength,
      0.3,
    );
  }
  for (let i = 0; i < sides; i += 1) {
    const nxt = (i + 1) % sides;
    buf.indices.push(apexIdx, apexIdx + 1 + nxt, apexIdx + 1 + i);
  }
}

function appendGrassVergeSprout(
  buf: GeometryBuffers,
  cx: number,
  baseY: number,
  cz: number,
  scale: number,
  seed: number,
): void {
  for (let i = 0; i < 2; i += 1) {
    const ang =
      deterministicRegionUnit(i, 31, seed) * Math.PI * 2 + i * 1.8;
    appendDoubleSidedBlade(
      buf,
      cx,
      baseY,
      cz,
      Math.cos(ang),
      Math.sin(ang),
      0.028 * scale,
      (0.052 + 0.022 * deterministicRegionUnit(i, 37, seed)) * scale,
      0.032 * scale,
      GRASS_TUFT_BASE,
      GRASS_TUFT_TIP,
      0.018,
    );
  }
}

function appendWildflowerTuft(
  buf: GeometryBuffers,
  cx: number,
  baseY: number,
  cz: number,
  scale: number,
  petalCol: THREE.Color,
  seed: number,
): void {
  const blades = 3;
  for (let i = 0; i < blades; i += 1) {
    const ang =
      (i / blades) * Math.PI * 2 +
      deterministicRegionUnit(i, 7, seed) * 1.1;
    const dx = Math.cos(ang);
    const dz = Math.sin(ang);
    appendDoubleSidedBlade(
      buf,
      cx + dx * 0.011 * scale,
      baseY,
      cz + dz * 0.011 * scale,
      dx,
      dz,
      0.032 * scale,
      (0.062 + 0.022 * deterministicRegionUnit(i, 13, seed)) * scale,
      0.04 * scale,
      CLOVER_LEAF_A,
      CLOVER_LEAF_B,
      0.022,
    );
  }
  const stemH = (0.062 + 0.022 * deterministicRegionUnit(3, 19, seed)) * scale;
  TMP_C3.copy(petalCol).multiplyScalar(0.86);
  appendLowPolyDome(
    buf,
    cx,
    baseY + stemH * 0.72,
    cz,
    0.033 * scale,
    0.031 * scale,
    0.024 * scale,
    5,
    deterministicRegionUnit(5, 23, seed) * Math.PI * 2,
    petalCol,
    TMP_C3,
    0.024,
  );
}

function appendFernSprout(
  buf: GeometryBuffers,
  cx: number,
  baseY: number,
  cz: number,
  scale: number,
  seed: number,
): void {
  const fronds = 4;
  const baseRot = deterministicRegionUnit(1, 2, seed) * Math.PI * 2;
  for (let i = 0; i < fronds; i += 1) {
    const ang =
      baseRot +
      (i / fronds) * Math.PI * 2 +
      (deterministicRegionUnit(i, 11, seed) - 0.5) * 0.45;
    const dx = Math.cos(ang);
    const dz = Math.sin(ang);
    appendDoubleSidedBlade(
      buf,
      cx,
      baseY,
      cz,
      dx,
      dz,
      0.044 * scale,
      (0.072 + 0.02 * deterministicRegionUnit(i, 29, seed)) * scale,
      0.078 * scale,
      FERN_FROND_BASE,
      FERN_FROND_TIP,
      0.02,
    );
  }
}

function appendCloverCluster(
  buf: GeometryBuffers,
  cx: number,
  baseY: number,
  cz: number,
  scale: number,
  seed: number,
): void {
  const rot = deterministicRegionUnit(2, 5, seed) * Math.PI * 2;
  for (let i = 0; i < 3; i += 1) {
    const ang = rot + (i * Math.PI * 2) / 3;
    const lx = cx + Math.cos(ang) * 0.022 * scale;
    const lz = cz + Math.sin(ang) * 0.022 * scale;
    appendLowPolyDome(
      buf,
      lx,
      baseY,
      lz,
      0.022 * scale,
      0.02 * scale,
      0.013 * scale,
      4,
      ang,
      CLOVER_LEAF_B,
      CLOVER_LEAF_A,
      0.012,
    );
  }
}

// ---------------------------------------------------------------------------
// Watertight Organic Road Contour Mapping (Rounded Outer Corners + Soft Edge Wave)
// ---------------------------------------------------------------------------

/**
 * Projects a cell-local grid point `(u, v) in [0, 1]^2` into world `(wx, wz)` with:
 * 1) Exact `0.22u`-radius circular fillets on exposed convex open-meadow corners;
 * 2) Seamless world-space organic grass-edge undulation (`+-0.019u`) that matches to
 *    bit-precision across adjacent road cells;
 * 3) Flush `MELD_OVERLAP` tuck underneath adjacent buildings, gates, borders, and ponds.
 */
function projectOrganicRoadVertex(
  x0: number,
  z0: number,
  uRaw: number,
  vRaw: number,
  effRoadMask8: number,
  meldMask8: number,
  worldSeed: number,
): void {
  const nbN = (effRoadMask8 & MASK8_N) !== 0;
  const nbS = (effRoadMask8 & MASK8_S) !== 0;
  const nbW = (effRoadMask8 & MASK8_W) !== 0;
  const nbE = (effRoadMask8 & MASK8_E) !== 0;
  const nbNW = (effRoadMask8 & MASK8_NW) !== 0;
  const nbNE = (effRoadMask8 & MASK8_NE) !== 0;
  const nbSW = (effRoadMask8 & MASK8_SW) !== 0;
  const nbSE = (effRoadMask8 & MASK8_SE) !== 0;

  const mN = (meldMask8 & MASK8_N) !== 0;
  const mS = (meldMask8 & MASK8_S) !== 0;
  const mW = (meldMask8 & MASK8_W) !== 0;
  const mE = (meldMask8 & MASK8_E) !== 0;
  const mNW = (meldMask8 & MASK8_NW) !== 0;
  const mNE = (meldMask8 & MASK8_NE) !== 0;
  const mSW = (meldMask8 & MASK8_SW) !== 0;
  const mSE = (meldMask8 & MASK8_SE) !== 0;

  const cN = nbN || mN;
  const cS = nbS || mS;
  const cW = nbW || mW;
  const cE = nbE || mE;
  const cNW = nbNW || mNW;
  const cNE = nbNE || mNE;
  const cSW = nbSW || mSW;
  const cSE = nbSE || mSE;

  let u = uRaw;
  let v = vRaw;
  const R = CORNER_FILLET_UV;

  const roundNW = !cN && !cW && !cNW;
  const roundNE = !cN && !cE && !cNE;
  const roundSW = !cS && !cW && !cSW;
  const roundSE = !cS && !cE && !cSE;

  let cornerDistOverride = -1;

  if (roundNW && u < R && v < R) {
    const a = (R - u) / R;
    const b = (R - v) / R;
    const rSq = Math.max(a, b);
    const rEu = Math.hypot(a, b);
    if (rEu > 1e-6) {
      const k = rSq / rEu;
      u = R - R * a * k;
      v = R - R * b * k;
    }
    cornerDistOverride = R * (1 - rSq);
  } else if (roundNE && u > 1 - R && v < R) {
    const a = (u - (1 - R)) / R;
    const b = (R - v) / R;
    const rSq = Math.max(a, b);
    const rEu = Math.hypot(a, b);
    if (rEu > 1e-6) {
      const k = rSq / rEu;
      u = 1 - R + R * a * k;
      v = R - R * b * k;
    }
    cornerDistOverride = R * (1 - rSq);
  } else if (roundSW && u < R && v > 1 - R) {
    const a = (R - u) / R;
    const b = (v - (1 - R)) / R;
    const rSq = Math.max(a, b);
    const rEu = Math.hypot(a, b);
    if (rEu > 1e-6) {
      const k = rSq / rEu;
      u = R - R * a * k;
      v = 1 - R + R * b * k;
    }
    cornerDistOverride = R * (1 - rSq);
  } else if (roundSE && u > 1 - R && v > 1 - R) {
    const a = (u - (1 - R)) / R;
    const b = (v - (1 - R)) / R;
    const rSq = Math.max(a, b);
    const rEu = Math.hypot(a, b);
    if (rEu > 1e-6) {
      const k = rSq / rEu;
      u = 1 - R + R * a * k;
      v = 1 - R + R * b * k;
    }
    cornerDistOverride = R * (1 - rSq);
  }

  let wx = x0 + u * CELL_WORLD_SIZE;
  let wz = z0 + v * CELL_WORLD_SIZE;

  // Flush tuck underneath adjacent buildings/fences/gates/ponds
  const overlapN = mN && !nbN;
  const overlapS = mS && !nbS;
  const overlapW = mW && !nbW;
  const overlapE = mE && !nbE;

  if (overlapN && vRaw === 0) {
    const pinW = nbW && !(mNW && !nbNW) ? uRaw : 1;
    const pinE = nbE && !(mNE && !nbNE) ? 1 - uRaw : 1;
    wz -= MELD_OVERLAP * pinW * pinE;
  } else if (overlapS && vRaw === 1) {
    const pinW = nbW && !(mSW && !nbSW) ? uRaw : 1;
    const pinE = nbE && !(mSE && !nbSE) ? 1 - uRaw : 1;
    wz += MELD_OVERLAP * pinW * pinE;
  }
  if (overlapW && uRaw === 0) {
    const pinN = nbN && !(mNW && !nbNW) ? vRaw : 1;
    const pinS = nbS && !(mSW && !nbSW) ? 1 - vRaw : 1;
    wx -= MELD_OVERLAP * pinN * pinS;
  } else if (overlapE && uRaw === 1) {
    const pinN = nbN && !(mNE && !nbNE) ? vRaw : 1;
    const pinS = nbS && !(mSE && !nbSE) ? 1 - vRaw : 1;
    wx += MELD_OVERLAP * pinN * pinS;
  }

  // Subtle continuous world-space organic wave along exposed open-meadow straight edges
  const phase = (worldSeed & 0xfff) * 0.017;
  if (!cN && v < 0.45) {
    const pinW = nbW && !cNW ? 1 : smoothstep(0.0, 0.42, uRaw);
    const pinE = nbE && !cNE ? 1 : smoothstep(0.0, 0.42, 1 - uRaw);
    const falloff = 1 - smoothstep(0.0, 0.45, v);
    const wave =
      0.013 * Math.sin(wx * 3.8 + z0 * 2.7 + phase) +
      0.006 * Math.cos(wx * 7.6 - z0 * 5.3);
    wz += wave * falloff * pinW * pinE;
  }
  if (!cS && v > 0.55) {
    const z1 = z0 + CELL_WORLD_SIZE;
    const pinW = nbW && !cSW ? 1 : smoothstep(0.0, 0.42, uRaw);
    const pinE = nbE && !cSE ? 1 : smoothstep(0.0, 0.42, 1 - uRaw);
    const falloff = 1 - smoothstep(0.0, 0.45, 1 - v);
    const wave =
      0.013 * Math.sin(wx * 3.8 + z1 * 2.7 + phase) +
      0.006 * Math.cos(wx * 7.6 - z1 * 5.3);
    wz += wave * falloff * pinW * pinE;
  }
  if (!cW && u < 0.45) {
    const pinN = nbN && !cNW ? 1 : smoothstep(0.0, 0.42, vRaw);
    const pinS = nbS && !cSW ? 1 : smoothstep(0.0, 0.42, 1 - vRaw);
    const falloff = 1 - smoothstep(0.0, 0.45, u);
    const wave =
      0.013 * Math.cos(wz * 3.7 - x0 * 2.9 + phase) +
      0.006 * Math.sin(wz * 7.4 + x0 * 5.1);
    wx += wave * falloff * pinN * pinS;
  }
  if (!cE && u > 0.55) {
    const x1 = x0 + CELL_WORLD_SIZE;
    const pinN = nbN && !cNE ? 1 : smoothstep(0.0, 0.42, vRaw);
    const pinS = nbS && !cSE ? 1 : smoothstep(0.0, 0.42, 1 - vRaw);
    const falloff = 1 - smoothstep(0.0, 0.45, 1 - u);
    const wave =
      0.013 * Math.cos(wz * 3.7 - x1 * 2.9 + phase) +
      0.006 * Math.sin(wz * 7.4 + x1 * 5.1);
    wx += wave * falloff * pinN * pinS;
  }

  let dMin = 1.0;
  if (!cN) dMin = Math.min(dMin, vRaw);
  if (!cS) dMin = Math.min(dMin, 1 - vRaw);
  if (!cW) dMin = Math.min(dMin, uRaw);
  if (!cE) dMin = Math.min(dMin, 1 - uRaw);
  if (cornerDistOverride >= 0) {
    dMin = Math.min(dMin, cornerDistOverride);
  }
  if (cN && cW && !cNW) dMin = Math.min(dMin, Math.hypot(uRaw, vRaw));
  if (cN && cE && !cNE) dMin = Math.min(dMin, Math.hypot(1 - uRaw, vRaw));
  if (cS && cW && !cSW) dMin = Math.min(dMin, Math.hypot(uRaw, 1 - vRaw));
  if (cS && cE && !cSE) dMin = Math.min(dMin, Math.hypot(1 - uRaw, 1 - vRaw));

  TMP_VERT_OUT.wx = wx;
  TMP_VERT_OUT.wz = wz;
  TMP_VERT_OUT.dGrass = clamp(dMin, 0, 1);
}

// ---------------------------------------------------------------------------
// Simplified Voronoi & Slab Helpers
// ---------------------------------------------------------------------------

function voronoiHash(ix: number, iz: number, salt: number): number {
  return deterministicRegionUnit(iz, ix, salt);
}

function voronoiSeedPos(
  gx: number,
  gz: number,
  spacing: number,
  jitter: number,
  salt: number,
): Vec2 {
  const rowShift = (gz & 1) !== 0 ? 0.46 : 0.0;
  const jx = (voronoiHash(gx, gz, salt + 11) - 0.5) * 2.0 * jitter;
  const jz = (voronoiHash(gx, gz, salt + 29) - 0.5) * 2.0 * jitter;
  return {
    x: (gx + 0.5 + rowShift + jx) * spacing,
    z: (gz + 0.5 + jz) * spacing,
  };
}

function computeVoronoiPoly(
  gx: number,
  gz: number,
  px: number,
  pz: number,
  spacing: number,
  jitter: number,
  inset: number,
  salt: number,
): Vec2[] {
  const r = spacing * 1.15;
  let poly: Vec2[] = [
    { x: px - r, z: pz - r },
    { x: px + r, z: pz - r },
    { x: px + r, z: pz + r },
    { x: px - r, z: pz + r },
  ];
  for (let dz = -2; dz <= 2; dz += 1) {
    for (let dx = -2; dx <= 2; dx += 1) {
      if (dx === 0 && dz === 0) continue;
      const q = voronoiSeedPos(gx + dx, gz + dz, spacing, jitter, salt);
      const vx = q.x - px;
      const vz = q.z - pz;
      const dist = Math.hypot(vx, vz);
      if (dist < 1e-5) continue;
      const nx = vx / dist;
      const nz = vz / dist;
      const mx = 0.5 * (px + q.x) - nx * inset;
      const mz = 0.5 * (pz + q.z) - nz * inset;
      poly = clipPolyHalfplane(poly, nx, nz, nx * mx + nz * mz);
      if (poly.length < 3) return [];
    }
  }
  return poly;
}

function isOwnedExternalCobbleSeed(
  px: number,
  pz: number,
  seedRow: number,
  seedCol: number,
  mr: number,
  mc: number,
  cobbleLookup: (r: number, c: number) => boolean,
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
      if (!cobbleLookup(rr, cc)) continue;
      const rx0 = cc * CELL_WORLD_SIZE;
      const rx1 = rx0 + CELL_WORLD_SIZE;
      const cx = px < rx0 ? rx0 : px > rx1 ? rx1 : px;
      const dx = px - cx;
      const dz = pz - cz;
      const d2 = dx * dx + dz * dz;
      if (
        d2 < bestD2 - 1e-9 ||
        (Math.abs(d2 - bestD2) <= 1e-9 &&
          (rr < bestR || (rr === bestR && cc < bestC)))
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
 * Clips a stone polygon strictly inside cell `(mr, mc)`'s non-cobble exterior edges AND
 * carves smooth rounded arcs on exposed convex open-meadow corners so cobblestone paths
 * follow the exact rounded organic path silhouette.
 */
function clipStoneAgainstOrganicCobbleBounds(
  rawPoly: Vec2[],
  mr: number,
  mc: number,
  effSameKindMask8: number,
  effAnyCoverMask8: number,
  edgeInset: number,
  isExternalSeed: boolean,
): Vec2[] {
  let poly = rawPoly;
  if (poly.length < 3) return [];

  const x0 = mc * CELL_WORLD_SIZE;
  const z0 = mr * CELL_WORLD_SIZE;
  const x1 = x0 + CELL_WORLD_SIZE;
  const z1 = z0 + CELL_WORLD_SIZE;

  const cobbleN = (effSameKindMask8 & MASK8_N) !== 0;
  const cobbleS = (effSameKindMask8 & MASK8_S) !== 0;
  const cobbleW = (effSameKindMask8 & MASK8_W) !== 0;
  const cobbleE = (effSameKindMask8 & MASK8_E) !== 0;
  const cobbleNW = (effSameKindMask8 & MASK8_NW) !== 0;
  const cobbleNE = (effSameKindMask8 & MASK8_NE) !== 0;
  const cobbleSW = (effSameKindMask8 & MASK8_SW) !== 0;
  const cobbleSE = (effSameKindMask8 & MASK8_SE) !== 0;

  if (!cobbleN) {
    poly = clipPolyHalfplane(poly, 0, -1, -(z0 + edgeInset));
    if (poly.length < 3) return [];
  }
  if (!cobbleS) {
    poly = clipPolyHalfplane(poly, 0, 1, z1 - edgeInset);
    if (poly.length < 3) return [];
  }
  if (!cobbleW) {
    poly = clipPolyHalfplane(poly, -1, 0, -(x0 + edgeInset));
    if (poly.length < 3) return [];
  }
  if (!cobbleE) {
    poly = clipPolyHalfplane(poly, 1, 0, x1 - edgeInset);
    if (poly.length < 3) return [];
  }

  // Smooth convex outer grass corner clipping matching `CORNER_FILLET_WORLD`
  const cN = (effAnyCoverMask8 & MASK8_N) !== 0;
  const cS = (effAnyCoverMask8 & MASK8_S) !== 0;
  const cW = (effAnyCoverMask8 & MASK8_W) !== 0;
  const cE = (effAnyCoverMask8 & MASK8_E) !== 0;
  const cNW = (effAnyCoverMask8 & MASK8_NW) !== 0;
  const cNE = (effAnyCoverMask8 & MASK8_NE) !== 0;
  const cSW = (effAnyCoverMask8 & MASK8_SW) !== 0;
  const cSE = (effAnyCoverMask8 & MASK8_SE) !== 0;

  const rArc = Math.max(0.06, CORNER_FILLET_WORLD - edgeInset * 1.15);

  if (!cN && !cW && !cNW) {
    const ax = x0 + CORNER_FILLET_WORLD;
    const az = z0 + CORNER_FILLET_WORLD;
    for (let i = 0; i < ROUND_CLIP_ANGLES.length; i += 1) {
      const nx = -ROUND_CLIP_ANGLES[i]![0];
      const nz = -ROUND_CLIP_ANGLES[i]![1];
      poly = clipPolyHalfplane(poly, nx, nz, nx * ax + nz * az + rArc);
      if (poly.length < 3) return [];
    }
  }
  if (!cN && !cE && !cNE) {
    const ax = x1 - CORNER_FILLET_WORLD;
    const az = z0 + CORNER_FILLET_WORLD;
    for (let i = 0; i < ROUND_CLIP_ANGLES.length; i += 1) {
      const nx = ROUND_CLIP_ANGLES[i]![0];
      const nz = -ROUND_CLIP_ANGLES[i]![1];
      poly = clipPolyHalfplane(poly, nx, nz, nx * ax + nz * az + rArc);
      if (poly.length < 3) return [];
    }
  }
  if (!cS && !cW && !cSW) {
    const ax = x0 + CORNER_FILLET_WORLD;
    const az = z1 - CORNER_FILLET_WORLD;
    for (let i = 0; i < ROUND_CLIP_ANGLES.length; i += 1) {
      const nx = -ROUND_CLIP_ANGLES[i]![0];
      const nz = ROUND_CLIP_ANGLES[i]![1];
      poly = clipPolyHalfplane(poly, nx, nz, nx * ax + nz * az + rArc);
      if (poly.length < 3) return [];
    }
  }
  if (!cS && !cE && !cSE) {
    const ax = x1 - CORNER_FILLET_WORLD;
    const az = z1 - CORNER_FILLET_WORLD;
    for (let i = 0; i < ROUND_CLIP_ANGLES.length; i += 1) {
      const nx = ROUND_CLIP_ANGLES[i]![0];
      const nz = ROUND_CLIP_ANGLES[i]![1];
      poly = clipPolyHalfplane(poly, nx, nz, nx * ax + nz * az + rArc);
      if (poly.length < 3) return [];
    }
  }

  // Concave diagonal inner-corner trims
  const invSqrt2 = Math.SQRT1_2;
  const cornerMargin = Math.max(0.008, edgeInset * 0.8);
  if (cobbleN && cobbleW && !cobbleNW) {
    poly = clipPolyHalfplane(
      poly,
      -invSqrt2,
      -invSqrt2,
      -invSqrt2 * x0 - invSqrt2 * z0 - cornerMargin,
    );
    if (poly.length < 3) return [];
  }
  if (cobbleN && cobbleE && !cobbleNE) {
    poly = clipPolyHalfplane(
      poly,
      invSqrt2,
      -invSqrt2,
      invSqrt2 * x1 - invSqrt2 * z0 - cornerMargin,
    );
    if (poly.length < 3) return [];
  }
  if (cobbleS && cobbleW && !cobbleSW) {
    poly = clipPolyHalfplane(
      poly,
      -invSqrt2,
      invSqrt2,
      -invSqrt2 * x0 + invSqrt2 * z1 - cornerMargin,
    );
    if (poly.length < 3) return [];
  }
  if (cobbleS && cobbleE && !cobbleSE) {
    poly = clipPolyHalfplane(
      poly,
      invSqrt2,
      invSqrt2,
      invSqrt2 * x1 + invSqrt2 * z1 - cornerMargin,
    );
    if (poly.length < 3) return [];
  }

  if (isExternalSeed) {
    if (cobbleN && !cobbleNW && !cobbleW) {
      poly = clipPolyHalfplane(poly, -1, 0, -(x0 + edgeInset));
      if (poly.length < 3) return [];
    }
    if (cobbleN && !cobbleNE && !cobbleE) {
      poly = clipPolyHalfplane(poly, 1, 0, x1 - edgeInset);
      if (poly.length < 3) return [];
    }
    if (cobbleS && !cobbleSW && !cobbleW) {
      poly = clipPolyHalfplane(poly, -1, 0, -(x0 + edgeInset));
      if (poly.length < 3) return [];
    }
    if (cobbleS && !cobbleSE && !cobbleE) {
      poly = clipPolyHalfplane(poly, 1, 0, x1 - edgeInset);
      if (poly.length < 3) return [];
    }
  }

  return poly;
}

/**
 * Computes distance in `[0, 0.5]` from world `(px, pz)` inside cell `(mr, mc)` to any shared
 * Dirt-neighbor edge (`dirtNeighborMask8`), returning `1.0` when not near a Dirt seam.
 */
function distanceToDirtSeam(
  px: number,
  pz: number,
  x0: number,
  z0: number,
  dirtMask8: number,
): number {
  if (dirtMask8 === 0) return 1.0;
  const x1 = x0 + CELL_WORLD_SIZE;
  const z1 = z0 + CELL_WORLD_SIZE;
  let d = 1.0;
  if ((dirtMask8 & MASK8_N) !== 0) d = Math.min(d, Math.max(0, pz - z0));
  if ((dirtMask8 & MASK8_S) !== 0) d = Math.min(d, Math.max(0, z1 - pz));
  if ((dirtMask8 & MASK8_W) !== 0) d = Math.min(d, Math.max(0, px - x0));
  if ((dirtMask8 & MASK8_E) !== 0) d = Math.min(d, Math.max(0, x1 - px));
  return d;
}

// ---------------------------------------------------------------------------
// 1. Dirt Path & Grouped Dirt Courtyard Builder (100% Rock-Free, Smooth & Organic!)
// ---------------------------------------------------------------------------

function appendDirtCell(
  roadBuf: GeometryBuffers,
  tuftBuf: GeometryBuffers,
  topo: RoadCellTopology,
  style: AdaptivePatternStyle,
  showMicroDetails: boolean,
  worldSeed: number,
): void {
  const subs = 6;
  const cols = subs + 1;
  const baseVert = roadBuf.positions.length / 3;
  const {
    row: mr,
    col: mc,
    effectiveAnyRoadMask8,
    meldMask8,
    cobbleNeighborMask8,
    role,
    plazaRadiusNorm,
  } = topo;
  const x0 = mc * CELL_WORLD_SIZE;
  const z0 = mr * CELL_WORLD_SIZE;
  const x1 = x0 + CELL_WORLD_SIZE;
  const z1 = z0 + CELL_WORLD_SIZE;

  const isPlaza = role === 'PLAZA_EDGE' || role === 'PLAZA_CORE';

  const cDeep =
    style === 'ORGANIC_WOODLAND'
      ? WOODLAND_DIRT_DEEP
      : style === 'GUILD_MEDALLION'
        ? GUILD_DIRT_DEEP
        : CLASSIC_DIRT_DEEP;
  const cMid =
    style === 'ORGANIC_WOODLAND'
      ? WOODLAND_DIRT_MID
      : style === 'GUILD_MEDALLION'
        ? GUILD_DIRT_MID
        : CLASSIC_DIRT_MID;
  const cWarm =
    style === 'ORGANIC_WOODLAND'
      ? WOODLAND_DIRT_WARM
      : style === 'GUILD_MEDALLION'
        ? GUILD_DIRT_WARM
        : CLASSIC_DIRT_WARM;
  const cSunCourt =
    style === 'ORGANIC_WOODLAND'
      ? WOODLAND_DIRT_SUN_COURT
      : style === 'GUILD_MEDALLION'
        ? GUILD_DIRT_SUN_COURT
        : CLASSIC_DIRT_SUN_COURT;
  const cBevel =
    style === 'ORGANIC_WOODLAND'
      ? WOODLAND_DIRT_BEVEL
      : style === 'GUILD_MEDALLION'
        ? GUILD_DIRT_BEVEL
        : CLASSIC_DIRT_BEVEL;
  const cCobbleMortar =
    style === 'ORGANIC_WOODLAND'
      ? WOODLAND_MOSS_BED_B
      : style === 'GUILD_MEDALLION'
        ? GUILD_MORTAR_A
        : CLASSIC_MORTAR_A;

  for (let rz = 0; rz <= subs; rz += 1) {
    const v = rz / subs;
    for (let cx = 0; cx <= subs; cx += 1) {
      const u = cx / subs;
      projectOrganicRoadVertex(
        x0,
        z0,
        u,
        v,
        effectiveAnyRoadMask8,
        meldMask8,
        worldSeed,
      );
      const { wx, wz, dGrass } = TMP_VERT_OUT;

      const taper = smoothstep(0.0, 0.14, dGrass);
      const targetBaseY = isPlaza ? DIRT_COURTYARD_Y : DIRT_BASE_Y;
      const y = DIRT_EDGE_Y + taper * (targetBaseY - DIRT_EDGE_Y);

      // Continuous multi-octave natural packed-loam mottling (zero harsh ruts or sharp lines)
      const broadNoise = regionValueNoise2D(wx, wz, 1.55, worldSeed ^ 0x29a7);
      const medNoise = clamp(
        0.5 +
          0.26 * Math.sin(wx * 2.15 + wz * 1.75) +
          0.18 * Math.cos(wx * 4.4 - wz * 3.6),
        0,
        1,
      );
      const blend = 0.58 * broadNoise + 0.42 * medNoise;

      if (blend < 0.5) {
        TMP_C1.copy(cDeep).lerp(cMid, blend * 2);
      } else {
        TMP_C1.copy(cMid).lerp(cWarm, (blend - 0.5) * 2);
      }

      if (isPlaza) {
        // Smart grouped dirt clearing pattern: warm sun-baked center court & sweeping soft soil drift
        const centerGlow = 1 - smoothstep(0.05, 0.92, plazaRadiusNorm);
        const drift = regionValueNoise2D(
          wx + Math.sin(wz * 1.3) * 0.25,
          wz - Math.cos(wx * 1.2) * 0.25,
          1.25,
          worldSeed ^ 0x4129b,
        );
        TMP_C1.lerp(cSunCourt, (0.24 + 0.36 * centerGlow) * (0.65 + 0.35 * drift));
      } else {
        // Soft sunlit trodden center crown flowing smoothly through straight trails, bends & junctions
        TMP_C1.lerp(cWarm, smoothstep(0.18, 0.85, dGrass) * 0.32);
      }

      // Smooth earth->mortar blend where Dirt meets Cobble
      if (cobbleNeighborMask8 !== 0) {
        let dCob = 1.0;
        if ((cobbleNeighborMask8 & MASK8_N) !== 0) dCob = Math.min(dCob, Math.max(0, wz - z0));
        if ((cobbleNeighborMask8 & MASK8_S) !== 0) dCob = Math.min(dCob, Math.max(0, z1 - wz));
        if ((cobbleNeighborMask8 & MASK8_W) !== 0) dCob = Math.min(dCob, Math.max(0, wx - x0));
        if ((cobbleNeighborMask8 & MASK8_E) !== 0) dCob = Math.min(dCob, Math.max(0, x1 - wx));
        if (dCob < 0.14) {
          const tCob = 1 - smoothstep(0.0, 0.14, dCob);
          TMP_C1.lerp(cCobbleMortar, tCob * 0.36);
        }
      }

      if (style === 'ORGANIC_WOODLAND') {
        const verge = (1 - smoothstep(0.03, 0.32, dGrass)) * taper;
        if (verge > 0.01) {
          TMP_C1.lerp(WOODLAND_MOSS_VERGE, verge * 0.36);
        }
      }

      const edgeBevel = 1 - smoothstep(0.0, 0.14, dGrass);
      if (edgeBevel > 0.001) {
        TMP_C1.lerp(cBevel, edgeBevel * 0.5);
      }

      pushVertex(
        roadBuf,
        wx,
        y,
        wz,
        0,
        1,
        0,
        TMP_C1,
        0.035 + edgeBevel * 0.11,
        0.045,
      );
    }
  }

  for (let rz = 0; rz < subs; rz += 1) {
    for (let cx = 0; cx < subs; cx += 1) {
      const a = baseVert + rz * cols + cx;
      const b = baseVert + (rz + 1) * cols + cx;
      const c = baseVert + (rz + 1) * cols + (cx + 1);
      const d = baseVert + rz * cols + (cx + 1);
      roadBuf.indices.push(a, b, c, a, c, d);
    }
  }

  // Optional tiny soft grass blades nibbling the outer meadow verge (ZERO rocks or pebbles!)
  if (!showMicroDetails) return;
  const coverMask = effectiveAnyRoadMask8 | meldMask8;
  const openN = (coverMask & MASK8_N) === 0;
  const openS = (coverMask & MASK8_S) === 0;
  const openW = (coverMask & MASK8_W) === 0;
  const openE = (coverMask & MASK8_E) === 0;
  if (
    (openN || openS || openW || openE) &&
    deterministicRegionUnit(5, 11, topo.patternSeed) <
      (style === 'ORGANIC_WOODLAND' ? 0.34 : 0.2)
  ) {
    const along =
      (0.28 + 0.44 * deterministicRegionUnit(6, 13, topo.patternSeed)) *
      CELL_WORLD_SIZE;
    let gx = x0 + 0.5 * CELL_WORLD_SIZE;
    let gz = z0 + 0.5 * CELL_WORLD_SIZE;
    if (openN) {
      gx = x0 + along;
      gz = z0 + 0.03;
    } else if (openS) {
      gx = x0 + along;
      gz = z1 - 0.03;
    } else if (openW) {
      gx = x0 + 0.03;
      gz = z0 + along;
    } else {
      gx = x1 - 0.03;
      gz = z0 + along;
    }
    appendGrassVergeSprout(tuftBuf, gx, DIRT_EDGE_Y + 0.002, gz, 0.85, topo.patternSeed);
  }
}

// ---------------------------------------------------------------------------
// 2. Simplified, Calm, Cohesive Cobblestone Builders
// ---------------------------------------------------------------------------

function appendCobbleMortarBed(
  buf: GeometryBuffers,
  topo: RoadCellTopology,
  style: AdaptivePatternStyle,
  worldSeed: number,
): void {
  const subs = 6;
  const cols = subs + 1;
  const baseVert = buf.positions.length / 3;
  const {
    row: mr,
    col: mc,
    effectiveAnyRoadMask8,
    meldMask8,
    dirtNeighborMask8,
  } = topo;
  const x0 = mc * CELL_WORLD_SIZE;
  const z0 = mr * CELL_WORLD_SIZE;

  const bedA =
    style === 'ORGANIC_WOODLAND'
      ? WOODLAND_MOSS_BED_A
      : style === 'GUILD_MEDALLION'
        ? GUILD_MORTAR_A
        : CLASSIC_MORTAR_A;
  const bedB =
    style === 'ORGANIC_WOODLAND'
      ? WOODLAND_MOSS_BED_B
      : style === 'GUILD_MEDALLION'
        ? GUILD_MORTAR_B
        : CLASSIC_MORTAR_B;
  const bevelCol =
    style === 'ORGANIC_WOODLAND'
      ? WOODLAND_MOSS_BEVEL
      : style === 'GUILD_MEDALLION'
        ? GUILD_MORTAR_BEVEL
        : CLASSIC_MORTAR_BEVEL;
  const dirtBlendCol =
    style === 'ORGANIC_WOODLAND'
      ? WOODLAND_DIRT_MID
      : style === 'GUILD_MEDALLION'
        ? GUILD_DIRT_MID
        : CLASSIC_DIRT_MID;

  for (let rz = 0; rz <= subs; rz += 1) {
    const v = rz / subs;
    for (let cx = 0; cx <= subs; cx += 1) {
      const u = cx / subs;
      projectOrganicRoadVertex(
        x0,
        z0,
        u,
        v,
        effectiveAnyRoadMask8,
        meldMask8,
        worldSeed,
      );
      const { wx, wz, dGrass } = TMP_VERT_OUT;

      const taper = smoothstep(0.0, 0.13, dGrass);
      const y = COBBLE_EDGE_Y + taper * (COBBLE_BASE_Y - COBBLE_EDGE_Y);

      const n = clamp(
        0.5 +
          0.28 * Math.sin(wx * 1.9 + wz * 1.5) +
          0.18 * Math.cos(wx * 4.1 - wz * 3.4),
        0,
        1,
      );
      TMP_C1.copy(bedA).lerp(bedB, n);

      // Seamless mortar -> packed-earth crossfade where Cobble meets Dirt
      if (dirtNeighborMask8 !== 0) {
        const dDirt = distanceToDirtSeam(wx, wz, x0, z0, dirtNeighborMask8);
        if (dDirt < 0.24) {
          const tDirt = 1 - smoothstep(0.0, 0.24, dDirt);
          TMP_C1.lerp(dirtBlendCol, tDirt * 0.72);
        }
      }

      const edgeBevel = 1 - smoothstep(0.0, 0.12, dGrass);
      if (edgeBevel > 0.001) {
        TMP_C1.lerp(bevelCol, edgeBevel * 0.45);
      }

      pushVertex(buf, wx, y, wz, 0, 1, 0, TMP_C1, 0.05 + edgeBevel * 0.1, 0.05);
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

/**
 * Unified, simplified, calm rounded cushion-stones (`STORYBOOK_CLASSIC` & `ORGANIC_WOODLAND`)
 * flowing continuously with ONE cohesive scale across lanes, bends, and plazas!
 * - Zero noisy curb frames, zero abrupt brick->Voronoi scale jumps, zero spiky polygons.
 * - Softly feathers stone size & relief where Cobble transitions into Dirt.
 * - Gently warms grouped plazas (`isPlaza`) toward a sunlit central court harmony.
 */
function appendSimplifiedCushionCobbles(
  buf: GeometryBuffers,
  topo: RoadCellTopology,
  style: AdaptivePatternStyle,
  cobbleLookup: (r: number, c: number) => boolean,
): void {
  const {
    row: mr,
    col: mc,
    effectiveSameKindMask8,
    effectiveAnyRoadMask8,
    meldMask8,
    dirtNeighborMask8,
    role,
    plazaRadiusNorm,
    centroidRow,
    centroidCol,
  } = topo;
  const x0 = mc * CELL_WORLD_SIZE;
  const z0 = mr * CELL_WORLD_SIZE;
  const x1 = x0 + CELL_WORLD_SIZE;
  const z1 = z0 + CELL_WORLD_SIZE;
  const isPlaza = role === 'PLAZA_EDGE' || role === 'PLAZA_CORE';
  const coverMask8 = effectiveAnyRoadMask8 | meldMask8;

  const isWoodland = style === 'ORGANIC_WOODLAND';
  const spacing = isWoodland ? 0.40 : 0.375;
  const jitter = isWoodland ? 0.235 : 0.23;
  const inset = isWoodland ? 0.022 : 0.014;
  const chamferRatio = isWoodland ? 0.28 : 0.20;
  const edgeInset = isWoodland ? 0.024 : 0.018;
  const salt = isWoodland ? 3719 : 1932;
  const minArea = spacing * spacing * 0.1;
  const palette = isWoodland ? WOODLAND_COBBLE_PALETTE : CLASSIC_COBBLE_PALETTE;

  const centerX = (centroidCol + 0.5) * CELL_WORLD_SIZE;
  const centerZ = (centroidRow + 0.5) * CELL_WORLD_SIZE;

  const gx0 = Math.floor(x0 / spacing) - 2;
  const gx1 = Math.ceil(x1 / spacing) + 2;
  const gz0 = Math.floor(z0 / spacing) - 2;
  const gz1 = Math.ceil(z1 / spacing) + 2;

  for (let gz = gz0; gz <= gz1; gz += 1) {
    for (let gx = gx0; gx <= gx1; gx += 1) {
      const seed = voronoiSeedPos(gx, gz, spacing, jitter, salt);
      const px = seed.x;
      const pz = seed.z;
      const seedCol = Math.floor(px / CELL_WORLD_SIZE);
      const seedRow = Math.floor(pz / CELL_WORLD_SIZE);

      const isInternal = seedRow === mr && seedCol === mc;
      if (!isInternal) {
        if (Math.abs(seedRow - mr) > 1 || Math.abs(seedCol - mc) > 1) continue;
        if (seedRow >= 0 && seedCol >= 0 && cobbleLookup(seedRow, seedCol)) {
          continue;
        }
        if (
          px < x0 - spacing ||
          px > x1 + spacing ||
          pz < z0 - spacing ||
          pz > z1 + spacing
        ) {
          continue;
        }
        if (
          !isOwnedExternalCobbleSeed(
            px,
            pz,
            seedRow,
            seedCol,
            mr,
            mc,
            cobbleLookup,
          )
        ) {
          continue;
        }
      }

      let poly = computeVoronoiPoly(gx, gz, px, pz, spacing, jitter, inset, salt);
      if (poly.length < 3) continue;

      poly = softenConvexPolygonCorners(poly, chamferRatio);

      // Gentle cushion tuck for Woodland river stones & soft Dirt<->Cobble threshold feathering
      let stoneScale = isWoodland ? 0.92 : 1.0;
      let reliefScale = 1.0;
      if (dirtNeighborMask8 !== 0) {
        const dDirt = distanceToDirtSeam(px, pz, x0, z0, dirtNeighborMask8);
        if (dDirt < 0.24) {
          const feather = smoothstep(0.02, 0.24, dDirt);
          stoneScale *= 0.8 + 0.2 * feather;
          reliefScale *= 0.55 + 0.45 * feather;
        }
      }
      if (stoneScale < 0.995) {
        poly = scalePolygonAroundCentroid(poly, stoneScale);
      }

      poly = clipStoneAgainstOrganicCobbleBounds(
        poly,
        mr,
        mc,
        effectiveSameKindMask8,
        coverMask8,
        edgeInset,
        !isInternal,
      );
      if (poly.length < 3 || Math.abs(polygonSignedAreaXZ(poly)) < minArea) {
        continue;
      }

      const hCol = voronoiHash(gx, gz, salt + 71);
      const hHt = voronoiHash(gx, gz, salt + 97);
      const baseStone =
        palette[Math.floor(hCol * palette.length) % palette.length]!;
      TMP_C2.copy(baseStone);

      // Calm, smart grouped-plaza tonal harmony: subtle warm sunlit court center & soft ring
      if (isPlaza && !isWoodland) {
        const rWorld = Math.hypot(px - centerX, pz - centerZ);
        const centerWarmth = 1 - smoothstep(0.0, 0.85, plazaRadiusNorm);
        const subtleRing = Math.exp(-Math.pow((rWorld - 0.95) / 0.32, 2));
        TMP_C2.lerp(CLASSIC_COURT_CENTER_TINT, centerWarmth * 0.42);
        TMP_C2.lerp(CLASSIC_COURT_RING_TINT, subtleRing * 0.28);
      } else if (isPlaza && isWoodland) {
        const centerWarmth = 1 - smoothstep(0.0, 0.85, plazaRadiusNorm);
        TMP_C2.lerp(CLASSIC_COURT_CENTER_TINT, centerWarmth * 0.26);
      }

      const topY =
        COBBLE_BASE_Y + 0.0044 * (0.82 + hHt * 0.36) * reliefScale;
      appendExtrudedPolygon(
        buf,
        poly,
        topY,
        COBBLE_EDGE_Y + 0.001,
        TMP_C2,
        isWoodland ? 0.24 : 0.17,
        isWoodland ? 0.13 : 0.09,
        0.025,
        0.88,
      );
    }
  }
}

/**
 * Simplified large dressed ashlar slabs (`GUILD_MEDALLION` lanes) — clean, calm `0.34u x 0.24u`
 * running-bond limestone pavers instead of high-frequency tiny bricks.
 */
function appendSimplifiedGuildAshlarSlabs(
  buf: GeometryBuffers,
  topo: RoadCellTopology,
  cobbleLookup: (r: number, c: number) => boolean,
): void {
  const {
    row: mr,
    col: mc,
    effectiveSameKindMask8,
    effectiveAnyRoadMask8,
    meldMask8,
    dirtNeighborMask8,
  } = topo;
  const x0 = mc * CELL_WORLD_SIZE;
  const z0 = mr * CELL_WORLD_SIZE;
  const x1 = x0 + CELL_WORLD_SIZE;
  const z1 = z0 + CELL_WORLD_SIZE;
  const coverMask8 = effectiveAnyRoadMask8 | meldMask8;
  const edgeInset = 0.018;

  const horizontal = Math.abs(topo.flowX) >= Math.abs(topo.flowZ);
  const ux = horizontal ? 1 : 0;
  const uz = horizontal ? 0 : 1;
  const slabLen = 0.34;
  const courseWid = 0.245;

  const sMin = (horizontal ? x0 : z0) - slabLen;
  const sMax = (horizontal ? x1 : z1) + slabLen;
  const tMin = (horizontal ? z0 : x0) - courseWid;
  const tMax = (horizontal ? z1 : x1) + courseWid;

  const tIdx0 = Math.floor(tMin / courseWid);
  const tIdx1 = Math.ceil(tMax / courseWid);

  for (let ti = tIdx0; ti <= tIdx1; ti += 1) {
    const tCenter = (ti + 0.5) * courseWid;
    const shift = (ti & 1) !== 0 ? 0.5 * slabLen : 0;
    const sIdx0 = Math.floor((sMin - shift) / slabLen);
    const sIdx1 = Math.ceil((sMax - shift) / slabLen);

    for (let si = sIdx0; si <= sIdx1; si += 1) {
      const sCenter = (si + 0.5) * slabLen + shift;
      const cx = horizontal ? sCenter : tCenter;
      const cz = horizontal ? tCenter : sCenter;

      const ownerCol = Math.floor(cx / CELL_WORLD_SIZE);
      const ownerRow = Math.floor(cz / CELL_WORLD_SIZE);
      const isInternal = ownerRow === mr && ownerCol === mc;
      if (!isInternal) {
        if (Math.abs(ownerRow - mr) > 1 || Math.abs(ownerCol - mc) > 1) continue;
        if (ownerRow >= 0 && ownerCol >= 0 && cobbleLookup(ownerRow, ownerCol)) {
          continue;
        }
        if (!isOwnedExternalCobbleSeed(cx, cz, ownerRow, ownerCol, mr, mc, cobbleLookup)) {
          continue;
        }
      }

      let feather = 1.0;
      if (dirtNeighborMask8 !== 0) {
        const dDirt = distanceToDirtSeam(cx, cz, x0, z0, dirtNeighborMask8);
        if (dDirt < 0.24) {
          feather = 0.82 + 0.18 * smoothstep(0.02, 0.24, dDirt);
        }
      }

      let poly = makeBoxPoly(
        cx,
        cz,
        slabLen * 0.465 * feather,
        courseWid * 0.455 * feather,
        ux,
        uz,
      );
      poly = softenConvexPolygonCorners(poly, 0.14);
      poly = clipStoneAgainstOrganicCobbleBounds(
        poly,
        mr,
        mc,
        effectiveSameKindMask8,
        coverMask8,
        edgeInset,
        !isInternal,
      );
      if (poly.length < 3 || Math.abs(polygonSignedAreaXZ(poly)) < 0.004) continue;

      const hA = deterministicRegionUnit(ti, si, 1871);
      const baseCol =
        GUILD_SLAB_PALETTE[
          Math.floor(hA * GUILD_SLAB_PALETTE.length) % GUILD_SLAB_PALETTE.length
        ]!;
      appendExtrudedPolygon(
        buf,
        poly,
        COBBLE_BASE_Y + 0.0042 + hA * 0.001,
        COBBLE_EDGE_Y + 0.001,
        baseCol,
        0.15,
        0.1,
        0.025,
        0.88,
      );
    }
  }
}

/**
 * Simplified, calm concentric courtyard rings (`GUILD_MEDALLION` plazas) — wide, clean,
 * low-contrast cream-limestone & warm-sandstone rings centered around `(centroidCol, centroidRow)`.
 */
function appendSimplifiedGuildCourtyardStones(
  buf: GeometryBuffers,
  topo: RoadCellTopology,
  cobbleLookup: (r: number, c: number) => boolean,
): void {
  const {
    row: mr,
    col: mc,
    effectiveSameKindMask8,
    effectiveAnyRoadMask8,
    meldMask8,
    centroidRow,
    centroidCol,
  } = topo;
  const x0 = mc * CELL_WORLD_SIZE;
  const z0 = mr * CELL_WORLD_SIZE;
  const x1 = x0 + CELL_WORLD_SIZE;
  const z1 = z0 + CELL_WORLD_SIZE;
  const coverMask8 = effectiveAnyRoadMask8 | meldMask8;
  const edgeInset = 0.018;

  const centerX = (centroidCol + 0.5) * CELL_WORLD_SIZE;
  const centerZ = (centroidRow + 0.5) * CELL_WORLD_SIZE;

  const coreR = 0.28;
  const ringWidth = 0.35;
  const radialGap = 0.012;

  const centerOwnerCol = Math.floor(centerX / CELL_WORLD_SIZE);
  const centerOwnerRow = Math.floor(centerZ / CELL_WORLD_SIZE);
  const ownsCenter =
    (centerOwnerRow === mr && centerOwnerCol === mc) ||
    (!cobbleLookup(centerOwnerRow, centerOwnerCol) &&
      isOwnedExternalCobbleSeed(
        centerX,
        centerZ,
        centerOwnerRow,
        centerOwnerCol,
        mr,
        mc,
        cobbleLookup,
      ));

  if (ownsCenter) {
    let centerStone = makeNGonPoly(centerX, centerZ, coreR - 0.01, coreR - 0.01, 8, Math.PI / 8);
    centerStone = clipStoneAgainstOrganicCobbleBounds(
      centerStone,
      mr,
      mc,
      effectiveSameKindMask8,
      coverMask8,
      edgeInset,
      false,
    );
    if (centerStone.length >= 3) {
      appendExtrudedPolygon(
        buf,
        centerStone,
        COBBLE_BASE_Y + 0.0056,
        COBBLE_EDGE_Y + 0.001,
        GUILD_LIMESTONE_CREAM,
        0.16,
        0.13,
        0.025,
        0.88,
      );
    }
  }

  const nearX = clamp(centerX, x0 - ringWidth, x1 + ringWidth);
  const nearZ = clamp(centerZ, z0 - ringWidth, z1 + ringWidth);
  const minDist = Math.hypot(nearX - centerX, nearZ - centerZ);
  const farX = Math.abs(x0 - centerX) > Math.abs(x1 - centerX) ? x0 - ringWidth : x1 + ringWidth;
  const farZ = Math.abs(z0 - centerZ) > Math.abs(z1 - centerZ) ? z0 - ringWidth : z1 + ringWidth;
  const maxDist = Math.hypot(farX - centerX, farZ - centerZ);

  const ringStart = Math.max(0, Math.floor((minDist - coreR) / ringWidth) - 1);
  const ringEnd = Math.max(0, Math.ceil((maxDist - coreR) / ringWidth));

  for (let ringIdx = ringStart; ringIdx <= ringEnd; ringIdx += 1) {
    const r0 = coreR + ringIdx * ringWidth + radialGap;
    const r1 = coreR + (ringIdx + 1) * ringWidth - radialGap;
    const midR = 0.5 * (r0 + r1);

    const wedges = ringIdx === 0 ? 8 : ringIdx === 1 ? 16 : 8 * Math.min(6, ringIdx + 1);
    const stepAngle = (Math.PI * 2) / wedges;
    const halfGapAngle = Math.min(stepAngle * 0.1, 0.012 / Math.max(0.28, midR));
    const baseOffset = -0.5 * stepAngle;

    for (let wIdx = 0; wIdx < wedges; wIdx += 1) {
      const a0 = baseOffset + wIdx * stepAngle + halfGapAngle;
      const a1 = baseOffset + (wIdx + 1) * stepAngle - halfGapAngle;
      const aMid = 0.5 * (a0 + a1);
      const sx = centerX + Math.cos(aMid) * midR;
      const sz = centerZ + Math.sin(aMid) * midR;

      const ownerCol = Math.floor(sx / CELL_WORLD_SIZE);
      const ownerRow = Math.floor(sz / CELL_WORLD_SIZE);
      const isInternal = ownerRow === mr && ownerCol === mc;
      if (!isInternal) {
        if (Math.abs(ownerRow - mr) > 1 || Math.abs(ownerCol - mc) > 1) continue;
        if (ownerRow >= 0 && ownerCol >= 0 && cobbleLookup(ownerRow, ownerCol)) {
          continue;
        }
        if (
          sx < x0 - ringWidth ||
          sx > x1 + ringWidth ||
          sz < z0 - ringWidth ||
          sz > z1 + ringWidth
        ) {
          continue;
        }
        if (
          !isOwnedExternalCobbleSeed(
            sx,
            sz,
            ownerRow,
            ownerCol,
            mr,
            mc,
            cobbleLookup,
          )
        ) {
          continue;
        }
      }

      let poly: Vec2[] = [
        { x: centerX + Math.cos(a0) * r0, z: centerZ + Math.sin(a0) * r0 },
        { x: centerX + Math.cos(a0) * r1, z: centerZ + Math.sin(a0) * r1 },
        { x: centerX + Math.cos(a1) * r1, z: centerZ + Math.sin(a1) * r1 },
        { x: centerX + Math.cos(a1) * r0, z: centerZ + Math.sin(a1) * r0 },
      ];
      poly = softenConvexPolygonCorners(poly, 0.14);
      poly = clipStoneAgainstOrganicCobbleBounds(
        poly,
        mr,
        mc,
        effectiveSameKindMask8,
        coverMask8,
        edgeInset,
        !isInternal,
      );
      if (poly.length < 3 || Math.abs(polygonSignedAreaXZ(poly)) < 0.0035) {
        continue;
      }

      const compassStride = wedges / 8;
      const isCardinalRay =
        ringIdx <= 2 &&
        wIdx % compassStride === 0 &&
        (Math.round(wIdx / compassStride) & 1) === 0;

      const hVar = deterministicRegionUnit(ringIdx, wIdx, 7919);
      if (isCardinalRay) {
        TMP_C2.copy(GUILD_SLATE_ACCENT).lerp(GUILD_LIMESTONE_CREAM, 0.35);
      } else if ((ringIdx & 1) === 0) {
        TMP_C2.copy(GUILD_LIMESTONE_CREAM).lerp(GUILD_LIMESTONE_SOFT, hVar * 0.45);
      } else {
        TMP_C2.copy(GUILD_SANDSTONE_WARM).lerp(GUILD_LIMESTONE_CREAM, 0.35 + hVar * 0.25);
      }

      appendExtrudedPolygon(
        buf,
        poly,
        COBBLE_BASE_Y + 0.0046 + hVar * 0.0008,
        COBBLE_EDGE_Y + 0.001,
        TMP_C2,
        0.15,
        0.11,
        0.025,
        0.88,
      );
    }
  }
}

function appendCobbleCell(
  roadBuf: GeometryBuffers,
  tuftBuf: GeometryBuffers,
  topo: RoadCellTopology,
  style: AdaptivePatternStyle,
  showMicroDetails: boolean,
  worldSeed: number,
  cobbleLookup: (r: number, c: number) => boolean,
): void {
  appendCobbleMortarBed(roadBuf, topo, style, worldSeed);

  const { row: mr, col: mc, effectiveAnyRoadMask8, meldMask8, role } = topo;
  const isPlaza = role === 'PLAZA_EDGE' || role === 'PLAZA_CORE';
  const coverMask = effectiveAnyRoadMask8 | meldMask8;
  const touchesOpenGrass = (coverMask & 0x0f) !== 0x0f;

  if (style === 'STORYBOOK_CLASSIC' || style === 'ORGANIC_WOODLAND') {
    appendSimplifiedCushionCobbles(roadBuf, topo, style, cobbleLookup);

    if (
      showMicroDetails &&
      style === 'ORGANIC_WOODLAND' &&
      touchesOpenGrass &&
      deterministicRegionUnit(17, 43, topo.patternSeed) < 0.36
    ) {
      const x0 = mc * CELL_WORLD_SIZE;
      const z0 = mr * CELL_WORLD_SIZE;
      const fx =
        x0 +
        (0.25 + 0.5 * deterministicRegionUnit(19, 47, topo.patternSeed)) *
          CELL_WORLD_SIZE;
      const fz =
        z0 +
        (0.25 + 0.5 * deterministicRegionUnit(23, 53, topo.patternSeed)) *
          CELL_WORLD_SIZE;
      appendCloverCluster(
        tuftBuf,
        fx,
        COBBLE_BASE_Y + 0.0015,
        fz,
        0.82,
        topo.patternSeed,
      );
    }
  } else {
    if (isPlaza) {
      appendSimplifiedGuildCourtyardStones(roadBuf, topo, cobbleLookup);
    } else {
      appendSimplifiedGuildAshlarSlabs(roadBuf, topo, cobbleLookup);
    }
  }
}

// ---------------------------------------------------------------------------
// 3. Smarter Emergent Grouped Terrain Carpets & Rock-Free Natural Flora
// ---------------------------------------------------------------------------

const ZONE_NEIGHBOR_COLORS: readonly THREE.Color[] = [
  new THREE.Color(),
  new THREE.Color(),
  new THREE.Color(),
  new THREE.Color(),
  new THREE.Color(),
  new THREE.Color(),
  new THREE.Color(),
  new THREE.Color(),
  new THREE.Color(),
];
const ZONE_NEIGHBOR_WEIGHTS = new Float32Array(9);

function evaluateCellZoneColor(
  rr: number,
  cc: number,
  info: NaturalCellZoneInfo | undefined,
  style: AdaptivePatternStyle,
  worldSeed: number,
  gridRows: number,
  gridCols: number,
  useLiveIslandMeadow: boolean,
  terrainHeightAt: ((wx: number, wz: number) => number) | undefined,
  out: THREE.Color,
): number {
  const wx = (cc + 0.5) * CELL_WORLD_SIZE;
  const wz = (rr + 0.5) * CELL_WORLD_SIZE;
  sampleBaseMeadowColor(wx, wz, gridRows, gridCols, useLiveIslandMeadow, out);

  if (!info || info.zone === 'NONE' || info.intensity <= 0.001) {
    return 0;
  }

  const baseY = terrainHeightAt ? terrainHeightAt(wx, wz) : 0;
  if (baseY < -0.045) {
    return 0;
  }

  const n = regionValueNoise2D(wx, wz, 1.65, worldSeed ^ 0x67b1);
  let effIntensity =
    baseY < -0.005
      ? info.intensity * smoothstep(-0.045, -0.005, baseY)
      : info.intensity;

  switch (info.zone) {
    case 'PONDSIDE_BANK': {
      // Fresh emerald-mint shoreline grass with subtle sunlit sandy-green water rim (no muddy silt!)
      const rimT = smoothstep(0.68, 0.98, info.intensity);
      TMP_C3.copy(ZONE_PONDSIDE_MINT).lerp(ZONE_PONDSIDE_SHORE, rimT * 0.48 + n * 0.16);
      effIntensity *= 0.72;
      break;
    }

    case 'WOODLAND_GROVE': {
      // Cool shaded emerald forest-moss pooling smoothly between grouped trees
      TMP_C3.copy(ZONE_GROVE_MOSS).lerp(ZONE_GROVE_CANOPY, n * 0.52);
      effIntensity *= style === 'ORGANIC_WOODLAND' ? 0.88 : 0.76;
      break;
    }

    case 'ENCLOSED_GARDEN': {
      // Grouped fenced enclosure intelligence: lush clover perimeter border + subtle striped orchard lawn!
      const touchesFence = info.enclosureWallMask8 !== 0;
      const angle = ((info.clusterId * 37 + worldSeed) % 4) * (Math.PI * 0.25) + 0.42;
      const proj = wx * Math.cos(angle) + wz * Math.sin(angle);
      const lawnStripe = 0.5 + 0.5 * Math.sin(proj * 3.6);
      TMP_C3.copy(ZONE_GARDEN_STRIPE_A).lerp(ZONE_GARDEN_STRIPE_B, lawnStripe * 0.75 + n * 0.2);
      if (touchesFence) {
        TMP_C3.lerp(ZONE_GARDEN_BORDER, 0.52);
      }
      effIntensity *= 0.84;
      break;
    }

    case 'HOMESTEAD_VERGE': {
      // Fresh, tidy sunlit cottage-yard turf (never muddy brown!)
      TMP_C3.copy(ZONE_HOMESTEAD_CLOVER).lerp(ZONE_HOMESTEAD_LAWN, 0.45 + n * 0.45);
      effIntensity *= 0.46;
      break;
    }

    case 'WILDFLOWER_GLADE': {
      // Cohesive drifting sunlit meadow ribbons across grouped open fields (leaving ~80% calm pure grass!)
      const ribbon = regionValueNoise2D(
        wx * 0.68 + Math.sin(wz * 0.5) * 0.6,
        wz * 0.68 - Math.cos(wx * 0.5) * 0.6,
        2.1,
        worldSeed ^ 0x92f1,
      );
      const inRibbon = smoothstep(0.56, 0.78, ribbon);
      TMP_C3.copy(ZONE_GLADE_SUNLIT).lerp(ZONE_GLADE_RIBBON, inRibbon);
      effIntensity *= 0.16 + 0.34 * inRibbon;
      break;
    }

    default:
      return 0;
  }

  out.lerp(TMP_C3, clamp(effIntensity, 0, 0.88));
  return clamp(effIntensity, 0, 1);
}

function appendNaturalZoneCarpetCell(
  zoneBuf: GeometryBuffers,
  mr: number,
  mc: number,
  naturalZones: ReadonlyMap<number, NaturalCellZoneInfo>,
  style: AdaptivePatternStyle,
  worldSeed: number,
  gridRows: number,
  gridCols: number,
  useLiveIslandMeadow: boolean,
  terrainHeightAt?: (wx: number, wz: number) => number,
): void {
  let maxLocalIntensity = 0;
  let slot = 0;

  for (let dr = -1; dr <= 1; dr += 1) {
    for (let dc = -1; dc <= 1; dc += 1) {
      const rr = mr + dr;
      const cc = mc + dc;
      const info =
        rr >= 0 && cc >= 0 ? naturalZones.get(packMicroKey(rr, cc)) : undefined;
      const c = ZONE_NEIGHBOR_COLORS[slot]!;
      const w = evaluateCellZoneColor(
        rr,
        cc,
        info,
        style,
        worldSeed,
        gridRows,
        gridCols,
        useLiveIslandMeadow,
        terrainHeightAt,
        c,
      );
      if (w > maxLocalIntensity) maxLocalIntensity = w;
      ZONE_NEIGHBOR_WEIGHTS[slot] = w;
      slot += 1;
    }
  }

  if (maxLocalIntensity <= 0.002) return;

  const x0 = mc * CELL_WORLD_SIZE;
  const z0 = mr * CELL_WORLD_SIZE;
  const baseVert = zoneBuf.positions.length / 3;

  const sampleBlend = (
    indices: readonly number[],
    outCol: THREE.Color,
  ): number => {
    let rAcc = 0;
    let gAcc = 0;
    let bAcc = 0;
    let wAcc = 0;
    const inv = 1 / indices.length;
    for (let i = 0; i < indices.length; i += 1) {
      const k = indices[i]!;
      const col = ZONE_NEIGHBOR_COLORS[k]!;
      rAcc += col.r;
      gAcc += col.g;
      bAcc += col.b;
      wAcc += ZONE_NEIGHBOR_WEIGHTS[k]!;
    }
    outCol.setRGB(rAcc * inv, gAcc * inv, bAcc * inv);
    return wAcc * inv;
  };

  const VERT_SAMPLES: readonly (readonly number[])[] = [
    [0, 1, 3, 4],
    [1, 4],
    [1, 2, 4, 5],
    [3, 4],
    [4],
    [4, 5],
    [3, 4, 6, 7],
    [4, 7],
    [4, 5, 7, 8],
  ];

  for (let rz = 0; rz <= 2; rz += 1) {
    const wz = z0 + rz * 0.5 * CELL_WORLD_SIZE;
    for (let cx = 0; cx <= 2; cx += 1) {
      const wx = x0 + cx * 0.5 * CELL_WORLD_SIZE;
      const samples = VERT_SAMPLES[rz * 3 + cx]!;
      const w = sampleBlend(samples, TMP_C1);
      const groundY = terrainHeightAt ? terrainHeightAt(wx, wz) : 0;
      const y =
        groundY +
        ZONE_CARPET_EDGE_Y +
        smoothstep(0.0, 0.45, w) * (ZONE_CARPET_PEAK_Y - ZONE_CARPET_EDGE_Y);
      pushVertex(zoneBuf, wx, y, wz, 0, 1, 0, TMP_C1, 0.03, 0.02);
    }
  }

  for (let rz = 0; rz < 2; rz += 1) {
    for (let cx = 0; cx < 2; cx += 1) {
      const a = baseVert + rz * 3 + cx;
      const b = baseVert + (rz + 1) * 3 + cx;
      const c = baseVert + (rz + 1) * 3 + (cx + 1);
      const d = baseVert + rz * 3 + (cx + 1);
      zoneBuf.indices.push(a, b, c, a, c, d);
    }
  }
}

function appendNaturalZoneMicroDetails(
  tuftBuf: GeometryBuffers,
  info: NaturalCellZoneInfo,
  style: AdaptivePatternStyle,
  worldSeed: number,
  isTreeTrunkOrObstacleCell: boolean,
  terrainHeightAt?: (wx: number, wz: number) => number,
): void {
  const {
    row: mr,
    col: mc,
    zone,
    intensity,
    interiorDepth,
    enclosureWallMask8,
    patternSeed,
  } = info;
  const x0 = mc * CELL_WORLD_SIZE;
  const z0 = mr * CELL_WORLD_SIZE;
  const h0 = deterministicRegionUnit(1, 2, patternSeed);
  const h1 = deterministicRegionUnit(3, 4, patternSeed);
  const h2 = deterministicRegionUnit(5, 6, patternSeed);
  const lushMult = style === 'ORGANIC_WOODLAND' ? 1.2 : 1.0;

  let px = x0 + (0.2 + 0.6 * h1) * CELL_WORLD_SIZE;
  let pz = z0 + (0.2 + 0.6 * h2) * CELL_WORLD_SIZE;
  const groundY = terrainHeightAt ? terrainHeightAt(px, pz) : 0;
  if (groundY < -0.025) return;
  const baseY = groundY + ZONE_CARPET_PEAK_Y;

  switch (zone) {
    case 'PONDSIDE_BANK': {
      if (isTreeTrunkOrObstacleCell) break;
      // Soft swaying waterside sedge/reed tufts tucked close to the shoreline (zero rocks!)
      if (intensity >= 0.52 && h0 < 0.52 * intensity * lushMult) {
        for (let b = 0; b < 3; b += 1) {
          const ang = (b / 3) * Math.PI * 2 + h0 * 3.1;
          appendDoubleSidedBlade(
            tuftBuf,
            px,
            baseY,
            pz,
            Math.cos(ang),
            Math.sin(ang),
            0.036,
            0.105 + 0.048 * intensity,
            0.042,
            SEDGE_BLADE_A,
            SEDGE_BLADE_B,
            0.026,
          );
        }
      }
      break;
    }

    case 'WOODLAND_GROVE': {
      if (isTreeTrunkOrObstacleCell) break;
      if (h0 < (0.28 + 0.38 * intensity) * lushMult) {
        const mrRad = 0.056 + 0.034 * intensity;
        appendLowPolyDome(
          tuftBuf,
          px,
          baseY,
          pz,
          mrRad,
          mrRad * 0.85,
          0.025 + 0.014 * intensity,
          6,
          h1 * Math.PI,
          MOSS_CUSHION_B,
          MOSS_CUSHION_A,
          0.002,
        );
      } else if (h0 < (0.54 + 0.34 * intensity) * lushMult) {
        appendFernSprout(
          tuftBuf,
          px,
          baseY,
          pz,
          0.92 + 0.36 * intensity,
          patternSeed,
        );
      }
      break;
    }

    case 'ENCLOSED_GARDEN': {
      if (isTreeTrunkOrObstacleCell) break;
      // Smart perimeter garden beds hugging the inside of fences/walls, leaving inner lawn tidy!
      const touchesCardinalWall = (enclosureWallMask8 & 0x0f) !== 0;
      if (touchesCardinalWall) {
        if ((enclosureWallMask8 & MASK8_N) !== 0) pz = z0 + 0.22 * CELL_WORLD_SIZE;
        else if ((enclosureWallMask8 & MASK8_S) !== 0) pz = z0 + 0.78 * CELL_WORLD_SIZE;
        if ((enclosureWallMask8 & MASK8_W) !== 0) px = x0 + 0.22 * CELL_WORLD_SIZE;
        else if ((enclosureWallMask8 & MASK8_E) !== 0) px = x0 + 0.78 * CELL_WORLD_SIZE;
        const wallGroundY = terrainHeightAt ? terrainHeightAt(px, pz) : 0;
        if (wallGroundY < -0.025) break;
        const wallBaseY = wallGroundY + ZONE_CARPET_PEAK_Y;

        if (h0 < 0.82) {
          appendCloverCluster(tuftBuf, px, wallBaseY, pz, 1.15, patternSeed);
        }
        if (deterministicRegionUnit(15, 16, patternSeed) < 0.74) {
          const pick = deterministicRegionUnit(17, 18, patternSeed);
          const bloomCol =
            pick < 0.38
              ? FLOWER_BUTTERCUP
              : pick < 0.72
                ? FLOWER_DAISY
                : pick < 0.88
                  ? FLOWER_LAVENDER
                  : FLOWER_SOFT_ROSE;
          appendWildflowerTuft(
            tuftBuf,
            px + (h2 - 0.5) * 0.08,
            wallBaseY,
            pz + (h1 - 0.5) * 0.08,
            1.16,
            bloomCol,
            patternSeed ^ 0x55a,
          );
        }
      } else if (interiorDepth >= 2 && h0 < 0.22) {
        appendCloverCluster(tuftBuf, px, baseY, pz, 0.92, patternSeed);
      }
      break;
    }

    case 'HOMESTEAD_VERGE': {
      if (isTreeTrunkOrObstacleCell) break;
      if (h0 < 0.24 * intensity) {
        appendCloverCluster(tuftBuf, px, baseY, pz, 0.9, patternSeed);
        if (h1 < 0.45) {
          appendWildflowerTuft(
            tuftBuf,
            px + 0.03,
            baseY,
            pz - 0.02,
            0.88,
            FLOWER_DAISY,
            patternSeed ^ 0x31c,
          );
        }
      }
      break;
    }

    case 'WILDFLOWER_GLADE': {
      if (isTreeTrunkOrObstacleCell) break;
      // Group blossoms strictly inside cohesive drifting meadow ribbons (no red measles across lawn!)
      const ribbonField = regionValueNoise2D(
        px * 0.68 + Math.sin(pz * 0.5) * 0.6,
        pz * 0.68 - Math.cos(px * 0.5) * 0.6,
        2.1,
        worldSeed ^ 0x92f1,
      );
      if (ribbonField > 0.59 && h0 < (0.36 + 0.42 * intensity) * lushMult) {
        const hueField = regionValueNoise2D(
          px * 0.5 + 11.3,
          pz * 0.5 - 7.9,
          2.4,
          worldSeed ^ 0x33c7,
        );
        const petalCol =
          hueField < 0.48
            ? FLOWER_BUTTERCUP
            : hueField < 0.86
              ? FLOWER_DAISY
              : FLOWER_LAVENDER;
        appendWildflowerTuft(
          tuftBuf,
          px,
          baseY,
          pz,
          1.05 + 0.28 * intensity,
          petalCol,
          patternSeed,
        );
      } else if (ribbonField > 0.54 && h0 < 0.18 * intensity) {
        appendCloverCluster(tuftBuf, px, baseY, pz, 0.92, patternSeed);
      }
      break;
    }

    default:
      break;
  }
}

// ---------------------------------------------------------------------------
// AdaptiveTerrainRenderer — Sector-Chunked (`8x8`) WebGL2 Painterly System
// ---------------------------------------------------------------------------

const ROLE_TO_ID: Readonly<Record<RoadCellTopology['role'], number>> = {
  TRAIL_END: 1,
  TRAIL_STRAIGHT: 2,
  TRAIL_CURVE: 3,
  JUNCTION: 4,
  PLAZA_EDGE: 5,
  PLAZA_CORE: 6,
};

const ZONE_TO_ID: Readonly<Record<EmergentNaturalZone, number>> = {
  NONE: 0,
  WILDFLOWER_GLADE: 1,
  WOODLAND_GROVE: 2,
  PONDSIDE_BANK: 3,
  ENCLOSED_GARDEN: 4,
  HOMESTEAD_VERGE: 5,
};

export class AdaptiveTerrainRenderer {
  public readonly group = new THREE.Group();
  private readonly roadMaterial: THREE.ShaderMaterial;
  private readonly zoneGroundMaterial: THREE.ShaderMaterial;
  private readonly tuftMaterial: THREE.ShaderMaterial;

  private readonly sectors = new Map<number, SectorBundle>();
  private prevCellSignatures = new Map<number, number>();

  private currentStyle: AdaptivePatternStyle;
  private renderRoadsEnabled = true;
  private emergentZonesEnabled = true;
  private microDetailsEnabled = true;
  private lastRebuildDurationMs = 0;
  private lastRebuiltSectors = 0;
  private cachedAnalysis: TerrainRegionAnalysis | null = null;
  private cachedInput: TerrainSandboxInput | null = null;

  constructor(
    sharedUniforms: QuackSharedUniforms,
    initialStyle: AdaptivePatternStyle = 'STORYBOOK_CLASSIC',
    options?: AdaptiveTerrainRendererOptions,
  ) {
    this.group.name = 'AdaptiveTerrainSystem';
    this.currentStyle = initialStyle;
    if (options?.renderRoads !== undefined) {
      this.renderRoadsEnabled = options.renderRoads;
    }
    if (options?.showEmergentZones !== undefined) {
      this.emergentZonesEnabled = options.showEmergentZones;
    }
    if (options?.showMicroDetails !== undefined) {
      this.microDetailsEnabled = options.showMicroDetails;
    }

    this.roadMaterial = createQuackMaterial({
      kind: 'road',
      sharedUniforms,
      vertexColors: true,
      polygonOffset: true,
      polygonOffsetFactor: 0,
      polygonOffsetUnits: -2,
    });

    this.zoneGroundMaterial = createQuackMaterial({
      kind: 'ground',
      sharedUniforms,
      vertexColors: true,
      polygonOffset: true,
      polygonOffsetFactor: 0,
      polygonOffsetUnits: -1,
    });

    this.tuftMaterial = createQuackMaterial({
      kind: 'tuft',
      sharedUniforms,
      vertexColors: true,
      windStrength: 0.022,
      windHeightRef: 0.28,
    });
  }

  public get style(): AdaptivePatternStyle {
    return this.currentStyle;
  }

  public setStyle(style: AdaptivePatternStyle): void {
    if (this.currentStyle === style) return;
    this.currentStyle = style;
    if (this.cachedInput) {
      this.update(this.cachedInput, this.cachedAnalysis ?? undefined, {
        forceRebuild: true,
      });
    }
  }

  public get showEmergentZones(): boolean {
    return this.emergentZonesEnabled;
  }

  public setShowEmergentZones(enabled: boolean): void {
    if (this.emergentZonesEnabled === enabled) return;
    this.emergentZonesEnabled = enabled;
    if (this.cachedInput) {
      this.update(this.cachedInput, this.cachedAnalysis ?? undefined, {
        forceRebuild: true,
      });
    }
  }

  public get showMicroDetails(): boolean {
    return this.microDetailsEnabled;
  }

  public setShowMicroDetails(enabled: boolean): void {
    if (this.microDetailsEnabled === enabled) return;
    this.microDetailsEnabled = enabled;
    if (this.cachedInput) {
      this.update(this.cachedInput, this.cachedAnalysis ?? undefined, {
        forceRebuild: true,
      });
    }
  }

  public get lastRebuildMs(): number {
    return this.lastRebuildDurationMs;
  }

  public get rebuiltSectorCount(): number {
    return this.lastRebuiltSectors;
  }

  public get activeSectorCount(): number {
    return this.sectors.size;
  }

  public get latestAnalysis(): TerrainRegionAnalysis | null {
    return this.cachedAnalysis;
  }

  /**
   * Incrementally rebuilds only dirty `8x8` micro-cell sectors (`< 3ms` live brush edits).
   */
  public update(
    input: TerrainSandboxInput,
    precomputedAnalysis?: TerrainRegionAnalysis,
    options?: AdaptiveTerrainUpdateOptions,
  ): TerrainRegionAnalysis {
    const t0 =
      typeof performance !== 'undefined' ? performance.now() : Date.now();

    let forceRebuild = Boolean(options?.forceRebuild);
    if (options?.style && options.style !== this.currentStyle) {
      this.currentStyle = options.style;
      forceRebuild = true;
    }
    if (
      options?.showEmergentZones !== undefined &&
      options.showEmergentZones !== this.emergentZonesEnabled
    ) {
      this.emergentZonesEnabled = options.showEmergentZones;
      forceRebuild = true;
    }
    if (
      options?.showMicroDetails !== undefined &&
      options.showMicroDetails !== this.microDetailsEnabled
    ) {
      this.microDetailsEnabled = options.showMicroDetails;
      forceRebuild = true;
    }
    if (
      this.cachedInput &&
      this.cachedInput.worldSeed !== input.worldSeed
    ) {
      forceRebuild = true;
    }

    const analysis = precomputedAnalysis ?? analyzeTerrainRegions(input);
    this.cachedInput = input;
    this.cachedAnalysis = analysis;

    const contextualBridges = analysis.contextualRoadCells;
    const useLiveIslandMeadow = Boolean(input.playableBounds);
    const terrainHeightAt = options?.terrainHeightAt;
    const minCarpetR = Math.max(0, input.playableBounds?.minRow ?? 0);
    const maxCarpetR = Math.min(
      input.gridRows - 1,
      input.playableBounds?.maxRow ?? input.gridRows - 1,
    );
    const minCarpetC = Math.max(0, input.playableBounds?.minCol ?? 0);
    const maxCarpetC = Math.min(
      input.gridCols - 1,
      input.playableBounds?.maxCol ?? input.gridCols - 1,
    );

    // 1. Collect natural zone cells + 1-cell feather fringe so smooth corner gradients taper cleanly to 0
    const zoneCarpetCells = new Set<number>();
    if (this.emergentZonesEnabled && analysis.naturalZones.size > 0) {
      for (const zk of analysis.naturalZones.keys()) {
        const zr = unpackMicroRow(zk);
        const zc = unpackMicroCol(zk);
        for (let dr = -1; dr <= 1; dr += 1) {
          const nr = zr + dr;
          if (nr < minCarpetR || nr > maxCarpetR) continue;
          for (let dc = -1; dc <= 1; dc += 1) {
            const nc = zc + dc;
            if (nc < minCarpetC || nc > maxCarpetC) continue;
            const nk = packMicroKey(nr, nc);
            if (
              !analysis.roadCells.has(nk) &&
              !contextualBridges.has(nk) &&
              !input.pondCells.has(nk)
            ) {
              zoneCarpetCells.add(nk);
            }
          }
        }
      }
      for (let i = 0; i < input.buildings.length; i += 1) {
        const b = input.buildings[i]!;
        for (let dr = 0; dr < b.height; dr += 1) {
          for (let dc = 0; dc < b.width; dc += 1) {
            zoneCarpetCells.delete(packMicroKey(b.row + dr, b.col + dc));
          }
        }
      }
    }

    // 2. Build per-cell FNV-1a signatures & detect dirty 8x8 sectors
    const nextSignatures = new Map<number, number>();
    const styleId =
      this.currentStyle === 'STORYBOOK_CLASSIC'
        ? 1
        : this.currentStyle === 'ORGANIC_WOODLAND'
          ? 2
          : 3;

    const addRoadSignature = (topo: RoadCellTopology, isBridge: boolean): void => {
      let sig = 2166136261 >>> 0;
      sig = fnvMix(sig, styleId | (isBridge ? 16 : 0));
      sig = fnvMix(sig, topo.kind | (ROLE_TO_ID[topo.role] << 4) | (topo.interiorDepth << 8));
      sig = fnvMix(
        sig,
        topo.effectiveSameKindMask8 | (topo.effectiveAnyRoadMask8 << 8),
      );
      sig = fnvMix(
        sig,
        topo.meldMask8 |
          (topo.dirtNeighborMask8 << 8) |
          (topo.cobbleNeighborMask8 << 16),
      );
      sig = fnvMix(
        sig,
        ((Math.round(topo.flowX * 128) & 0xff) << 8) |
          (Math.round(topo.flowZ * 128) & 0xff),
      );
      if (topo.role === 'PLAZA_CORE' || topo.role === 'PLAZA_EDGE') {
        sig = fnvMix(sig, Math.round(topo.centroidRow * 64));
        sig = fnvMix(sig, Math.round(topo.centroidCol * 64));
        sig = fnvMix(sig, Math.round(topo.plazaRadiusNorm * 128));
      }
      nextSignatures.set(topo.key, sig);
    };

    if (this.renderRoadsEnabled) {
      for (const topo of analysis.roadCells.values()) {
        addRoadSignature(topo, false);
      }
      for (const bridgeTopo of contextualBridges.values()) {
        addRoadSignature(bridgeTopo, true);
      }
    }

    if (this.emergentZonesEnabled) {
      for (const ck of zoneCarpetCells) {
        const info = analysis.naturalZones.get(ck);
        let sig = nextSignatures.get(ck) ?? (2166136261 >>> 0);
        const zId = info ? ZONE_TO_ID[info.zone] : 0;
        const qInt = info ? Math.round(info.intensity * 64) : 0;
        sig = fnvMix(sig, 0x7000 | (zId << 8) | qInt);
        if (info && info.zone === 'ENCLOSED_GARDEN') {
          const qWall = info.enclosureWallMask8 & 0x0f;
          const qDepth = Math.min(2, info.interiorDepth);
          sig = fnvMix(sig, (qWall << 4) | qDepth);
        }
        nextSignatures.set(ck, sig);
      }
    }

    const dirtySectors = new Set<number>();
    const markCellAndHalo = (key: number): void => {
      const r = unpackMicroRow(key);
      const c = unpackMicroCol(key);
      const sr0 = Math.max(0, (r - 1) >> SECTOR_SHIFT);
      const sr1 = (r + 1) >> SECTOR_SHIFT;
      const sc0 = Math.max(0, (c - 1) >> SECTOR_SHIFT);
      const sc1 = (c + 1) >> SECTOR_SHIFT;
      for (let sr = sr0; sr <= sr1; sr += 1) {
        for (let sc = sc0; sc <= sc1; sc += 1) {
          dirtySectors.add(packSectorKey(sr, sc));
        }
      }
    };

    if (forceRebuild) {
      for (const sk of this.sectors.keys()) dirtySectors.add(sk);
      for (const ck of nextSignatures.keys()) {
        dirtySectors.add(
          packSectorKey(
            unpackMicroRow(ck) >> SECTOR_SHIFT,
            unpackMicroCol(ck) >> SECTOR_SHIFT,
          ),
        );
      }
    } else {
      for (const [ck, sig] of nextSignatures) {
        if (this.prevCellSignatures.get(ck) !== sig) {
          markCellAndHalo(ck);
        }
      }
      for (const ck of this.prevCellSignatures.keys()) {
        if (!nextSignatures.has(ck)) {
          markCellAndHalo(ck);
        }
      }
    }

    this.prevCellSignatures = nextSignatures;
    this.lastRebuiltSectors = dirtySectors.size;

    if (dirtySectors.size === 0) {
      const t1 =
        typeof performance !== 'undefined' ? performance.now() : Date.now();
      this.lastRebuildDurationMs = t1 - t0;
      return analysis;
    }

    // 3. Bucket active cells strictly inside dirty sectors
    interface SectorWorkList {
      readonly roads: RoadCellTopology[];
      readonly zoneCarpets: number[];
    }
    const workBySector = new Map<number, SectorWorkList>();
    for (const sk of dirtySectors) {
      workBySector.set(sk, { roads: [], zoneCarpets: [] });
    }

    if (this.renderRoadsEnabled) {
      for (const topo of analysis.roadCells.values()) {
        const sk = packSectorKey(topo.row >> SECTOR_SHIFT, topo.col >> SECTOR_SHIFT);
        workBySector.get(sk)?.roads.push(topo);
      }
      for (const bridgeTopo of contextualBridges.values()) {
        const sk = packSectorKey(
          bridgeTopo.row >> SECTOR_SHIFT,
          bridgeTopo.col >> SECTOR_SHIFT,
        );
        workBySector.get(sk)?.roads.push(bridgeTopo);
      }
    }
    if (this.emergentZonesEnabled) {
      for (const ck of zoneCarpetCells) {
        const sk = packSectorKey(
          unpackMicroRow(ck) >> SECTOR_SHIFT,
          unpackMicroCol(ck) >> SECTOR_SHIFT,
        );
        workBySector.get(sk)?.zoneCarpets.push(ck);
      }
    }

    const treeTrunkOrObstacleCells = new Set<number>();
    for (let i = 0; i < input.trees.length; i += 1) {
      const t = input.trees[i]!;
      for (let dr = 0; dr < 2; dr += 1) {
        for (let dc = 0; dc < 2; dc += 1) {
          treeTrunkOrObstacleCells.add(packMicroKey(t.row + dr, t.col + dc));
        }
      }
    }
    if (input.obstacles) {
      for (const ok of input.obstacles) {
        treeTrunkOrObstacleCells.add(ok);
      }
    }

    const hasRoadKindAt = (kind: RoadSurfaceKind) => (r: number, c: number): boolean => {
      if (r < 0 || c < 0 || r > 0xfff || c > 0xfff) return false;
      const k = packMicroKey(r, c);
      return (
        analysis.roadCells.get(k)?.kind === kind ||
        contextualBridges.get(k)?.kind === kind
      );
    };
    const isCobbleAt = hasRoadKindAt(2);

    // 4. Rebuild dirty sector meshes
    for (const [sk, work] of workBySector) {
      const prevBundle = this.sectors.get(sk);
      if (prevBundle) {
        this.disposeSectorBundle(prevBundle);
        this.sectors.delete(sk);
      }

      if (work.roads.length === 0 && work.zoneCarpets.length === 0) {
        continue;
      }

      const roadBuf = createEmptyBuffers();
      const zoneBuf = createEmptyBuffers();
      const tuftBuf = createEmptyBuffers();

      for (let i = 0; i < work.roads.length; i += 1) {
        const topo = work.roads[i]!;
        if (topo.kind === 1) {
          appendDirtCell(
            roadBuf,
            tuftBuf,
            topo,
            this.currentStyle,
            this.microDetailsEnabled,
            input.worldSeed,
          );
        } else {
          appendCobbleCell(
            roadBuf,
            tuftBuf,
            topo,
            this.currentStyle,
            this.microDetailsEnabled,
            input.worldSeed,
            isCobbleAt,
          );
        }
      }

      if (this.emergentZonesEnabled) {
        for (let i = 0; i < work.zoneCarpets.length; i += 1) {
          const ck = work.zoneCarpets[i]!;
          const mr = unpackMicroRow(ck);
          const mc = unpackMicroCol(ck);
          appendNaturalZoneCarpetCell(
            zoneBuf,
            mr,
            mc,
            analysis.naturalZones,
            this.currentStyle,
            input.worldSeed,
            input.gridRows,
            input.gridCols,
            useLiveIslandMeadow,
            terrainHeightAt,
          );

          if (this.microDetailsEnabled) {
            const info = analysis.naturalZones.get(ck);
            if (
              info &&
              info.zone !== 'NONE' &&
              !contextualBridges.has(ck) &&
              !analysis.roadCells.has(ck)
            ) {
              appendNaturalZoneMicroDetails(
                tuftBuf,
                info,
                this.currentStyle,
                input.worldSeed,
                treeTrunkOrObstacleCells.has(ck),
                terrainHeightAt,
              );
            }
          }
        }
      }

      let roadMesh: THREE.Mesh | null = null;
      let zoneMesh: THREE.Mesh | null = null;
      let tuftMesh: THREE.Mesh | null = null;

      if (zoneBuf.indices.length > 0) {
        zoneMesh = new THREE.Mesh(buildGeometry(zoneBuf), this.zoneGroundMaterial);
        zoneMesh.name = `AdaptiveZone_${sk}`;
        zoneMesh.castShadow = false;
        zoneMesh.receiveShadow = false;
        this.group.add(zoneMesh);
      }
      if (roadBuf.indices.length > 0) {
        roadMesh = new THREE.Mesh(buildGeometry(roadBuf), this.roadMaterial);
        roadMesh.name = `AdaptiveRoad_${sk}`;
        roadMesh.castShadow = false;
        roadMesh.receiveShadow = false;
        this.group.add(roadMesh);
      }
      if (tuftBuf.indices.length > 0) {
        tuftMesh = new THREE.Mesh(buildGeometry(tuftBuf), this.tuftMaterial);
        tuftMesh.name = `AdaptiveTuft_${sk}`;
        tuftMesh.castShadow = false;
        tuftMesh.receiveShadow = false;
        this.group.add(tuftMesh);
      }

      if (roadMesh || zoneMesh || tuftMesh) {
        this.sectors.set(sk, { roadMesh, zoneMesh, tuftMesh });
      }
    }

    const t1 =
      typeof performance !== 'undefined' ? performance.now() : Date.now();
    this.lastRebuildDurationMs = t1 - t0;
    return analysis;
  }

  /** Alias for `update(...)` matching `RoadRibbonSystem.sync` ergonomics. */
  public sync(
    input: TerrainSandboxInput,
    precomputedAnalysis?: TerrainRegionAnalysis,
    forceRebuild = false,
  ): TerrainRegionAnalysis {
    return this.update(input, precomputedAnalysis, { forceRebuild });
  }

  /** Convenience helper updating directly from a `TownState` snapshot. */
  public syncFromTownState(
    state: TownState,
    forceRebuild = false,
    terrainHeightAt?: (wx: number, wz: number) => number,
  ): TerrainRegionAnalysis {
    const input = buildSandboxInputFromTownState(state);
    return this.update(input, undefined, { forceRebuild, terrainHeightAt });
  }

  private disposeSectorBundle(bundle: SectorBundle): void {
    if (bundle.roadMesh) {
      this.group.remove(bundle.roadMesh);
      bundle.roadMesh.geometry.dispose();
    }
    if (bundle.zoneMesh) {
      this.group.remove(bundle.zoneMesh);
      bundle.zoneMesh.geometry.dispose();
    }
    if (bundle.tuftMesh) {
      this.group.remove(bundle.tuftMesh);
      bundle.tuftMesh.geometry.dispose();
    }
  }

  public clear(): void {
    for (const bundle of this.sectors.values()) {
      this.disposeSectorBundle(bundle);
    }
    this.sectors.clear();
    this.prevCellSignatures.clear();
    this.lastRebuiltSectors = 0;
    this.cachedAnalysis = null;
    this.cachedInput = null;
  }

  public dispose(): void {
    this.clear();
    this.roadMaterial.dispose();
    this.zoneGroundMaterial.dispose();
    this.tuftMaterial.dispose();
  }
}
