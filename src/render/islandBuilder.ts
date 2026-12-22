import * as THREE from 'three';
import {
  CELL_WORLD_SIZE,
  PLOT_WORLD_SIZE,
  RIM_TERRACE_ELEVATION,
  computeMapMicroBounds,
  evaluatePondNormalizedDist,
  inferPondSize,
  type MicroBounds,
  type NaturalPond,
  type TerrainType,
  type TownState,
} from '../core';
import {
  createQuackMaterial,
  type QuackSharedUniforms,
} from './quackShader';

/** Fine inner-world spacing (`0.333u`) for smooth organic hills, coastal cliffs & pond basins. */
const FINE_GRID_STEP = 1 / 3;
const FINE_GRID_MIN = 4;
const FINE_GRID_MAX = 76;

export const WORLD_EXTENT_MIN = -28;
export const WORLD_EXTENT_MAX = 116;
export const SEA_WATER_Y = -0.22;
const SEABED_BASE_Y = -0.95;

const DEFAULT_GRASS_BOUNDS: Pick<MicroBounds, 'grassMinMicroCol' | 'grassMinMicroRow'> = {
  grassMinMicroCol: 20,
  grassMinMicroRow: 20,
};

export interface RimBuildingPad {
  readonly cx: number;
  readonly cz: number;
  readonly elev: number;
  readonly terrain: TerrainType;
}

export interface SurroundingBiomeWeights {
  readonly mountainForest: number;
  readonly meadow: number;
  readonly coastal: number;
  readonly canyon: number;
  readonly offshoreIsland: number;
}

/** Cached pads from most recently built terrain so AI & wildlife track exact terraced pads seamlessly. */
let activeRimPads: readonly RimBuildingPad[] = [];

export function extractBuiltRimPads(state: TownState): RimBuildingPad[] {
  const pads: RimBuildingPad[] = [];
  for (const tile of state.tiles) {
    if (!tile.building) continue;
    if (tile.terrain !== 'FOREST' && tile.terrain !== 'ROCK') continue;
    pads.push({
      cx: tile.col * PLOT_WORLD_SIZE + PLOT_WORLD_SIZE * 0.5,
      cz: tile.row * PLOT_WORLD_SIZE + PLOT_WORLD_SIZE * 0.5,
      elev: RIM_TERRACE_ELEVATION,
      terrain: tile.terrain,
    });
  }
  return pads;
}

export function deterministicHash(x: number, y: number, seed = 1337): number {
  let h =
    Math.imul(x | 0, 374761393) +
    Math.imul(y | 0, 668265263) +
    Math.imul(seed | 0, 2147483647);
  h = (h ^ (h >>> 13)) >>> 0;
  h = Math.imul(h, 1274126177) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

export function deterministicUnit(x: number, y: number, seed = 1337): number {
  return deterministicHash(x, y, seed) / 4294967296;
}

export function valueNoise2D(
  x: number,
  y: number,
  scale: number,
  seed: number,
): number {
  const sx = x / scale;
  const sy = y / scale;
  const x0 = Math.floor(sx);
  const y0 = Math.floor(sy);
  const fx = sx - x0;
  const fy = sy - y0;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);

  const v00 = deterministicUnit(x0, y0, seed);
  const v10 = deterministicUnit(x0 + 1, y0, seed);
  const v01 = deterministicUnit(x0, y0 + 1, seed);
  const v11 = deterministicUnit(x0 + 1, y0 + 1, seed);

  const a = v00 + (v10 - v00) * ux;
  const b = v01 + (v11 - v01) * ux;
  return a + (b - a) * uy;
}

/** 3-octave smooth fractal Brownian motion in `[0, 1]` for organic hillside contours & strata. */
export function fbm2D(x: number, y: number, baseScale: number, seed: number): number {
  const o1 = valueNoise2D(x, y, baseScale, seed) * 0.56;
  const o2 = valueNoise2D(x, y, baseScale * 0.48, seed + 131) * 0.30;
  const o3 = valueNoise2D(x, y, baseScale * 0.23, seed + 277) * 0.14;
  return o1 + o2 + o3;
}

function smoothstep(e0: number, e1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - e0) / Math.max(1e-6, e1 - e0)));
  return t * t * (3 - 2 * t);
}

/**
 * Flat playable NW/NE forested rim (`rawInto <= 5.05`, exact `y = 0.0` matching the town meadow!)
 * transitioning gently into outer mountain ridges strictly beyond the playable rim (`rawInto > 5.05`):
 * - Playable clearing (`wx >= grassMinX && wz >= grassMinZ`) stays strictly flat (`0.0u`).
 * - Single playable rim band (`5u .. 10u`, `rawInto in [0..5]`): stays strictly flat (`0.0u`)
 *   at the exact same level as the rest of the town so Logging Camps & Quarries sit seamlessly
 *   on the same plane with a darker forested grass / mossy granite aesthetic.
 * - Beyond playable rim (`rawInto > 5.05`, `-28u .. 5u`): gently rolls up into forested
 *   backcountry hills and granite peaks (`+0.2u .. +5.6u`).
 */
export function evaluateRimTerraceElevation(
  bounds: Pick<MicroBounds, 'grassMinMicroCol' | 'grassMinMicroRow'>,
  wx: number,
  wz: number,
  _pads: readonly RimBuildingPad[] = activeRimPads,
): number {
  const grassMinX = bounds.grassMinMicroCol * CELL_WORLD_SIZE;
  const grassMinZ = bounds.grassMinMicroRow * CELL_WORLD_SIZE;
  const dNW = grassMinX - wx; // > 0 on NW rim (-X)
  const dNE = grassMinZ - wz; // > 0 on NE rim (-Z)

  const rawInto = Math.max(dNW, dNE);
  // Entire playable town meadow AND playable NW/NE rim row stay flat at `y = 0.0`!
  if (rawInto <= 5.05) return 0;

  // Outer NW/NE backcountry hills & mountain peaks strictly behind the playable rim (`rawInto > 5.05`)
  const outerFade = smoothstep(5.05, 11.2, rawInto);
  const uOuter = Math.max(0, Math.min(1.0, (rawInto - 5.05) / 33.0));
  const ridgeA =
    1.0 -
    Math.abs(fbm2D(wx * 0.85 + wz * 0.35, wz * 0.85 - wx * 0.35, 13.5, 1901) * 2.0 - 1.0);
  const ridgeB = 1.0 - Math.abs(fbm2D(wx, wz, 7.2, 2311) * 2.0 - 1.0);
  const valleyDip = (fbm2D(wx, wz, 16.0, 2657) - 0.45) * 0.85;
  const cornerPeak =
    dNW > 5.05 && dNE > 5.05
      ? smoothstep(0.0, 22.0, Math.min(dNW - 5.05, dNE - 5.05)) * 0.88
      : 0;

  const mountainExtra =
    smoothstep(0.0, 0.88, uOuter) * 2.65 +
    Math.pow(ridgeA, 1.35) * 1.48 +
    ridgeB * 0.64 +
    valleyDip +
    cornerPeak;

  return Math.max(0, mountainExtra) * outerFade;
}

