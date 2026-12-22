import * as THREE from 'three';
import {
  ALL_SEED_IDS,
  CELL_WORLD_SIZE,
  PLOT_WORLD_SIZE,
  SEED_DEFINITIONS,
  SUBDIVISIONS_PER_PLOT,
  baseElevationForTerrain,
  buildingConstructionProgress,
  buildingFootprintHeight,
  buildingFootprintWidth,
  buildingMaxLocalUnits,
  buildingMaxWorkers,
  buildingStoredUnits,
  calculateAvailableWorkers,
  computeMapMicroBounds,
  expandFarmBedsForLevel,
  farmMaxWaterForLevel,
  getPathAt,
  getSeedCount,
  getTownHallLevel,
  isBuildingOperational,
  isBuildingStorageFull,
  isCollectibleBuildingType,
  isDirectionalChainPathType,
  isLivestockBuildingType,
  isSeedUnlockedForTownHall,
  isTwoByTwoPathType,
  isValidStorableItemId,
  seedWaterCost,
  snapRoadCoord,
  validDirectionalPathGhostCoords,
  type BuildingType,
  type GridCoord,
  type ItemBag,
  type PathType,
  type PlacedBuilding,
  type StorableItemId,
  type TownState,
} from '../core';

/**
 * Interaction overlays for the native hi-res painterly renderer:
 *  - terrain-contoured selection rings with chunky corner brackets
 *  - soft radial ground glow
 *  - per-cell green/red placement footprint grid
 *  - `SelectionHighlighter`: ring + glow + emissive rim lift + 140ms micro-bounce
 *  - `DirectionalPathOverlay`: 4-direction tap-arrow chain extension overlay for roads & borders
 *  - `collectWorldActionBubbles`: single-badge actionable status ladder per building
 *    (`constructing` -> `collect` [50%/75%/100%] -> `paused` -> `unassigned` -> `plantable`)
 */

export type WorldActionBubbleKind =
  | 'constructing'
  | 'collect'
  | 'paused'
  | 'unassigned'
  | 'plantable'
  /** Legacy pre-Wave-3 kind retained in type union for main.ts compatibility; never emitted. */
  | 'hungry';

export type WorldCollectBubbleTier = 'ready' | 'urgent' | 'full';

export type WorldActionPauseReason = 'hungry_stopped' | 'hungry_slow' | 'food_cap';

export interface WorldActionBubble {
  readonly id: string;
  readonly kind: WorldActionBubbleKind;
  readonly buildingId: string;
  readonly buildingType?: BuildingType;
  readonly row: number;
  readonly col: number;
  readonly resourceType?: StorableItemId;
  readonly storedAmount?: number;
  readonly collectTier?: WorldCollectBubbleTier;
  readonly fillRatio?: number;
  readonly isFull?: boolean;
  readonly isPlantableCue?: boolean;
  readonly openBeds?: number;
  readonly firstEmptyBedIndex?: number;
  readonly isSlowHungry?: boolean;
  readonly remainingSeconds?: number;
  readonly progressRatio?: number;
  readonly isUpgrade?: boolean;
  readonly workerArrived?: boolean;
  readonly pauseReason?: WorldActionPauseReason;
  readonly hasIdleWorkers?: boolean;
  readonly worldX: number;
  readonly worldY: number;
  readonly worldZ: number;
}

export interface CollectWorldActionBubblesOptions {
  readonly selectedBuildingId?: string | null;
  readonly rooftopHeights?: ReadonlyMap<string, number>;
}

interface CollectibleCrateSummary {
  readonly dominantItem: StorableItemId;
  readonly totalUnits: number;
  readonly fillRatio: number;
  readonly isFull: boolean;
  readonly collectTier: WorldCollectBubbleTier;
}

function summarizeCollectibleCrate(building: PlacedBuilding): CollectibleCrateSummary | null {
  if (!isCollectibleBuildingType(building.type)) return null;
  const capUnits = buildingMaxLocalUnits(building);
  if (capUnits <= 0) return null;

  const bag: ItemBag = building.storedItems;
  let totalUnits = 0;
  let dominantItem: StorableItemId | null = null;
  let dominantUnits = -1;

  for (const [rawId, rawQty] of Object.entries(bag)) {
    if (!isValidStorableItemId(rawId) || typeof rawQty !== 'number' || rawQty <= 0) continue;
    const qty = Math.floor(rawQty);
    if (qty <= 0) continue;
    totalUnits += qty;
    if (
      qty > dominantUnits ||
      (qty === dominantUnits && dominantItem !== null && rawId < dominantItem)
    ) {
      dominantItem = rawId;
      dominantUnits = qty;
    }
  }

  if (!dominantItem || totalUnits < 1) return null;

  const curUnits = buildingStoredUnits(building);
  const rawFillRatio = curUnits / capUnits;
  const storageFull = isBuildingStorageFull(building) || rawFillRatio >= 0.999;
  const fillRatio = storageFull ? 1 : Math.min(0.9989, rawFillRatio);
  const isLivestockPen = isLivestockBuildingType(building.type);

  // Option A livestock pens emit a clear collect bubble for any completed waiting batch
  if (!isLivestockPen && fillRatio < 0.5) return null;

  const collectTier: WorldCollectBubbleTier = storageFull
    ? 'full'
    : fillRatio >= 0.75
      ? 'urgent'
      : 'ready';

  return {
    dominantItem,
    totalUnits,
    fillRatio,
    isFull: storageFull,
    collectTier,
  };
}

/**
 * Collects at most ONE actionable floating world status badge per building using a strict
 * priority ladder:
 *  1. `constructing`: active build or upgrade timer + progress ratio
 *  2. `collect`: collectible producer/farm/pen/workshop at `>= 50%` crate capacity
 *     (`ready` at `50%..74%`, `urgent` at `75%..99%`, `full` + `isFull` at `100%`)
 *  3. `paused`: `0` Pantry Rations starvation pause (`hungry_slow` for Farm Plots, `hungry_stopped`
 *     for other upkeep buildings)
 *  4. `unassigned`: staffed-capable building with `0` assigned workers when idle villagers exist
 *  5. `plantable`: staffed (`assignedWorkers > 0`), operational, unselected `FARM_PLOT`
 *     (`< 50%` crate fill) with `>= 1` empty bed when the player owns `>= 1` unlocked seed
 *
 * Returns `[]` immediately in read-only / visiting mode. Anchors cleanly at real building
 * rooftop heights with zero 60fps JS bobbing (CSS handles subtle inner-child motion).
 */
export function collectWorldActionBubbles(
  state: TownState,
  _nowMs: number | null,
  readOnly = false,
  options?: CollectWorldActionBubblesOptions,
): WorldActionBubble[] {
  if (readOnly) return [];

  const out: WorldActionBubble[] = [];
  const idleWorkers = calculateAvailableWorkers(state);
  const thLv = getTownHallLevel(state);
  let minOwnedUnlockedSeedWaterCost = Infinity;
  for (let si = 0; si < ALL_SEED_IDS.length; si += 1) {
    const sid = ALL_SEED_IDS[si]!;
    if (isSeedUnlockedForTownHall(sid, thLv) && getSeedCount(state.seedPouch, sid) > 0) {
      const wCost = seedWaterCost(sid);
      if (wCost < minOwnedUnlockedSeedWaterCost) {
        minOwnedUnlockedSeedWaterCost = wCost;
      }
    }
  }
  const hasUnlockedSeeds = Number.isFinite(minOwnedUnlockedSeedWaterCost);
  const selectedBuildingId = options?.selectedBuildingId ?? null;
  const rooftopHeights = options?.rooftopHeights;

  for (const tile of state.tiles) {
    const b = tile.building;
    if (!b) continue;

    const fw = buildingFootprintWidth(b);
    const fh = buildingFootprintHeight(b);
    const cx = (b.microCol + fw * 0.5) * CELL_WORLD_SIZE;
    const cz = (b.microRow + fh * 0.5) * CELL_WORLD_SIZE;
    const elev = baseElevationForTerrain(tile.terrain);
    const worldFw = fw * CELL_WORLD_SIZE;
    const worldY =
      rooftopHeights?.get(b.id) ??
      elev + (b.isUnderConstruction ? 2.25 : worldFw <= 3 ? 2.45 : worldFw <= 4 ? 2.85 : 3.35);

    // Priority 1: Active construction or upgrade (shows "En route" until Builder physically arrives)
    if (b.isUnderConstruction) {
      const builderArrived = b.builderArrived !== false;
      out.push({
        id: builderArrived ? `constructing_${b.id}` : `constructing_enroute_${b.id}`,
        kind: 'constructing',
        buildingId: b.id,
        buildingType: b.type,
        row: tile.row,
        col: tile.col,
        remainingSeconds: Math.max(0, Math.ceil(b.constructionSecondsRemaining)),
        progressRatio: builderArrived ? buildingConstructionProgress(b) : 0,
        isUpgrade: b.isUpgrading === true || b.level > 1,
        workerArrived: builderArrived,
        worldX: cx,
        worldY,
        worldZ: cz,
      });
      continue;
    }

    // Operational building whose newly assigned worker is still walking over:
    // show NO "En route" badge (reserved strictly for construction & obstacle/tree/pond clearing)
    // and suppress secondary badges until the worker arrives so only the `+1 Worker` pop appears.
    if (b.assignedWorkers > 0 && b.workerArrived === false) {
      continue;
    }

    // Priority 2: Resource Collection Bubble (>= 50% local crate capacity, or ripe FARM_PLOT bed ready to harvest)
    const crate = summarizeCollectibleCrate(b);
    if (crate) {
      out.push({
        id: `collect_${b.id}`,
        kind: 'collect',
        buildingId: b.id,
        buildingType: b.type,
        row: tile.row,
        col: tile.col,
        resourceType: crate.dominantItem,
        storedAmount: crate.totalUnits,
        collectTier: crate.collectTier,
        fillRatio: crate.fillRatio,
        isFull: crate.isFull,
        worldX: cx,
        worldY,
        worldZ: cz,
      });
      continue;
    }
    if (b.type === 'FARM_PLOT' && b.cropBeds) {
      let readyCount = 0;
      let firstReadyItem: StorableItemId | null = null;
      for (let bi = 0; bi < b.cropBeds.length; bi += 1) {
        const bed = b.cropBeds[bi]!;
        if (bed.seedId && bed.totalSeconds > 0 && bed.elapsedSeconds + 1e-7 >= bed.totalSeconds) {
          readyCount += 1;
          if (!firstReadyItem) firstReadyItem = SEED_DEFINITIONS[bed.seedId].cropId;
        }
      }
      if (readyCount > 0 && firstReadyItem) {
        out.push({
          id: `collect_${b.id}`,
          kind: 'collect',
          buildingId: b.id,
          buildingType: b.type,
          row: tile.row,
          col: tile.col,
          resourceType: firstReadyItem,
          storedAmount: readyCount,
          collectTier: 'ready',
          fillRatio: 0.75,
          isFull: false,
          worldX: cx,
          worldY,
          worldZ: cz,
        });
        continue;
      }
    }

    // Priority 3: Unassigned worker slot (shown when idle villagers are available and not selected)
    if (
      idleWorkers > 0 &&
      buildingMaxWorkers(b) > 0 &&
      b.assignedWorkers === 0 &&
      b.id !== selectedBuildingId
    ) {
      out.push({
        id: `unassigned_${b.id}`,
        kind: 'unassigned',
        buildingId: b.id,
        buildingType: b.type,
        row: tile.row,
        col: tile.col,
        hasIdleWorkers: true,
        worldX: cx,
        worldY,
        worldZ: cz,
      });
      continue;
    }

    // Priority 5: Empty Farm Bed Sprout Cue (staffed FARM_PLOT only, unselected, >= 1 open bed, >= 1 unlocked seed & sufficient water)
    if (
      b.type === 'FARM_PLOT' &&
      b.assignedWorkers > 0 &&
      isBuildingOperational(b) &&
      b.id !== selectedBuildingId &&
      hasUnlockedSeeds &&
      (b.waterCurrent ?? farmMaxWaterForLevel(b.level)) >= minOwnedUnlockedSeedWaterCost
    ) {
      const beds = expandFarmBedsForLevel(b.cropBeds, b.level);
      let openBeds = 0;
      let firstEmptyBedIndex = 0;
      let foundEmpty = false;
      for (let bi = 0; bi < beds.length; bi += 1) {
        const bed = beds[bi]!;
        if (!bed.seedId) {
          openBeds += 1;
          if (!foundEmpty) {
            firstEmptyBedIndex = bed.bedIndex;
            foundEmpty = true;
          }
        }
      }
      if (openBeds >= 1) {
        out.push({
          id: `plantable_${b.id}`,
          kind: 'plantable',
          buildingId: b.id,
          buildingType: b.type,
          row: tile.row,
          col: tile.col,
          isPlantableCue: true,
          openBeds,
          firstEmptyBedIndex,
          worldX: cx,
          worldY,
          worldZ: cz,
        });
      }
    }
  }

  return out;
}