/**
 * Evaluates Warm Terracotta Canyon Mesas & Ochre Sandstone Foothills beyond `wz > 70.2u` (`+0.35u .. +3.8u`).
 */
function evaluateCanyonElevation(wx: number, wz: number): number {
  if (wz <= 70.15) return 0;
  const warp = (fbm2D(wx, wz, 9.5, 5107) - 0.42) * 2.4;
  const distInto = Math.max(0, wz - (70.2 + Math.max(0, warp)));
  if (distInto <= 0) return 0;

  const entryFade = smoothstep(0.0, 3.2, distInto);
  const uCanyon = smoothstep(0.0, 40.0, distInto);
  const foothills = 0.36 + uCanyon * 1.45 + (fbm2D(wx, wz, 7.0, 5231) - 0.45) * 0.35;

  // Flat-topped sedimentary sandstone mesas via smoothed stepped terrace bands
  const mesaRaw = fbm2D(wx * 0.92, wz * 1.15, 13.5, 5413) * 1.15 + uCanyon * 0.55;
  const steps = 3.0;
  const scaled = Math.max(0, Math.min(steps, mesaRaw * steps));
  const stepIdx = Math.floor(scaled);
  const stepFrac = scaled - stepIdx;
  const terraced = (stepIdx + smoothstep(0.28, 0.82, stepFrac)) / steps;
  const mesaLift = terraced * 1.95 * smoothstep(2.0, 14.0, distInto);

  return (foothills + mesaLift) * entryFade;
}

/** Computes organic coastal cliff edge X coordinate near `wx ~ 70.0 .. 72.2` (strictly >= 70.0). */
function coastalDropStartX(wz: number): number {
  const cove = (fbm2D(70, wz, 9.5, 3109) - 0.35) * 2.4;
  const micro = (valueNoise2D(70, wz, 3.4, 3313) - 0.35) * 0.7;
  return 70.05 + Math.max(0, cove + micro);
}

/** Evaluates normalized island proximity `[0, ~1.5]` for the `TH11+` offshore SE island (`wx 87..113, wz 18..66`). */
function evaluateOffshoreIslandMask(wx: number, wz: number): {
  readonly d: number;
  readonly landMask: number;
  readonly bluffBoost: number;
} {
  if (wx < 81 || wx > 116 || wz < 12 || wz > 72) {
    return { d: 2.0, landMask: 0, bluffBoost: 0 };
  }
  const nx = (wx - 100.0) / 12.2;
  const nz = (wz - 42.0) / 22.8;
  const warp =
    (fbm2D(wx, wz, 8.8, 4201) - 0.5) * 0.30 +
    (valueNoise2D(wx, wz, 3.6, 4391) - 0.5) * 0.11;
  const d = Math.hypot(nx, nz) + warp;
  const landMask = 1 - smoothstep(0.76, 1.09, d);

  // Rocky stone landing bluff facing the mainland (`wx ≈ 87u`)
  const westFace = smoothstep(95.5, 86.5, wx) * smoothstep(0.55, 0.96, 1 - d * 0.8);
  const coveDip = smoothstep(5.5, 0.0, Math.hypot(wx - 88.2, wz - 48.0));
  const bluffBoost = Math.max(0, westFace * (1 - coveDip * 0.65));

  return { d, landMask, bluffBoost };
}

function evaluateOffshoreIslandElevation(wx: number, wz: number, seabedY: number): number {
  const { d, landMask, bluffBoost } = evaluateOffshoreIslandMask(wx, wz);
  if (landMask <= 0.001) return seabedY;

  const plateau = 0.24 + smoothstep(1.06, 0.55, d) * 0.62;
  const ridge =
    Math.pow(Math.max(0, fbm2D(wx, wz, 7.6, 4621) - 0.28), 1.15) *
    1.95 *
    smoothstep(0.88, 0.25, d);
  const bluffShelf = bluffBoost * 0.52;
  const targetLandY = plateau + ridge + bluffShelf;

  return seabedY + (targetLandY - seabedY) * landMask;
}

/**
 * Evaluates stable world-coordinate directional biome weights across `[-28 .. 116]` so
 * flora, wildlife, survey props, and vertex colors stay anchored across TH expansions.
 */
export function evaluateSurroundingBiomeWeights(
  wx: number,
  wz: number,
): SurroundingBiomeWeights {
  const island = evaluateOffshoreIslandMask(wx, wz);
  const offshoreIsland = smoothstep(0.18, 0.72, island.landMask);

  // NW/NE mountain forest & granite rim (`wx < 10 || wz < 10`)
  const dRim = Math.max(10 - wx, 10 - wz);
  const rimWarp = (fbm2D(wx, wz, 6.2, 419) - 0.5) * 1.4;
  const rawMountain = smoothstep(-1.4, 2.8, dRim + rimWarp);

  // SE coastal transition (`wx > 40`, rising strongly past `58u` and dominant past `69u`)
  const coastWarp = (fbm2D(wx, wz, 8.5, 3109) - 0.5) * 3.0;
  const coastLand = smoothstep(40.0, 67.5, wx + coastWarp) * 0.78;
  const coastSea = smoothstep(68.2, 73.2, wx);
  const rawCoastal = Math.max(coastLand, coastSea) * (1 - offshoreIsland);

  // SW terracotta canyon & ochre foothills (`wz > 40`, dominant past `70.5u`)
  const canyonWarp = (fbm2D(wx, wz, 8.5, 5107) - 0.5) * 3.0;
  const canyonFoothill = smoothstep(40.0, 68.0, wz + canyonWarp) * 0.72;
  const canyonMesa = smoothstep(69.2, 76.5, wz + canyonWarp * 0.5);
  const rawCanyon = Math.max(canyonFoothill, canyonMesa);

  // Resolve corners cleanly: coastal sea wins past `wx > 70.5`; canyon wins south of `wz > 72` on west edge
  const seaOverride = smoothstep(69.8, 74.5, wx);
  const mountainForest =
    rawMountain * (1 - seaOverride * 0.92) * (1 - smoothstep(69.5, 84.0, wz) * 0.85) * (1 - offshoreIsland);
  const canyon = rawCanyon * (1 - seaOverride * 0.72) * (1 - offshoreIsland);
  const coastal = rawCoastal;

  const used = Math.min(1, mountainForest + coastal + canyon + offshoreIsland);
  const meadow = Math.max(0, 1 - used);
  const total = mountainForest + meadow + coastal + canyon + offshoreIsland;

  if (total <= 1e-5) {
    return { mountainForest: 0, meadow: 1, coastal: 0, canyon: 0, offshoreIsland: 0 };
  }
  return {
    mountainForest: mountainForest / total,
    meadow: meadow / total,
    coastal: coastal / total,
    canyon: canyon / total,
    offshoreIsland: offshoreIsland / total,
  };
}

/**
 * Evaluates a smooth organic metaball field `[0, ~1.8]` over all `NaturalPond` cells.
 * Scaled by `0.25` per `0.5u` subunit cell (`radius = 1.24u`) to preserve exact v2 basin contours.
 */
interface PondWorldAabb {
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
}

const pondAabbCache = new WeakMap<NaturalPond['cells'], PondWorldAabb>();

function getPondWorldAabb(pond: NaturalPond): PondWorldAabb {
  let cached = pondAabbCache.get(pond.cells);
  if (cached) return cached;
  if (pond.shape) {
    const reach =
      (pond.shape.baseRadius * 1.28) / Math.max(0.72, pond.shape.aspect) * 1.42 + 0.5;
    cached = {
      minX: pond.shape.centerX - reach,
      maxX: pond.shape.centerX + reach,
      minZ: pond.shape.centerZ - reach,
      maxZ: pond.shape.centerZ + reach,
    };
    pondAabbCache.set(pond.cells, cached);
    return cached;
  }
  let minR = Infinity;
  let maxR = -Infinity;
  let minC = Infinity;
  let maxC = -Infinity;
  for (let i = 0; i < pond.cells.length; i += 1) {
    const c = pond.cells[i]!;
    if (c.row < minR) minR = c.row;
    if (c.row > maxR) maxR = c.row;
    if (c.col < minC) minC = c.col;
    if (c.col > maxC) maxC = c.col;
  }
  const pad = 1.25;
  cached = {
    minX: (minC + 0.5) * CELL_WORLD_SIZE - pad,
    maxX: (maxC + 0.5) * CELL_WORLD_SIZE + pad,
    minZ: (minR + 0.5) * CELL_WORLD_SIZE - pad,
    maxZ: (maxR + 0.5) * CELL_WORLD_SIZE + pad,
  };
  pondAabbCache.set(pond.cells, cached);
  return cached;
}

/**
 * Evaluates a smooth continuous pond basin field `[0, 1.44]`:
 * - `0.0`: flat untouched meadow
 * - `0.0 .. 0.42`: gently sloping grassy/moss/pebble bank rim
 * - `0.42`: exact organic waterline (`WATER_SURFACE_Y = -0.14`)
 * - `0.42 .. 0.78`: sunlit shallow pebble & sand shelf
 * - `0.78 .. 1.44`: deeper sculpted central bowl (`Small 1.14`, `Medium 1.28`, `Large 1.44`)
 *
 * Uses exact continuous polar-harmonic evaluation for modern circular-organic ponds
 * (`pond.shape`) and preserves metaball fallback for legacy saved ponds.
 */
export function evaluatePondFieldForPond(
  pond: NaturalPond,
  wx: number,
  wz: number,
): number {
  if (pond.cells.length === 0) return 0;
  const aabb = getPondWorldAabb(pond);
  if (wx < aabb.minX || wx > aabb.maxX || wz < aabb.minZ || wz > aabb.maxZ) {
    return 0;
  }

  if (pond.shape) {
    let d = evaluatePondNormalizedDist(pond.shape, wx, wz);
    if (d >= 1.42) return 0;
    // Whisper of high-frequency natural bank texture strictly along the shoreline transition
    const shoreBand = smoothstep(0.58, 1.02, d) * (1 - smoothstep(1.18, 1.38, d));
    if (shoreBand > 0.001) {
      const microWobble =
        (valueNoise2D(wx, wz, 1.05, (pond.shape.shapeSeed ^ 701) >>> 0) - 0.5) * 0.048;
      d += microWobble * shoreBand;
    }
    if (d >= 1.36) return 0;
    if (d >= 1.0) {
      // Smooth mossy/pebble bank rising from waterline (`f = 0.42`) to flat meadow (`f = 0`)
      const t = (1.36 - d) / 0.36;
      return 0.42 * t * t * (3 - 2 * t);
    }

    const tier = inferPondSize(pond);
    const peakField = tier === 'LARGE' ? 1.44 : tier === 'MEDIUM' ? 1.28 : 1.14;
    if (d >= 0.7) {
      // Sunlit shallow shelf (`d: 1.0 -> 0.70`, `f: 0.42 -> 0.78`)
      const u = (1.0 - d) / 0.3;
      return 0.42 + 0.36 * u * u * (3 - 2 * u);
    }
    // Smooth central bowl plunging deeper on Medium & Large ponds
    const u = (0.7 - d) / 0.7;
    return 0.78 + (peakField - 0.78) * Math.pow(u, 1.25);
  }

  // Legacy saved pond fallback (pre-shape saves without `pond.shape`)
  let sum = 0;
  const radius = 1.24;
  const radiusSq = radius * radius;
  const invR2 = 1 / radiusSq;

  for (let i = 0; i < pond.cells.length; i += 1) {
    const cell = pond.cells[i]!;
    const cx = (cell.col + 0.5) * CELL_WORLD_SIZE;
    const cz = (cell.row + 0.5) * CELL_WORLD_SIZE;
    const dx = wx - cx;
    const dz = wz - cz;
    const d2 = dx * dx + dz * dz;
    if (d2 < radiusSq) {
      const t = 1 - d2 * invR2;
      sum += 0.25 * t * t;
    }
  }

  if (sum <= 0.001) return 0;

  const wobble =
    (valueNoise2D(wx, wz, 1.45, 701) - 0.5) * 0.16 +
    (valueNoise2D(wx, wz, 0.72, 919) - 0.5) * 0.06;
  return Math.max(0, sum + wobble);
}

/**
 * Exact sculpted elevation for the high-resolution (`0.14u`) smooth pond bank & underwater
 * basin collar mesh (`PondBasin_<id>`):
 * - `f <= 0.18` (outer bank feather): `+0.008` (sits flush on flat `y = 0` meadow, fades cleanly)
 * - `f = 0.42` (exact organic waterline): `-0.140` (matches `WATER_SURFACE_Y`!)
 * - `f = 1.44` (Large pond deep center): `-0.660`
 */
export function evaluatePondBasinElevation(pondField: number): number {
  if (pondField <= 0.33) return 0.004;
  if (pondField <= 0.42) {
    const u = (pondField - 0.33) / 0.09;
    const s = u * u * (3 - 2 * u);
    return 0.004 - 0.144 * s; // crisp, natural meadow bank dipping cleanly to exact -0.140 waterline
  }
  const deepU = Math.min(1, (pondField - 0.42) / 1.02);
  const deepS = Math.pow(deepU, 1.12);
  return -0.14 - 0.52 * deepS; // -0.140 -> -0.660
}

export function evaluateAllPondsField(
  ponds: readonly NaturalPond[],
  wx: number,
  wz: number,
): number {
  let best = 0;
  for (const pond of ponds) {
    const f = evaluatePondFieldForPond(pond, wx, wz);
    if (f > best) best = f;
  }
  return best;
}