export type TerrainHeightFn = (x: number, z: number) => number;

export type HighlightShape =
  | {
      readonly type: 'rect';
      readonly cx: number;
      readonly cz: number;
      readonly halfW: number;
      readonly halfH: number;
      readonly cornerRadius?: number;
      /** `'inset'` snaps the outer edge of the outline 100% flush onto `[cx ± halfW] × [cz ± halfH]` with sharp 90° corners. */
      readonly align?: 'center' | 'inset';
    }
  | { readonly type: 'circle'; readonly cx: number; readonly cz: number; readonly radius: number }
  | {
      readonly type: 'organic';
      readonly cx: number;
      readonly cz: number;
      readonly points: readonly { readonly x: number; readonly z: number }[];
    };

export interface SelectionPalette {
  readonly ring: number;
  readonly ringEdge: number;
  readonly glow: number;
  readonly rim: number;
}

/** Warm sunlit parchment-gold (buildings / rim plots), warm amber (choppable trees), aqua-white (ponds). */
export const SELECTION_PALETTES = {
  building: { ring: 0xffdf80, ringEdge: 0x3b2c15, glow: 0xffe494, rim: 0xffdc8a },
  tree: { ring: 0xffbe66, ringEdge: 0x452810, glow: 0xffc675, rim: 0xffc670 },
  pond: { ring: 0xe6fbff, ringEdge: 0x164a5e, glow: 0xaef2ff, rim: 0xc2f6ff },
  rim_plot: { ring: 0xffdf80, ringEdge: 0x3b2c15, glow: 0xffe494, rim: 0xffdc8a },
  path: { ring: 0xf4e7c6, ringEdge: 0x3e321f, glow: 0xf8edd0, rim: 0xf6e8c2 },
} as const satisfies Record<string, SelectionPalette>;