/**
 * Evaluates exact world ground Y elevation across the full `[-28 .. 116]` 4-biome world:
 * - Playable clearing (`[grassMin .. grassMax]`): flat `0.0u` with sunken `-0.54u` pond basins.
 * - `NW`/`NE`: sloping forest/granite rim (`0.35u -> 1.42u`, `0.72u` built pads) & mountain peaks (`+6.2u`).
 * - `SE`: coastal bluffs (`wx ~ 70..74`) dropping to `-0.95u` cerulean seabed + offshore `TH11+` island (`+0.2..+2.1u`).
 * - `SW`: warm terracotta canyon mesas & ochre sandstone foothills (`wz > 70.2`, `+0.35..+3.8u`).
 */
export function evaluateTerrainElevation(
  ponds: readonly NaturalPond[],
  wx: number,
  wz: number,
  bounds?: Pick<MicroBounds, 'grassMinMicroCol' | 'grassMinMicroRow'> &
    Partial<Pick<MicroBounds, 'maxMicroCol' | 'maxMicroRow'>>,
  pads: readonly RimBuildingPad[] = activeRimPads,
): number {
  const effectiveBounds = bounds ?? DEFAULT_GRASS_BOUNDS;
  const hillY = evaluateRimTerraceElevation(effectiveBounds, wx, wz, pads);
  const canyonY = evaluateCanyonElevation(wx, wz);

  // Smooth transition where the NW mountain range meets the SW terracotta canyon (`wx < 10, wz > 68`)
  let landY = hillY;
  if (canyonY > 0.001) {
    if (hillY <= 0.001) {
      landY = canyonY;
    } else {
      const cornerBlend = smoothstep(69.5, 86.0, wz);
      landY = hillY * (1 - cornerBlend) + Math.max(canyonY, hillY * 0.55) * cornerBlend;
    }
  }

  // East coastal drop -> cerulean seabed (`wx >= 70.05`) + offshore TH11+ island
  if (wx > 70.0) {
    const dropStart = coastalDropStartX(wz);
    if (wx > dropStart) {
      const seaDropT = smoothstep(dropStart, dropStart + 3.9, wx);
      const seabedRipple = (fbm2D(wx, wz, 8.2, 3779) - 0.5) * 0.14;
      const seabedY = SEABED_BASE_Y + seabedRipple;

      // Sculpted rocky headland shelves jutting slightly past the bluff edge
      const headlandNoise = fbm2D(wx, wz, 5.2, 3541);
      const bluffShelf =
        smoothstep(0.56, 0.84, headlandNoise) *
        Math.sin(Math.PI * Math.min(1, seaDropT)) *
        0.38;

      let coastalY = landY * (1 - seaDropT) + seabedY * seaDropT + bluffShelf;
      if (wx > 81.0) {
        coastalY = evaluateOffshoreIslandElevation(wx, wz, seabedY);
      }
      return coastalY;
    }
  }

  if (landY > 0.002) return landY;

  if (ponds.length === 0) return 0;
  const f = evaluateAllPondsField(ponds, wx, wz);
  if (f <= 0.32) return 0;

  let cliffEdgeGuard = 1;
  if (bounds?.maxMicroCol !== undefined && bounds.maxMicroRow !== undefined) {
    const distEastCliff = (bounds.maxMicroCol + 1) * CELL_WORLD_SIZE - wx;
    const distSouthCliff = (bounds.maxMicroRow + 1) * CELL_WORLD_SIZE - wz;
    cliffEdgeGuard = smoothstep(0.6, 2.2, Math.min(distEastCliff, distSouthCliff));
    if (cliffEdgeGuard <= 0.001) return 0;
  } else {
    cliffEdgeGuard = smoothstep(0.6, 2.2, Math.min(70.0 - wx, 70.0 - wz));
    if (cliffEdgeGuard <= 0.001) return 0;
  }

  // Carve coarse opaque meadow cleanly BELOW the high-res 0.14u PondBasin strictly inside the crisp bank lip (f > 0.32)
  // so lush grass hugs close to the jewel-turquoise water while the wet river-pebble shore & boulders sit 100% unoccluded!
  const bankDrop = smoothstep(0.32, 0.43, f) * 0.22;
  const bowlDrop = smoothstep(0.43, 1.15, f) * 0.56;
  return -(bankDrop + bowlDrop) * cliffEdgeGuard;
}

/**
 * Generates a single monotonic, T-junction-free adaptive coordinate axis spanning
 * `[WORLD_EXTENT_MIN .. WORLD_EXTENT_MAX]` with exact `1/3 u` resolution over `[4 .. 76]`.
 */
function buildAdaptiveAxisCoords(): Float32Array {
  // 1. Negative outer band: `WORLD_EXTENT_MIN (-28)` -> `FINE_GRID_MIN (4)`
  const leftSteps: number[] = [];
  let cursor = FINE_GRID_MIN;
  while (cursor > WORLD_EXTENT_MIN + 1e-4) {
    const distOut = FINE_GRID_MIN - cursor;
    const ds = Math.min(2.35, FINE_GRID_STEP + distOut * 0.115);
    leftSteps.push(ds);
    cursor -= ds;
  }
  const leftTotal = leftSteps.reduce((acc, s) => acc + s, 0);
  const leftScale = (FINE_GRID_MIN - WORLD_EXTENT_MIN) / leftTotal;

  const coords: number[] = [WORLD_EXTENT_MIN];
  let accX = WORLD_EXTENT_MIN;
  for (let i = leftSteps.length - 1; i >= 1; i -= 1) {
    accX += leftSteps[i]! * leftScale;
    coords.push(accX);
  }
  coords.push(FINE_GRID_MIN);

  // 2. Inner high-detail band: `FINE_GRID_MIN (4)` -> `FINE_GRID_MAX (76)` at exact `1/3 u`
  const fineCount = Math.round((FINE_GRID_MAX - FINE_GRID_MIN) / FINE_GRID_STEP);
  for (let i = 1; i <= fineCount; i += 1) {
    coords.push(FINE_GRID_MIN + i * FINE_GRID_STEP);
  }

  // 3. Eastern sea channel & offshore island band: `FINE_GRID_MAX (76)` -> `WORLD_EXTENT_MAX (116)`
  const rightSteps: number[] = [];
  cursor = FINE_GRID_MAX;
  while (cursor < WORLD_EXTENT_MAX - 1e-4) {
    const distOut = cursor - FINE_GRID_MAX;
    // Stay crisp (~1.0u..1.25u) across the offshore island [86..113]
    const islandFocus = cursor >= 84 && cursor <= 114 ? 1.15 : 2.1;
    const ds = Math.min(islandFocus, FINE_GRID_STEP + distOut * 0.085);
    rightSteps.push(ds);
    cursor += ds;
  }
  const rightTotal = rightSteps.reduce((acc, s) => acc + s, 0);
  const rightScale = (WORLD_EXTENT_MAX - FINE_GRID_MAX) / rightTotal;
  accX = FINE_GRID_MAX;
  for (let i = 0; i < rightSteps.length - 1; i += 1) {
    accX += rightSteps[i]! * rightScale;
    coords.push(accX);
  }
  coords.push(WORLD_EXTENT_MAX);

  return Float32Array.from(coords);
}

export interface IslandMeshBundle {
  readonly group: THREE.Group;
  readonly meadowMesh: THREE.Mesh;
  readonly dispose: () => void;
}

const MIST_BACKDROP_VERTEX_SHADER = /* glsl */ `
void main() {
  gl_Position = vec4(position.xy, 0.99999, 1.0);
}
`;

const MIST_BACKDROP_FRAGMENT_SHADER = /* glsl */ `
layout(location = 0) out vec4 outColor;

uniform vec3 uFogColor;

vec3 linearToSRGBVec3(vec3 lin) {
  vec3 c = max(lin, vec3(0.0));
  vec3 lo = c * 12.92;
  vec3 hi = 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055;
  return mix(lo, hi, step(vec3(0.0031308), c));
}

void main() {
  vec3 minFloor = vec3(18.0 / 255.0, 22.0 / 255.0, 23.0 / 255.0);
  vec3 maxCeil  = vec3(0.965, 0.960, 0.945);
  vec3 fogSrgb = clamp(linearToSRGBVec3(uFogColor), minFloor, maxCeil);
  outColor = vec4(fogSrgb, 1.0);
}
`;

/**
 * Builds the continuous Surrounded 4-Biome World (`-28u .. +116u`) on Layer 0:
 * - `NW`/`NE` mountain forest & granite rim (`0.72u` terraced pads + peaks up to `+6.2u`)
 * - `Center` sunlit frontier meadow (`y = 0.0u`) with sunken `-0.54u` pebble/moss pond basins
 * - `SE` coastal turf -> slate/shingle/sand -> rocky bluffs -> `-0.95u` seabed + offshore `TH11+` island
 * - `SW` golden dry grass -> ochre/terracotta loam -> stratified terracotta canyon mesas (`+0.35..+3.8u`)
 */