const OVERLAY_VERTEX_SHADER = /* glsl */ `
attribute float aEdge;
attribute float aCorner;
attribute vec3 aTint;
varying float vEdge;
varying float vCorner;
varying vec3 vTint;
void main() {
  vEdge = aEdge;
  vCorner = aCorner;
  vTint = aTint;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

/** Crisp 2-tone symmetric ring used by center-aligned ribbons (territory border, light radii, path anchors). */
const RING_FRAGMENT_SHADER = /* glsl */ `
layout(location = 0) out vec4 outColor;
uniform vec3 uCore;
uniform vec3 uEdgeColor;
uniform float uOpacity;
uniform float uPulse;
varying float vEdge;
varying float vCorner;
vec3 linearToSRGB(vec3 c) {
  return pow(max(c, vec3(0.0)), vec3(1.0 / 2.2));
}
void main() {
  float e = abs(vEdge * 2.0 - 1.0);
  float core = 1.0 - smoothstep(0.48, 0.62, e);
  vec3 coreSrgb = linearToSRGB(uCore);
  vec3 edgeSrgb = linearToSRGB(uEdgeColor);
  vec3 col = mix(edgeSrgb, coreSrgb * (1.0 + 0.10 * uPulse + 0.12 * vCorner), core);
  float alpha = (1.0 - smoothstep(0.86, 1.0, e)) * uOpacity;
  outColor = vec4(min(col, vec3(0.985)), alpha);
}
`;

/**
 * Refined asymmetric storybook plot outline (`vEdge`: 0 inner plot edge -> 1 exact outer boundary):
 *  - Single delicate dark warm-umber contact hairline strictly on the outer edge (zero inner dark
 *    double-wire artifact on dirt pads or grass)
 *  - Clean luminous parchment-gold core band, gently lifted toward warm ivory at mitered L-corners
 *  - Soft feathered inner falloff so the outline breathes naturally into the ground
 */
const PLOT_RING_FRAGMENT_SHADER = /* glsl */ `
layout(location = 0) out vec4 outColor;
uniform vec3 uCore;
uniform vec3 uEdgeColor;
uniform float uOpacity;
uniform float uPulse;
uniform float uIvoryMix;
uniform float uOuterShadow;
varying float vEdge;
varying float vCorner;
vec3 linearToSRGB(vec3 c) {
  return pow(max(c, vec3(0.0)), vec3(1.0 / 2.2));
}
void main() {
  float v = clamp(vEdge, 0.0, 1.0);
  vec3 coreSrgb = linearToSRGB(uCore);
  vec3 edgeSrgb = linearToSRGB(uEdgeColor);
  vec3 ivory = vec3(0.992, 0.968, 0.898);

  // Subtle warm parchment-ivory lift (especially crisp at the 4 mitered corner brackets)
  vec3 baseLine = mix(coreSrgb, ivory, clamp(uIvoryMix + 0.28 * vCorner + 0.05 * uPulse, 0.0, 0.72));
  baseLine *= 0.97 + 0.06 * smoothstep(0.16, 0.74, v) + 0.05 * uPulse;

  // Fine outer contact hairline (outermost ~16% of band) for crisp legibility on grass & dirt
  float outerHairline = smoothstep(0.80, 0.90, v) * uOuterShadow;
  vec3 col = mix(baseLine, edgeSrgb, outerHairline);

  // Sleek feathered inner edge (sharper on corner L-brackets so corners lock with precision)
  float innerFeather = mix(0.24, 0.12, vCorner);
  float innerFade = smoothstep(0.0, innerFeather, v);
  float outerAA = 1.0 - smoothstep(0.93, 1.0, v);
  float strength = mix(0.76, 1.0, vCorner);
  float alpha = innerFade * outerAA * uOpacity * strength;
  outColor = vec4(min(col, vec3(0.992)), alpha);
}
`;

/**
 * Edge-hugging inward perimeter wash (`vEdge`: 0 plot center -> 1 exact outer perimeter).
 * Gently illuminates the interior lip right inside the plot outline while leaving the building
 * center and ground pad completely clear and un-fogged.
 */
const PLOT_GLOW_FRAGMENT_SHADER = /* glsl */ `
layout(location = 0) out vec4 outColor;
uniform vec3 uCore;
uniform float uOpacity;
uniform float uPulse;
varying float vEdge;
vec3 linearToSRGB(vec3 c) {
  return pow(max(c, vec3(0.0)), vec3(1.0 / 2.2));
}
void main() {
  float f = clamp(vEdge, 0.0, 1.0);
  // Soft sunlit inward halo concentrated along the outer ~28% perimeter lip, zero haze at center
  float edgeBand = pow(smoothstep(0.56, 0.97, f), 1.75);
  // Crisp outer taper right at the exact plot edge so glow never bleeds past the border
  float outerClip = 1.0 - smoothstep(0.97, 1.0, f);
  float alpha = edgeBand * outerClip * uOpacity * (0.90 + 0.10 * uPulse);
  vec3 col = mix(linearToSRGB(uCore), vec3(0.995, 0.972, 0.905), 0.32);
  outColor = vec4(col, alpha);
}
`;

/** Per-vertex tinted placement grid cells with crisp border lines. */
const GRID_FRAGMENT_SHADER = /* glsl */ `
layout(location = 0) out vec4 outColor;
uniform float uOpacity;
varying float vEdge;
varying float vCorner;
varying vec3 vTint;
vec3 linearToSRGB(vec3 c) {
  return pow(max(c, vec3(0.0)), vec3(1.0 / 2.2));
}
void main() {
  // vEdge = distance-to-cell-border in [0, 0.5]; vCorner = 1 on the outer footprint border
  float line = 1.0 - smoothstep(0.035, 0.07, vEdge);
  float outer = vCorner * (1.0 - smoothstep(0.06, 0.12, vEdge));
  float fill = 0.30;
  vec3 tintSrgb = linearToSRGB(vTint);
  vec3 col = mix(tintSrgb, min(tintSrgb * 1.35 + 0.08, vec3(0.97)), max(line, outer));
  float alpha = max(fill, max(line * 0.85, outer)) * uOpacity;
  outColor = vec4(col, alpha);
}
`;

/** Directional arrow cell pad with hover brightening & crisp border. */
const ARROW_PAD_FRAGMENT_SHADER = /* glsl */ `
layout(location = 0) out vec4 outColor;
uniform vec3 uColor;
uniform float uOpacity;
uniform float uHover;
varying float vEdge;
varying float vCorner;
vec3 linearToSRGB(vec3 c) {
  return pow(max(c, vec3(0.0)), vec3(1.0 / 2.2));
}
void main() {
  float line = 1.0 - smoothstep(0.04, 0.085, vEdge);
  float outer = vCorner * (1.0 - smoothstep(0.07, 0.14, vEdge));
  float fill = mix(0.32, 0.52, uHover);
  vec3 baseSrgb = linearToSRGB(uColor);
  vec3 brightSrgb = min(baseSrgb * mix(1.0, 1.18, uHover) + vec3(0.06 * uHover), vec3(0.985));
  vec3 edgeSrgb = min(brightSrgb * 1.24 + 0.08, vec3(0.985));
  vec3 col = mix(brightSrgb, edgeSrgb, max(line, outer));
  float alpha = max(fill, max(line * 0.90, outer)) * mix(uOpacity, min(1.0, uOpacity + 0.08), uHover);
  outColor = vec4(col, alpha);
}
`;

/** Clean flat sRGB chevron shader for 2-layer directional tap arrows. */
const FLAT_CHEVRON_FRAGMENT_SHADER = /* glsl */ `
layout(location = 0) out vec4 outColor;
uniform vec3 uColor;
uniform float uOpacity;
uniform float uBoost;
vec3 linearToSRGB(vec3 c) {
  return pow(max(c, vec3(0.0)), vec3(1.0 / 2.2));
}
void main() {
  vec3 col = min(linearToSRGB(uColor) * uBoost, vec3(0.985));
  outColor = vec4(col, uOpacity);
}
`;

function makeOverlayMaterial(
  fragment: string,
  uniforms: Record<string, THREE.IUniform>,
  opts: { depthTest: boolean; depthFunc?: THREE.DepthModes; renderOrder?: number } = { depthTest: true },
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    name: 'InteractionOverlay',
    glslVersion: THREE.GLSL3,
    transparent: true,
    depthWrite: false,
    depthTest: opts.depthTest,
    depthFunc: opts.depthFunc ?? THREE.LessEqualDepth,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    uniforms,
    vertexShader: OVERLAY_VERTEX_SHADER,
    fragmentShader: fragment,
  });
}

interface PerimeterPoint {
  readonly x: number;
  readonly z: number;
  readonly nx: number;
  readonly nz: number;
  /** 1 near rectangle corners (corner-bracket accent), 0 mid-edge. */
  readonly corner: number;
}

function samplePerimeter(shape: HighlightShape, spacing = 0.22): PerimeterPoint[] {
  const pts: PerimeterPoint[] = [];
  if (shape.type === 'circle') {
    const segs = Math.max(28, Math.ceil((Math.PI * 2 * shape.radius) / spacing));
    for (let i = 0; i < segs; i += 1) {
      const a = (i / segs) * Math.PI * 2;
      const nx = Math.cos(a);
      const nz = Math.sin(a);
      pts.push({ x: shape.cx + nx * shape.radius, z: shape.cz + nz * shape.radius, nx, nz, corner: 0 });
    }
    return pts;
  }

  if (shape.type === 'organic') {
    const src = shape.points;
    const n = src.length;
    if (n < 3) return pts;
    for (let i = 0; i < n; i += 1) {
      const prev = src[(i + n - 1) % n]!;
      const cur = src[i]!;
      const next = src[(i + 1) % n]!;
      const tx = next.x - prev.x;
      const tz = next.z - prev.z;
      const tLen = Math.hypot(tx, tz) || 1;
      // Candidate outward normal perpendicular to tangent, oriented away from `(cx, cz)`
      let nx = tz / tLen;
      let nz = -tx / tLen;
      if (nx * (cur.x - shape.cx) + nz * (cur.z - shape.cz) < 0) {
        nx = -nx;
        nz = -nz;
      }
      pts.push({ x: cur.x, z: cur.z, nx, nz, corner: 0 });
    }
    return pts;
  }

  const rc = Math.min(shape.cornerRadius ?? 0.35, shape.halfW * 0.6, shape.halfH * 0.6);
  const ix = shape.halfW - rc;
  const iz = shape.halfH - rc;
  const bracketLen = Math.min(1.1, Math.min(shape.halfW, shape.halfH) * 0.7);
  const cornerWeight = (x: number, z: number) => {
    const dx = shape.halfW - Math.abs(x - shape.cx);
    const dz = shape.halfH - Math.abs(z - shape.cz);
    const along = Math.max(dx, dz);
    return 1 - Math.min(1, Math.max(0, (along - rc) / bracketLen));
  };
  // Corner arc centers in order: (+x,+z) -> (-x,+z) -> (-x,-z) -> (+x,-z), CCW in XZ
  const corners: readonly [number, number, number][] = [
    [ix, iz, 0],
    [-ix, iz, Math.PI * 0.5],
    [-ix, -iz, Math.PI],
    [ix, -iz, Math.PI * 1.5],
  ];
  for (let ci = 0; ci < 4; ci += 1) {
    const [ox, oz, a0] = corners[ci]!;
    const arcSegs = 8;
    for (let s = 0; s <= arcSegs; s += 1) {
      const a = a0 + (s / arcSegs) * Math.PI * 0.5;
      const nx = Math.cos(a);
      const nz = Math.sin(a);
      const x = shape.cx + ox + nx * rc;
      const z = shape.cz + oz + nz * rc;
      pts.push({ x, z, nx, nz, corner: cornerWeight(x, z) });
    }
    // Straight edge to the next corner's arc start
    const [nxo, nzo, na0] = corners[(ci + 1) % 4]!;
    const startA = a0 + Math.PI * 0.5;
    const sx = shape.cx + ox + Math.cos(startA) * rc;
    const sz = shape.cz + oz + Math.sin(startA) * rc;
    const ex = shape.cx + nxo + Math.cos(na0) * rc;
    const ez = shape.cz + nzo + Math.sin(na0) * rc;
    const len = Math.hypot(ex - sx, ez - sz);
    const steps = Math.max(1, Math.ceil(len / spacing));
    for (let k = 1; k < steps; k += 1) {
      const t = k / steps;
      const x = sx + (ex - sx) * t;
      const z = sz + (ez - sz) * t;
      pts.push({ x, z, nx: Math.cos(startA), nz: Math.sin(startA), corner: cornerWeight(x, z) });
    }
  }
  return pts;
}

interface ExactRectRingSample {
  readonly ix: number;
  readonly iz: number;
  readonly ox: number;
  readonly oz: number;
  readonly corner: number;
}

function isExactInsetRect(shape: HighlightShape): shape is Extract<HighlightShape, { type: 'rect' }> {
  return shape.type === 'rect' && (shape.align === 'inset' || (shape.cornerRadius ?? 0.35) <= 0.001);
}

/**
 * Samples an exact sharp-corner mitered rectangle whose outer perimeter lies 100% ON
 * `[cx - halfW, cx + halfW] × [cz - halfH, cz + halfH]` and whose inner edge steps
 * cleanly inward — ZERO rounding drift and ZERO bleed past plot/tile bounds.
 * When `cornerBoost > 0` on multi-cell plots (`>= 1.6u`), subtly thickens the 4 mitered
 * corners inward into crisp architectural L-brackets while keeping straight edges sleek.
 */
function sampleExactRectRing(
  shape: Extract<HighlightShape, { type: 'rect' }>,
  width: number,
  spacing = 0.25,
  cornerBoost = 0,
): ExactRectRingSample[] {
  const minX = shape.cx - shape.halfW;
  const maxX = shape.cx + shape.halfW;
  const minZ = shape.cz - shape.halfH;
  const maxZ = shape.cz + shape.halfH;
  const wEdge = Math.min(width, shape.halfW * 0.42, shape.halfH * 0.42);
  const minSide = Math.min(shape.halfW, shape.halfH) * 2;
  const wantBrackets = cornerBoost > 0.01 && minSide >= 1.6;
  const wCorner = wantBrackets
    ? Math.min(wEdge * (1 + cornerBoost), shape.halfW * 0.45, shape.halfH * 0.45)
    : wEdge;
  const bracketLen = wantBrackets
    ? Math.max(wCorner + 0.12, Math.min(0.68, Math.min(shape.halfW, shape.halfH) * 0.30))
    : Math.min(0.85, Math.min(shape.halfW, shape.halfH) * 0.65);
  const taperLen = wantBrackets ? Math.min(0.055, bracketLen * 0.14) : 0;

  // CCW order in XZ: (+x,+z) -> (-x,+z) -> (-x,-z) -> (+x,-z)
  const outer: readonly [number, number][] = [
    [maxX, maxZ],
    [minX, maxZ],
    [minX, minZ],
    [maxX, minZ],
  ];
  const innerUniform: readonly [number, number][] = [
    [maxX - wEdge, maxZ - wEdge],
    [minX + wEdge, maxZ - wEdge],
    [minX + wEdge, minZ + wEdge],
    [maxX - wEdge, minZ + wEdge],
  ];

  const out: ExactRectRingSample[] = [];
  for (let ci = 0; ci < 4; ci += 1) {
    const [o0x, o0z] = outer[ci]!;
    const [o1x, o1z] = outer[(ci + 1) % 4]!;
    const edgeLen = Math.hypot(o1x - o0x, o1z - o0z);
    const useEdgeBrackets =
      wantBrackets && edgeLen > 2 * (bracketLen + taperLen) + 0.14;

    if (!useEdgeBrackets) {
      const [i0x, i0z] = innerUniform[ci]!;
      const [i1x, i1z] = innerUniform[(ci + 1) % 4]!;
      const steps = Math.max(2, Math.ceil(edgeLen / spacing));
      for (let k = 0; k < steps; k += 1) {
        const t = k / steps;
        const dCorner = Math.min(t, 1 - t) * edgeLen;
        const corner = 1 - Math.min(1, Math.max(0, dCorner / Math.max(0.05, bracketLen)));
        out.push({
          ox: o0x + (o1x - o0x) * t,
          oz: o0z + (o1z - o0z) * t,
          ix: i0x + (i1x - i0x) * t,
          iz: i0z + (i1z - i0z) * t,
          corner,
        });
      }
      continue;
    }

    const tx = (o1x - o0x) / edgeLen;
    const tz = (o1z - o0z) / edgeLen;
    // Inward perpendicular normal for CCW XZ perimeter: (-tz, tx)
    const inx = -tz;
    const inz = tx;

    const pushEdgeSample = (d: number, inset: number, corner: number): void => {
      const ox = o0x + tx * d;
      const oz = o0z + tz * d;
      out.push({
        ox,
        oz,
        ix: ox + inx * inset,
        iz: oz + inz * inset,
        corner,
      });
    };

    // 1. Exact 45° mitered corner vertex (`d = 0`)
    out.push({
      ox: o0x,
      oz: o0z,
      ix: o0x + (tx + inx) * wCorner,
      iz: o0z + (tz + inz) * wCorner,
      corner: 1,
    });

    // 2. Start bracket leg (`wCorner .. bracketLen`)
    const legSpan = bracketLen - wCorner;
    const legSteps = Math.max(1, Math.ceil(legSpan / spacing));
    for (let k = 1; k <= legSteps; k += 1) {
      pushEdgeSample(wCorner + (legSpan * k) / legSteps, wCorner, 1);
    }

    // 3. Crisp chamfer step down to sleek straight edge (`bracketLen + taperLen`)
    const midStart = bracketLen + taperLen;
    const midEnd = edgeLen - bracketLen - taperLen;
    pushEdgeSample(midStart, wEdge, 0);

    // 4. Sleek straight middle run (`midStart .. midEnd`)
    const midSpan = midEnd - midStart;
    const midSteps = Math.max(1, Math.ceil(midSpan / spacing));
    for (let k = 1; k <= midSteps; k += 1) {
      pushEdgeSample(midStart + (midSpan * k) / midSteps, wEdge, 0);
    }

    // 5. Crisp chamfer step up into end bracket leg (`edgeLen - bracketLen .. edgeLen - wCorner`)
    const endLegStart = edgeLen - bracketLen;
    pushEdgeSample(endLegStart, wCorner, 1);
    const endLegSpan = edgeLen - wCorner - endLegStart;
    if (endLegSpan > spacing * 1.15) {
      const endSteps = Math.ceil(endLegSpan / spacing);
      for (let k = 1; k < endSteps; k += 1) {
        pushEdgeSample(endLegStart + (endLegSpan * k) / endSteps, wCorner, 1);
      }
    }
  }
  return out;
}

export function buildContourRingGeometry(
  shape: HighlightShape,
  terrain: TerrainHeightFn,
  width: number,
  cornerBoost = 0.5,
  lift = 0.035,
): THREE.BufferGeometry {
  if (isExactInsetRect(shape)) {
    const samples = sampleExactRectRing(shape, width, 0.25, cornerBoost);
    const n = samples.length;
    const pos = new Float32Array(n * 2 * 3);
    const edge = new Float32Array(n * 2);
    const corner = new Float32Array(n * 2);
    const tint = new Float32Array(n * 2 * 3);
    for (let i = 0; i < n; i += 1) {
      const s = samples[i]!;
      pos.set(
        [s.ix, terrain(s.ix, s.iz) + lift, s.iz, s.ox, terrain(s.ox, s.oz) + lift, s.oz],
        i * 6,
      );
      edge[i * 2] = 0;
      edge[i * 2 + 1] = 1;
      corner[i * 2] = s.corner;
      corner[i * 2 + 1] = s.corner;
    }
    const idx: number[] = [];
    for (let i = 0; i < n; i += 1) {
      const a = i * 2;
      const b = ((i + 1) % n) * 2;
      idx.push(a, b, a + 1, a + 1, b, b + 1);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aEdge', new THREE.BufferAttribute(edge, 1));
    geo.setAttribute('aCorner', new THREE.BufferAttribute(corner, 1));
    geo.setAttribute('aTint', new THREE.BufferAttribute(tint, 3));
    geo.setIndex(idx);
    return geo;
  }

  const pts = samplePerimeter(shape);
  const n = pts.length;
  const pos = new Float32Array(n * 2 * 3);
  const edge = new Float32Array(n * 2);
  const corner = new Float32Array(n * 2);
  const tint = new Float32Array(n * 2 * 3);
  for (let i = 0; i < n; i += 1) {
    const p = pts[i]!;
    const w = width * (1 + cornerBoost * p.corner);
    const ix = p.x - p.nx * w * 0.5;
    const iz = p.z - p.nz * w * 0.5;
    const ox = p.x + p.nx * w * 0.5;
    const oz = p.z + p.nz * w * 0.5;
    pos.set([ix, terrain(ix, iz) + lift, iz, ox, terrain(ox, oz) + lift, oz], i * 6);
    edge[i * 2] = 0;
    edge[i * 2 + 1] = 1;
    corner[i * 2] = p.corner;
    corner[i * 2 + 1] = p.corner;
  }
  const idx: number[] = [];
  for (let i = 0; i < n; i += 1) {
    const a = i * 2;
    const b = ((i + 1) % n) * 2;
    idx.push(a, b, a + 1, a + 1, b, b + 1);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aEdge', new THREE.BufferAttribute(edge, 1));
  geo.setAttribute('aCorner', new THREE.BufferAttribute(corner, 1));
  geo.setAttribute('aTint', new THREE.BufferAttribute(tint, 3));
  geo.setIndex(idx);
  return geo;
}

export function buildContourGlowGeometry(
  shape: HighlightShape,
  terrain: TerrainHeightFn,
  outset: number,
  lift = 0.065,
): THREE.BufferGeometry {
  const exactRect = isExactInsetRect(shape);
  const exactSamples = exactRect ? sampleExactRectRing(shape, 0.05, 0.35) : null;
  const pts = exactSamples ? null : samplePerimeter(shape, 0.35);
  const n = exactSamples ? exactSamples.length : pts!.length;
  const rings = [0.20, 0.40, 0.60, 0.78, 0.90, 1.0];
  const cx = shape.cx;
  const cz = shape.cz;
  const vCount = 1 + n * rings.length;
  const pos = new Float32Array(vCount * 3);
  const edge = new Float32Array(vCount);
  const corner = new Float32Array(vCount);
  const tint = new Float32Array(vCount * 3);
  pos.set([cx, terrain(cx, cz) + lift, cz], 0);
  edge[0] = 0;
  for (let r = 0; r < rings.length; r += 1) {
    const t = rings[r]!;
    for (let i = 0; i < n; i += 1) {
      let px: number;
      let pz: number;
      if (exactSamples) {
        const s = exactSamples[i]!;
        px = s.ox;
        pz = s.oz;
      } else {
        const p = pts![i]!;
        px = p.x + p.nx * outset;
        pz = p.z + p.nz * outset;
      }
      const x = cx + (px - cx) * t;
      const z = cz + (pz - cz) * t;
      const vi = 1 + r * n + i;
      pos.set([x, terrain(x, z) + lift, z], vi * 3);
      edge[vi] = t;
    }
  }
  const idx: number[] = [];
  for (let i = 0; i < n; i += 1) {
    idx.push(0, 1 + i, 1 + ((i + 1) % n));
  }
  for (let r = 0; r < rings.length - 1; r += 1) {
    for (let i = 0; i < n; i += 1) {
      const a = 1 + r * n + i;
      const b = 1 + r * n + ((i + 1) % n);
      const c = 1 + (r + 1) * n + i;
      const d = 1 + (r + 1) * n + ((i + 1) % n);
      idx.push(a, c, b, b, c, d);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aEdge', new THREE.BufferAttribute(edge, 1));
  geo.setAttribute('aCorner', new THREE.BufferAttribute(corner, 1));
  geo.setAttribute('aTint', new THREE.BufferAttribute(tint, 3));
  geo.setIndex(idx);
  return geo;
}

export type PlacementGridCellState = 'ok' | 'refund_road' | 'swap' | 'blocked';

export interface PlacementGridCell {
  readonly row: number;
  readonly col: number;
  readonly blocked: boolean;
  readonly state?: PlacementGridCellState;
}

const GRID_GREEN = new THREE.Color(0x5fe07a);
const GRID_AMBER = new THREE.Color(0xf5c34c);
const GRID_SWAP = new THREE.Color(0x4cc9f0);
const GRID_RED = new THREE.Color(0xff5a4a);
const GRID_SOFT_RED = new THREE.Color(0xe8846f);

/**
 * Crisp per-cell footprint grid: every cell gets its own inset quad:
 * - Green when clear & valid
 * - Warm amber-gold when overwriting a refundable flat road (`DIRT_PATH`/`COBBLE_PATH`)
 * - Crisp luminous sky-cyan when Move-Mode swaps positions with another building
 * - Bright red where blocked by building, construct, obstacle, or invalid terrain
 * - Soft-red when the cell itself is open but the overall placement is invalid
 */
export function buildPlacementGridGeometry(
  cells: readonly PlacementGridCell[],
  footprint: { readonly minRow: number; readonly minCol: number; readonly maxRow: number; readonly maxCol: number },
  allValid: boolean,
  terrain: TerrainHeightFn,
  lift = 0.072,
): THREE.BufferGeometry {
  const sub = 2; // 0.25u elevation sampling per 0.5u cell
  const vertsPerCell = (sub + 1) * (sub + 1);
  const pos = new Float32Array(cells.length * vertsPerCell * 3);
  const edge = new Float32Array(cells.length * vertsPerCell);
  const corner = new Float32Array(cells.length * vertsPerCell);
  const tint = new Float32Array(cells.length * vertsPerCell * 3);
  const idx: number[] = [];

  for (let ci = 0; ci < cells.length; ci += 1) {
    const cell = cells[ci]!;
    const st: PlacementGridCellState =
      cell.state ?? (cell.blocked ? 'blocked' : 'ok');
    const col =
      st === 'blocked'
        ? GRID_RED
        : allValid
          ? st === 'swap'
            ? GRID_SWAP
            : st === 'refund_road'
              ? GRID_AMBER
              : GRID_GREEN
          : GRID_SOFT_RED;
    const base = ci * vertsPerCell;
    for (let j = 0; j <= sub; j += 1) {
      for (let i = 0; i <= sub; i += 1) {
        const u = i / sub;
        const v = j / sub;
        const x = (cell.col + u) * CELL_WORLD_SIZE;
        const z = (cell.row + v) * CELL_WORLD_SIZE;
        const vi = base + j * (sub + 1) + i;
        pos.set([x, terrain(x, z) + lift, z], vi * 3);
        edge[vi] = Math.min(u, 1 - u, v, 1 - v);
        const onOuter =
          (u === 0 && cell.col === footprint.minCol) ||
          (u === 1 && cell.col === footprint.maxCol) ||
          (v === 0 && cell.row === footprint.minRow) ||
          (v === 1 && cell.row === footprint.maxRow);
        corner[vi] = onOuter ? 1 : 0;
        tint.set([col.r, col.g, col.b], vi * 3);
      }
    }
    for (let j = 0; j < sub; j += 1) {
      for (let i = 0; i < sub; i += 1) {
        const a = base + j * (sub + 1) + i;
        const b = a + 1;
        const c = a + (sub + 1);
        const d = c + 1;
        idx.push(a, c, b, b, c, d);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aEdge', new THREE.BufferAttribute(edge, 1));
  geo.setAttribute('aCorner', new THREE.BufferAttribute(corner, 1));
  geo.setAttribute('aTint', new THREE.BufferAttribute(tint, 3));
  geo.setIndex(idx);
  return geo;
}

export function createPlacementGridMaterial(
  opacity = 0.92,
  depthTest = true,
  depthFunc: THREE.DepthModes = THREE.LessEqualDepth,
): THREE.ShaderMaterial {
  return makeOverlayMaterial(
    GRID_FRAGMENT_SHADER,
    { uOpacity: { value: opacity } },
    { depthTest, depthFunc },
  );
}

export function createRingOverlayMaterial(
  coreHex: number,
  edgeHex: number,
  opacity = 0.92,
  opts: { readonly depthTest?: boolean; readonly depthFunc?: THREE.DepthModes; readonly pulse?: number } = {},
): THREE.ShaderMaterial {
  return makeOverlayMaterial(
    RING_FRAGMENT_SHADER,
    {
      uCore: { value: new THREE.Color(coreHex) },
      uEdgeColor: { value: new THREE.Color(edgeHex) },
      uOpacity: { value: opacity },
      uPulse: { value: opts.pulse ?? 0.2 },
    },
    {
      depthTest: opts.depthTest ?? true,
      depthFunc: opts.depthFunc ?? THREE.LessEqualDepth,
    },
  );
}

interface RimGlowBinding {
  readonly mesh: THREE.Mesh;
  readonly original: THREE.Material | THREE.Material[];
  readonly clones: THREE.ShaderMaterial[];
}

export interface SelectionHighlightRequest {
  readonly shape: HighlightShape;
  readonly palette: SelectionPalette;
  readonly terrain: TerrainHeightFn;
  readonly ringWidth?: number;
  /** 3D object whose meshes receive the emissive rim lift & micro-bounce. */
  readonly target?: THREE.Object3D | null;
  /** Re-trigger the 140ms tap bounce (false when merely refreshing after a state sync). */
  readonly bounce?: boolean;
}

export interface SelectionHighlighterOptions {
  readonly name?: string;
  readonly ringOpacity?: number;
  readonly ringXrayOpacity?: number;
  readonly glowOpacity?: number;
  readonly glowOutset?: number;
  readonly rimBaseStrength?: number;
  readonly rimPulseStrength?: number;
  readonly pulseSpeed?: number;
  readonly enableBounce?: boolean;
  readonly renderOrderBase?: number;
  /** Subtle inward L-bracket thickening at the 4 corners of exact plot rectangles. */
  readonly cornerBoost?: number;
  /** Warm parchment-ivory blend (`0..1`) so hover reads airy & storybook while selection reads golden. */
  readonly ivoryMix?: number;
  /** Strength of the single fine outer contact hairline (`0..1`). */
  readonly outerShadowStrength?: number;
  /** Ground-hugged vertical lift for flat plot rectangles (minimizes isometric parallax). */
  readonly exactRingLift?: number;
  /** Ground-hugged vertical lift for the inward perimeter wash on flat plot rectangles. */
  readonly exactGlowLift?: number;
}

const GLOW_RINGS = [0.28, 0.54, 0.72, 0.84, 0.93, 1.0] as const;
const INITIAL_RING_CAP_PTS = 384;
const INITIAL_GLOW_CAP_PTS = 256;

interface RingBufferPool {
  capPts: number;
  geo: THREE.BufferGeometry;
  pos: Float32Array;
  edge: Float32Array;
  corner: Float32Array;
  index: Uint16Array | Uint32Array;
  posAttr: THREE.BufferAttribute;
  cornerAttr: THREE.BufferAttribute;
  indexAttr: THREE.BufferAttribute;
}

interface GlowBufferPool {
  capPts: number;
  geo: THREE.BufferGeometry;
  pos: Float32Array;
  edge: Float32Array;
  index: Uint16Array | Uint32Array;
  posAttr: THREE.BufferAttribute;
  edgeAttr: THREE.BufferAttribute;
  indexAttr: THREE.BufferAttribute;
}

function createRingBufferPool(capPts: number): RingBufferPool {
  const maxVerts = capPts * 2;
  const maxIdx = capPts * 6;
  const pos = new Float32Array(maxVerts * 3);
  const edge = new Float32Array(maxVerts);
  const corner = new Float32Array(maxVerts);
  const tint = new Float32Array(maxVerts * 3);
  for (let i = 0; i < capPts; i += 1) {
    edge[i * 2] = 0;
    edge[i * 2 + 1] = 1;
  }
  const index = maxVerts > 65535 ? new Uint32Array(maxIdx) : new Uint16Array(maxIdx);
  const posAttr = new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage);
  const edgeAttr = new THREE.BufferAttribute(edge, 1);
  const cornerAttr = new THREE.BufferAttribute(corner, 1).setUsage(THREE.DynamicDrawUsage);
  const tintAttr = new THREE.BufferAttribute(tint, 3);
  const indexAttr = new THREE.BufferAttribute(index, 1).setUsage(THREE.DynamicDrawUsage);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', posAttr);
  geo.setAttribute('aEdge', edgeAttr);
  geo.setAttribute('aCorner', cornerAttr);
  geo.setAttribute('aTint', tintAttr);
  geo.setIndex(indexAttr);
  geo.setDrawRange(0, 0);
  return { capPts, geo, pos, edge, corner, index, posAttr, cornerAttr, indexAttr };
}

function createGlowBufferPool(capPts: number): GlowBufferPool {
  const maxVerts = 1 + capPts * GLOW_RINGS.length;
  const maxIdx = capPts * (3 + (GLOW_RINGS.length - 1) * 6);
  const pos = new Float32Array(maxVerts * 3);
  const edge = new Float32Array(maxVerts);
  const corner = new Float32Array(maxVerts);
  const tint = new Float32Array(maxVerts * 3);
  const index = maxVerts > 65535 ? new Uint32Array(maxIdx) : new Uint16Array(maxIdx);
  const posAttr = new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage);
  const edgeAttr = new THREE.BufferAttribute(edge, 1).setUsage(THREE.DynamicDrawUsage);
  const cornerAttr = new THREE.BufferAttribute(corner, 1);
  const tintAttr = new THREE.BufferAttribute(tint, 3);
  const indexAttr = new THREE.BufferAttribute(index, 1).setUsage(THREE.DynamicDrawUsage);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', posAttr);
  geo.setAttribute('aEdge', edgeAttr);
  geo.setAttribute('aCorner', cornerAttr);
  geo.setAttribute('aTint', tintAttr);
  geo.setIndex(indexAttr);
  geo.setDrawRange(0, 0);
  return { capPts, geo, pos, edge, index, posAttr, edgeAttr, indexAttr };
}

/** Selected or hovered object ring + glow + emissive rim lift + optional 140ms micro-bounce.
 *  Pre-allocates dynamic ring & glow GPU buffers ONCE in the constructor so hover/selection
 *  transitions update in-place with ZERO `BufferGeometry` allocations or disposals. */
export class SelectionHighlighter {
  public readonly group = new THREE.Group();

  private ringPool: RingBufferPool;
  private glowPool: GlowBufferPool;
  private readonly ringMesh: THREE.Mesh;
  private readonly glowMesh: THREE.Mesh;
  private readonly ringMat: THREE.ShaderMaterial;
  private readonly glowMat: THREE.ShaderMaterial;
  private readonly glowOutset: number;
  private readonly rimBaseStrength: number;
  private readonly rimPulseStrength: number;
  private readonly pulseSpeed: number;
  private readonly enableBounce: boolean;
  private readonly cornerBoost: number;
  private readonly exactRingLift: number;
  private readonly exactGlowLift: number;

  private active = false;
  private target: THREE.Object3D | null = null;
  private targetBaseScale = new THREE.Vector3(1, 1, 1);
  private rimBindings: RimGlowBinding[] = [];
  private readonly rimClonePool = new Map<THREE.Material, THREE.ShaderMaterial>();
  private rimColor = new THREE.Color(0xffdc8a);
  private bounceT = -1;
  private time = 0;

  constructor(options: SelectionHighlighterOptions = {}) {
    this.group.name = options.name ?? 'SelectionHighlight';
    this.glowOutset = options.glowOutset ?? 0.55;
    this.rimBaseStrength = options.rimBaseStrength ?? 0.36;
    this.rimPulseStrength = options.rimPulseStrength ?? 0.1;
    this.pulseSpeed = options.pulseSpeed ?? 3.0;
    this.enableBounce = options.enableBounce ?? true;
    this.cornerBoost = options.cornerBoost ?? 0.54;
    this.exactRingLift = options.exactRingLift ?? 0.035;
    this.exactGlowLift = options.exactGlowLift ?? 0.028;
    const renderOrderBase = options.renderOrderBase ?? 11;

    // Strictly depth-tested (`LessEqualDepth`) ground-hugged plot outline — NEVER renders
    // behind/through buildings or trees so structures preserve full solid 3D weight.
    this.ringMat = makeOverlayMaterial(PLOT_RING_FRAGMENT_SHADER, {
      uCore: { value: new THREE.Color(0xfbe29c) },
      uEdgeColor: { value: new THREE.Color(0x3e2f18) },
      uOpacity: { value: options.ringOpacity ?? 0.96 },
      uPulse: { value: 0 },
      uIvoryMix: { value: options.ivoryMix ?? 0.14 },
      uOuterShadow: { value: options.outerShadowStrength ?? 0.68 },
    });
    this.glowMat = makeOverlayMaterial(PLOT_GLOW_FRAGMENT_SHADER, {
      uCore: { value: new THREE.Color(0xffe8a8) },
      uOpacity: { value: options.glowOpacity ?? 0.32 },
      uPulse: this.ringMat.uniforms.uPulse!,
    });

    this.ringPool = createRingBufferPool(INITIAL_RING_CAP_PTS);
    this.glowPool = createGlowBufferPool(INITIAL_GLOW_CAP_PTS);

    this.ringMesh = new THREE.Mesh(this.ringPool.geo, this.ringMat);
    this.ringMesh.renderOrder = renderOrderBase + 1;
    this.ringMesh.frustumCulled = false;
    this.ringMesh.visible = false;

    this.glowMesh = new THREE.Mesh(this.glowPool.geo, this.glowMat);
    this.glowMesh.renderOrder = renderOrderBase;
    this.glowMesh.frustumCulled = false;
    this.glowMesh.visible = false;

    this.group.add(this.glowMesh, this.ringMesh);
  }

  public get hasSelection(): boolean {
    return this.active;
  }

  private writeRingInPlace(
    shape: HighlightShape,
    terrain: TerrainHeightFn,
    width: number,
    cornerBoost = this.cornerBoost,
    lift = isExactInsetRect(shape) ? this.exactRingLift : 0.065,
  ): void {
    const exactSamples = isExactInsetRect(shape)
      ? sampleExactRectRing(shape, width, 0.25, cornerBoost)
      : null;
    const pts = exactSamples ? null : samplePerimeter(shape);
    const n = exactSamples ? exactSamples.length : pts!.length;
    if (n > this.ringPool.capPts) {
      const nextCap = Math.max(n, this.ringPool.capPts * 2);
      this.ringPool.geo.dispose();
      this.ringPool = createRingBufferPool(nextCap);
      this.ringMesh.geometry = this.ringPool.geo;
    }

    const { pos, corner, index, posAttr, cornerAttr, indexAttr, geo } = this.ringPool;
    for (let i = 0; i < n; i += 1) {
      let ix: number;
      let iz: number;
      let ox: number;
      let oz: number;
      let cVal: number;
      if (exactSamples) {
        const s = exactSamples[i]!;
        ix = s.ix;
        iz = s.iz;
        ox = s.ox;
        oz = s.oz;
        cVal = s.corner;
      } else {
        const p = pts![i]!;
        const w = width * (1 + cornerBoost * p.corner);
        ix = p.x - p.nx * w * 0.5;
        iz = p.z - p.nz * w * 0.5;
        ox = p.x + p.nx * w * 0.5;
        oz = p.z + p.nz * w * 0.5;
        cVal = p.corner;
      }
      const pOff = i * 6;
      pos[pOff] = ix;
      pos[pOff + 1] = terrain(ix, iz) + lift;
      pos[pOff + 2] = iz;
      pos[pOff + 3] = ox;
      pos[pOff + 4] = terrain(ox, oz) + lift;
      pos[pOff + 5] = oz;
      const cOff = i * 2;
      corner[cOff] = cVal;
      corner[cOff + 1] = cVal;
    }
    let idxOff = 0;
    for (let i = 0; i < n; i += 1) {
      const a = i * 2;
      const b = ((i + 1) % n) * 2;
      index[idxOff] = a;
      index[idxOff + 1] = b;
      index[idxOff + 2] = a + 1;
      index[idxOff + 3] = a + 1;
      index[idxOff + 4] = b;
      index[idxOff + 5] = b + 1;
      idxOff += 6;
    }
    posAttr.needsUpdate = true;
    cornerAttr.needsUpdate = true;
    indexAttr.needsUpdate = true;
    geo.setDrawRange(0, idxOff);
  }

  private writeGlowInPlace(
    shape: HighlightShape,
    terrain: TerrainHeightFn,
    outset: number,
    lift = isExactInsetRect(shape) ? this.exactGlowLift : 0.05,
  ): void {
    const exactSamples = isExactInsetRect(shape) ? sampleExactRectRing(shape, 0.05, 0.35) : null;
    const pts = exactSamples ? null : samplePerimeter(shape, 0.35);
    const n = exactSamples ? exactSamples.length : pts!.length;
    if (n > this.glowPool.capPts) {
      const nextCap = Math.max(n, this.glowPool.capPts * 2);
      this.glowPool.geo.dispose();
      this.glowPool = createGlowBufferPool(nextCap);
      this.glowMesh.geometry = this.glowPool.geo;
    }

    const { pos, edge, index, posAttr, edgeAttr, indexAttr, geo } = this.glowPool;
    const cx = shape.cx;
    const cz = shape.cz;
    pos[0] = cx;
    pos[1] = terrain(cx, cz) + lift;
    pos[2] = cz;
    edge[0] = 0;

    const ringCount = GLOW_RINGS.length;
    for (let r = 0; r < ringCount; r += 1) {
      const t = GLOW_RINGS[r]!;
      const rowBase = 1 + r * n;
      for (let i = 0; i < n; i += 1) {
        let px: number;
        let pz: number;
        if (exactSamples) {
          const s = exactSamples[i]!;
          px = s.ox;
          pz = s.oz;
        } else {
          const p = pts![i]!;
          px = p.x + p.nx * outset;
          pz = p.z + p.nz * outset;
        }
        const x = cx + (px - cx) * t;
        const z = cz + (pz - cz) * t;
        const vi = rowBase + i;
        const v3 = vi * 3;
        pos[v3] = x;
        pos[v3 + 1] = terrain(x, z) + lift;
        pos[v3 + 2] = z;
        edge[vi] = t;
      }
    }

    let idxOff = 0;
    for (let i = 0; i < n; i += 1) {
      index[idxOff] = 0;
      index[idxOff + 1] = 1 + i;
      index[idxOff + 2] = 1 + ((i + 1) % n);
      idxOff += 3;
    }
    for (let r = 0; r < ringCount - 1; r += 1) {
      const curBase = 1 + r * n;
      const nextBase = 1 + (r + 1) * n;
      for (let i = 0; i < n; i += 1) {
        const nextI = (i + 1) % n;
        const a = curBase + i;
        const b = curBase + nextI;
        const c = nextBase + i;
        const d = nextBase + nextI;
        index[idxOff] = a;
        index[idxOff + 1] = c;
        index[idxOff + 2] = b;
        index[idxOff + 3] = b;
        index[idxOff + 4] = c;
        index[idxOff + 5] = d;
        idxOff += 6;
      }
    }

    posAttr.needsUpdate = true;
    edgeAttr.needsUpdate = true;
    indexAttr.needsUpdate = true;
    geo.setDrawRange(0, idxOff);
  }

  public show(req: SelectionHighlightRequest): void {
    const width = req.ringWidth ?? 0.115;
    (this.ringMat.uniforms.uCore!.value as THREE.Color).setHex(req.palette.ring);
    (this.ringMat.uniforms.uEdgeColor!.value as THREE.Color).setHex(req.palette.ringEdge);
    (this.glowMat.uniforms.uCore!.value as THREE.Color).setHex(req.palette.glow);
    this.rimColor.setHex(req.palette.rim);

    this.writeRingInPlace(req.shape, req.terrain, width, this.cornerBoost);
    this.writeGlowInPlace(req.shape, req.terrain, this.glowOutset);
    this.ringMesh.visible = true;
    this.glowMesh.visible = true;
    this.active = true;

    const nextTarget = req.target ?? null;
    if (nextTarget !== this.target) {
      this.releaseTarget();
      this.target = nextTarget;
      if (nextTarget) {
        this.targetBaseScale.copy(nextTarget.scale);
        this.bindRimGlow(nextTarget);
      }
    }
    if (this.enableBounce && req.bounce !== false) this.bounceT = 0;
  }

  public clear(): void {
    this.active = false;
    this.ringMesh.visible = false;
    this.glowMesh.visible = false;
    this.releaseTarget();
  }

  public update(dtSeconds: number): void {
    this.time += dtSeconds;
    if (!this.active) return;
    const pulse = 0.5 + 0.5 * Math.sin(this.time * this.pulseSpeed);
    this.ringMat.uniforms.uPulse!.value = pulse;

    let bounceBoost = 0;
    if (this.enableBounce && this.bounceT >= 0) {
      this.bounceT += dtSeconds;
      const t = Math.min(1, this.bounceT / 0.14);
      const s = Math.sin(t * Math.PI);
      bounceBoost = s;
      if (this.target) {
        const k = 1 + 0.05 * s;
        this.target.scale.set(
          this.targetBaseScale.x * k,
          this.targetBaseScale.y * k,
          this.targetBaseScale.z * k,
        );
      }
      if (t >= 1) {
        this.bounceT = -1;
        if (this.target) this.target.scale.copy(this.targetBaseScale);
      }
    }

    const rimStrength =
      this.rimBaseStrength + this.rimPulseStrength * pulse + 0.35 * bounceBoost;
    for (const b of this.rimBindings) {
      for (const m of b.clones) {
        (m.uniforms.uRimGlow!.value as THREE.Vector4).set(
          this.rimColor.r,
          this.rimColor.g,
          this.rimColor.b,
          rimStrength,
        );
      }
    }
  }

  private bindRimGlow(root: THREE.Object3D): void {
    root.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh || obj.userData.isPickProxy) return;
      const cloneOne = (mat: THREE.Material): THREE.Material => {
        if (!(mat instanceof THREE.ShaderMaterial) || !mat.uniforms.uRimGlow) return mat;
        let copy = this.rimClonePool.get(mat);
        if (!copy) {
          copy = mat.clone();
          // Re-bind every uniform by reference (shared lighting stays live, textures not duplicated)
          for (const [k, u] of Object.entries(mat.uniforms)) copy.uniforms[k] = u;
          copy.uniforms.uRimGlow = { value: new THREE.Vector4(0, 0, 0, 0) };
          this.rimClonePool.set(mat, copy);
        } else {
          (copy.uniforms.uRimGlow!.value as THREE.Vector4).set(0, 0, 0, 0);
        }
        return copy;
      };
      const original = mesh.material;
      const clones: THREE.ShaderMaterial[] = [];
      const next = Array.isArray(original) ? original.map(cloneOne) : cloneOne(original);
      for (const m of Array.isArray(next) ? next : [next]) {
        if (m instanceof THREE.ShaderMaterial && m.uniforms.uRimGlow && !clones.includes(m)) {
          clones.push(m);
        }
      }
      mesh.material = next;
      this.rimBindings.push({ mesh, original, clones });
    });
  }

  private releaseTarget(): void {
    for (const b of this.rimBindings) {
      b.mesh.material = b.original;
      for (const c of b.clones) {
        (c.uniforms.uRimGlow!.value as THREE.Vector4).set(0, 0, 0, 0);
      }
    }
    this.rimBindings = [];
    if (this.target) this.target.scale.copy(this.targetBaseScale);
    this.target = null;
    this.bounceT = -1;
  }

  public dispose(): void {
    this.clear();
    this.group.remove(this.glowMesh, this.ringMesh);
    this.ringPool.geo.dispose();
    this.glowPool.geo.dispose();
    for (const cloned of this.rimClonePool.values()) {
      cloned.dispose();
    }
    this.rimClonePool.clear();
    this.ringMat.dispose();
    this.glowMat.dispose();
  }
}

const CHEVRON_VERTEX_SHADER = /* glsl */ `
void main() {
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

function buildChevronGeometry(
  zTip: number,
  zNotch: number,
  xOuter: number,
  zOuter: number,
  xBack: number,
  zBack: number,
): THREE.BufferGeometry {
  // Flat horizontal chevron in XZ plane pointing outward along +Z
  const positions = new Float32Array([
    0, 0, zTip,          // 0: tip
    0, 0, zNotch,        // 1: inner notch
    xOuter, 0, zOuter,   // 2: right outer wing
    xBack, 0, zBack,     // 3: right wing back
    -xOuter, 0, zOuter,  // 4: left outer wing
    -xBack, 0, zBack,    // 5: left wing back
  ]);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setIndex([0, 1, 2, 1, 3, 2, 0, 4, 1, 1, 4, 5]);
  return geo;
}

export function buildSingleCellPadGeometry(
  row: number,
  col: number,
  terrain: TerrainHeightFn,
  lift: number,
  widthCells = 1,
  heightCells = 1,
): THREE.BufferGeometry {
  const sub = 2;
  const verts = (sub + 1) * (sub + 1);
  const pos = new Float32Array(verts * 3);
  const edge = new Float32Array(verts);
  const corner = new Float32Array(verts);
  const tint = new Float32Array(verts * 3);
  const idx: number[] = [];

  for (let j = 0; j <= sub; j += 1) {
    for (let i = 0; i <= sub; i += 1) {
      const u = i / sub;
      const v = j / sub;
      const x = (col + u * widthCells) * CELL_WORLD_SIZE;
      const z = (row + v * heightCells) * CELL_WORLD_SIZE;
      const vi = j * (sub + 1) + i;
      pos.set([x, terrain(x, z) + lift, z], vi * 3);
      edge[vi] = Math.min(u, 1 - u, v, 1 - v);
      corner[vi] = u === 0 || u === 1 || v === 0 || v === 1 ? 1 : 0;
    }
  }
  for (let j = 0; j < sub; j += 1) {
    for (let i = 0; i < sub; i += 1) {
      const a = j * (sub + 1) + i;
      const b = a + 1;
      const c = a + (sub + 1);
      const d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aEdge', new THREE.BufferAttribute(edge, 1));
  geo.setAttribute('aCorner', new THREE.BufferAttribute(corner, 1));
  geo.setAttribute('aTint', new THREE.BufferAttribute(tint, 3));
  geo.setIndex(idx);
  return geo;
}

interface DirectionalArrowSlot {
  readonly coord: GridCoord;
  readonly padMesh: THREE.Mesh;
  readonly padMat: THREE.ShaderMaterial;
  readonly chevronGroup: THREE.Group;
  readonly topMat: THREE.ShaderMaterial;
}

export interface DirectionalArrowCenter {
  readonly coord: GridCoord;
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/**
 * 3D 4-direction tap-arrow overlay for continuous road & fence/wall/hedge chain placement:
 *  - Warm golden anchor ring (`#ffd66b`, `lift = 0.085`) around the anchor tile
 *  - Up to 4 valid cardinal extension cell pads (`#56e37a` open grass, `#ffbf4a` road upgrade)
 *  - Elevated 2-layer directional chevrons (`#17452c` outline bevel + `#f4ffe8` top arrow)
 *  - Invisible `1.04 × 0.45 × 1.04` pick proxies (`userData = { arrowRow, arrowCol }`)
 */
export class DirectionalPathOverlay {
  public readonly group = new THREE.Group();

  private readonly anchorRingMat: THREE.ShaderMaterial;
  private readonly bevelMat: THREE.ShaderMaterial;
  private readonly chevronTopGeo: THREE.BufferGeometry;
  private readonly chevronBevelGeo: THREE.BufferGeometry;
  private readonly pickProxyGeo = new THREE.BoxGeometry(0.52, 0.36, 0.52);
  private readonly pickProxyMat = new THREE.MeshBasicMaterial({ visible: false });

  private anchorRingMesh: THREE.Mesh | null = null;
  private arrowSlots: DirectionalArrowSlot[] = [];
  private arrowPickProxies: THREE.Mesh[] = [];
  private arrowCoords: GridCoord[] = [];
  private arrowCenters: DirectionalArrowCenter[] = [];
  private layoutSignature = '';
  private hoveredKey = '';

  constructor() {
    this.group.name = 'DirectionalPathOverlay';
    this.group.visible = false;

    this.anchorRingMat = createRingOverlayMaterial(0xffd66b, 0x5a3d12, 0.96, {
      depthTest: true,
      pulse: 0.25,
    });
    this.bevelMat = new THREE.ShaderMaterial({
      name: 'DirectionalChevronBevel',
      glslVersion: THREE.GLSL3,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      uniforms: {
        uColor: { value: new THREE.Color(0x17452c) },
        uOpacity: { value: 0.94 },
        uBoost: { value: 1.0 },
      },
      vertexShader: CHEVRON_VERTEX_SHADER,
      fragmentShader: FLAT_CHEVRON_FRAGMENT_SHADER,
    });

    this.chevronTopGeo = buildChevronGeometry(0.14, 0.02, 0.16, -0.025, 0.105, -0.09);
    this.chevronBevelGeo = buildChevronGeometry(0.175, -0.015, 0.195, -0.025, 0.125, -0.12);
  }

  public update(
    state: TownState,
    anchor: GridCoord | null,
    pathType: PathType | null,
    terrainAt: (x: number, z: number) => number,
    hoveredArrow: GridCoord | null = null,
  ): void {
    if (!anchor || !pathType || !isDirectionalChainPathType(pathType)) {
      this.clear();
      return;
    }

    const isRoad2x2 = isTwoByTwoPathType(pathType);
    const effectiveAnchor = isRoad2x2 ? snapRoadCoord(anchor.row, anchor.col) : anchor;
    const spanCells = isRoad2x2 ? 2 : 1;

    const validCoords = validDirectionalPathGhostCoords(state, effectiveAnchor, pathType);
    const sigParts: string[] = [
      `${effectiveAnchor.row}_${effectiveAnchor.col}`,
      pathType,
      String(state.ponds.length),
    ];
    const upgradeFlags: boolean[] = [];
    for (const c of validCoords) {
      const isUpgrade = pathType === 'COBBLE_PATH' && getPathAt(state, c.row, c.col) === 'DIRT_PATH';
      upgradeFlags.push(isUpgrade);
      sigParts.push(`${c.row}_${c.col}:${isUpgrade ? 1 : 0}`);
    }
    const sig = sigParts.join('|');

    if (sig === this.layoutSignature) {
      this.group.visible = true;
      this.setHoveredArrow(hoveredArrow);
      return;
    }

    this.clearMeshes();
    this.layoutSignature = sig;
    this.group.visible = true;

    // Warm golden anchor outline snapped 100% flush to exact 0.5u border or 1.0u (2×2) road tile bounds
    const halfSpan = spanCells * CELL_WORLD_SIZE * 0.5;
    const anchorGeo = buildContourRingGeometry(
      {
        type: 'rect',
        cx: (effectiveAnchor.col + spanCells * 0.5) * CELL_WORLD_SIZE,
        cz: (effectiveAnchor.row + spanCells * 0.5) * CELL_WORLD_SIZE,
        halfW: halfSpan,
        halfH: halfSpan,
        cornerRadius: 0,
        align: 'inset',
      },
      terrainAt,
      isRoad2x2 ? 0.09 : 0.068,
      0.45,
      0.085,
    );
    this.anchorRingMesh = new THREE.Mesh(anchorGeo, this.anchorRingMat);
    this.anchorRingMesh.renderOrder = 12;
    this.anchorRingMesh.frustumCulled = false;
    this.group.add(this.anchorRingMesh);

    const chevronBaseScale = isRoad2x2 ? 1.55 : 1.0;

    for (let i = 0; i < validCoords.length; i += 1) {
      const coord = validCoords[i]!;
      const gr = coord.row;
      const gc = coord.col;
      const dr = gr - effectiveAnchor.row;
      const dc = gc - effectiveAnchor.col;
      const isUpgrade = upgradeFlags[i] ?? false;
      const wx = (gc + spanCells * 0.5) * CELL_WORLD_SIZE;
      const wz = (gr + spanCells * 0.5) * CELL_WORLD_SIZE;
      const elev = terrainAt(wx, wz);

      // 1. Ground cell pad (0.5u for fences/walls, 1.0u 2×2 for roads)
      const padGeo = buildSingleCellPadGeometry(gr, gc, terrainAt, 0.07, spanCells, spanCells);
      const padMat = makeOverlayMaterial(ARROW_PAD_FRAGMENT_SHADER, {
        uColor: { value: new THREE.Color(isUpgrade ? 0xffbf4a : 0x56e37a) },
        uOpacity: { value: 0.88 },
        uHover: { value: 0.0 },
      });
      const padMesh = new THREE.Mesh(padGeo, padMat);
      padMesh.renderOrder = 11;
      padMesh.frustumCulled = false;
      this.group.add(padMesh);

      // 2. Elevated 2-layer 3D chevron oriented outward along Math.atan2(dc, dr)
      const chevronGroup = new THREE.Group();
      chevronGroup.position.set(wx, elev + 0.145, wz);
      chevronGroup.rotation.y = Math.atan2(dc, dr);
      chevronGroup.scale.set(chevronBaseScale, 1.0, chevronBaseScale);
      chevronGroup.userData.baseScale = chevronBaseScale;

      const bevelMesh = new THREE.Mesh(this.chevronBevelGeo, this.bevelMat);
      bevelMesh.position.y = -0.012;
      bevelMesh.renderOrder = 13;
      bevelMesh.frustumCulled = false;

      const topMat = new THREE.ShaderMaterial({
        name: 'DirectionalChevronTop',
        glslVersion: THREE.GLSL3,
        transparent: true,
        depthWrite: false,
        depthTest: true,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
        uniforms: {
          uColor: { value: new THREE.Color(0xf4ffe8) },
          uOpacity: { value: 0.98 },
          uBoost: { value: 1.0 },
        },
        vertexShader: CHEVRON_VERTEX_SHADER,
        fragmentShader: FLAT_CHEVRON_FRAGMENT_SHADER,
      });
      const topMesh = new THREE.Mesh(this.chevronTopGeo, topMat);
      topMesh.renderOrder = 14;
      topMesh.frustumCulled = false;

      chevronGroup.add(bevelMesh, topMesh);
      this.group.add(chevronGroup);

      // 3. Invisible pick proxy scaled cleanly to 0.52u (borders) or 1.04u (2×2 roads)
      const proxy = new THREE.Mesh(this.pickProxyGeo, this.pickProxyMat);
      proxy.position.set(wx, elev + 0.22, wz);
      if (isRoad2x2) proxy.scale.set(2.0, 1.0, 2.0);
      proxy.userData = { arrowRow: gr, arrowCol: gc, isPickProxy: true };
      proxy.visible = false;
      proxy.updateMatrixWorld(true);
      this.group.add(proxy);

      this.arrowPickProxies.push(proxy);
      this.arrowCoords.push(coord);
      this.arrowCenters.push({ coord, x: wx, y: elev + 0.18, z: wz });
      this.arrowSlots.push({
        coord,
        padMesh,
        padMat,
        chevronGroup,
        topMat,
      });
    }

    this.hoveredKey = '';
    this.setHoveredArrow(hoveredArrow);
  }

  public setHoveredArrow(hovered: GridCoord | null): void {
    const nextKey = hovered ? `${hovered.row}_${hovered.col}` : '';
    if (nextKey === this.hoveredKey) return;
    this.hoveredKey = nextKey;

    for (const slot of this.arrowSlots) {
      const isHovered =
        hovered !== null && slot.coord.row === hovered.row && slot.coord.col === hovered.col;
      slot.padMat.uniforms.uHover!.value = isHovered ? 1.0 : 0.0;
      slot.topMat.uniforms.uBoost!.value = isHovered ? 1.06 : 1.0;
      const baseScale = typeof slot.chevronGroup.userData.baseScale === 'number'
        ? (slot.chevronGroup.userData.baseScale as number)
        : 1.0;
      const sc = baseScale * (isHovered ? 1.14 : 1.0);
      slot.chevronGroup.scale.set(sc, 1.0, sc);
    }
  }

  public getArrowCoords(): readonly GridCoord[] {
    return this.arrowCoords;
  }

  public getPickProxies(): readonly THREE.Mesh[] {
    return this.arrowPickProxies;
  }

  public getArrowWorldCenters(): readonly DirectionalArrowCenter[] {
    return this.arrowCenters;
  }

  public clear(): void {
    this.clearMeshes();
    this.layoutSignature = '';
    this.hoveredKey = '';
    this.group.visible = false;
  }

  private clearMeshes(): void {
    if (this.anchorRingMesh) {
      this.group.remove(this.anchorRingMesh);
      this.anchorRingMesh.geometry.dispose();
      this.anchorRingMesh = null;
    }
    for (const slot of this.arrowSlots) {
      this.group.remove(slot.padMesh);
      slot.padMesh.geometry.dispose();
      slot.padMat.dispose();
      this.group.remove(slot.chevronGroup);
      slot.topMat.dispose();
    }
    for (const proxy of this.arrowPickProxies) {
      this.group.remove(proxy);
    }
    this.arrowSlots = [];
    this.arrowPickProxies = [];
    this.arrowCoords = [];
    this.arrowCenters = [];
  }

  public dispose(): void {
    this.clear();
    this.anchorRingMat.dispose();
    this.bevelMat.dispose();
    this.chevronTopGeo.dispose();
    this.chevronBevelGeo.dispose();
    this.pickProxyGeo.dispose();
    this.pickProxyMat.dispose();
  }
}

// ===========================================================================
// PERMANENT CRISP UNLOCKED TERRITORY OUTLINE + PLACEMENT-ONLY FULL BUILD GRID
// ===========================================================================

const TERRITORY_GRID_VERTEX_SHADER = /* glsl */ `
varying vec3 vWorldPos;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const TERRITORY_GRID_FRAGMENT_SHADER = /* glsl */ `
layout(location = 0) out vec4 outColor;
uniform vec4 uMeadowRect;   // minX, maxX, minZ, maxZ
uniform float uPlotAlpha;
uniform float uTileAlpha;
uniform float uSubAlpha;
uniform float uBorderAlpha;
varying vec3 vWorldPos;

float gridLineMask(vec2 coord, float cellSize, float widthPx) {
  vec2 p = coord / cellSize;
  vec2 grid = abs(fract(p - 0.5) - 0.5) / max(fwidth(p), vec2(1e-4));
  float d = min(grid.x, grid.y);
  return 1.0 - smoothstep(widthPx * 0.5, widthPx * 0.5 + 1.0, d);
}

void main() {
  vec2 xz = vWorldPos.xz;
  // Analytical anti-aliased hierarchy: 5.0u macro plots > 1.0u roads/tiles > 0.5u fine sub-grid
  float plotLine = gridLineMask(xz, 5.0, 1.65);
  float tileLine = gridLineMask(xz, 1.0, 1.15);
  float subLine  = uSubAlpha > 0.001 ? gridLineMask(xz, 0.5, 0.95) : 0.0;

  // Crisp outer perimeter frame around the buildable unlocked meadow rectangle
  vec2 dMin = abs(xz - uMeadowRect.xz);
  vec2 dMax = abs(uMeadowRect.yw - xz);
  float edgeDist = min(min(dMin.x, dMax.x), min(dMin.y, dMax.y));
  float edgePx = edgeDist / max(max(fwidth(xz.x), fwidth(xz.y)), 1e-4);
  float borderLine = 1.0 - smoothstep(1.1, 2.2, edgePx);

  float aSub    = subLine * uSubAlpha;
  float aTile   = tileLine * uTileAlpha;
  float aPlot   = plotLine * uPlotAlpha;
  float aBorder = borderLine * uBorderAlpha;

  float alpha = max(max(aSub, aTile), max(aPlot, aBorder));
  if (alpha < 0.01) discard;

  vec3 subCol    = vec3(0.92, 0.97, 0.89);
  vec3 tileCol   = vec3(0.95, 0.98, 0.91);
  vec3 plotCol   = vec3(0.98, 0.94, 0.78);
  vec3 borderCol = vec3(0.99, 0.95, 0.80);

  vec3 col = subCol;
  col = mix(col, tileCol, clamp(aTile / max(alpha, 1e-4), 0.0, 1.0));
  col = mix(col, plotCol, clamp(aPlot / max(alpha, 1e-4), 0.0, 1.0));
  col = mix(col, borderCol, clamp(aBorder / max(alpha, 1e-4), 0.0, 1.0));

  outColor = vec4(col, alpha);
}
`;

function appendFlatRibbonSegment(
  pos: number[],
  edge: number[],
  corner: number[],
  tint: number[],
  idx: number[],
  x0: number,
  z0: number,
  x1: number,
  z1: number,
  halfWidth: number,
  y: number,
): void {
  const dx = x1 - x0;
  const dz = z1 - z0;
  const len = Math.hypot(dx, dz);
  if (len < 1e-4) return;
  const nx = (-dz / len) * halfWidth;
  const nz = (dx / len) * halfWidth;
  const base = pos.length / 3;

  pos.push(
    x0 - nx, y, z0 - nz,
    x0 + nx, y, z0 + nz,
    x1 - nx, y, z1 - nz,
    x1 + nx, y, z1 + nz,
  );
  edge.push(0, 1, 0, 1);
  corner.push(0, 0, 0, 0);
  tint.push(1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1);
  idx.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
}

/**
 * Adaptive territory border outline framing:
 * 1. In placement mode (`setPlacementMode(true)`): crisp unbroken meadow perimeter & full `5.0u`
 *    NW/NE rim plot dividers (`uOpacity = 0.78 / 0.46`).
 * 2. In normal gameplay (`setPlacementMode(false)`): softened organic borders (`uOpacity = 0.20 / 0.18`)
 *    that omit redundant inner SW/SE chalk lines (already framed by the 3D wooden border fence),
 *    hide built NW/NE rim-to-road/building seam intervals so roads & rim camps flow seamlessly
 *    across the rim edge, and skip rim dividers directly bordering built rim plots.
 */
export class TerritoryBorderOverlay {
  public readonly group = new THREE.Group();

  private readonly meadowMat: THREE.ShaderMaterial;
  private readonly rimMat: THREE.ShaderMaterial;
  private meadowMesh: THREE.Mesh | null = null;
  private rimMesh: THREE.Mesh | null = null;
  private placementMode = false;
  private lastState: TownState | null = null;
  private boundsSig = '';

  constructor() {
    this.group.name = 'TerritoryBorderOverlay';
    this.meadowMat = createRingOverlayMaterial(0xdbe4cc, 0x24402a, 0.20, {
      depthTest: true,
      pulse: 0.0,
    });
    this.rimMat = createRingOverlayMaterial(0x9ec998, 0x16311d, 0.18, {
      depthTest: true,
      pulse: 0.0,
    });
  }

  public setPlacementMode(active: boolean): void {
    if (this.placementMode === active) return;
    this.placementMode = active;
    this.applyMaterialStyle();
    if (this.lastState !== null) {
      this.sync(this.lastState);
    }
  }

  private applyMaterialStyle(): void {
    const meadowCore = this.meadowMat.uniforms.uCore!.value as THREE.Color;
    const meadowEdge = this.meadowMat.uniforms.uEdgeColor!.value as THREE.Color;
    if (this.placementMode) {
      meadowCore.setHex(0xf5e9cc);
      meadowEdge.setHex(0x24422a);
      this.meadowMat.uniforms.uOpacity!.value = 0.78;
      this.rimMat.uniforms.uOpacity!.value = 0.46;
    } else {
      meadowCore.setHex(0xdbe4cc);
      meadowEdge.setHex(0x24402a);
      this.meadowMat.uniforms.uOpacity!.value = 0.20;
      this.rimMat.uniforms.uOpacity!.value = 0.18;
    }
  }

  public sync(state: TownState): void {
    this.lastState = state;
    const b = computeMapMicroBounds(state);
    const grassMinMacroRow = Math.floor(b.grassMinMicroRow / SUBDIVISIONS_PER_PLOT);
    const grassMaxMacroRow = Math.floor(b.grassMaxMicroRow / SUBDIVISIONS_PER_PLOT);
    const grassMinMacroCol = Math.floor(b.grassMinMicroCol / SUBDIVISIONS_PER_PLOT);
    const grassMaxMacroCol = Math.floor(b.grassMaxMicroCol / SUBDIVISIONS_PER_PLOT);
    const neRimMacroRow = grassMinMacroRow - 1;
    const nwRimMacroCol = grassMinMacroCol - 1;

    // Track built rim plots and grass-seam cells occupied by building footprints
    const builtRimTiles = new Set<string>();
    const neSeamBuildingCols = new Set<number>();
    const nwSeamBuildingRows = new Set<number>();

    for (const tile of state.tiles) {
      const bld = tile.building;
      if (!bld) continue;
      if (tile.row === neRimMacroRow || tile.col === nwRimMacroCol) {
        builtRimTiles.add(`${tile.row}_${tile.col}`);
      }
      const fw = buildingFootprintWidth(bld);
      const fh = buildingFootprintHeight(bld);
      if (bld.microRow <= b.grassMinMicroRow && bld.microRow + fh > b.grassMinMicroRow) {
        const cStart = Math.max(b.grassMinMicroCol, bld.microCol);
        const cEnd = Math.min(b.grassMaxMicroCol, bld.microCol + fw - 1);
        for (let c = cStart; c <= cEnd; c += 1) {
          neSeamBuildingCols.add(c);
        }
      }
      if (bld.microCol <= b.grassMinMicroCol && bld.microCol + fw > b.grassMinMicroCol) {
        const rStart = Math.max(b.grassMinMicroRow, bld.microRow);
        const rEnd = Math.min(b.grassMaxMicroRow, bld.microRow + fh - 1);
        for (let r = rStart; r <= rEnd; r += 1) {
          nwSeamBuildingRows.add(r);
        }
      }
    }

    const isRoadAt = (r: number, c: number): boolean => {
      const pt = getPathAt(state, r, c);
      return pt === 'DIRT_PATH' || pt === 'COBBLE_PATH';
    };

    const neIntervals = Math.max(0, Math.floor((b.grassMaxMicroCol - b.grassMinMicroCol + 1) / 2));
    const nwIntervals = Math.max(0, Math.floor((b.grassMaxMicroRow - b.grassMinMicroRow + 1) / 2));
    const neBuilt: boolean[] = new Array(neIntervals);
    const nwBuilt: boolean[] = new Array(nwIntervals);

    let neMask = '';
    for (let k = 0; k < neIntervals; k += 1) {
      const c0 = b.grassMinMicroCol + k * 2;
      const c1 = c0 + 1;
      const rimCol = Math.floor(c0 / SUBDIVISIONS_PER_PLOT);
      const seamBuilt =
        builtRimTiles.has(`${neRimMacroRow}_${rimCol}`) ||
        isRoadAt(b.grassMinMicroRow, c0) ||
        isRoadAt(b.grassMinMicroRow, c1) ||
        neSeamBuildingCols.has(c0) ||
        neSeamBuildingCols.has(c1);
      neBuilt[k] = seamBuilt;
      neMask += seamBuilt ? '1' : '0';
    }

    let nwMask = '';
    for (let k = 0; k < nwIntervals; k += 1) {
      const r0 = b.grassMinMicroRow + k * 2;
      const r1 = r0 + 1;
      const rimRow = Math.floor(r0 / SUBDIVISIONS_PER_PLOT);
      const seamBuilt =
        builtRimTiles.has(`${rimRow}_${nwRimMacroCol}`) ||
        isRoadAt(r0, b.grassMinMicroCol) ||
        isRoadAt(r1, b.grassMinMicroCol) ||
        nwSeamBuildingRows.has(r0) ||
        nwSeamBuildingRows.has(r1);
      nwBuilt[k] = seamBuilt;
      nwMask += seamBuilt ? '1' : '0';
    }

    let rimPlotMask = builtRimTiles.has(`${neRimMacroRow}_${nwRimMacroCol}`) ? '1' : '0';
    for (let col = grassMinMacroCol; col <= grassMaxMacroCol; col += 1) {
      rimPlotMask += builtRimTiles.has(`${neRimMacroRow}_${col}`) ? '1' : '0';
    }
    for (let row = grassMinMacroRow; row <= grassMaxMacroRow; row += 1) {
      rimPlotMask += builtRimTiles.has(`${row}_${nwRimMacroCol}`) ? '1' : '0';
    }

    const seamMask = `${neMask}|${nwMask}|${rimPlotMask}`;
    const sig = `${this.placementMode ? 1 : 0}:${b.minMicroRow}:${b.maxMicroRow}:${b.minMicroCol}:${b.maxMicroCol}:${b.grassMinMicroRow}:${b.grassMaxMicroRow}:${b.grassMinMicroCol}:${b.grassMaxMicroCol}:${seamMask}`;
    if (sig === this.boundsSig) return;
    this.boundsSig = sig;
    this.applyMaterialStyle();
    this.clearMeshes();

    const playMinX = b.minMicroCol * CELL_WORLD_SIZE;
    const playMinZ = b.minMicroRow * CELL_WORLD_SIZE;
    const grassMinX = b.grassMinMicroCol * CELL_WORLD_SIZE;
    const grassMaxX = (b.grassMaxMicroCol + 1) * CELL_WORLD_SIZE;
    const grassMinZ = b.grassMinMicroRow * CELL_WORLD_SIZE;
    const grassMaxZ = (b.grassMaxMicroRow + 1) * CELL_WORLD_SIZE;

    const buildLineMesh = (
      segments: readonly (readonly [number, number, number, number])[],
      halfWidth: number,
      y: number,
      mat: THREE.ShaderMaterial,
      renderOrder: number,
    ): THREE.Mesh => {
      const pos: number[] = [];
      const edge: number[] = [];
      const corner: number[] = [];
      const tint: number[] = [];
      const idx: number[] = [];
      for (let i = 0; i < segments.length; i += 1) {
        const [x0, z0, x1, z1] = segments[i]!;
        appendFlatRibbonSegment(pos, edge, corner, tint, idx, x0, z0, x1, z1, halfWidth, y);
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute('aEdge', new THREE.Float32BufferAttribute(edge, 1));
      geo.setAttribute('aCorner', new THREE.Float32BufferAttribute(corner, 1));
      geo.setAttribute('aTint', new THREE.Float32BufferAttribute(tint, 3));
      geo.setIndex(idx);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.renderOrder = renderOrder;
      mesh.frustumCulled = false;
      return mesh;
    };

    // 1. Unlocked buildable meadow boundary
    const hw = 0.052;
    const meadowSegs: [number, number, number, number][] = [];
    if (this.placementMode) {
      // Full unbroken crisp perimeter during build/move/path placement
      meadowSegs.push(
        [grassMinX - hw, grassMinZ, grassMaxX + hw, grassMinZ], // NE forest-to-meadow seam
        [grassMinX - hw, grassMaxZ, grassMaxX + hw, grassMaxZ], // SW inside south wooden fence
        [grassMinX, grassMinZ - hw, grassMinX, grassMaxZ + hw], // NW forest-to-meadow seam
        [grassMaxX, grassMinZ - hw, grassMaxX, grassMaxZ + hw], // SE inside south wooden fence
      );
    } else {
      // Normal gameplay: softened NW/NE seam with built intervals omitted; omit redundant SW/SE lines
      const intervalWorld = CELL_WORLD_SIZE * 2;
      const closeNwCorner = neIntervals > 0 && nwIntervals > 0 && !neBuilt[0] && !nwBuilt[0];

      let runStart = -1;
      for (let k = 0; k <= neIntervals; k += 1) {
        const open = k < neIntervals && !neBuilt[k];
        if (open && runStart < 0) {
          runStart = k;
        } else if (!open && runStart >= 0) {
          const x0 = grassMinX + runStart * intervalWorld - (runStart === 0 && closeNwCorner ? hw : 0);
          const x1 = grassMinX + k * intervalWorld;
          meadowSegs.push([x0, grassMinZ, x1, grassMinZ]);
          runStart = -1;
        }
      }

      runStart = -1;
      for (let k = 0; k <= nwIntervals; k += 1) {
        const open = k < nwIntervals && !nwBuilt[k];
        if (open && runStart < 0) {
          runStart = k;
        } else if (!open && runStart >= 0) {
          const z0 = grassMinZ + runStart * intervalWorld - (runStart === 0 && closeNwCorner ? hw : 0);
          const z1 = grassMinZ + k * intervalWorld;
          meadowSegs.push([grassMinX, z0, grassMinX, z1]);
          runStart = -1;
        }
      }
    }
    this.meadowMesh = buildLineMesh(meadowSegs, hw, 0.032, this.meadowMat, 7);
    this.group.add(this.meadowMesh);

    // 2. Flat NW/NE rim outer border + 5.0u plot dividers
    const rhw = 0.042;
    const rimSegs: [number, number, number, number][] = [
      [playMinX - rhw, playMinZ, grassMaxX + rhw, playMinZ], // Outer NE back boundary
      [playMinX, playMinZ - rhw, playMinX, grassMaxZ + rhw], // Outer NW back boundary
      [grassMaxX, playMinZ - rhw, grassMaxX, grassMinZ + rhw], // NE eastern cap
      [playMinX - rhw, grassMaxZ, grassMinX + rhw, grassMaxZ], // NW southern cap
    ];
    for (let col = grassMinMacroCol; col <= grassMaxMacroCol; col += 1) {
      const x = col * PLOT_WORLD_SIZE;
      if (x >= grassMaxX - 0.1) break;
      if (!this.placementMode) {
        if (
          builtRimTiles.has(`${neRimMacroRow}_${col - 1}`) ||
          builtRimTiles.has(`${neRimMacroRow}_${col}`)
        ) {
          continue;
        }
      }
      rimSegs.push([x, playMinZ, x, grassMinZ]);
    }
    for (let row = grassMinMacroRow; row <= grassMaxMacroRow; row += 1) {
      const z = row * PLOT_WORLD_SIZE;
      if (z >= grassMaxZ - 0.1) break;
      if (!this.placementMode) {
        if (
          builtRimTiles.has(`${row - 1}_${nwRimMacroCol}`) ||
          builtRimTiles.has(`${row}_${nwRimMacroCol}`)
        ) {
          continue;
        }
      }
      rimSegs.push([playMinX, z, grassMinX, z]);
    }
    this.rimMesh = buildLineMesh(rimSegs, rhw, 0.030, this.rimMat, 6);
    this.group.add(this.rimMesh);
  }

  private clearMeshes(): void {
    if (this.meadowMesh) {
      this.group.remove(this.meadowMesh);
      this.meadowMesh.geometry.dispose();
      this.meadowMesh = null;
    }
    if (this.rimMesh) {
      this.group.remove(this.rimMesh);
      this.rimMesh.geometry.dispose();
      this.rimMesh = null;
    }
  }

  public dispose(): void {
    this.clearMeshes();
    this.lastState = null;
    this.meadowMat.dispose();
    this.rimMat.dispose();
  }
}

/**
 * Razor-sharp anti-aliased (`fwidth()`) 2-triangle unlocked-territory build grid
 * shown ONLY while placing/moving buildings or placing paths/fences.
 * Displays `5.0u` macro plot lines + `1.0u` road/building lines (+ subtle `0.5u`
 * sub-lines when placing thin `0.5u` fences, walls, gates, lights, or benches).
 */
export class PlacementTerritoryGridOverlay {
  public readonly group = new THREE.Group();

  private readonly material: THREE.ShaderMaterial;
  private quadMesh: THREE.Mesh | null = null;
  private boundsSig = '';

  constructor() {
    this.group.name = 'PlacementTerritoryGridOverlay';
    this.group.visible = false;
    this.material = new THREE.ShaderMaterial({
      name: 'PlacementTerritoryGridMat',
      glslVersion: THREE.GLSL3,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      depthFunc: THREE.LessEqualDepth,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
      uniforms: {
        uMeadowRect: { value: new THREE.Vector4(10, 40, 10, 40) },
        uPlotAlpha: { value: 0.44 },
        uTileAlpha: { value: 0.28 },
        uSubAlpha: { value: 0.0 },
        uBorderAlpha: { value: 0.62 },
      },
      vertexShader: TERRITORY_GRID_VERTEX_SHADER,
      fragmentShader: TERRITORY_GRID_FRAGMENT_SHADER,
    });
  }

  public syncBounds(state: TownState): void {
    const b = computeMapMicroBounds(state);
    const sig = `${b.grassMinMicroRow}:${b.grassMaxMicroRow}:${b.grassMinMicroCol}:${b.grassMaxMicroCol}`;
    if (sig === this.boundsSig && this.quadMesh) return;
    this.boundsSig = sig;

    if (this.quadMesh) {
      this.group.remove(this.quadMesh);
      this.quadMesh.geometry.dispose();
      this.quadMesh = null;
    }

    const minX = b.grassMinMicroCol * CELL_WORLD_SIZE;
    const maxX = (b.grassMaxMicroCol + 1) * CELL_WORLD_SIZE;
    const minZ = b.grassMinMicroRow * CELL_WORLD_SIZE;
    const maxZ = (b.grassMaxMicroRow + 1) * CELL_WORLD_SIZE;
    (this.material.uniforms.uMeadowRect!.value as THREE.Vector4).set(minX, maxX, minZ, maxZ);

    const w = maxX - minX;
    const h = maxZ - minZ;
    const geo = new THREE.PlaneGeometry(w, h);
    geo.rotateX(-Math.PI / 2);
    geo.translate((minX + maxX) * 0.5, 0.036, (minZ + maxZ) * 0.5);

    this.quadMesh = new THREE.Mesh(geo, this.material);
    this.quadMesh.renderOrder = 8;
    this.quadMesh.frustumCulled = false;
    this.group.add(this.quadMesh);
  }

  public setMode(visible: boolean, showSubGrid = false): void {
    this.group.visible = visible;
    this.material.uniforms.uSubAlpha!.value = showSubGrid ? 0.16 : 0.0;
  }

  public dispose(): void {
    if (this.quadMesh) {
      this.group.remove(this.quadMesh);
      this.quadMesh.geometry.dispose();
      this.quadMesh = null;
    }
    this.material.dispose();
  }
}