export function buildFloatingIslandSlice(
  state: TownState,
  sharedUniforms: QuackSharedUniforms,
): IslandMeshBundle {
  const bounds = computeMapMicroBounds(state);
  sharedUniforms.uFogBounds.value.set(
    bounds.minMicroCol * CELL_WORLD_SIZE,
    (bounds.maxMicroCol + 1) * CELL_WORLD_SIZE,
    bounds.minMicroRow * CELL_WORLD_SIZE,
    (bounds.maxMicroRow + 1) * CELL_WORLD_SIZE,
  );
  const pads = extractBuiltRimPads(state);
  activeRimPads = pads;

  const grassMinX = bounds.grassMinMicroCol * CELL_WORLD_SIZE;
  const grassMinZ = bounds.grassMinMicroRow * CELL_WORLD_SIZE;
  const grassMaxX = (bounds.grassMaxMicroCol + 1) * CELL_WORLD_SIZE;
  const grassMaxZ = (bounds.grassMaxMicroRow + 1) * CELL_WORLD_SIZE;

  const terrainMap = new Map<string, TerrainType>();
  for (const t of state.tiles) {
    terrainMap.set(`${t.row}_${t.col}`, t.terrain);
  }
  const terrainAtMacro = (mr: number, mc: number): TerrainType =>
    terrainMap.get(`${mr}_${mc}`) ?? 'GRASS';

  // Smooth bilinear rock-plot weight (`0..1`) using PLOT_WORLD_SIZE (5.0u)
  const rockPlotWeightAt = (wx: number, wz: number): number => {
    const gx = wx / PLOT_WORLD_SIZE - 0.5;
    const gz = wz / PLOT_WORLD_SIZE - 0.5;
    const c0 = Math.floor(gx);
    const r0 = Math.floor(gz);
    const fx = Math.max(0, Math.min(1, gx - c0));
    const fz = Math.max(0, Math.min(1, gz - r0));
    const ux = fx * fx * (3 - 2 * fx);
    const uz = fz * fz * (3 - 2 * fz);
    const w00 = terrainAtMacro(r0, c0) === 'ROCK' ? 1 : 0;
    const w10 = terrainAtMacro(r0, c0 + 1) === 'ROCK' ? 1 : 0;
    const w01 = terrainAtMacro(r0 + 1, c0) === 'ROCK' ? 1 : 0;
    const w11 = terrainAtMacro(r0 + 1, c0 + 1) === 'ROCK' ? 1 : 0;
    const a = w00 + (w10 - w00) * ux;
    const b = w01 + (w11 - w01) * ux;
    return a + (b - a) * uz;
  };

  // Frontier Meadow & Dark Flat NW/NE Forest Floor Palette
  const cSunlitGlade = new THREE.Color(0x6ab952);
  const cWarmClearing = new THREE.Color(0x72c058);
  const cBaseMeadow = new THREE.Color(0x62af4c);
  const cLushClover = new THREE.Color(0x55a045);
  const cLockedMeadow = new THREE.Color(0x4b8744);
  const cHillMoss = new THREE.Color(0x2d6636);
  const cDeepPineFloor = new THREE.Color(0x1f4d2c);
  const cAlpineTundra = new THREE.Color(0x4d714c);
  const cGraniteSlope = new THREE.Color(0x7c8b94);
  const cGraniteDark = new THREE.Color(0x52646f);
  const cTerraceEarth = new THREE.Color(0x7e6d50);

  // Pond Shoreline & Basin Palette
  const cBankPebble = new THREE.Color(0xc2b58e);
  const cBankMud = new THREE.Color(0xa8996e);
  const cWetLoam = new THREE.Color(0x767056);
  const cPondBed = new THREE.Color(0x287191);

  // SE Coastal & Offshore Island Palette
  const cCoastalSage = new THREE.Color(0x749e55);
  const cCoastalSlate = new THREE.Color(0x6e808a);
  const cCoastalSlateDark = new THREE.Color(0x4c5d67);
  const cCoastalShingle = new THREE.Color(0x9ca4a3);
  const cCoastalSand = new THREE.Color(0xd9c79b);
  const cWetSand = new THREE.Color(0xb49f73);
  const cSeabedSand = new THREE.Color(0x397a8f);
  const cSeabedDeep = new THREE.Color(0x1f536e);

  // SW Terracotta Canyon & Ochre Foothills Palette
  const cDryGoldGrass = new THREE.Color(0x92ab4f);
  const cSunlitStraw = new THREE.Color(0xbaa85b);
  const cOchreLoam = new THREE.Color(0xc68e53);
  const cTerracotta = new THREE.Color(0xb85c3a);
  const cRustMesa = new THREE.Color(0x9c462c);
  const cAmberCaprock = new THREE.Color(0xdfb06e);
  const cCanyonSage = new THREE.Color(0x7e9453);

  const tmpCol = new THREE.Color();
  const tmpMix = new THREE.Color();
  const tmpAux = new THREE.Color();

  const xCoords = buildAdaptiveAxisCoords();
  const zCoords = xCoords;
  const vCols = xCoords.length;
  const vRows = zCoords.length;
  const colsCount = vCols - 1;
  const rowsCount = vRows - 1;
  const vertCount = vCols * vRows;

  const meadowPositions = new Float32Array(vertCount * 3);
  const meadowColors = new Float32Array(vertCount * 3);
  const meadowUvs = new Float32Array(vertCount * 2);
  const worldSpan = WORLD_EXTENT_MAX - WORLD_EXTENT_MIN;

  // Pass 1A: Compute smooth vertex elevations over full [-28..116] landscape
  for (let rz = 0; rz < vRows; rz += 1) {
    const wz = zCoords[rz]!;
    for (let cx = 0; cx < vCols; cx += 1) {
      const wx = xCoords[cx]!;
      const idx = rz * vCols + cx;
      const wy = evaluateTerrainElevation(state.ponds, wx, wz, bounds, pads);

      meadowPositions[idx * 3] = wx;
      meadowPositions[idx * 3 + 1] = wy;
      meadowPositions[idx * 3 + 2] = wz;

      meadowUvs[idx * 2] = (wx - WORLD_EXTENT_MIN) / worldSpan;
      meadowUvs[idx * 2 + 1] = (wz - WORLD_EXTENT_MIN) / worldSpan;
    }
  }

  const quadCount = colsCount * rowsCount;
  const meadowIndices = new Uint32Array(quadCount * 6);
  let iPtr = 0;
  for (let rz = 0; rz < rowsCount; rz += 1) {
    for (let cx = 0; cx < colsCount; cx += 1) {
      const a = rz * vCols + cx;
      const b = (rz + 1) * vCols + cx;
      const c = (rz + 1) * vCols + (cx + 1);
      const d = rz * vCols + (cx + 1);

      meadowIndices[iPtr++] = a;
      meadowIndices[iPtr++] = b;
      meadowIndices[iPtr++] = c;
      meadowIndices[iPtr++] = a;
      meadowIndices[iPtr++] = c;
      meadowIndices[iPtr++] = d;
    }
  }

  const meadowGeo = new THREE.BufferGeometry();
  meadowGeo.setAttribute('position', new THREE.BufferAttribute(meadowPositions, 3));
  meadowGeo.setAttribute('uv', new THREE.BufferAttribute(meadowUvs, 2));
  meadowGeo.setIndex(new THREE.BufferAttribute(meadowIndices, 1));
  meadowGeo.computeVertexNormals();
  const normAttr = meadowGeo.getAttribute('normal') as THREE.BufferAttribute;

  // Pass 1B: Paint 4-Biome Painterly World + Shorelines + Pond Banks
  for (let rz = 0; rz < vRows; rz += 1) {
    const wz = zCoords[rz]!;
    for (let cx = 0; cx < vCols; cx += 1) {
      const wx = xCoords[cx]!;
      const idx = rz * vCols + cx;
      const wy = meadowPositions[idx * 3 + 1]!;
      const ny = normAttr.getY(idx);
      const steepness = Math.max(0, Math.min(1, (1 - ny) * 3.8));

      // 1. Clean Sunlit Frontier Meadow Base (calm even turf so selectable props pop cleanly!)
      const macroGlade = fbm2D(wx, wz, 8.8, 113);
      const detailPatch = valueNoise2D(wx, wz, 3.2, 277);
      if (macroGlade > 0.54) {
        tmpCol
          .copy(cBaseMeadow)
          .lerp(cSunlitGlade, smoothstep(0.54, 0.84, macroGlade) * 0.72)
          .lerp(cWarmClearing, Math.max(0, detailPatch - 0.65) * 0.24);
      } else {
        tmpCol
          .copy(cLushClover)
          .lerp(cBaseMeadow, smoothstep(0.22, 0.54, macroGlade));
      }

      // Subtle value separation outside the unlocked south/east wooden border fence
      const outsideSouth = Math.max(wx - grassMaxX, wz - grassMaxZ);
      if (outsideSouth > 0.05) {
        const lockedT = smoothstep(0.05, 1.25, outsideSouth);
        tmpCol.lerp(cLockedMeadow, lockedT * 0.34);
      }

      // 2. SE Coastal Turf -> Slate / Shingle / Sand Transition (`wx > 40`, flat inside playable area)
      if (wx > 39.5 && wx <= 75.5) {
        const coastWarp = (fbm2D(wx, wz, 6.8, 3191) - 0.5) * 3.2;
        const turfT = smoothstep(40.0, 56.5, wx + coastWarp);
        const shoreT = smoothstep(55.0, 68.5, wx + coastWarp * 0.85);
        const sandPocket = fbm2D(wx, wz, 4.4, 3449);

        if (turfT > 0.001) {
          tmpCol.lerp(cCoastalSage, turfT * 0.72);
        }
        if (shoreT > 0.001) {
          tmpMix
            .copy(cCoastalShingle)
            .lerp(cCoastalSand, smoothstep(0.46, 0.72, sandPocket))
            .lerp(cCoastalSlate, smoothstep(0.18, 0.42, steepness + (1 - sandPocket) * 0.25));
          tmpCol.lerp(tmpMix, shoreT * 0.88);
        }
      }

      // 3. SW Golden Dry Grass -> Warm Ochre / Terracotta Loam Transition (`wz > 43`)
      if (wz > 42.5 && wx <= 74.5) {
        const dryWarp = (fbm2D(wx, wz, 7.2, 5021) - 0.5) * 3.4;
        const dryT = smoothstep(43.5, 60.5, wz + dryWarp);
        const ochreT = smoothstep(56.5, 70.0, wz + dryWarp * 0.85);
        const eastCoastFade = 1 - smoothstep(66.5, 73.5, wx);

        if (dryT > 0.001) {
          tmpMix.copy(cDryGoldGrass).lerp(cSunlitStraw, smoothstep(0.38, 0.76, detailPatch));
          tmpCol.lerp(tmpMix, dryT * 0.62 * eastCoastFade);
        }
        if (ochreT > 0.001) {
          const loamNoise = fbm2D(wx, wz, 4.2, 5351);
          tmpMix.copy(cOchreLoam).lerp(cTerracotta, smoothstep(0.50, 0.82, loamNoise) * 0.65);
          tmpCol.lerp(tmpMix, ochreT * 0.82 * eastCoastFade);
        }
      }

      // 4. Flat Dark-Forested NW/NE North Rim (`rawInto > 0`, same y = 0 level as town!) & Outer Mountain Backdrop
      const rawIntoRim = Math.max(grassMinX - wx, grassMinZ - wz);
      const isMountainSide = rawIntoRim > -0.35;
      const isCanyonSide = wz > 70.1;
      const isOffshore = wx > 81.0;

      if (isMountainSide && !isOffshore) {
        const cornerCanyonBlend = isCanyonSide ? smoothstep(69.5, 86.0, wz) : 0;
        const rimEdgeJitter = (valueNoise2D(wx, wz, 2.2, 509) - 0.5) * 0.24;
        const forestRimMask = smoothstep(-0.14, 0.32, rawIntoRim + rimEdgeJitter);
        const deeperForestT = smoothstep(0.25, 4.6, rawIntoRim);
        const forestNoise = fbm2D(wx, wz, 3.1, 757);
        const rockW = rockPlotWeightAt(wx, wz);

        if (forestRimMask > 0.001) {
          tmpMix
            .copy(cHillMoss)
            .lerp(cDeepPineFloor, smoothstep(0.18, 0.88, deeperForestT * 0.65 + forestNoise * 0.48));
          if (wy > 2.4) {
            tmpMix.lerp(cAlpineTundra, smoothstep(2.4, 4.6, wy) * 0.55);
          }
          tmpCol.lerp(tmpMix, forestRimMask * 0.95 * (1 - cornerCanyonBlend));

          const rockNoise = fbm2D(wx, wz, 2.4, 733);
          const highRock = smoothstep(2.4, 5.2, wy) * (0.45 + rockNoise * 0.55);
          const rockyExposure = Math.max(
            smoothstep(0.18, 0.58, steepness + (rockNoise - 0.5) * 0.25) * 0.74,
            rockW * forestRimMask * (0.64 + rockNoise * 0.30),
            highRock * 0.85,
          );
          if (rockyExposure > 0.01) {
            tmpMix.copy(cGraniteSlope).lerp(cGraniteDark, smoothstep(0.24, 0.78, rockNoise));
            tmpCol.lerp(tmpMix, Math.min(0.92, rockyExposure) * (1 - cornerCanyonBlend * 0.75));
          }

          // Subtle compacted earthen/slate work floor beneath built Logging Camps & Quarries
          for (let i = 0; i < pads.length; i += 1) {
            const pad = pads[i]!;
            const dist = Math.hypot(wx - pad.cx, wz - pad.cz);
            if (dist < 2.45) {
              const wPad = 1 - smoothstep(1.2, 2.45, dist);
              const padCol = pad.terrain === 'ROCK' ? cGraniteDark : cTerraceEarth;
              tmpCol.lerp(padCol, wPad * 0.44);
            }
          }
        }
      }

      // 4b. Graded Southward / Townward Earthen Trail Threshold under placed Rim Camps (`LOGGING_CAMP` & `STONE_QUARRY`)
      //     Bridges the forest-rim -> meadow seam (`rawIntoRim ∈ [-1.15, +0.55]`) oriented strictly toward inner `GRASS`:
      //     `+Z` for `row === 1, col >= 2`, `+X` for `col === 1, row >= 2`, and `(+X, +Z)` corner toward `(2, 2)` for `(1, 1)`.
      if (pads.length > 0 && rawIntoRim > -1.2 && rawIntoRim < 0.8 && !isOffshore) {
        for (let i = 0; i < pads.length; i += 1) {
          const pad = pads[i]!;
          const isCornerPad = pad.cx < grassMinX && pad.cz < grassMinZ;
          const isWestPad = pad.cx < grassMinX && pad.cz > grassMinZ;
          let trailMask = 0;
          if (isCornerPad) {
            const dx = wx - grassMinX;
            const dz = wz - grassMinZ;
            if (dx > -0.45 && dz > -0.45 && dx < 1.15 && dz < 1.15) {
              const rDiag = Math.hypot(Math.max(0, dx + 0.15), Math.max(0, dz + 0.15));
              trailMask =
                (1 - smoothstep(0.18, 1.05, rDiag)) *
                smoothstep(-0.45, -0.05, dx) *
                smoothstep(-0.45, -0.05, dz);
            }
          } else if (isWestPad) {
            const across = wz - pad.cz; // DirtTrail_NW spans local lx ∈ [-2.35, +0.65] -> wz - cz ∈ [-0.65, +2.35]
            const intoTown = wx - grassMinX;
            if (across > -0.85 && across < 2.45 && intoTown > -0.45 && intoTown < 1.05) {
              const spanFade =
                smoothstep(-0.85, -0.25, across) * (1 - smoothstep(1.85, 2.45, across));
              const outFade =
                smoothstep(-0.45, -0.05, intoTown) * (1 - smoothstep(0.15, 1.0, intoTown));
              trailMask = spanFade * outFade;
            }
          } else {
            const across = wx - pad.cx; // DirtTrail_NE spans local lx ∈ [-0.65, +2.35]
            const intoTown = wz - grassMinZ;
            if (across > -0.85 && across < 2.45 && intoTown > -0.45 && intoTown < 1.05) {
              const spanFade =
                smoothstep(-0.85, -0.25, across) * (1 - smoothstep(1.85, 2.45, across));
              const outFade =
                smoothstep(-0.45, -0.05, intoTown) * (1 - smoothstep(0.15, 1.0, intoTown));
              trailMask = spanFade * outFade;
            }
          }
          if (trailMask > 0.005) {
            tmpCol.lerp(cTerraceEarth, trailMask * 0.42);
          }
        }
      }

      // 5. SW Warm Terracotta Canyon Mesas with Horizontal Sedimentary Color Bands
      if (isCanyonSide && wy > 0.01 && !isOffshore) {
        const canyonBlend = isMountainSide ? smoothstep(69.5, 86.0, wz) : 1;
        const strataOffset = (fbm2D(wx, wz, 7.5, 5779) - 0.5) * 0.36;
        const hStrata = wy + strataOffset;
        const bandCycle = (Math.sin(hStrata * 4.4) * 0.5 + 0.5);
        const fineBand = Math.sin(hStrata * 10.2) * 0.5 + 0.5;
        const washNoise = fbm2D(wx, wz, 5.2, 5881);

        tmpMix.copy(cOchreLoam).lerp(cTerracotta, smoothstep(0.28, 0.76, bandCycle));
        tmpMix.lerp(cRustMesa, smoothstep(0.55, 0.92, fineBand) * 0.38);

        // Flat sunlit mesa caprock & occasional dry canyon sage in lower washes
        const capMask = smoothstep(0.18, 0.04, steepness) * smoothstep(1.1, 2.4, wy);
        tmpMix.lerp(cAmberCaprock, capMask * 0.65);
        if (wy < 1.15 && washNoise > 0.58) {
          tmpMix.lerp(cCanyonSage, smoothstep(0.58, 0.84, washNoise) * (1 - steepness) * 0.45);
        }

        const canyonVis = smoothstep(0.02, 0.32, wy) * canyonBlend;
        tmpCol.lerp(tmpMix, Math.min(0.96, canyonVis));
      }

      // 6. SE Coastal Bluffs, Waterline Beach, Seabed & Offshore TH11+ Island
      if (wx > 69.8) {
        if (isOffshore) {
          const { landMask, bluffBoost } = evaluateOffshoreIslandMask(wx, wz);
          const islNoise = fbm2D(wx, wz, 4.8, 4793);
          if (wy >= SEA_WATER_Y - 0.05 && landMask > 0.05) {
            // Island surface: damp waterline sand -> dry sand/pebble shore -> grassy plateau -> forested upland + rocky west landing bluff
            const beachT = 1 - smoothstep(-0.22, 0.24, wy);
            const wetShoreT = 1 - smoothstep(SEA_WATER_Y - 0.02, SEA_WATER_Y + 0.20, wy);
            tmpCol.copy(cBaseMeadow).lerp(cHillMoss, smoothstep(0.45, 1.55, wy) * 0.85);
            tmpCol.lerp(cDeepPineFloor, smoothstep(1.1, 2.0, wy) * 0.62);
            tmpMix.copy(cCoastalSand).lerp(cCoastalShingle, smoothstep(0.4, 0.75, islNoise));
            tmpMix.lerp(cWetSand, wetShoreT * 0.72);
            tmpCol.lerp(tmpMix, beachT * 0.94);

            const bluffRock = Math.max(
              bluffBoost * 0.82,
              smoothstep(0.22, 0.56, steepness + (islNoise - 0.5) * 0.2) * 0.86,
            );
            if (bluffRock > 0.02) {
              tmpMix.copy(cCoastalSlate).lerp(cGraniteDark, smoothstep(0.3, 0.8, islNoise));
              tmpCol.lerp(tmpMix, Math.min(0.94, bluffRock));
            }
          } else {
            // Underwater seabed around offshore island
            const depthT = smoothstep(SEA_WATER_Y, SEABED_BASE_Y, wy);
            tmpCol.copy(cWetSand).lerp(cSeabedSand, smoothstep(0.05, 0.45, depthT));
            tmpCol.lerp(cSeabedDeep, smoothstep(0.42, 0.95, depthT));
          }
        } else {
          // Mainland SE coastal cliffs, damp swash waterline, dry shingle coves & seabed
          const dropT = smoothstep(69.9, 73.6, wx);
          if (wy >= SEA_WATER_Y - 0.04) {
            const coastNoise = fbm2D(wx, wz, 3.2, 3617);
            const pebbleNoise = valueNoise2D(wx, wz, 1.35, 4129);
            const shoreSlope = smoothstep(0.14, 0.52, steepness + (coastNoise - 0.5) * 0.22);
            const wetWashT = 1 - smoothstep(SEA_WATER_Y - 0.02, SEA_WATER_Y + 0.22, wy);
            tmpMix.copy(cCoastalSand).lerp(cCoastalShingle, smoothstep(0.35, 0.72, coastNoise * 0.7 + pebbleNoise * 0.3));
            tmpMix.lerp(cWetSand, wetWashT * 0.74 * (1 - shoreSlope * 0.45));
            tmpAux.copy(cCoastalSlate).lerp(cCoastalSlateDark, smoothstep(0.3, 0.8, coastNoise));
            if (isCanyonSide) {
              tmpAux.lerp(cTerracotta, 0.68);
            }
            tmpMix.lerp(tmpAux, shoreSlope);
            tmpCol.lerp(tmpMix, Math.max(dropT * 0.88, shoreSlope * 0.92));
          } else {
            const depthT = smoothstep(SEA_WATER_Y, SEABED_BASE_Y, wy);
            tmpCol.copy(cWetSand).lerp(cSeabedSand, smoothstep(0.05, 0.48, depthT));
            tmpCol.lerp(cSeabedDeep, smoothstep(0.45, 0.96, depthT));
          }
        }
      }

      // 7. Natural Sunken Pond Shorelines (inside the basin only — outer rim stays pure sunlit grass
      //    so the high-res 0.14u PondBasin collar feathers smoothly with ZERO dark green halo!)
      if (wy <= 0.01 && wx >= grassMinX - 0.5 && wz >= grassMinZ - 0.5 && wx <= 70.0 && wz <= 70.0) {
        const pondField = evaluateAllPondsField(state.ponds, wx, wz);
        if (pondField > 0.30) {
          const bankNoise = valueNoise2D(wx, wz, 1.4, 541);
          const pebbleNoise = valueNoise2D(wx, wz, 0.78, 673);
          const pebbleBand =
            smoothstep(0.30, 0.48, pondField) * (1 - smoothstep(0.52, 0.78, pondField));
          const mudBand = smoothstep(0.38, 0.60, pondField);
          const bedBand = smoothstep(0.58, 0.94, pondField);

          tmpMix.copy(cBankPebble).lerp(cBankMud, smoothstep(0.35, 0.75, pebbleNoise));
          tmpCol.lerp(tmpMix, pebbleBand * 0.78);
          tmpMix.copy(cBankMud).lerp(cWetLoam, smoothstep(0.32, 0.75, bankNoise));
          tmpCol.lerp(tmpMix, mudBand * 0.85);
          tmpCol.lerp(cPondBed, bedBand * 0.92);
        }
      }

      meadowColors[idx * 3] = tmpCol.r;
      meadowColors[idx * 3 + 1] = tmpCol.g;
      meadowColors[idx * 3 + 2] = tmpCol.b;
    }
  }
  meadowGeo.setAttribute('color', new THREE.BufferAttribute(meadowColors, 3));

  const meadowMat = createQuackMaterial({
    kind: 'ground',
    sharedUniforms,
    vertexColors: true,
  });

  const meadowMesh = new THREE.Mesh(meadowGeo, meadowMat);
  meadowMesh.name = 'Island_Meadow';

  // Layer-0-only far-plane atmospheric mist backdrop (2 tris, Early-Z rejected behind terrain,
  // guarantees zero seam at world outer edges without disturbing cached shadow passes!)
  const mistSkyGeo = new THREE.PlaneGeometry(2, 2);
  const mistSkyMat = new THREE.ShaderMaterial({
    name: 'AtmosphericMistBackdrop',
    glslVersion: THREE.GLSL3,
    transparent: false,
    depthTest: true,
    depthFunc: THREE.LessEqualDepth,
    depthWrite: false,
    uniforms: {
      uFogColor: sharedUniforms.uFogColor,
    },
    vertexShader: MIST_BACKDROP_VERTEX_SHADER,
    fragmentShader: MIST_BACKDROP_FRAGMENT_SHADER,
  });
  const mistSkyMesh = new THREE.Mesh(mistSkyGeo, mistSkyMat);
  mistSkyMesh.name = 'AtmosphericMistBackdrop';
  mistSkyMesh.layers.set(0);
  mistSkyMesh.frustumCulled = false;
  mistSkyMesh.renderOrder = 9999;

  const group = new THREE.Group();
  group.name = 'SurroundedFourBiomeWorld';
  group.add(meadowMesh, mistSkyMesh);

  return {
    group,
    meadowMesh,
    dispose: () => {
      meadowGeo.dispose();
      meadowMat.dispose();
      mistSkyGeo.dispose();
      mistSkyMat.dispose();
    },
  };
}
