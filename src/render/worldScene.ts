import * as THREE from 'three';
import {
  CELL_WORLD_SIZE,
  GROUND_OBSTACLE_SPECS,
  PATH_DEFINITIONS,
  PLOT_WORLD_SIZE,
  RIM_TERRACE_ELEVATION,
  SEED_DEFINITIONS,
  SOUTH_BORDER_GATE_AXIS_WORLD,
  SUBDIVISIONS_PER_PLOT,
  WATER_WELL_FILL_PAUSE_SECONDS,
  baseElevationForTerrain,
  buildingConstructionProgress,
  buildingFootprintHeight,
  buildingFootprintWidth,
  buildingMaxLocalUnits,
  buildingStoredUnits,
  calculateCoreMaterialCaps,
  canPlacePath,
  checkBuildingPlacementCell,
  computeMapMicroBounds,
  doesWallConnectTo,
  evaluatePondOrganicRadius,
  farmMaxWaterForLevel,
  footprintHeightFor,
  footprintWidthFor,
  getBuildingAtMicro,
  getBuildingById,
  getGroundObstacleAtMicro,
  getPathAt,
  getPondAtMicro,
  getResolvedPathAt,
  getTileAt,
  getTravelingMerchantWorldPos,
  getWallConnectionKind,
  getWildTreeAtMicro,
  hungerProductionMultiplier,
  inferPondSize,
  isBuildingOperational,
  isBuildingStorageFull,
  isCellOccupiedByBuilding,
  isDirectionalChainPathType,
  isLivestockBuildingType,
  isMacroPlotAlignedBuilding,
  isTwoByOnePathType,
  isTwoByTwoPathType,
  isWorkshopBuildingType,
  livestockPenVisualScaleForLevel,
  pathFootprintHeight,
  pathFootprintWidth,
  snapRoadCoord,
  type BuildingType,
  type GridCoord,
  type GroundObstacleKind,
  type NatureFindKind,
  type PathType,
  type PlacedBuilding,
  type PlacementPreviewState,
  type SeedItemId,
  type SouthGateSide,
  type StorableItemId,
  type TerrainType,
  type TownState,
  type TreeGrowthStage,
  type TreeSpecies,
  type WorldClockSnapshot,
} from '../core';
import { effectiveBuildingRotated } from '../ai/buildingStations';
import {
  LiveVillagerSystem,
  type VillagerChatCue,
  type VillagerDialogueBubble,
  type VillagerLiveSummary,
  type VillagerSystemCallbacks,
} from '../ai/villagerSystem';
import {
  AssetRegistry,
  buildingModelIdFor,
  buildingTierForLevel,
  raycastObjectTriangleBvh,
  treeModelId,
  type TemplateMeshPart,
} from './assetRegistry';
import {
  IsometricCameraController,
  type CameraPresetName,
  type ProjectedScreenPoint,
} from './cameraController';
import {
  WORLD_EXTENT_MAX,
  WORLD_EXTENT_MIN,
  buildFloatingIslandSlice,
  deterministicUnit,
  evaluateAllPondsField,
  evaluatePondBasinElevation,
  evaluatePondFieldForPond,
  evaluateSurroundingBiomeWeights,
  evaluateTerrainElevation,
  type IslandMeshBundle,
} from './islandBuilder';
import {
  DirectionalPathOverlay,
  PlacementTerritoryGridOverlay,
  SELECTION_PALETTES,
  SelectionHighlighter,
  TerritoryBorderOverlay,
  buildContourRingGeometry,
  buildPlacementGridGeometry,
  createPlacementGridMaterial,
  createRingOverlayMaterial,
  type HighlightShape,
  type PlacementGridCell,
  type PlacementGridCellState,
  type TerrainHeightFn,
} from './interactionOverlays';
import { LightingSystem, type RegisteredLightSocket } from './lightingSystem';
import { PondWaterSystem, WATER_SURFACE_Y } from './pondWater';
import {
  AutoQualityController,
  type GraphicsQualityProfile,
  type GraphicsQualitySetting,
} from './qualityController';
import { NativePainterlyPipeline } from './renderPipeline';
import {
  DYNAMIC_SHADOW_LAYER,
  FOLIAGE_SHADOW_LAYER,
  SHADOW_CASTER_LAYER,
  createQuackMaterial,
  createQuackSharedUniforms,
  evaluateAtmosphericMistFactor,
  type QuackSharedUniforms,
} from './quackShader';
import { AdaptiveTerrainRenderer } from './adaptiveTerrainSystem';
import {
  RoadRibbonSystem,
  buildingContextualApronKind,
  buildingGroundRoadKind,
  createSharedRoadMaterial,
  shouldSuppressBakedDirtForBuilding,
} from './roadRibbonBuilder';
import {
  SheepFlockController,
  V2InterimVisualKit,
  livestockModelIdFor,
} from './v2InterimKit';
import { SleepZzzSystem } from './sleepZzzSystem';
import { WorldVfxSystem } from './vfxSystem';
import { WildlifeAndVillagersSystem, type BirdPerchPoint } from './wildlifeAndVillagers';

export type WorldPickResult =
  | { readonly kind: 'building'; readonly buildingId: string; readonly row: number; readonly col: number }
  | { readonly kind: 'tree'; readonly treeId: string }
  | { readonly kind: 'obstacle'; readonly obstacleId: string }
  | { readonly kind: 'pond'; readonly pondId: string }
  | { readonly kind: 'rim_plot'; readonly row: number; readonly col: number; readonly terrain: 'FOREST' | 'ROCK' }
  | { readonly kind: 'path'; readonly microRow: number; readonly microCol: number; readonly pathType?: PathType }
  | { readonly kind: 'merchant' }
  | { readonly kind: 'nature_find'; readonly findId: string }
  | { readonly kind: 'grass'; readonly microRow: number; readonly microCol: number }
  | null;

export type SelectionHighlightSpec =
  | { readonly kind: 'building'; readonly buildingId: string }
  | { readonly kind: 'tree'; readonly treeId: string }
  | { readonly kind: 'obstacle'; readonly obstacleId: string }
  | { readonly kind: 'pond'; readonly pondId: string }
  | { readonly kind: 'rim_plot'; readonly row: number; readonly col: number }
  | { readonly kind: 'path'; readonly microRow: number; readonly microCol: number }
  | { readonly kind: 'merchant' }
  | { readonly kind: 'nature_find'; readonly findId: string };

export type ClearingProgressKind = 'TREE' | 'OBSTACLE' | 'POND';

export interface ClearingProgressTarget {
  readonly id: string;
  readonly kind: ClearingProgressKind;
  readonly label: string;
  /** Clamped `[0, 1]` completion ratio (`1 - remaining / total`). */
  readonly progress: number;
  readonly remainingSeconds: number;
  readonly totalSeconds: number;
  readonly workerArrived: boolean;
  readonly worldX: number;
  readonly worldY: number;
  readonly worldZ: number;
}

export interface ConstructionProgressTarget {
  readonly id: string;
  readonly buildingId: string;
  readonly buildingType: BuildingType;
  readonly row: number;
  readonly col: number;
  readonly isUpgrade: boolean;
  readonly level: number;
  /** Clamped `[0, 1]` completion ratio (`1 - remaining / total`). */
  readonly progress: number;
  readonly remainingSeconds: number;
  readonly totalSeconds: number;
  readonly worldX: number;
  readonly worldY: number;
  readonly worldZ: number;
}

export interface SelectionWorldAnchor {
  readonly worldX: number;
  readonly worldY: number;
  readonly worldZ: number;
  readonly baseWorldY: number;
  readonly topWorldY: number;
  readonly footprintRadius: number;
}

export interface SelectionScreenAnchor {
  readonly x: number;
  readonly y: number;
  readonly topY: number;
  readonly bottomY: number;
  readonly halfWidthPx: number;
  readonly visible: boolean;
  readonly worldX: number;
  readonly worldY: number;
  readonly worldZ: number;
}

export interface WorldAnchorLookupOptions {
  readonly rooftopHeights?: ReadonlyMap<string, number>;
  readonly treeCenters?: ReadonlyMap<string, { readonly x: number; readonly y: number; readonly z: number }>;
  readonly treeTopHeights?: ReadonlyMap<string, number>;
  readonly obstacleCenters?: ReadonlyMap<string, { readonly x: number; readonly y: number; readonly z: number }>;
}

function estimatedTreeCrownHeight(stage: TreeGrowthStage): number {
  switch (stage) {
    case 'SAPLING':
      return 1.15;
    case 'MATURE':
      return 2.15;
    case 'ANCIENT':
      return 2.75;
  }
}

function computeClearingProgressRatio(remainingSeconds: number, totalSeconds: number): number {
  if (totalSeconds <= 0) return 1;
  return Math.max(0, Math.min(1, 1 - remainingSeconds / totalSeconds));
}

/**
 * Collects every active wilderness clearing job (`wildTrees`, `groundObstacles`, `ponds`)
 * with clamped `[0, 1]` progress and world-space coordinates elevated cleanly above the target.
 */
export function collectClearingProgressTargets(
  state: TownState,
  options?: WorldAnchorLookupOptions,
): ClearingProgressTarget[] {
  const out: ClearingProgressTarget[] = [];
  const bounds = computeMapMicroBounds(state);

  for (const tree of state.wildTrees) {
    const job = tree.clearingJob;
    if (!job) continue;
    const center = options?.treeCenters?.get(`tree:${tree.id}`);
    const jx = (((tree.variantSeed >>> 0) % 100) / 100 - 0.5) * 0.14;
    const jz = (((tree.variantSeed >>> 8) % 100) / 100 - 0.5) * 0.14;
    const wx = center ? center.x : (tree.microCol + 1.0) * CELL_WORLD_SIZE + jx;
    const wz = center ? center.z : (tree.microRow + 1.0) * CELL_WORLD_SIZE + jz;
    const baseElev = center ? center.y : evaluateTerrainElevation(state.ponds, wx, wz, bounds);
    const topY =
      options?.treeTopHeights?.get(tree.id) ?? baseElev + estimatedTreeCrownHeight(tree.stage);
    out.push({
      id: tree.id,
      kind: 'TREE',
      label: 'Chopping',
      progress: computeClearingProgressRatio(job.remainingSeconds, job.totalSeconds),
      remainingSeconds: Math.max(0, Math.ceil(job.remainingSeconds)),
      totalSeconds: Math.max(0, job.totalSeconds),
      workerArrived: Boolean(job.workerArrived),
      worldX: wx,
      worldY: topY + 0.34,
      worldZ: wz,
    });
  }

  for (const obs of state.groundObstacles) {
    const job = obs.clearingJob;
    if (!job) continue;
    const fp = GROUND_OBSTACLE_SPECS[obs.kind].footprintSize;
    const center = options?.obstacleCenters?.get(`obstacle:${obs.id}`);
    const jx = (((obs.variantSeed >>> 0) % 100) / 100 - 0.5) * 0.14 * fp * CELL_WORLD_SIZE;
    const jz = (((obs.variantSeed >>> 8) % 100) / 100 - 0.5) * 0.14 * fp * CELL_WORLD_SIZE;
    const wx = center ? center.x : (obs.microCol + fp * 0.5) * CELL_WORLD_SIZE + jx;
    const wz = center ? center.z : (obs.microRow + fp * 0.5) * CELL_WORLD_SIZE + jz;
    const baseElev = center ? center.y : evaluateTerrainElevation(state.ponds, wx, wz, bounds);
    out.push({
      id: obs.id,
      kind: 'OBSTACLE',
      label: 'Clearing',
      progress: computeClearingProgressRatio(job.remainingSeconds, job.totalSeconds),
      remainingSeconds: Math.max(0, Math.ceil(job.remainingSeconds)),
      totalSeconds: Math.max(0, job.totalSeconds),
      workerArrived: Boolean(job.workerArrived),
      worldX: wx,
      worldY: baseElev + (fp === 2 ? 1.28 : 0.92),
      worldZ: wz,
    });
  }

  for (const pond of state.ponds) {
    const job = pond.clearingJob;
    if (!job || pond.cells.length === 0) continue;
    let sumX = 0;
    let sumZ = 0;
    for (const c of pond.cells) {
      sumX += (c.col + 0.5) * CELL_WORLD_SIZE;
      sumZ += (c.row + 0.5) * CELL_WORLD_SIZE;
    }
    out.push({
      id: pond.id,
      kind: 'POND',
      label: 'Filling',
      progress: computeClearingProgressRatio(job.remainingSeconds, job.totalSeconds),
      remainingSeconds: Math.max(0, Math.ceil(job.remainingSeconds)),
      totalSeconds: Math.max(0, job.totalSeconds),
      workerArrived: Boolean(job.workerArrived),
      worldX: sumX / pond.cells.length,
      worldY: 0.82,
      worldZ: sumZ / pond.cells.length,
    });
  }

  return out;
}

/**
 * Collects every building currently under initial construction or upgrade with clamped `[0, 1]`
 * `progress` alongside `remainingSeconds` and `totalSeconds`.
 */
export function collectConstructionProgressTargets(
  state: TownState,
  rooftopHeights?: ReadonlyMap<string, number>,
): ConstructionProgressTarget[] {
  const out: ConstructionProgressTarget[] = [];
  for (const tile of state.tiles) {
    const b = tile.building;
    if (!b || !b.isUnderConstruction) continue;
    const fw = buildingFootprintWidth(b);
    const fh = buildingFootprintHeight(b);
    const cx = (b.microCol + fw * 0.5) * CELL_WORLD_SIZE;
    const cz = (b.microRow + fh * 0.5) * CELL_WORLD_SIZE;
    const elev = baseElevationForTerrain(tile.terrain);
    const worldY = rooftopHeights?.get(b.id) ?? elev + 2.25;
    out.push({
      id: `constructing_${b.id}`,
      buildingId: b.id,
      buildingType: b.type,
      row: tile.row,
      col: tile.col,
      isUpgrade: b.isUpgrading === true || b.level > 1,
      level: b.level,
      progress: buildingConstructionProgress(b),
      remainingSeconds: Math.max(0, Math.ceil(b.constructionSecondsRemaining)),
      totalSeconds: Math.max(0, b.constructionSecondsTotal),
      worldX: cx,
      worldY,
      worldZ: cz,
    });
  }
  return out;
}

/**
 * Computes the world-space center, vertical extent, and footprint radius for any selectable entity
 * so UI overlays (such as the Desktop Floating Inspector) can anchor cleanly beside it.
 */
export function getSelectionWorldAnchor(
  state: TownState,
  selection: SelectionHighlightSpec,
  options?: WorldAnchorLookupOptions,
): SelectionWorldAnchor | null {
  const bounds = computeMapMicroBounds(state);

  if (selection.kind === 'building') {
    const b = getBuildingById(state, selection.buildingId);
    if (!b) return null;
    const tile = getTileAt(state, b.row, b.col);
    const elev = tile ? baseElevationForTerrain(tile.terrain) : 0;
    const fw = buildingFootprintWidth(b);
    const fh = buildingFootprintHeight(b);
    const worldFw = fw * CELL_WORLD_SIZE;
    const worldFh = fh * CELL_WORLD_SIZE;
    const topY =
      options?.rooftopHeights?.get(b.id) ??
      elev + (b.isUnderConstruction ? 2.25 : worldFw <= 3 ? 2.45 : worldFw <= 4 ? 2.85 : 3.35);
    return {
      worldX: (b.microCol + fw * 0.5) * CELL_WORLD_SIZE,
      worldY: elev + (topY - elev) * 0.48,
      worldZ: (b.microRow + fh * 0.5) * CELL_WORLD_SIZE,
      baseWorldY: elev,
      topWorldY: topY,
      footprintRadius: Math.max(worldFw, worldFh) * 0.5,
    };
  }

  if (selection.kind === 'tree') {
    const tree = state.wildTrees.find((t) => t.id === selection.treeId);
    if (!tree) return null;
    const center = options?.treeCenters?.get(`tree:${tree.id}`);
    const jx = (((tree.variantSeed >>> 0) % 100) / 100 - 0.5) * 0.14;
    const jz = (((tree.variantSeed >>> 8) % 100) / 100 - 0.5) * 0.14;
    const wx = center ? center.x : (tree.microCol + 1.0) * CELL_WORLD_SIZE + jx;
    const wz = center ? center.z : (tree.microRow + 1.0) * CELL_WORLD_SIZE + jz;
    const baseElev = center ? center.y : evaluateTerrainElevation(state.ponds, wx, wz, bounds);
    const topY =
      options?.treeTopHeights?.get(tree.id) ?? baseElev + estimatedTreeCrownHeight(tree.stage);
    return {
      worldX: wx,
      worldY: baseElev + (topY - baseElev) * 0.55,
      worldZ: wz,
      baseWorldY: baseElev,
      topWorldY: topY,
      footprintRadius: 0.85,
    };
  }

  if (selection.kind === 'obstacle') {
    const obs = state.groundObstacles.find((o) => o.id === selection.obstacleId);
    if (!obs) return null;
    const fp = GROUND_OBSTACLE_SPECS[obs.kind].footprintSize;
    const center = options?.obstacleCenters?.get(`obstacle:${obs.id}`);
    const jx = (((obs.variantSeed >>> 0) % 100) / 100 - 0.5) * 0.14 * fp * CELL_WORLD_SIZE;
    const jz = (((obs.variantSeed >>> 8) % 100) / 100 - 0.5) * 0.14 * fp * CELL_WORLD_SIZE;
    const wx = center ? center.x : (obs.microCol + fp * 0.5) * CELL_WORLD_SIZE + jx;
    const wz = center ? center.z : (obs.microRow + fp * 0.5) * CELL_WORLD_SIZE + jz;
    const baseElev = center ? center.y : evaluateTerrainElevation(state.ponds, wx, wz, bounds);
    const height = fp === 2 ? 0.96 : 0.62;
    return {
      worldX: wx,
      worldY: baseElev + height * 0.5,
      worldZ: wz,
      baseWorldY: baseElev,
      topWorldY: baseElev + height,
      footprintRadius: fp === 2 ? 0.6 : 0.34,
    };
  }

  if (selection.kind === 'pond') {
    const pond = state.ponds.find((p) => p.id === selection.pondId);
    if (!pond || pond.cells.length === 0) return null;
    let minR = Infinity;
    let maxR = -Infinity;
    let minC = Infinity;
    let maxC = -Infinity;
    let sumX = 0;
    let sumZ = 0;
    for (const c of pond.cells) {
      if (c.row < minR) minR = c.row;
      if (c.row > maxR) maxR = c.row;
      if (c.col < minC) minC = c.col;
      if (c.col > maxC) maxC = c.col;
      sumX += (c.col + 0.5) * CELL_WORLD_SIZE;
      sumZ += (c.row + 0.5) * CELL_WORLD_SIZE;
    }
    const halfW = (maxC - minC + 1) * CELL_WORLD_SIZE * 0.5;
    const halfH = (maxR - minR + 1) * CELL_WORLD_SIZE * 0.5;
    return {
      worldX: sumX / pond.cells.length,
      worldY: 0.15,
      worldZ: sumZ / pond.cells.length,
      baseWorldY: WATER_SURFACE_Y,
      topWorldY: 0.65,
      footprintRadius: Math.max(0.8, Math.max(halfW, halfH)),
    };
  }

  if (selection.kind === 'rim_plot') {
    const tile = getTileAt(state, selection.row, selection.col);
    if (!tile) return null;
    const wx = selection.col * PLOT_WORLD_SIZE + PLOT_WORLD_SIZE * 0.5;
    const wz = selection.row * PLOT_WORLD_SIZE + PLOT_WORLD_SIZE * 0.5;
    return {
      worldX: wx,
      worldY: RIM_TERRACE_ELEVATION + 1.1,
      worldZ: wz,
      baseWorldY: RIM_TERRACE_ELEVATION,
      topWorldY: RIM_TERRACE_ELEVATION + 2.4,
      footprintRadius: PLOT_WORLD_SIZE * 0.5,
    };
  }

  if (selection.kind === 'merchant') {
    const merchant = state.travelingMerchant;
    if (!merchant) return null;
    const pos = getTravelingMerchantWorldPos(bounds, merchant.gateSide);
    const baseElev = evaluateTerrainElevation(state.ponds, pos.x, pos.z, bounds);
    return {
      worldX: pos.x,
      worldY: baseElev + 0.9,
      worldZ: pos.z,
      baseWorldY: baseElev,
      topWorldY: baseElev + 1.65,
      footprintRadius: 1.35,
    };
  }

  if (selection.kind === 'nature_find') {
    const find = (state.natureFinds ?? []).find((f) => f.id === selection.findId);
    if (!find) return null;
    const jx = (((find.variantSeed >>> 0) % 100) / 100 - 0.5) * 0.16;
    const jz = (((find.variantSeed >>> 8) % 100) / 100 - 0.5) * 0.16;
    const wx = (find.microCol + 0.5) * CELL_WORLD_SIZE + jx;
    const wz = (find.microRow + 0.5) * CELL_WORLD_SIZE + jz;
    const baseElev = evaluateTerrainElevation(state.ponds, wx, wz, bounds);
    return {
      worldX: wx,
      worldY: baseElev + 0.24,
      worldZ: wz,
      baseWorldY: baseElev,
      topWorldY: baseElev + 0.5,
      footprintRadius: 0.42,
    };
  }

  const resolved = getResolvedPathAt(state, selection.microRow, selection.microCol);
  if (!resolved) return null;
  const pfw = pathFootprintWidth(resolved.type, resolved.rotated);
  const pfh = pathFootprintHeight(resolved.type, resolved.rotated);
  const wx = (resolved.anchorCol + pfw * 0.5) * CELL_WORLD_SIZE;
  const wz = (resolved.anchorRow + pfh * 0.5) * CELL_WORLD_SIZE;
  const baseElev = evaluateTerrainElevation(state.ponds, wx, wz, bounds);
  const constructH = PATH_CONSTRUCT_PROXY_HEIGHT[resolved.type] ?? 0.35;
  return {
    worldX: wx,
    worldY: baseElev + constructH * 0.5,
    worldZ: wz,
    baseWorldY: baseElev,
    topWorldY: baseElev + constructH,
    footprintRadius: Math.max(0.45, Math.max(pfw, pfh) * CELL_WORLD_SIZE * 0.5),
  };
}

/** Strictly capped screen-space magnetic fallback radius (CSS px) for near-miss taps. */
const TOUCH_MAGNET_RADIUS_PX = 22;
const MOUSE_MAGNET_RADIUS_PX = 2;
/** Slight score preference (CSS px) so 1x1 props win equidistant ties against large buildings. */
const SMALL_PROP_MAGNET_BIAS_PX = 4;

/** Tight 3D pick-proxy heights for the 8 vertical non-flat path/border/prop constructs. */
const PATH_CONSTRUCT_PROXY_HEIGHT: Partial<Readonly<Record<PathType, number>>> = {
  WOOD_BENCH: 0.70,
  TRIMMED_HEDGE: 0.48,
  WOOD_FENCE: 0.88,
  STONE_WALL: 0.76,
  WOOD_GATE: 0.90,
  STONE_GATE: 0.94,
  STONE_ARCH_GATE: 1.36,
  WOOD_TORCH: 1.32,
  STREET_LAMP: 1.94,
};

function pickKeyFor(pick: NonNullable<WorldPickResult>): string {
  switch (pick.kind) {
    case 'building':
      return `building:${pick.buildingId}`;
    case 'tree':
      return `tree:${pick.treeId}`;
    case 'obstacle':
      return `obstacle:${pick.obstacleId}`;
    case 'pond':
      return `pond:${pick.pondId}`;
    case 'rim_plot':
      return `rim:${pick.row}_${pick.col}`;
    case 'path':
      return `path:${pick.microRow}_${pick.microCol}`;
    case 'merchant':
      return 'merchant';
    case 'nature_find':
      return `nature_find:${pick.findId}`;
    case 'grass':
      return `grass:${pick.microRow}_${pick.microCol}`;
  }
}

interface BuildingProxyMeta {
  readonly group: THREE.Object3D;
  readonly baseModelId: string | null;
}

interface InstancedSlotRef {
  readonly mesh: THREE.InstancedMesh;
  readonly index: number;
  readonly matrix: THREE.Matrix4;
}

interface DeferredStandInEntry {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly createStandIn: () => THREE.Object3D;
  readonly instanceRefs: InstancedSlotRef[];
}

interface ActiveStandInSlot {
  key: string;
  object: THREE.Object3D | null;
  entry: DeferredStandInEntry | null;
}

type BatchShadowMode = 'default' | 'static_only' | 'none';

interface QueuedBatchItem {
  readonly matrix: THREE.Matrix4;
  readonly ownerKey?: string;
  readonly cellKey?: string;
}

interface QueuedBatchBucket {
  readonly part: TemplateMeshPart;
  readonly shadowMode: BatchShadowMode;
  readonly items: QueuedBatchItem[];
}

export interface WorldDirtyKeys {
  readonly boundsKey: string;
  readonly pondsKey: string;
  readonly terrainKey: string;
  readonly horizonKey: string;
  readonly rimKey: string;
  readonly floraBaseKey: string;
  readonly flatRoadsKey: string;
  readonly pathConstructsKey: string;
  readonly pathsKey: string;
  readonly plazaLanternsKey: string;
  readonly merchantKey: string;
  readonly natureFindsKey: string;
  readonly layoutSignature: string;
}

export interface WorldLayerRebuildCounts {
  terrain: number;
  ponds: number;
  horizon: number;
  rim: number;
  floraBase: number;
  flatRoads: number;
  pathConstructs: number;
  plazaLanterns: number;
  buildingUpdates: number;
  treeInPlaceRemovals: number;
  treeFullRebuilds: number;
  obstacleUpdates: number;
  merchantUpdates: number;
  natureFindUpdates: number;
}

interface ManagedBuildingEntry {
  readonly buildingId: string;
  readonly buildingType: BuildingType;
  readonly sig: string;
  readonly snap: PrevBuildingSnap;
  readonly group: THREE.Group;
  readonly entranceApron: THREE.Mesh | null;
  readonly extraInstancedMeshes: THREE.InstancedMesh[];
  readonly proxy: THREE.Mesh;
  readonly pickKey: string;
  readonly rooftopHeight: number;
  readonly magnetCandidate: MagnetCandidate;
  readonly rotors: AnimatedRotor[];
  readonly wellWindlass: WellWindlassEntry | null;
  readonly quarryHoist: QuarryHoistEntry | null;
  readonly sawmillMachine: SawmillMachineryEntry | null;
  readonly stockEntry: BuildingStockVisualEntry | null;
  readonly smokeEmitter: SmokeEmitter | null;
  readonly lightSockets: RegisteredLightSocket[];
  readonly occupiedCells: string[];
}

interface ManagedWildTreeEntry {
  readonly treeId: string;
  readonly pickKey: string;
  readonly modelId: string;
  readonly species: TreeSpecies;
  readonly stage: TreeGrowthStage;
  readonly seed: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly rotStep: number;
  readonly scaleJit: number;
  readonly topHeight: number;
  readonly proxyRadius: number;
  readonly proxies: THREE.Mesh[];
  readonly magnetCandidate: MagnetCandidate;
  readonly standInEntry: DeferredStandInEntry;
  readonly extraInstanceRefs: InstancedSlotRef[];
  readonly occupiedCells: string[];
}

interface ManagedObstacleEntry {
  readonly obstacleId: string;
  readonly pickKey: string;
  readonly kind: GroundObstacleKind;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly group: THREE.Group;
  readonly proxy: THREE.Mesh;
  readonly proxyRadius: number;
  readonly magnetCandidate: MagnetCandidate;
  readonly occupiedCells: string[];
}

const MERCHANT_WHEEL_RADIUS = 0.28;
const MERCHANT_HITCH_LIFT_RAD = 0.355;
const MERCHANT_APPROACH_DIST = 9.6;
const MERCHANT_DEPART_DIST = 11.2;
const MERCHANT_ARRIVE_DURATION_SEC = 3.4;
const MERCHANT_DEPART_DURATION_SEC = 3.8;

interface MerchantWagonRig {
  readonly body: THREE.Object3D | null;
  readonly wheelFront: THREE.Object3D | null;
  readonly wheelRear: THREE.Object3D | null;
  readonly hitchShafts: THREE.Object3D | null;
  readonly stallDisplay: THREE.Object3D | null;
}

function resolveMerchantWagonRig(wagon: THREE.Object3D): MerchantWagonRig {
  return {
    body: wagon.getObjectByName('Merchant_Wagon') ?? null,
    wheelFront: wagon.getObjectByName('Rotor_Wheel_Front') ?? null,
    wheelRear: wagon.getObjectByName('Rotor_Wheel_Rear') ?? null,
    hitchShafts: wagon.getObjectByName('Prop_Hitch_Shafts') ?? null,
    stallDisplay: wagon.getObjectByName('Prop_Stall_Display') ?? null,
  };
}

interface ManagedMerchantEntry {
  readonly key: string;
  readonly loaded: boolean;
  readonly gateSide: SouthGateSide;
  readonly bounds: ReturnType<typeof computeMapMicroBounds>;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly forwardX: number;
  readonly forwardZ: number;
  readonly group: THREE.Group;
  readonly rig: MerchantWagonRig;
  readonly proxy: THREE.Mesh;
  readonly magnetCandidate: MagnetCandidate;
  readonly lightSockets: RegisteredLightSocket[];
  arriveProgress: number;
  readonly startX: number;
  readonly startZ: number;
  lastWheelDist: number;
  nextDustDist: number;
  emittedBrakeDust: boolean;
}

interface DepartingMerchantAnim {
  readonly group: THREE.Group;
  readonly rig: MerchantWagonRig;
  readonly bounds: ReturnType<typeof computeMapMicroBounds>;
  readonly startX: number;
  readonly startZ: number;
  readonly forwardX: number;
  readonly forwardZ: number;
  readonly baseY: number;
  readonly baseWheelDist: number;
  progress: number;
  nextDustDist: number;
  emittedPackDust: boolean;
}

interface ManagedNatureFindEntry {
  readonly findId: string;
  readonly pickKey: string;
  readonly kind: NatureFindKind;
  readonly modelId: string;
  readonly loaded: boolean;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly group: THREE.Group;
  readonly proxy: THREE.Mesh;
  readonly magnetCandidate: MagnetCandidate;
  readonly occupiedCells: string[];
  glintTimer: number;
}

const ZERO_SCALE_MATRIX = new THREE.Matrix4().makeScale(0, 0, 0);
const TMP_BATCH_POS = new THREE.Vector3();
const TMP_BATCH_QUAT = new THREE.Quaternion();
const TMP_BATCH_EULER = new THREE.Euler();
const TMP_BATCH_SCALE = new THREE.Vector3();
const TMP_BATCH_WORLD = new THREE.Matrix4();

/**
 * Exact `< 0.003ms` analytical bracketed ray-vs-heightfield intersection (replaces brute-force
 * 22k-76k triangle `Raycaster.intersectObject(meadowMesh)` scans on desktop mouse hover!).
 */
export function intersectAnalyticalTerrain(
  origin: { readonly x: number; readonly y: number; readonly z: number },
  direction: { readonly x: number; readonly y: number; readonly z: number },
  ponds: TownState['ponds'],
  bounds: ReturnType<typeof computeMapMicroBounds>,
): { readonly x: number; readonly y: number; readonly z: number } | null {
  const dy = direction.y;
  if (Math.abs(dy) < 1e-6) return null;

  const hMax = 6.8;
  const hMin = -1.1;
  let tA = (hMax - origin.y) / dy;
  let tB = (hMin - origin.y) / dy;
  if (tA > tB) {
    const tmp = tA;
    tA = tB;
    tB = tmp;
  }
  if (tB < 0) return null;
  if (tA < 0) tA = 0;

  // Coarse 8-slice front-to-back scan to bracket outer mountain peaks, hillside & SE seabed
  const slices = 8;
  const dtSlice = (tB - tA) / slices;
  let lo = tA;
  let hi = tB;
  let gLo =
    origin.y +
    dy * lo -
    evaluateTerrainElevation(ponds, origin.x + direction.x * lo, origin.z + direction.z * lo, bounds);
  for (let s = 1; s <= slices; s += 1) {
    const tCur = tA + dtSlice * s;
    const gCur =
      origin.y +
      dy * tCur -
      evaluateTerrainElevation(
        ponds,
        origin.x + direction.x * tCur,
        origin.z + direction.z * tCur,
        bounds,
      );
    if ((gLo >= 0 && gCur <= 0) || (gLo <= 0 && gCur >= 0)) {
      hi = tCur;
      break;
    }
    lo = tCur;
    gLo = gCur;
  }

  let gHi =
    origin.y +
    dy * hi -
    evaluateTerrainElevation(ponds, origin.x + direction.x * hi, origin.z + direction.z * hi, bounds);

  // 8 steps of hybrid secant + bisection refinement -> < 0.0001u precision on steep slopes!
  for (let iter = 0; iter < 8; iter += 1) {
    const denom = gHi - gLo;
    let tMid = 0.5 * (lo + hi);
    if (iter % 2 === 0 && Math.abs(denom) > 1e-7) {
      const sec = lo - (gLo * (hi - lo)) / denom;
      if (sec > lo + (hi - lo) * 0.1 && sec < hi - (hi - lo) * 0.1) {
        tMid = sec;
      }
    }
    const gMid =
      origin.y +
      dy * tMid -
      evaluateTerrainElevation(
        ponds,
        origin.x + direction.x * tMid,
        origin.z + direction.z * tMid,
        bounds,
      );
    if ((gLo >= 0 && gMid <= 0) || (gLo <= 0 && gMid >= 0)) {
      hi = tMid;
      gHi = gMid;
    } else {
      lo = tMid;
      gLo = gMid;
    }
  }

  const finalDenom = gHi - gLo;
  const tFinal =
    Math.abs(finalDenom) > 1e-8
      ? Math.max(lo, Math.min(hi, lo - (gLo * (hi - lo)) / finalDenom))
      : 0.5 * (lo + hi);
  const wx = origin.x + direction.x * tFinal;
  const wz = origin.z + direction.z * tFinal;
  const wy = evaluateTerrainElevation(ponds, wx, wz, bounds);
  return { x: wx, y: wy, z: wz };
}

interface MagnetCandidate {
  readonly pick: NonNullable<WorldPickResult>;
  x: number;
  y: number;
  z: number;
  /** Object half-size in world units (kept for metadata; magnet allowance is strictly capped). */
  readonly radius: number;
  readonly isSmallProp?: boolean;
}

interface AnimatedRotor {
  readonly node: THREE.Object3D;
  readonly axis: 'x' | 'z';
  readonly speed: number;
  currentSpeed: number;
  readonly buildingId: string;
}

interface WellWindlassEntry {
  readonly buildingId: string;
  readonly node: THREE.Object3D;
}

export function farmWaterBarrelLocalOffsetForLevel(
  level: number,
): { readonly lx: number; readonly lz: number } {
  const lv = Math.max(1, Math.floor(level));
  if (lv <= 2) return { lx: 1.48, lz: 0.42 };
  if (lv <= 5) return { lx: 1.88, lz: 0.96 };
  return { lx: 2.34, lz: 1.48 };
}

export function evaluateFarmBarrelWaterFill(
  waterCurrent: number | undefined,
  level: number,
): { readonly visible: boolean; readonly y: number; readonly ratio: number } {
  const maxW = Math.max(1, farmMaxWaterForLevel(level));
  const curW = waterCurrent ?? maxW;
  if (!Number.isFinite(curW) || curW <= 0) {
    return { visible: false, y: 0.08, ratio: 0 };
  }
  const ratio = Math.max(0, Math.min(1, curW / maxW));
  return {
    visible: ratio > 0.001,
    y: 0.08 + (0.39 - 0.08) * ratio,
    ratio,
  };
}

export function applyFarmBarrelWaterFill(
  fillNode: THREE.Object3D | null | undefined,
  waterCurrent: number | undefined,
  level: number,
): boolean {
  if (!fillNode) return false;
  const target = evaluateFarmBarrelWaterFill(waterCurrent, level);
  let changed = false;
  if (fillNode.visible !== target.visible) {
    fillNode.visible = target.visible;
    changed = true;
  }
  if (Math.abs(fillNode.position.y - target.y) > 1e-4) {
    fillNode.position.y = target.y;
    changed = true;
  }
  return changed;
}

export const QUARRY_HOIST_CYCLE_SECONDS = 7.6;
export const QUARRY_CRANE_SWING_RAD = (125 * Math.PI) / 180;
export const SAWMILL_CARRIAGE_CYCLE_SECONDS = 5.0;

function smoothstep01(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
}

export interface QuarryHoistPose {
  readonly rotY: number;
  readonly drop: number;
  readonly hoistRockVisible: boolean;
  readonly workStoneVisible: boolean;
  readonly workStoneScale: number;
}

/**
 * Evaluates the smooth 7.6-second Stone Quarry pit-to-workbench crane hoist cycle (`u in [0, 1)`):
 * - `0.00..0.26`: Hoist boulder straight up out of the deep dark pit (`rotY = 0`)
 * - `0.26..0.44`: Swing crane `+125°` (`+2.18166 rad`) from pit center over to `Quarry_WorkStone`
 * - `0.44..0.54`: Lower boulder squarely onto the stone-breaking slab (`y = 0.44`)
 * - `0.54..0.58`: Handoff to Miner (`hoistRock` hides, `workStone` gently pops `1.0 -> 1.05 -> 1.0`)
 * - `0.58..0.72`: Lift empty sling & swing boom back over the pit
 * - `0.72..1.00`: Lower empty sling back into pit while Miner chips `workStone` (`1.0 -> 0.88 -> 0.74 -> 0.56`)
 */
export function evaluateQuarryHoistPose(uRaw: number, pivotY: number): QuarryHoistPose {
  const u = ((uRaw % 1) + 1) % 1;
  const dropPit = Math.max(0.55, pivotY - 0.26);
  const dropTravel = 0.46;
  const dropAnvil = Math.max(0.50, pivotY - 0.44);

  if (u < 0.26) {
    const p = smoothstep01(u / 0.26);
    const chipOut = u < 0.12;
    const chipScale = chipOut ? Math.max(0.08, 0.56 * (1 - smoothstep01(u / 0.12))) : 1.0;
    return {
      rotY: 0,
      drop: dropPit + (dropTravel - dropPit) * p,
      hoistRockVisible: true,
      workStoneVisible: chipOut,
      workStoneScale: chipScale,
    };
  }
  if (u < 0.44) {
    const p = smoothstep01((u - 0.26) / 0.18);
    return {
      rotY: QUARRY_CRANE_SWING_RAD * p,
      drop: dropTravel,
      hoistRockVisible: true,
      workStoneVisible: false,
      workStoneScale: 1.0,
    };
  }
  if (u < 0.54) {
    const p = smoothstep01((u - 0.44) / 0.10);
    return {
      rotY: QUARRY_CRANE_SWING_RAD,
      drop: dropTravel + (dropAnvil - dropTravel) * p,
      hoistRockVisible: true,
      workStoneVisible: false,
      workStoneScale: 1.0,
    };
  }
  if (u < 0.58) {
    const p = (u - 0.54) / 0.04;
    return {
      rotY: QUARRY_CRANE_SWING_RAD,
      drop: dropAnvil,
      hoistRockVisible: false,
      workStoneVisible: true,
      workStoneScale: 1.0 + 0.05 * Math.sin(p * Math.PI),
    };
  }
  if (u < 0.72) {
    const liftP = smoothstep01((u - 0.58) / 0.06);
    const swingBackP = smoothstep01((u - 0.62) / 0.10);
    return {
      rotY: QUARRY_CRANE_SWING_RAD * (1 - swingBackP),
      drop: dropAnvil + (dropTravel - dropAnvil) * liftP,
      hoistRockVisible: false,
      workStoneVisible: true,
      workStoneScale: 1.0,
    };
  }
  const lowerP = smoothstep01((u - 0.72) / 0.28);
  const b1 = smoothstep01((u - 0.74) / 0.045);
  const b2 = smoothstep01((u - 0.83) / 0.045);
  const b3 = smoothstep01((u - 0.92) / 0.045);
  return {
    rotY: 0,
    drop: dropTravel + (dropPit - dropTravel) * lowerP,
    hoistRockVisible: false,
    workStoneVisible: true,
    workStoneScale: 1.0 - 0.12 * b1 - 0.14 * b2 - 0.18 * b3,
  };
}

/**
 * Evaluates the smooth 5.0-second Sawmill log-carriage sawtooth stroke along local `Z`:
 * slow steady cut forward `-0.24 -> +0.24` over `80%`, quick smooth return `+0.24 -> -0.24` over `20%`.
 */
export function evaluateSawmillCarriageOffset(phaseTime: number): number {
  const u =
    (((phaseTime % SAWMILL_CARRIAGE_CYCLE_SECONDS) + SAWMILL_CARRIAGE_CYCLE_SECONDS) %
      SAWMILL_CARRIAGE_CYCLE_SECONDS) /
    SAWMILL_CARRIAGE_CYCLE_SECONDS;
  if (u < 0.8) {
    return -0.24 + 0.48 * (u / 0.8);
  }
  const retP = smoothstep01((u - 0.8) / 0.2);
  return 0.24 - 0.48 * retP;
}

interface QuarryHoistEntry {
  readonly buildingId: string;
  readonly cranePivot: THREE.Object3D;
  readonly cable: THREE.Object3D;
  readonly hoistRock: THREE.Object3D;
  readonly workStone: THREE.Object3D;
  readonly pivotY: number;
  readonly workBaseScale: THREE.Vector3;
  cycleTime: number;
  currentRotY: number;
  currentDrop: number;
  currentWorkScale: number;
  activeBlend: number;
}

interface SawmillMachineryEntry {
  readonly buildingId: string;
  readonly saw: THREE.Object3D | null;
  readonly sawBaseY: number;
  readonly blade: THREE.Object3D | null;
  readonly carriage: THREE.Object3D | null;
  readonly carriageBaseZ: number;
  readonly capstan: THREE.Object3D | null;
  readonly beam: THREE.Object3D | null;
  readonly pumpBar: THREE.Object3D | null;
  readonly pumpBarBaseY: number;
  activity: number;
  phaseTime: number;
}

export interface DenseForestBeltPlacement {
  readonly modelId: string;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly sx: number;
  readonly sy: number;
  readonly sz: number;
}

export const DENSE_NORTH_FOREST_STEP = 1.75;
export const DENSE_NORTH_FOREST_DEPTH = 22.0;

/**
 * Computes the world-space bounds of the dense old-growth northern forest belt
 * wrapping behind the playable NW/NE rim into the atmospheric mist.
 */
export function computeDenseNorthForestBeltBounds(
  bounds: ReturnType<typeof computeMapMicroBounds>,
): {
  readonly playMinX: number;
  readonly playMaxX: number;
  readonly playMinZ: number;
  readonly playMaxZ: number;
  readonly beltMinX: number;
  readonly beltMinZ: number;
  readonly beltMaxX: number;
  readonly beltMaxZ: number;
} {
  const playMinX = bounds.minMicroCol * CELL_WORLD_SIZE;
  const playMaxX = (bounds.maxMicroCol + 1) * CELL_WORLD_SIZE;
  const playMinZ = bounds.minMicroRow * CELL_WORLD_SIZE;
  const playMaxZ = (bounds.maxMicroRow + 1) * CELL_WORLD_SIZE;
  return {
    playMinX,
    playMaxX,
    playMinZ,
    playMaxZ,
    beltMinX: Math.max(WORLD_EXTENT_MIN + 1.0, playMinX - DENSE_NORTH_FOREST_DEPTH),
    beltMinZ: Math.max(WORLD_EXTENT_MIN + 1.0, playMinZ - DENSE_NORTH_FOREST_DEPTH),
    beltMaxX: Math.min(71.5, playMaxX + 8.0),
    beltMaxZ: Math.min(76.0, playMaxZ + 8.0),
  };
}

/**
 * Generates dense old-growth beyond-rim NW/NE forest placements (`step = 1.75u`, `±0.58u` jitter,
 * `~84%` tree fill rate matching unbuilt `FOREST` rim plots) extending ~22u deep into the mist.
 */
export function collectDenseNorthForestBeltPlacements(
  state: TownState,
  bounds: ReturnType<typeof computeMapMicroBounds>,
): DenseForestBeltPlacement[] {
  const { playMinX, playMinZ, beltMinX, beltMinZ, beltMaxX, beltMaxZ } =
    computeDenseNorthForestBeltBounds(bounds);
  const denseTrees = [
    'tree_pine_ancient',
    'tree_pine_mature',
    'tree_oak_ancient',
    'tree_oak_mature',
    'tree_birch_mature',
  ] as const;

  const out: DenseForestBeltPlacement[] = [];
  let dix = 0;
  for (let bx = beltMinX; bx <= beltMaxX; bx += DENSE_NORTH_FOREST_STEP, dix += 1) {
    let diz = 0;
    for (let bz = beltMinZ; bz <= beltMaxZ; bz += DENSE_NORTH_FOREST_STEP, diz += 1) {
      // Quick coarse skip for interior playable meadow (accounting for ±0.58u jitter)
      if (bx > playMinX + 0.35 && bz > playMinZ + 0.35) continue;

      const wx = bx + (deterministicUnit(dix, diz, 1601) - 0.5) * 1.16;
      const wz = bz + (deterministicUnit(dix, diz, 1607) - 0.5) * 1.16;

      // Stay strictly outside the playable NW/NE rim bounds while wrapping seamlessly around NW corner
      if (wx >= playMinX - 0.35 && wz >= playMinZ - 0.35) continue;
      if (wx < WORLD_EXTENT_MIN + 0.5 || wz < WORLD_EXTENT_MIN + 0.5) continue;
      if (wx > beltMaxX || wz > beltMaxZ) continue;

      const wy = evaluateTerrainElevation(state.ponds, wx, wz, bounds);
      if (wy < -0.05) continue;

      const w = evaluateSurroundingBiomeWeights(wx, wz);
      if (w.offshoreIsland > 0.2 || w.coastal > 0.5 || w.canyon > 0.5) continue;

      const roll = deterministicUnit(dix, diz, 1613);
      const yaw = deterministicUnit(dix, diz, 1619) * Math.PI * 2;
      const speciesRoll = deterministicUnit(dix, diz, 1621);
      const scaleRoll = deterministicUnit(dix, diz, 1627);

      if (wy > 5.0) {
        // Only thin slightly into alpine boulders + hardy pines on extreme peaks (> 5.0u)
        if (roll < 0.42) {
          const sc = 0.92 + scaleRoll * 0.58;
          out.push({
            modelId: speciesRoll < 0.52 ? 'rock_slab_a' : 'rock_slab_b',
            x: wx,
            y: wy - 0.18,
            z: wz,
            yaw,
            sx: sc * 1.08,
            sy: sc * 0.95,
            sz: sc,
          });
        } else if (roll < 0.74) {
          const sc = 1.24 + scaleRoll * 0.38;
          out.push({
            modelId: speciesRoll < 0.65 ? 'tree_pine_ancient' : 'tree_pine_mature',
            x: wx,
            y: wy - 0.1,
            z: wz,
            yaw,
            sx: sc,
            sy: sc,
            sz: sc,
          });
        }
        continue;
      }

      // ~86% heavy old-growth canopy fill rate matching dense flat FOREST rim plots!
      if (roll < 0.86) {
        const tid = denseTrees[Math.floor(speciesRoll * denseTrees.length) % denseTrees.length]!;
        const slopeBoost = Math.min(1, Math.max(0, wy / 3.6));
        const sc = 1.34 + slopeBoost * 0.25 + scaleRoll * 0.24; // 1.34x..1.83x
        out.push({
          modelId: tid,
          x: wx,
          y: wy - 0.1,
          z: wz,
          yaw,
          sx: sc,
          sy: sc,
          sz: sc,
        });

        // Subtle forest-floor fern & mossy rock understory tucked around ~28% of trees
        const underRoll = deterministicUnit(dix, diz, 1637);
        if (underRoll < 0.28) {
          const ang = deterministicUnit(dix, diz, 1657) * Math.PI * 2;
          const ox = wx + Math.cos(ang) * 0.72;
          const oz = wz + Math.sin(ang) * 0.72;
          if (ox < playMinX - 0.35 || oz < playMinZ - 0.35) {
            const oy = evaluateTerrainElevation(state.ponds, ox, oz, bounds);
            if (oy >= -0.05) {
              if (underRoll < 0.18) {
                const fSc = 0.92 + deterministicUnit(dix, diz, 1663) * 0.32;
                out.push({
                  modelId: 'bush_fern',
                  x: ox,
                  y: oy - 0.03,
                  z: oz,
                  yaw: ang,
                  sx: fSc,
                  sy: fSc,
                  sz: fSc,
                });
              } else {
                const rSc = 0.58 + deterministicUnit(dix, diz, 1667) * 0.28;
                out.push({
                  modelId: 'rock_slab_b',
                  x: ox,
                  y: oy - 0.14,
                  z: oz,
                  yaw: ang,
                  sx: rSc,
                  sy: rSc * 0.9,
                  sz: rSc,
                });
              }
            }
          }
        }
      } else if (roll < 0.94) {
        const isFern = speciesRoll < 0.55;
        const sc = 0.85 + scaleRoll * 0.35;
        out.push({
          modelId: isFern ? 'bush_fern' : 'rock_slab_b',
          x: wx,
          y: wy - (isFern ? 0.03 : 0.14),
          z: wz,
          yaw,
          sx: sc,
          sy: isFern ? sc : sc * 0.9,
          sz: sc,
        });
      }
    }
  }
  return out;
}

interface SmokeEmitter {
  readonly buildingId: string;
  readonly buildingType: BuildingType;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly warmHearth: boolean;
  readonly eveningOnly: boolean;
  readonly flameNodes: readonly THREE.Object3D[];
  cooldown: number;
}

interface BuildingJuiceAnim {
  readonly buildingId: string;
  readonly kind: 'settle' | 'celebrate' | 'collect';
  age: number;
  readonly duration: number;
}

interface PrevBuildingSnap {
  readonly microRow: number;
  readonly microCol: number;
  readonly rotated: boolean;
  readonly isUnderConstruction: boolean;
  readonly level: number;
}

export function chimneyLocalOffsetFor(
  type: BuildingType,
  level: number,
): {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly warmHearth: boolean;
  readonly eveningOnly: boolean;
} | null {
  const lv = Math.max(1, Math.min(10, Math.floor(level)));
  const tier = buildingTierForLevel(lv);
  switch (type) {
    case 'BAKERY': {
      const coords: readonly [number, number, number][] = [
        [0.47, 1.11, -0.34],
        [0.52, 1.30, -0.36],
        [0.56, 1.49, -0.44],
        [0.64, 1.68, -0.50],
        [0.68, 1.86, -0.54],
        [0.70, 2.04, -0.56],
        [0.72, 2.22, -0.60],
        [0.73, 2.40, -0.62],
        [0.74, 2.57, -0.64],
        [0.74, 2.75, -0.64],
      ];
      const [x, y, z] = coords[lv - 1]!;
      return { x, y, z, warmHearth: true, eveningOnly: false };
    }
    case 'SMOKEHOUSE':
      if (tier === 1) return { x: -0.66, y: 1.71, z: 0.06, warmHearth: true, eveningOnly: false };
      if (tier === 2) return { x: -0.58, y: 2.25, z: -0.53, warmHearth: true, eveningOnly: false };
      if (tier === 3) return { x: -1.04, y: 2.85, z: -1.06, warmHearth: true, eveningOnly: false };
      if (tier === 4) return { x: -1.04, y: 3.07, z: -1.06, warmHearth: true, eveningOnly: false };
      return { x: -1.04, y: 3.29, z: -1.06, warmHearth: true, eveningOnly: false };
    case 'COTTAGE': {
      if (lv === 1) return null;
      const coords: readonly [number, number, number][] = [
        [0.80, 1.99, -0.36],
        [0.71, 2.14, -0.73],
        [0.78, 2.26, -0.74],
        [0.80, 2.40, -0.74],
        [0.76, 2.52, -0.72],
        [0.52, 2.59, -0.94],
        [0.914, 2.73, -0.553],
        [-0.924, 2.82, -0.96],
        [-0.84, 2.97, -0.66],
      ];
      const [x, y, z] = coords[lv - 2]!;
      return { x, y, z, warmHearth: true, eveningOnly: true };
    }
    case 'TOWN_HALL': {
      const coords: readonly [number, number, number][] = [
        [1.04, 1.15, 1.04],
        [1.50, 2.70, -0.06],
        [1.62, 2.79, -0.84],
        [0.72, 3.19, -0.92],
        [1.56, 3.49, -0.96],
        [1.62, 3.77, -1.06],
        [1.72, 4.09, -1.16],
        [1.72, 4.21, -1.20],
        [1.56, 4.41, -1.28],
        [1.70, 4.53, -1.30],
      ];
      const [x, y, z] = coords[lv - 1]!;
      return { x, y, z, warmHearth: true, eveningOnly: true };
    }
    case 'STONEMASON':
      return null;
    case 'SAWMILL':
      return null;
    case 'DAIRY':
      // Tiers 3-5 springhouse scalding-hearth chimney emits warm flue puffs while actively churning/cheesemaking
      if (tier <= 2) return null;
      if (tier === 3) return { x: -0.96, y: 2.77, z: -1.04, warmHearth: true, eveningOnly: false };
      if (tier === 4) return { x: -0.96, y: 3.01, z: -1.04, warmHearth: true, eveningOnly: false };
      return { x: -0.96, y: 3.27, z: -1.04, warmHearth: true, eveningOnly: false };
    case 'LOGGING_CAMP': {
      const coords: readonly [number, number, number][] = [
        [0.06, 0.34, -0.64],
        [-1.36, 1.79, -1.08],
        [-1.41, 1.93, -1.14],
        [-1.41, 2.07, -1.14],
        [-1.41, 2.21, -1.14],
        [-1.43, 2.33, -1.16],
        [-1.43, 2.45, -1.16],
        [-1.45, 2.57, -1.16],
        [-1.47, 2.69, -1.18],
        [-1.49, 2.81, -1.18],
      ];
      const [x, y, z] = coords[lv - 1]!;
      return { x, y, z, warmHearth: true, eveningOnly: true };
    }
    case 'STONE_QUARRY':
      if (lv === 9) {
        return { x: -1.52, y: 2.025, z: -0.05, warmHearth: false, eveningOnly: false };
      }
      return lv >= 10
        ? { x: -1.52, y: 2.085, z: -0.05, warmHearth: false, eveningOnly: false }
        : null;
    default:
      return null;
  }
}

function resourceSparkleHex(resource?: StorableItemId | SeedItemId): number {
  switch (resource) {
    case 'WOOD':
    case 'MILLED_LUMBER':
      return 0xe6b566;
    case 'STONE':
    case 'CUT_STONE':
      return 0xdde5eb;
    case 'WHEAT':
    case 'CORN':
    case 'SEED_WHEAT':
    case 'FLOUR':
      return 0xf6cf4f;
    case 'WOOL':
    case 'WOVEN_CLOTH':
    case 'MILK':
    case 'EGG':
      return 0xf7f3e6;
    case 'FISH':
    case 'SMOKED_FISH':
      return 0x7dd3fc;
    default:
      return 0xffb35c;
  }
}

export function computeRimPlotRotationY(row: number, col: number): number {
  return col === 1 && row > 1 ? Math.PI * 0.5 : 0;
}

export type RimDirtTrailVariant = 'NE' | 'NW' | 'Corner';

export function rimDirtTrailVariantFor(row: number, col: number): RimDirtTrailVariant {
  if (row === 1 && col === 1) return 'Corner';
  if (col === 1 && row > 1) return 'NW';
  return 'NE';
}

export function applyRimDirtTrailVisibility(
  root: THREE.Object3D,
  variant: RimDirtTrailVariant,
): void {
  const activeName = `DirtTrail_${variant}`;
  root.traverse((obj) => {
    if (obj.name.startsWith('DirtTrail_')) {
      obj.visible = obj.name === activeName || obj.name.startsWith(`${activeName}_`);
    }
  });
}

/**
 * Vertical ground-clearance lift (`+0.015u`) applied to `FARM_PLOT` visual models & `BedSlot_*`
 * so tilled soil beds (`0.012..0.041u` -> `0.027..0.056u`) sit strictly above `RoadRibbon_Dirt`
 * (`0.0145u`) and `Island_Meadow` (`0.000u`) with zero depth-buffer / MSAA flicker at any zoom.
 */
export const FARM_PLOT_GROUND_CLEARANCE_Y = 0.015;

const RIM_APRON_DEEP = new THREE.Color(0xae8755);
const RIM_APRON_MID = new THREE.Color(0xc19b66);
const RIM_APRON_WARM = new THREE.Color(0xcea974);
const RIM_APRON_EDGE_BEVEL = new THREE.Color(0x987549);
const RIM_APRON_LOAM_FEATHER = new THREE.Color(0x7e6d50);

function apronSmoothstep(e0: number, e1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - e0) / Math.max(1e-6, e1 - e0)));
  return t * t * (3 - 2 * t);
}

/**
 * Builds a subtle, organically curved graded packed-earth entrance apron extending from a
 * placed `LOGGING_CAMP` or `STONE_QUARRY`'s `2.50u` workyard trail seam (`DirtTrail_NE`,
 * `DirtTrail_NW`, or `DirtTrail_Corner`) onto the adjacent inner `GRASS` town meadow:
 * - `'NE'` (`row === 1, col >= 2`, `rotY = 0`): extends `+Z` (`+microRow`, South-West into town).
 * - `'NW'` (`col === 1, row >= 2`, `rotY = +PI/2`): local `+Z` rotates to `+X` (`+microCol`, South-East into town).
 * - `'Corner'` (`row === 1, col === 1`, `rotY = 0`): fans diagonally `(+X, +Z)` toward `(2, 2)` town corner.
 * Starts at `y = 0.0141` (tucking cleanly under `0.0145` roads & `DirtTrail_*` with zero Z-fighting)
 * and feathers smoothly down to `y = 0.0008` on open grass.
 */
export function buildRimCampEntranceApronGeometry(
  type: 'LOGGING_CAMP' | 'STONE_QUARRY',
  variant: RimDirtTrailVariant,
): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const colors: number[] = [];
  const matProps: number[] = [];
  const indices: number[] = [];
  const tmpCol = new THREE.Color();

  const pushApronVert = (lx: number, ly: number, lz: number, edgeT: number): void => {
    const n = Math.max(
      0,
      Math.min(1, 0.5 + 0.28 * Math.sin(lx * 1.6 + lz * 1.2) + 0.22 * Math.cos(lx * 2.9 - lz * 2.3)),
    );
    if (n < 0.5) {
      tmpCol.copy(RIM_APRON_DEEP).lerp(RIM_APRON_MID, n * 2);
    } else {
      tmpCol.copy(RIM_APRON_MID).lerp(RIM_APRON_WARM, (n - 0.5) * 2);
    }
    if (type === 'STONE_QUARRY') {
      tmpCol.lerp(RIM_APRON_MID, 0.28);
    }
    const ec = Math.max(0, Math.min(1, edgeT));
    if (ec > 0.001) {
      tmpCol.lerp(RIM_APRON_EDGE_BEVEL, ec * 0.62);
      tmpCol.lerp(RIM_APRON_LOAM_FEATHER, apronSmoothstep(0.62, 1.0, ec) * 0.35);
    }
    positions.push(lx, ly, lz);
    normals.push(0, 1, 0);
    colors.push(tmpCol.r, tmpCol.g, tmpCol.b);
    matProps.push(0.04 + ec * 0.14, 0.05, 0, 1);
  };

  if (variant === 'Corner') {
    // Quarter-fan from corner seam `(2.44, 2.44)` diagonally into `(2, 2)` town meadow `(+X, +Z)`
    const nAng = 12;
    const nRad = 7;
    const originX = 2.44;
    const originZ = 2.44;
    for (let ir = 0; ir <= nRad; ir += 1) {
      const vr = ir / nRad;
      for (let ia = 0; ia <= nAng; ia += 1) {
        const ua = ia / nAng;
        const theta = ua * Math.PI * 0.5;
        const flankDist = Math.min(ua, 1 - ua);
        const flankArch = apronSmoothstep(0.0, 0.28, flankDist);
        const maxReach = 0.24 + 0.60 * flankArch;
        const r = vr * maxReach;
        const lx = originX + Math.cos(theta) * r;
        const lz = originZ + Math.sin(theta) * r;
        const flankEdge = 1 - apronSmoothstep(0.0, 0.16, flankDist);
        const tipEdge = apronSmoothstep(0.20, 1.0, vr);
        const edgeT = Math.max(tipEdge, flankEdge * apronSmoothstep(0.08, 0.55, vr));
        const y = 0.0141 + (0.0008 - 0.0141) * edgeT;
        pushApronVert(lx, y, lz, edgeT);
      }
    }
    const cols = nAng + 1;
    for (let ir = 0; ir < nRad; ir += 1) {
      for (let ia = 0; ia < nAng; ia += 1) {
        const a = ir * cols + ia;
        const b = (ir + 1) * cols + ia;
        const c = (ir + 1) * cols + (ia + 1);
        const d = ir * cols + (ia + 1);
        indices.push(a, d, c, a, c, b);
      }
    }
  } else {
    const xl =
      variant === 'NE'
        ? type === 'LOGGING_CAMP'
          ? -0.55
          : -0.76
        : -2.35;
    const xr =
      variant === 'NE'
        ? 2.35
        : type === 'LOGGING_CAMP'
          ? 0.55
          : 0.74;
    const nu = 14;
    const nv = 7;
    const zSeam = 2.44;
    for (let iv = 0; iv <= nv; iv += 1) {
      const v = iv / nv;
      const shrink = 0.16 * apronSmoothstep(0.15, 1.0, v);
      const curXl = xl + shrink;
      const curXr = xr - shrink;
      for (let iu = 0; iu <= nu; iu += 1) {
        const u = iu / nu;
        const lx = curXl + (curXr - curXl) * u;
        const flankDist = Math.min(u, 1 - u);
        const arch = Math.sin(Math.PI * Math.max(0.05, Math.min(0.95, u)));
        const reach = 0.24 + 0.52 * Math.pow(arch, 0.78);
        const lz = zSeam + v * (0.06 + reach);
        const flankEdge = 1 - apronSmoothstep(0.0, 0.12, flankDist);
        const tipEdge = apronSmoothstep(0.16, 1.0, v);
        const edgeT = Math.max(flankEdge, tipEdge);
        const y = 0.0141 + (0.0008 - 0.0141) * edgeT;
        pushApronVert(lx, y, lz, edgeT);
      }
    }
    const cols = nu + 1;
    for (let iv = 0; iv < nv; iv += 1) {
      for (let iu = 0; iu < nu; iu += 1) {
        const a = iv * cols + iu;
        const b = (iv + 1) * cols + iu;
        const c = (iv + 1) * cols + (iu + 1);
        const d = iv * cols + (iu + 1);
        indices.push(a, b, c, a, c, d);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setAttribute('aMaterialProps', new THREE.Float32BufferAttribute(matProps, 4));
  geo.setIndex(indices);
  geo.computeBoundingSphere();
  return geo;
}

export interface AlleyPathPickContext {
  readonly state: TownState;
  readonly groundX: number;
  readonly groundY: number;
  readonly groundZ: number;
  readonly rayOrigin: { readonly x: number; readonly y: number; readonly z: number };
  readonly rayDirection: { readonly x: number; readonly y: number; readonly z: number };
  readonly buildingId: string;
  readonly meshDist: number;
  readonly pathModeActive?: boolean;
}

/**
 * Resolves mouse hover/click contention when an adjacent building's protruding roof eave,
 * foundation skirt, or outer wall margin clips the isometric ray while the analytical
 * ground-plane ray lands squarely on an uncovered path/construct cell (`!isCellOccupiedByBuilding`),
 * preserving natural building selection when clicking a building's main body or upper roof.
 */
export function shouldPreferUncoveredAlleyPathOverBuildingHit(
  ctx: AlleyPathPickContext,
): boolean {
  const { state, groundX, groundY, groundZ, rayOrigin, rayDirection, buildingId, meshDist } = ctx;
  const mr = Math.floor(groundZ / CELL_WORLD_SIZE);
  const mc = Math.floor(groundX / CELL_WORLD_SIZE);
  const resolvedPath = getResolvedPathAt(state, mr, mc);
  if (!resolvedPath) return false;
  if (isCellOccupiedByBuilding(state, mr, mc)) return false;

  const b = getBuildingById(state, buildingId);
  if (!b) return false;

  const hitX = rayOrigin.x + rayDirection.x * meshDist;
  const hitY = rayOrigin.y + rayDirection.y * meshDist;
  const hitZ = rayOrigin.z + rayDirection.z * meshDist;
  const relHitY = hitY - groundY;

  const fw = buildingFootprintWidth(b);
  const fh = buildingFootprintHeight(b);
  const bMinX = b.microCol * CELL_WORLD_SIZE;
  const bMaxX = (b.microCol + fw) * CELL_WORLD_SIZE;
  const bMinZ = b.microRow * CELL_WORLD_SIZE;
  const bMaxZ = (b.microRow + fh) * CELL_WORLD_SIZE;
  const footprintInset = Math.min(
    hitX - bMinX,
    bMaxX - hitX,
    hitZ - bMinZ,
    bMaxZ - hitZ,
  );

  // 1. Overhanging eave/awning/bracket outside footprint OR low foundation/skirt overhang near ground
  if (footprintInset <= 0.03 || relHitY < 0.45) {
    return true;
  }

  // 2. Active road / path / erase mode favors uncovered paths against outer building margins
  if (ctx.pathModeActive && (relHitY < 1.35 || footprintInset < 0.45)) {
    return true;
  }

  // 3. Pinched 1-tile road/path alley flanked on opposite sides by two distinct buildings
  const pfw = pathFootprintWidth(resolvedPath.type, resolvedPath.rotated);
  const pfh = pathFootprintHeight(resolvedPath.type, resolvedPath.rotated);
  const r0 = resolvedPath.anchorRow;
  const r1 = r0 + pfh - 1;
  const c0 = resolvedPath.anchorCol;
  const c1 = c0 + pfw - 1;

  let northBldgId: string | null = null;
  let southBldgId: string | null = null;
  for (let c = c0; c <= c1; c += 1) {
    const nb = getBuildingAtMicro(state, r0 - 1, c) ?? getBuildingAtMicro(state, r0 - 2, c);
    if (nb) northBldgId = nb.id;
    const sb = getBuildingAtMicro(state, r1 + 1, c) ?? getBuildingAtMicro(state, r1 + 2, c);
    if (sb) southBldgId = sb.id;
  }

  let westBldgId: string | null = null;
  let eastBldgId: string | null = null;
  for (let r = r0; r <= r1; r += 1) {
    const wb = getBuildingAtMicro(state, r, c0 - 1) ?? getBuildingAtMicro(state, r, c0 - 2);
    if (wb) westBldgId = wb.id;
    const eb = getBuildingAtMicro(state, r, c1 + 1) ?? getBuildingAtMicro(state, r, c1 + 2);
    if (eb) eastBldgId = eb.id;
  }

  const isPinchedAlley =
    Boolean(northBldgId && southBldgId && northBldgId !== southBldgId) ||
    Boolean(westBldgId && eastBldgId && westBldgId !== eastBldgId);
  if (!isPinchedAlley) return false;

  const pathCx = (c0 + pfw * 0.5) * CELL_WORLD_SIZE;
  const pathCz = (r0 + pfh * 0.5) * CELL_WORLD_SIZE;
  const distToPathCenter = Math.hypot(groundX - pathCx, groundZ - pathCz);

  const bCx = (bMinX + bMaxX) * 0.5;
  const bCz = (bMinZ + bMaxZ) * 0.5;
  const bMidH = 0.85;
  const distToBuildingProjCenter = Math.hypot(
    groundX - (bCx - bMidH),
    groundZ - (bCz - bMidH),
  );

  if (footprintInset < 0.45 && relHitY < 1.35) {
    return true;
  }
  if (
    distToPathCenter < distToBuildingProjCenter * 0.55 &&
    footprintInset < 0.55 &&
    relHitY < 1.55
  ) {
    return true;
  }

  return false;
}

export function isSawmillActivelyProcessing(
  _state: TownState,
  building: PlacedBuilding | null | undefined,
): boolean {
  return Boolean(
    building &&
      building.type === 'SAWMILL' &&
      building.assignedWorkers > 0 &&
      isBuildingOperational(building) &&
      (building.craftQueue?.length ?? 0) > 0 &&
      !isBuildingStorageFull(building),
  );
}

export function isQuarryActivelyHoisting(
  _state: TownState,
  building: PlacedBuilding | null | undefined,
): boolean {
  return Boolean(
    building &&
      building.type === 'STONE_QUARRY' &&
      building.assignedWorkers > 0 &&
      isBuildingOperational(building) &&
      !isBuildingStorageFull(building),
  );
}

/**
 * Evaluates whether a daytime workshop/producer chimney (`BAKERY`, `SMOKEHOUSE`, `STONEMASON`,
 * `STONE_QUARRY`) should actively emit curling hearth/flue smoke puffs.
 */
export function isBuildingEmittingWorkshopSmoke(
  _state: TownState,
  building: PlacedBuilding | null | undefined,
): boolean {
  if (!building || !isBuildingOperational(building) || building.assignedWorkers <= 0) {
    return false;
  }
  if (isWorkshopBuildingType(building.type)) {
    return (building.craftQueue?.length ?? 0) > 0 && !isBuildingStorageFull(building);
  }
  return !isBuildingStorageFull(building);
}

/**
 * Evaluates the target Windmill sail rotation speed multiplier (`0.5..1.0` when actively milling
 * scaled by town appetite pace, gentle `0.16` ambient breeze spin when idle, `0` under construction).
 */
export function computeWindmillTargetSpeedMultiplier(
  state: TownState,
  building: PlacedBuilding | null | undefined,
): number {
  if (!building || !isBuildingOperational(building)) return 0;
  const active =
    building.assignedWorkers > 0 &&
    (building.craftQueue?.length ?? 0) > 0 &&
    !isBuildingStorageFull(building);
  return active ? hungerProductionMultiplier(state) : 0.16;
}

export function computeAdditiveStockStage(ratio: number, amount?: number): 0 | 1 | 2 | 3 | 4 {
  if (amount !== undefined) {
    if (!Number.isFinite(amount) || amount <= 0) return 0;
  } else if (!Number.isFinite(ratio) || ratio <= 0) {
    return 0;
  }
  const r = Number.isFinite(ratio) ? Math.max(0, ratio) : 0;
  if (r < 0.30) return 1;
  if (r < 0.60) return 2;
  if (r < 0.90) return 3;
  return 4;
}

export function applyAdditiveStockStages(
  nodes: readonly (THREE.Object3D | null)[],
  stage: 0 | 1 | 2 | 3 | 4,
): boolean {
  let changed = false;
  for (let i = 0; i < nodes.length; i += 1) {
    const node = nodes[i];
    if (!node) continue;
    const want = i < stage;
    if (node.visible !== want) {
      node.visible = want;
      changed = true;
    }
  }
  return changed;
}

interface BuildingStockVisualEntry {
  readonly buildingId: string;
  readonly primary: readonly (THREE.Object3D | null)[];
  readonly secondary: readonly (THREE.Object3D | null)[];
  readonly bedSlots: readonly (THREE.Object3D | null)[];
  readonly bedMountedKeys: (string | null)[];
  readonly bedMountedMeshes: (THREE.Object3D | null)[];
  readonly troughNodes: readonly (THREE.Object3D | null)[];
  readonly barrelWaterFill: THREE.Object3D | null;
}

interface TorchFlameEntry {
  readonly node: THREE.Object3D;
  readonly phase: number;
}

interface ManagedPathConstructEntry {
  readonly pathKey: string;
  readonly sig: string;
  readonly group: THREE.Object3D;
  readonly proxy: THREE.Mesh | null;
  readonly flameEntry: TorchFlameEntry | null;
  readonly lightSockets: readonly RegisteredLightSocket[];
  readonly magnetCandidate: MagnetCandidate;
  readonly lightSig: string;
}

interface ManagedInstancedProxyEntry {
  readonly sig: string;
  readonly proxy: THREE.Mesh;
}

/**
 * Ensures any shadow-casting wind-swaying foliage mesh renders exclusively on
 * `FOLIAGE_SHADOW_LAYER` (never on static `SHADOW_CASTER_LAYER`).
 */
function routeFoliageShadowLayers(root: THREE.Object3D): void {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    const castsShadow =
      mesh.layers.isEnabled(SHADOW_CASTER_LAYER) ||
      mesh.layers.isEnabled(FOLIAGE_SHADOW_LAYER);
    if (!castsShadow) return;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const m of mats) {
      if (m instanceof THREE.ShaderMaterial) {
        const wind = Number(m.uniforms.uWindStrength?.value ?? 0);
        const kind = Number(m.uniforms.uMaterialKind?.value ?? -1);
        if (wind > 0.0001 || kind === 1 || kind === 4) {
          mesh.layers.disable(SHADOW_CASTER_LAYER);
          mesh.layers.enable(FOLIAGE_SHADOW_LAYER);
          break;
        }
      }
    }
  });
}

function disableShadowLayers(root: THREE.Object3D): void {
  root.traverse((obj) => {
    obj.layers.disable(SHADOW_CASTER_LAYER);
    obj.layers.disable(FOLIAGE_SHADOW_LAYER);
    obj.layers.disable(DYNAMIC_SHADOW_LAYER);
  });
}

/**
 * Moves shadow-casting animated actors/rotors off `SHADOW_CASTER_LAYER` onto
 * `DYNAMIC_SHADOW_LAYER` so `staticShadowTarget` stays strictly static and cached.
 */
function routeSubtreeToDynamicShadow(root: THREE.Object3D): void {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    if (mesh.layers.isEnabled(SHADOW_CASTER_LAYER)) {
      mesh.layers.disable(SHADOW_CASTER_LAYER);
      mesh.layers.enable(DYNAMIC_SHADOW_LAYER);
    }
  });
}

function scaffoldIdForFootprint(fw: number, fh: number): string {
  const maxWorld = Math.max(fw, fh) * CELL_WORLD_SIZE;
  if (maxWorld <= 3) return 'scaffold_3x3';
  if (maxWorld <= 4) return 'scaffold_4x4';
  if (maxWorld <= 5) return 'scaffold_5x5';
  if (maxWorld <= 6) return 'scaffold_6x6';
  return 'scaffold_7x7';
}

function buildingVisualTierForLevel(type: BuildingType, level: number): 1 | 2 | 3 | 4 | 5 {
  if (type === 'FARM_PLOT') {
    const lv = Math.max(1, Math.floor(level));
    return lv <= 1 ? 1 : lv === 2 ? 2 : lv <= 5 ? 3 : lv <= 7 ? 4 : 5;
  }
  return buildingTierForLevel(level);
}

function applyBakedDirtPatchVisibility(root: THREE.Object3D, suppress: boolean): void {
  const wantVisible = !suppress;
  root.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh && obj.userData?.isBakedDirtPatch === true) {
      if (obj.visible !== wantVisible) {
        obj.visible = wantVisible;
      }
    }
  });
}

const ERASE_PAD_VERTEX_SHADER = /* glsl */ `
void main() {
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const ERASE_PAD_FRAGMENT_SHADER = /* glsl */ `
layout(location = 0) out vec4 outColor;
uniform vec3 uColor;
uniform float uOpacity;
vec3 linearToSRGB(vec3 c) {
  return pow(max(c, vec3(0.0)), vec3(1.0 / 2.2));
}
void main() {
  outColor = vec4(linearToSRGB(uColor), uOpacity);
}
`;

function createErasePadMaterial(colorHex = 0xe85d50, opacity = 0.42): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    name: 'PathErasePadMat',
    glslVersion: THREE.GLSL3,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    depthFunc: THREE.LessEqualDepth,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uOpacity: { value: opacity },
    },
    vertexShader: ERASE_PAD_VERTEX_SHADER,
    fragmentShader: ERASE_PAD_FRAGMENT_SHADER,
  });
}

function computePathsSplitKeys(
  paths: TownState['paths'],
  pathRotations: TownState['pathRotations'],
): { readonly flatRoadsKey: string; readonly pathConstructsKey: string } {
  const flatParts: string[] = [];
  const constructParts: string[] = [];
  const pKeys = Object.keys(paths).sort();
  for (let i = 0; i < pKeys.length; i += 1) {
    const k = pKeys[i]!;
    const v = paths[k]!;
    if (v === 'DIRT_PATH' || v === 'COBBLE_PATH') {
      flatParts.push(`${k}=${v}`);
    } else {
      const rot = pathRotations?.[k] ? 1 : 0;
      constructParts.push(`${k}=${v}:${rot}`);
    }
  }
  return {
    flatRoadsKey: flatParts.join(','),
    pathConstructsKey: constructParts.join(','),
  };
}

/**
 * Computes independent dirty keys for every static rendering layer so single-entity mutations
 * (chopping a tree, placing a road, finishing a building) never rebuild unrelated terrain,
 * outer 4-biome horizon forests, or untouched buildings.
 */
export function computeWorldDirtyKeys(
  state: TownState,
  lanternSpotsOverride?: readonly GridCoord[],
  cachedPaths?: { readonly flatRoadsKey: string; readonly pathConstructsKey: string },
): WorldDirtyKeys {
  const bounds = computeMapMicroBounds(state);
  const boundsKey = `${bounds.minMicroRow}:${bounds.maxMicroRow}:${bounds.minMicroCol}:${bounds.maxMicroCol}`;

  const pondParts: string[] = [];
  for (let i = 0; i < state.ponds.length; i += 1) {
    const p = state.ponds[i]!;
    pondParts.push(`${p.id}:${p.cells.length}`);
  }
  const pondsKey = pondParts.join(',');

  const rimPadParts: string[] = [];
  const rimTileParts: string[] = [];
  const buildingParts: string[] = [];
  const wallSocketParts: string[] = [];
  const pavedPlotParts: string[] = [];
  let thBuilding: TownState['tiles'][number]['building'] = null;
  for (let i = 0; i < state.tiles.length; i += 1) {
    const tile = state.tiles[i]!;
    const b = tile.building;
    if (tile.terrain === 'FOREST' || tile.terrain === 'ROCK') {
      rimTileParts.push(`${tile.row}_${tile.col}:${tile.terrain}:${b ? 1 : 0}`);
      if (b) {
        rimPadParts.push(`${tile.row}_${tile.col}:${tile.terrain}`);
      }
    }
    if (b) {
      const bRot = effectiveBuildingRotated(b);
      if (b.type === 'TOWN_HALL') thBuilding = b;
      const groundRoadKind = isBuildingOperational(b)
        ? buildingGroundRoadKind(b.type, b.level)
        : null;
      if (groundRoadKind !== null) {
        const fw = buildingFootprintWidth(b);
        const fh = buildingFootprintHeight(b);
        pavedPlotParts.push(
          `${b.id}:${b.microRow}_${b.microCol}:${fw}x${fh}:${groundRoadKind}`,
        );
      }
      if (
        isBuildingOperational(b) &&
        (b.type === 'TOWN_HALL' ||
          b.type === 'FARM_PLOT' ||
          isLivestockBuildingType(b.type) ||
          b.type === 'WOOD_STORAGE' ||
          b.type === 'STONE_STORAGE' ||
          b.type === 'GRANARY_BARN')
      ) {
        wallSocketParts.push(
          `${b.id}:${b.level}:${b.microRow}_${b.microCol}:${bRot ? 1 : 0}`,
        );
      }
      buildingParts.push(
        `B:${b.id}:${b.type}:${b.level}:${b.microRow}:${b.microCol}:${bRot ? 1 : 0}:${b.isUnderConstruction ? 1 : 0}:${b.isUpgrading ? 1 : 0}`,
      );
    }
  }

  const treeParts: string[] = [];
  for (let i = 0; i < state.wildTrees.length; i += 1) {
    const tr = state.wildTrees[i]!;
    treeParts.push(`W:${tr.id}:${tr.stage}`);
  }
  const obsParts: string[] = [];
  for (let i = 0; i < state.groundObstacles.length; i += 1) {
    const obs = state.groundObstacles[i]!;
    obsParts.push(`O:${obs.id}:${obs.kind}`);
  }

  const { flatRoadsKey: rawFlatRoadsKey, pathConstructsKey: rawPathConstructsKey } =
    cachedPaths ?? computePathsSplitKeys(state.paths, state.pathRotations);
  const flatRoadsKey = `${rawFlatRoadsKey}|PP:${pavedPlotParts.join(',')}`;
  const pathConstructsKey =
    rawPathConstructsKey.length > 0
      ? `${rawPathConstructsKey}|WS:${wallSocketParts.join(',')}`
      : '';
  const pathsKey = `${flatRoadsKey}||${pathConstructsKey}`;

  const elevationKey = `${boundsKey}|P:${pondsKey}`;
  const terrainKey = `${elevationKey}|RP:${rimPadParts.join(',')}`;
  // Playable rim plots sit flat at y = 0 matching the town meadow, so rim buildings never shift elevation
  // of the outer horizon forest belt or meadow flora/tufts.
  const horizonKey = elevationKey;
  const rimKey = `${boundsKey}|P:${pondsKey}|RT:${rimTileParts.join(',')}`;
  const floraBaseKey = elevationKey;

  let plazaLanternsKey: string;
  if (lanternSpotsOverride) {
    const spotState = lanternSpotsOverride.map((s) => {
      const blocked =
        isCellOccupiedByBuilding(state, s.row, s.col) ||
        Boolean(getWildTreeAtMicro(state, s.row, s.col)) ||
        Boolean(getPondAtMicro(state, s.row, s.col)) ||
        Boolean(getResolvedPathAt(state, s.row, s.col));
      return `${s.row}_${s.col}:${blocked ? 0 : 1}`;
    });
    plazaLanternsKey = `${terrainKey}|OV:${spotState.join(',')}`;
  } else if (
    thBuilding &&
    thBuilding.level >= 5 &&
    thBuilding.microRow === 40 &&
    thBuilding.microCol === 40
  ) {
    const s0Blocked =
      isCellOccupiedByBuilding(state, 50, 40) ||
      Boolean(getWildTreeAtMicro(state, 50, 40)) ||
      Boolean(getPondAtMicro(state, 50, 40)) ||
      Boolean(getResolvedPathAt(state, 50, 40));
    const s1Blocked =
      isCellOccupiedByBuilding(state, 50, 48) ||
      Boolean(getWildTreeAtMicro(state, 50, 48)) ||
      Boolean(getPondAtMicro(state, 50, 48)) ||
      Boolean(getResolvedPathAt(state, 50, 48));
    plazaLanternsKey = `${terrainKey}|DEF:${s0Blocked ? 0 : 1},${s1Blocked ? 0 : 1}`;
  } else {
    plazaLanternsKey = 'NONE';
  }

  // Strictly excludes `offers` and `batchSerial` so claiming a trade or rolling a fresh
  // same-day batch never rebuilds or flickers the Traveling Cart mesh!
  const merchantKey = state.travelingMerchant
    ? `${state.travelingMerchant.visitDayNumber}:${state.travelingMerchant.gateSide}:${boundsKey}`
    : 'NONE';
  const natureFindParts: string[] = [];
  const activeFinds = state.natureFinds ?? [];
  for (let i = 0; i < activeFinds.length; i += 1) {
    const nf = activeFinds[i]!;
    natureFindParts.push(`NF:${nf.id}:${nf.kind}:${nf.microRow}_${nf.microCol}`);
  }
  const natureFindsKey = natureFindParts.join(',');

  const layoutSignature = [
    `T:${state.tiles.length}`,
    ...buildingParts,
    ...treeParts,
    ...obsParts,
    `P:${pondsKey}`,
    `R:${pathsKey}`,
    `L:${plazaLanternsKey}`,
    `M:${merchantKey}`,
    `F:${natureFindsKey}`,
  ].join('|');

  return {
    boundsKey,
    pondsKey,
    terrainKey,
    horizonKey,
    rimKey,
    floraBaseKey,
    flatRoadsKey,
    pathConstructsKey,
    pathsKey,
    plazaLanternsKey,
    merchantKey,
    natureFindsKey,
    layoutSignature,
  };
}

export interface TownRendererOptions {
  readonly canvas: HTMLCanvasElement;
  readonly initialQuality?: GraphicsQualitySetting;
  readonly onGraphicsProfileChanged?: (profile: GraphicsQualityProfile) => void;
}

export interface SyncTownSceneOptions {
  readonly forceRebuild?: boolean;
  readonly lanternSpots?: readonly GridCoord[];
}

export interface BuildingCompletedInfo {
  readonly buildingId: string;
  readonly buildingType: BuildingType;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly isUpgrade: boolean;
  readonly isTierEvolve: boolean;
  readonly newLevel: number;
}

export interface WorldEventCallbacks {
  readonly onTreeFelled?: (x: number, z: number) => void;
  readonly onObstacleCleared?: (kind: GroundObstacleKind, x: number, z: number) => void;
  readonly onBuildingCompleted?: (x: number, z: number, info?: BuildingCompletedInfo) => void;
  readonly onMerchantArriving?: (x: number, z: number) => void;
  readonly onMerchantDeparting?: (x: number, z: number) => void;
}

export class TownRenderer {
  public readonly scene: THREE.Scene;
  public readonly cameraController: IsometricCameraController;
  public readonly sharedUniforms: QuackSharedUniforms;
  public readonly lighting: LightingSystem;
  public readonly pipeline: NativePainterlyPipeline;
  public readonly assets: AssetRegistry;
  public readonly pondWater: PondWaterSystem;
  public readonly wildlife: WildlifeAndVillagersSystem;
  public readonly villagers: LiveVillagerSystem;
  public readonly v2Kit: V2InterimVisualKit;
  public readonly sheepFlocks: SheepFlockController;
  public readonly vfx: WorldVfxSystem;
  public readonly sleepZzz: SleepZzzSystem;
  public readonly qualityController: AutoQualityController;

  private islandBundle: IslandMeshBundle | null = null;
  private readonly roadRibbonSystem: RoadRibbonSystem;
  private readonly adaptiveTerrainSystem: AdaptiveTerrainRenderer;
  private readonly staticWorldGroup = new THREE.Group();
  private readonly horizonGroup = new THREE.Group();
  private readonly rimGroup = new THREE.Group();
  private readonly buildingsGroup = new THREE.Group();
  private readonly wildTreesGroup = new THREE.Group();
  private readonly obstaclesGroup = new THREE.Group();
  private readonly flatRoadsGroup = new THREE.Group();
  private readonly pathConstructsGroup = new THREE.Group();
  private readonly plazaLanternsGroup = new THREE.Group();
  private readonly meadowFloraGroup = new THREE.Group();
  private readonly merchantGroup = new THREE.Group();
  private readonly natureFindsGroup = new THREE.Group();
  private readonly standInGroup = new THREE.Group();
  private readonly overlayGroup = new THREE.Group();
  /** Invisible full-volume selection proxies (building footprints+roofs, tree canopies, pond basins, rim plots). */
  private readonly proxyGroup = new THREE.Group();
  private pickProxies: THREE.Object3D[] = [];
  private readonly proxyBoxGeo = new THREE.BoxGeometry(1, 1, 1);
  private readonly proxyCylGeo = new THREE.CylinderGeometry(1, 1, 1, 12);
  private readonly proxyMat = new THREE.MeshBasicMaterial({ visible: false });
  private readonly objectByPickKey = new Map<string, THREE.Object3D>();
  private readonly deferredStandIns = new Map<string, DeferredStandInEntry>();
  private readonly pickCenterByKey = new Map<string, { readonly x: number; readonly y: number; readonly z: number }>();
  private readonly selectionStandIn: ActiveStandInSlot = { key: '', object: null, entry: null };
  private readonly proxyRadiusByKey = new Map<string, number>();
  private readonly buildingRooftopHeights = new Map<string, number>();
  private readonly treeTopHeights = new Map<string, number>();
  private readonly pendingScreenshotResolvers: Array<(canvas: HTMLCanvasElement | null) => void> = [];

  // Per-layer owned GPU batches, proxies, lights & dirty keys for zero-stutter incremental updates
  private readonly horizonInstancedMeshes: THREE.InstancedMesh[] = [];
  private readonly rimInstancedMeshes: THREE.InstancedMesh[] = [];
  private readonly rimProxies: THREE.Mesh[] = [];
  private readonly rimDeferredStandIns = new Map<string, DeferredStandInEntry>();
  private readonly rimPickCenters = new Map<string, { readonly x: number; readonly y: number; readonly z: number }>();
  private rimPerchPoints: BirdPerchPoint[] = [];
  private rimOccupiedCells: string[] = [];

  private readonly pondProxies: THREE.Mesh[] = [];
  private readonly buildingsMap = new Map<string, ManagedBuildingEntry>();

  private readonly wildTreeInstancedMeshes: THREE.InstancedMesh[] = [];
  private readonly wildTreeEntries = new Map<string, ManagedWildTreeEntry>();
  private readonly obstaclesMap = new Map<string, ManagedObstacleEntry>();
  private merchantEntry: ManagedMerchantEntry | null = null;
  private departingMerchant: DepartingMerchantAnim | null = null;
  private readonly villagerMerchantAnchorScratch = { x: 0, y: 0, z: 0 };
  private readonly natureFindsMap = new Map<string, ManagedNatureFindEntry>();

  private readonly pathConstructInstancedMeshes: THREE.InstancedMesh[] = [];
  private readonly pathConstructProxies: THREE.Mesh[] = [];
  private readonly pathConstructObjects = new Map<string, THREE.Object3D>();
  private readonly pathConstructStandIns = new Map<string, DeferredStandInEntry>();
  private readonly managedPathConstructs = new Map<string, ManagedPathConstructEntry>();
  private readonly instancedConstructProxies = new Map<string, ManagedInstancedProxyEntry>();
  private lastPathConstructLightSig = '';
  private pathConstructMagnetCandidates: MagnetCandidate[] = [];
  private flatRoadMagnetCandidates: MagnetCandidate[] = [];
  private pathConstructLightSockets: RegisteredLightSocket[] = [];
  private pathConstructOccupiedCells: string[] = [];
  private flatRoadOccupiedCells: string[] = [];

  private readonly plazaLanternInstancedMeshes: THREE.InstancedMesh[] = [];
  private plazaLanternLightSockets: RegisteredLightSocket[] = [];
  private plazaLanternOccupiedCells: string[] = [];

  private readonly meadowFloraInstancedMeshes: THREE.InstancedMesh[] = [];
  private readonly floraSlotsByCell = new Map<string, InstancedSlotRef[]>();
  private readonly hiddenFloraCells = new Set<string>();

  private tuftGeo: THREE.BufferGeometry | null = null;
  private tuftMat: THREE.ShaderMaterial | null = null;
  private tuftInstMesh: THREE.InstancedMesh | null = null;
  private tuftBaseMatrices: THREE.Matrix4[] = [];
  private readonly tuftIndicesByCell = new Map<string, number[]>();
  private readonly hiddenTuftCells = new Set<string>();
  private maxTuftCount = 0;

  private lastTerrainKey = '';
  private lastPondsKey = '';
  private lastHorizonKey = '';
  private lastRimKey = '';
  private lastFloraBaseKey = '';
  private lastFlatRoadsKey = '';
  private lastPathConstructsKey = '';
  private lastPlazaLanternsKey = '';
  private lastBoundsKey = '';
  private lastPathsRef: TownState['paths'] | null = null;
  private lastPathRotationsRef: TownState['pathRotations'] | null = null;
  private cachedPathsSplit: { readonly flatRoadsKey: string; readonly pathConstructsKey: string } = {
    flatRoadsKey: '',
    pathConstructsKey: '',
  };
  private readonly layerRebuildCounts: WorldLayerRebuildCounts = {
    terrain: 0,
    ponds: 0,
    horizon: 0,
    rim: 0,
    floraBase: 0,
    flatRoads: 0,
    pathConstructs: 0,
    plazaLanterns: 0,
    buildingUpdates: 0,
    treeInPlaceRemovals: 0,
    treeFullRebuilds: 0,
    obstacleUpdates: 0,
    merchantUpdates: 0,
    natureFindUpdates: 0,
  };

  private magnetCandidates: MagnetCandidate[] = [];
  private animatedRotors: AnimatedRotor[] = [];
  private wellWindlasses: WellWindlassEntry[] = [];
  private quarryHoists: QuarryHoistEntry[] = [];
  private sawmillMachines: SawmillMachineryEntry[] = [];
  private buildingStockEntries: BuildingStockVisualEntry[] = [];
  private smokeEmitters: SmokeEmitter[] = [];
  private buildingJuiceAnims: BuildingJuiceAnim[] = [];
  private hasBuiltStaticWorldOnce = false;
  private externalVillagerCallbacks: VillagerSystemCallbacks = {};
  private worldEventCallbacks: WorldEventCallbacks = {};
  private torchFlames: TorchFlameEntry[] = [];
  private readonly selection = new SelectionHighlighter({
    name: 'SelectionHighlight',
    ringOpacity: 0.97,
    glowOpacity: 0.28,
    rimBaseStrength: 0.34,
    rimPulseStrength: 0.10,
    pulseSpeed: 2.8,
    cornerBoost: 0.80,
    ivoryMix: 0.08,
    outerShadowStrength: 0.68,
    enableBounce: true,
    renderOrderBase: 11,
  });
  private selectionKey = '';
  private lastSelectionSpec: SelectionHighlightSpec | null = null;
  private readonly hover = new SelectionHighlighter({
    name: 'HoverHighlight',
    ringOpacity: 0.92,
    glowOpacity: 0.20,
    glowOutset: 0.32,
    rimBaseStrength: 0.14,
    rimPulseStrength: 0.04,
    pulseSpeed: 1.9,
    cornerBoost: 0.78,
    ivoryMix: 0.22,
    outerShadowStrength: 0.56,
    enableBounce: false,
    renderOrderBase: 8,
  });
  private hoverKey = '';
  private readonly directionalPathOverlay = new DirectionalPathOverlay();
  private readonly territoryBorderOverlay = new TerritoryBorderOverlay();
  private readonly placementTerritoryGrid = new PlacementTerritoryGridOverlay();

  private readonly onProfileChangedCallback?: (profile: GraphicsQualityProfile) => void;

  private previewGhost: {
    modelId: string;
    group: THREE.Group;
    materials: THREE.ShaderMaterial[];
  } | null = null;
  private previewGrid: THREE.Mesh | null = null;
  private previewGridXray: THREE.Mesh | null = null;
  private previewGridKey = '';
  private hiddenMovingBuildingId: string | null = null;
  private swapPreviewGhost: THREE.Group | null = null;
  private swapPreviewGhostKey = '';
  private swapPreviewMats: THREE.ShaderMaterial[] = [];
  private hiddenSwapBuildingId: string | null = null;
  private readonly gridMat = createPlacementGridMaterial();
  /** Faint strictly-occluded copy so blocked cells stay readable behind canopies & roofs without double-blending. */
  private readonly gridXrayMat = createPlacementGridMaterial(0.32, true, THREE.GreaterDepth);

  private pathCursorGrid: THREE.Mesh | null = null;
  private pathHoverGhost: {
    group: THREE.Group;
    materials: THREE.ShaderMaterial[];
    geometries: THREE.BufferGeometry[];
  } | null = null;
  private pathHoverGhostKey = '';
  private readonly branchRingMat = createRingOverlayMaterial(0xffd66b, 0x5a3d12, 0.92, {
    depthTest: true,
    pulse: 0.25,
  });
  private readonly lightRadiusRingMat = createRingOverlayMaterial(0xffd878, 0x5a3b14, 0.56, {
    depthTest: true,
    pulse: 0.2,
  });

  private isReadOnly = false;
  private currentState: TownState | null = null;
  private lastLayoutSignature = '';
  private elapsedSeconds = 0;
  private fireflySpawnCooldown = 0.04;
  private fireflySpawnSeq = 1;
  private firefliesSeededNight = false;
  private pondMistCooldown = 1.6;
  private pondMistSeq = 1;
  private readonly canvasElement: HTMLCanvasElement;
  private readonly onContextRestoredSceneBound: () => void;
  private readonly rimCampApronMat: THREE.ShaderMaterial;
  private readonly farmPlotSoilMat: THREE.ShaderMaterial;

  constructor(options: TownRendererOptions) {
    this.canvasElement = options.canvas;
    this.onProfileChangedCallback = options.onGraphicsProfileChanged;
    this.scene = new THREE.Scene();
    this.sharedUniforms = createQuackSharedUniforms();
    this.rimCampApronMat = createSharedRoadMaterial(this.sharedUniforms);
    this.farmPlotSoilMat = createQuackMaterial({
      kind: 'road',
      sharedUniforms: this.sharedUniforms,
      vertexColors: true,
      polygonOffset: true,
      polygonOffsetFactor: 0,
      polygonOffsetUnits: -4,
    });
    this.roadRibbonSystem = new RoadRibbonSystem(this.sharedUniforms);
    this.adaptiveTerrainSystem = new AdaptiveTerrainRenderer(
      this.sharedUniforms,
      'STORYBOOK_CLASSIC',
      { renderRoads: false },
    );
    this.lighting = new LightingSystem(this.sharedUniforms);
    this.pipeline = new NativePainterlyPipeline(options.canvas, this.sharedUniforms);
    this.cameraController = new IsometricCameraController(options.canvas);
    this.assets = new AssetRegistry(this.sharedUniforms);
    this.v2Kit = new V2InterimVisualKit(this.sharedUniforms);
    this.sheepFlocks = new SheepFlockController(this.v2Kit, this.assets);
    this.vfx = new WorldVfxSystem(this.sharedUniforms);
    this.sleepZzz = new SleepZzzSystem(this.sharedUniforms);
    this.pondWater = new PondWaterSystem(this.sharedUniforms);
    this.wildlife = new WildlifeAndVillagersSystem(
      this.assets,
      this.pondWater,
      this.sharedUniforms,
    );
    this.villagers = new LiveVillagerSystem(this.assets, this.sharedUniforms, this.v2Kit);
    this.bindVillagerCallbacks();

    this.qualityController = new AutoQualityController(
      this.pipeline.hardware,
      options.initialQuality ?? 'auto',
      {
        onProfileChanged: (profile) => {
          this.applyQualityProfile(profile);
          this.onProfileChangedCallback?.(profile);
        },
      },
    );
    this.applyQualityProfile(this.qualityController.currentProfile);

    this.onContextRestoredSceneBound = () => {
      this.qualityController.notifyTransientLoad(2.0);
      if (this.currentState) {
        this.lastLayoutSignature = '';
        this.syncTownState(this.currentState, { forceRebuild: true });
      }
    };
    this.canvasElement.addEventListener('webglcontextrestored', this.onContextRestoredSceneBound, false);

    this.staticWorldGroup.name = 'StaticTownAndWilderness';
    this.horizonGroup.name = 'Layer_OuterHorizon';
    this.rimGroup.name = 'Layer_UnbuiltRim';
    this.buildingsGroup.name = 'Layer_Buildings';
    this.wildTreesGroup.name = 'Layer_WildTrees';
    this.obstaclesGroup.name = 'Layer_GroundObstacles';
    this.flatRoadsGroup.name = 'Layer_FlatRoads';
    this.flatRoadsGroup.add(this.adaptiveTerrainSystem.group, this.roadRibbonSystem.group);
    this.pathConstructsGroup.name = 'Layer_PathConstructs';
    this.plazaLanternsGroup.name = 'Layer_PlazaLanterns';
    this.meadowFloraGroup.name = 'Layer_MeadowFloraAndTufts';
    this.merchantGroup.name = 'Layer_TravelingMerchant';
    this.natureFindsGroup.name = 'Layer_NatureFinds';
    // Front-to-back draw order so hardware Early-Z rejects occluded ground & misted backdrop fragments!
    this.staticWorldGroup.add(
      this.buildingsGroup,
      this.wildTreesGroup,
      this.rimGroup,
      this.pathConstructsGroup,
      this.obstaclesGroup,
      this.plazaLanternsGroup,
      this.merchantGroup,
      this.natureFindsGroup,
      this.flatRoadsGroup,
      this.meadowFloraGroup,
      this.horizonGroup,
    );
    this.standInGroup.name = 'InstancedSelectionStandIns';
    this.overlayGroup.name = 'InteractionOverlays';
    this.proxyGroup.name = 'SelectionProxies';
    this.overlayGroup.add(
      this.territoryBorderOverlay.group,
      this.placementTerritoryGrid.group,
      this.hover.group,
      this.selection.group,
      this.directionalPathOverlay.group,
    );
    this.scene.add(
      this.staticWorldGroup,
      this.standInGroup,
      this.pondWater.group,
      this.sheepFlocks.group,
      this.wildlife.group,
      this.villagers.group,
      this.vfx.group,
      this.sleepZzz.mesh,
      this.overlayGroup,
      this.proxyGroup,
    );
  }

  public getLayerRebuildCounts(): Readonly<WorldLayerRebuildCounts> {
    return { ...this.layerRebuildCounts };
  }

  public get graphicsProfile(): GraphicsQualityProfile {
    return this.qualityController.currentProfile;
  }

  public setGraphicsQuality(setting: GraphicsQualitySetting): GraphicsQualityProfile {
    const prevSetting = this.qualityController.currentSetting;
    const next = this.qualityController.setSetting(setting);
    if (prevSetting === setting) {
      this.applyQualityProfile(next);
    }
    return next;
  }

  private applyQualityProfile(profile: GraphicsQualityProfile): void {
    this.lighting.setQualityParams({
      shadowMapRes: profile.shadowMapRes,
      shadowHighQualityPcf: profile.shadowHighQualityPcf,
      maxActiveNightSockets: profile.maxActiveNightSockets,
      coalescePlotSockets: profile.coalescePlotSockets,
    });
    this.pipeline.applyQualityProfile(profile);
    this.vfx.setBudgetScale(profile.vfxBudgetScale);
    if (this.tuftInstMesh && this.maxTuftCount > 0) {
      this.tuftInstMesh.count = Math.max(
        0,
        Math.round(this.maxTuftCount * profile.grassDensityScale),
      );
    }
  }

  private disposeInstancedMeshList(
    group: THREE.Group,
    list: THREE.InstancedMesh[],
  ): void {
    for (let i = 0; i < list.length; i += 1) {
      const m = list[i]!;
      group.remove(m);
      m.dispose();
    }
    list.length = 0;
  }

  private queueInstancedAssetInto(
    buckets: Map<string, QueuedBatchBucket>,
    modelId: string,
    x: number,
    y: number,
    z: number,
    rotY = 0,
    scaleX = 1,
    scaleY = scaleX,
    scaleZ = scaleX,
    opts?: {
      readonly ownerKey?: string;
      readonly cellKey?: string;
      readonly customQuat?: THREE.Quaternion;
      readonly shadowMode?: BatchShadowMode;
    },
  ): void {
    const parts = this.assets.getInstancedParts(modelId);
    if (parts.length === 0) return;

    const shadowMode: BatchShadowMode = opts?.shadowMode ?? 'default';
    TMP_BATCH_POS.set(x, y, z);
    if (opts?.customQuat) {
      TMP_BATCH_QUAT.copy(opts.customQuat);
    } else {
      TMP_BATCH_EULER.set(0, rotY, 0);
      TMP_BATCH_QUAT.setFromEuler(TMP_BATCH_EULER);
    }
    TMP_BATCH_SCALE.set(scaleX, scaleY, scaleZ);
    TMP_BATCH_WORLD.compose(TMP_BATCH_POS, TMP_BATCH_QUAT, TMP_BATCH_SCALE);

    const chunkX = Math.floor(x / 24);
    const chunkZ = Math.floor(z / 24);

    for (let i = 0; i < parts.length; i += 1) {
      const part = parts[i]!;
      const shadowTag =
        shadowMode === 'none' || !part.castsShadow
          ? 0
          : shadowMode === 'static_only'
            ? 1
            : part.isFoliageShadow
              ? 2
              : 1;
      const bKey = `${part.geometry.uuid}_${part.material.uuid}_${shadowTag}_${chunkX}_${chunkZ}`;
      let bucket = buckets.get(bKey);
      if (!bucket) {
        bucket = { part, shadowMode, items: [] };
        buckets.set(bKey, bucket);
      }
      const instMat = new THREE.Matrix4().multiplyMatrices(TMP_BATCH_WORLD, part.localMatrix);
      bucket.items.push({
        matrix: instMat,
        ownerKey: opts?.ownerKey,
        cellKey: opts?.cellKey,
      });
    }
  }

  private flushInstancedBatchesInto(
    buckets: Map<string, QueuedBatchBucket>,
    targetGroup: THREE.Group,
    outMeshes: THREE.InstancedMesh[],
    opts?: {
      readonly standInMap?: Map<string, DeferredStandInEntry>;
      readonly extraRefsMap?: Map<string, InstancedSlotRef[]>;
      readonly cellRefsMap?: Map<string, InstancedSlotRef[]>;
    },
  ): void {
    for (const bucket of buckets.values()) {
      if (bucket.items.length === 0) continue;
      const inst = new THREE.InstancedMesh(
        bucket.part.geometry,
        bucket.part.material,
        bucket.items.length,
      );
      inst.name = `Instanced_${bucket.part.material.name}`;
      if (bucket.part.castsShadow && bucket.shadowMode !== 'none') {
        if (bucket.shadowMode === 'static_only') {
          inst.layers.enable(SHADOW_CASTER_LAYER);
        } else {
          inst.layers.enable(
            bucket.part.isFoliageShadow ? FOLIAGE_SHADOW_LAYER : SHADOW_CASTER_LAYER,
          );
        }
      }
      for (let i = 0; i < bucket.items.length; i += 1) {
        const item = bucket.items[i]!;
        inst.setMatrixAt(i, item.matrix);
        if (item.ownerKey) {
          const ref: InstancedSlotRef = { mesh: inst, index: i, matrix: item.matrix };
          const standIn = opts?.standInMap?.get(item.ownerKey);
          if (standIn) {
            standIn.instanceRefs.push(ref);
          } else if (opts?.extraRefsMap) {
            let list = opts.extraRefsMap.get(item.ownerKey);
            if (!list) {
              list = [];
              opts.extraRefsMap.set(item.ownerKey, list);
            }
            list.push(ref);
          }
        }
        if (item.cellKey && opts?.cellRefsMap) {
          let list = opts.cellRefsMap.get(item.cellKey);
          if (!list) {
            list = [];
            opts.cellRefsMap.set(item.cellKey, list);
          }
          list.push({ mesh: inst, index: i, matrix: item.matrix });
        }
      }
      inst.instanceMatrix.needsUpdate = true;
      inst.computeBoundingSphere();
      if (inst.boundingSphere) {
        // Pad chunk bounding sphere slightly for vertex wind sway so chunk edges never pop
        inst.boundingSphere.radius += 0.45;
      }
      targetGroup.add(inst);
      outMeshes.push(inst);
    }
    buckets.clear();
  }

  private releaseStandInSlot(slot: ActiveStandInSlot): void {
    if (slot.object) {
      this.standInGroup.remove(slot.object);
      slot.object = null;
    }
    if (slot.entry) {
      for (const ref of slot.entry.instanceRefs) {
        ref.mesh.setMatrixAt(ref.index, ref.matrix);
        ref.mesh.instanceMatrix.needsUpdate = true;
      }
      slot.entry = null;
      this.pipeline.invalidateShadows();
    }
    slot.key = '';
  }

  private resolveTargetObjectForHighlight(
    slot: ActiveStandInSlot,
    key: string,
  ): THREE.Object3D | null {
    const direct = this.objectByPickKey.get(key);
    if (direct) {
      if (slot.key !== '') this.releaseStandInSlot(slot);
      return direct;
    }
    if (slot.key === key && slot.object) {
      return slot.object;
    }
    this.releaseStandInSlot(slot);
    const deferred = this.deferredStandIns.get(key);
    if (!deferred) return null;

    for (const ref of deferred.instanceRefs) {
      ref.mesh.setMatrixAt(ref.index, ZERO_SCALE_MATRIX);
      ref.mesh.instanceMatrix.needsUpdate = true;
    }
    const standIn = deferred.createStandIn();
    this.standInGroup.add(standIn);
    standIn.updateMatrixWorld(true);
    this.pipeline.invalidateShadows();
    slot.key = key;
    slot.object = standIn;
    slot.entry = deferred;
    return standIn;
  }

  private bindVillagerCallbacks(): void {
    const ext = this.externalVillagerCallbacks;
    this.villagers.setCallbacks({
      onClearingWorkerArrived: ext.onClearingWorkerArrived,
      onBuilderArrived: ext.onBuilderArrived,
      onBuildingWorkerArrived: ext.onBuildingWorkerArrived,
      onWorkImpact: (kind, x, y, z, dirX, dirZ) => {
        this.vfx.emitWorkImpact(kind, x, y, z, dirX, dirZ);
        ext.onWorkImpact?.(kind, x, y, z, dirX, dirZ);
      },
      onWorkFoley: ext.onWorkFoley,
      onAmbientVfx: (kind, x, y, z, dirX, dirZ) => {
        if (kind === 'meadow_water') {
          this.vfx.emitMeadowWaterSpray(x, y, z, dirX, dirZ);
        } else if (kind === 'nature_spot') {
          this.vfx.emitNatureGlint(x, y, z);
        }
        ext.onAmbientVfx?.(kind, x, y, z, dirX, dirZ);
      },
      onLivestockFenceGreet: (buildingId, x, z) => {
        this.sheepFlocks.notifyFenceSpectator(buildingId, x, z);
        ext.onLivestockFenceGreet?.(buildingId, x, z);
      },
      getSheepPositionsForPasture: (buildingId) =>
        this.sheepFlocks.getSheepPositionsForPasture(buildingId),
      onShepherdTending: (buildingId, x, z) => {
        this.sheepFlocks.notifyShepherdTending(buildingId, x, z);
        ext.onShepherdTending?.(buildingId, x, z);
      },
      onSleepZzzEmit: (x, y, z, beat, seed) => {
        if (!this.isReadOnly) {
          this.sleepZzz.emitZzz(x, y, z, beat, seed);
          ext.onSleepZzzEmit?.(x, y, z, beat, seed);
        }
      },
      getMerchantWorldAnchor: () => {
        if (ext.getMerchantWorldAnchor) {
          return ext.getMerchantWorldAnchor();
        }
        if (!this.merchantEntry) return null;
        this.villagerMerchantAnchorScratch.x = this.merchantEntry.x;
        this.villagerMerchantAnchorScratch.y = this.merchantEntry.y + 0.95;
        this.villagerMerchantAnchorScratch.z = this.merchantEntry.z;
        return this.villagerMerchantAnchorScratch;
      },
    });
  }

  public getDistractedHaulerStorageIds(): ReadonlySet<string> {
    return this.villagers.getDistractedHaulerStorageIds();
  }

  public getDistractedWaterFarmIds(): ReadonlySet<string> {
    return this.villagers.getDistractedWaterFarmIds();
  }

  public getBuildingRooftopHeights(): ReadonlyMap<string, number> {
    return this.buildingRooftopHeights;
  }

  /**
   * Projects a 3D world point into viewport CSS pixel coordinates.
   */
  public projectWorldToScreen(
    worldX: number,
    worldY: number,
    worldZ: number,
  ): ProjectedScreenPoint {
    return this.cameraController.projectWorldToScreen(worldX, worldY, worldZ);
  }

  /**
   * Returns all active wilderness clearing jobs (`TREE`, `OBSTACLE`, `POND`) with `[0, 1]`
   * progress and world coordinates elevated neatly above each target for world progress bars.
   */
  public getClearingProgressTargets(state: TownState | null = this.currentState): ClearingProgressTarget[] {
    if (!state) return [];
    return collectClearingProgressTargets(state, {
      treeCenters: this.pickCenterByKey,
      treeTopHeights: this.treeTopHeights,
      obstacleCenters: this.pickCenterByKey,
    });
  }

  /**
   * Returns all buildings currently under construction or upgrade with `[0, 1]` `progress`
   * alongside `remainingSeconds` and `totalSeconds`.
   */
  public getConstructionProgressTargets(
    state: TownState | null = this.currentState,
  ): ConstructionProgressTarget[] {
    if (!state) return [];
    return collectConstructionProgressTargets(state, this.buildingRooftopHeights);
  }

  /**
   * Resolves the 3D world center, vertical bounds, and footprint radius of any selectable target.
   */
  public getSelectionWorldAnchor(
    state: TownState | null | undefined,
    selection: SelectionHighlightSpec | null | undefined,
  ): SelectionWorldAnchor | null {
    const effectiveState = state ?? this.currentState;
    if (!effectiveState || !selection) return null;
    return getSelectionWorldAnchor(effectiveState, selection, {
      rooftopHeights: this.buildingRooftopHeights,
      treeCenters: this.pickCenterByKey,
      treeTopHeights: this.treeTopHeights,
      obstacleCenters: this.pickCenterByKey,
    });
  }

  /**
   * Projects a selected building, tree, obstacle, pond, rim plot, or path into viewport CSS
   * coordinates (`x`, `y`, `topY`, `bottomY`, `halfWidthPx`, `visible`) so floating inspectors
   * can anchor cleanly beside the selected target without occluding it.
   */
  public getSelectionScreenAnchor(
    state: TownState | null | undefined,
    selection: SelectionHighlightSpec | null | undefined,
  ): SelectionScreenAnchor | null {
    const world = this.getSelectionWorldAnchor(state, selection);
    if (!world) return null;
    const center = this.cameraController.projectWorldToScreen(
      world.worldX,
      world.worldY,
      world.worldZ,
    );
    const top = this.cameraController.projectWorldToScreen(
      world.worldX,
      world.topWorldY,
      world.worldZ,
    );
    const bottom = this.cameraController.projectWorldToScreen(
      world.worldX,
      world.baseWorldY,
      world.worldZ,
    );
    const halfWidthPx = Math.max(
      18,
      Math.round(
        world.footprintRadius * Math.SQRT2 * this.cameraController.cssPixelsPerWorldUnit * 0.68,
      ),
    );
    return {
      x: center.x,
      y: center.y,
      topY: top.y,
      bottomY: bottom.y,
      halfWidthPx,
      visible: center.visible || top.visible || bottom.visible,
      worldX: world.worldX,
      worldY: world.worldY,
      worldZ: world.worldZ,
    };
  }

  public async preloadAssets(): Promise<void> {
    await this.assets.preloadHeroSliceAssets('/assets/models');
  }

  /** Fast cold-boot preload (~12.4 MB essentials + Tier-1 starter buildings) with bounded concurrency & timeout guard. */
  public async preloadBootAssets(
    onProgress?: (loaded: number, total: number) => void,
  ): Promise<void> {
    await this.assets.preloadBootEssentials('/assets/models', { onProgress });
  }

  private refreshDeferredActorModels(): boolean {
    this.villagers.refreshFallbackModels();
    this.wildlife.refreshFallbackModels();
    let needsTownSync = false;
    if (
      this.merchantEntry &&
      !this.merchantEntry.loaded &&
      this.assets.hasRealTemplate('merchant_wagon')
    ) {
      needsTownSync = true;
    }
    if (!needsTownSync) {
      for (const nf of this.natureFindsMap.values()) {
        if (!nf.loaded && this.assets.hasRealTemplate(nf.modelId)) {
          needsTownSync = true;
          break;
        }
      }
    }
    if (!needsTownSync && this.sheepFlocks.hasPendingFallbackModels()) {
      needsTownSync = true;
    }
    return needsTownSync;
  }

  /** Ensures every active building tier & visible actor prop in `state` has its `.glb` loaded before rendering. */
  public async ensureStateAssetsLoaded(
    state: TownState,
    opts?: { readonly maxWaitMs?: number },
  ): Promise<void> {
    const needed: string[] = [];
    if (state.travelingMerchant) {
      needed.push('merchant_wagon');
    }
    const finds = state.natureFinds ?? [];
    for (let i = 0; i < finds.length; i += 1) {
      const f = finds[i]!;
      needed.push(
        f.kind === 'WILD_SEEDS'
          ? 'forage_berries'
          : f.kind === 'FALLEN_BRANCH'
            ? 'forage_branch'
            : 'forage_pebbles',
      );
    }
    for (let i = 0; i < state.tiles.length; i += 1) {
      const b = state.tiles[i]!.building;
      if (!b || !isBuildingOperational(b)) continue;
      needed.push(buildingModelIdFor(b.type, b.level));
      if (b.livestock) {
        needed.push(livestockModelIdFor(b.livestock.species, false));
      }
    }
    if (needed.length > 0) {
      const loadedAny = await this.assets.ensureModelsLoaded(needed, '/assets/models', {
        maxWaitMs: opts?.maxWaitMs,
      });
      const needsSync = this.refreshDeferredActorModels();
      if ((loadedAny || needsSync) && this.currentState) {
        this.lastLayoutSignature = '';
        this.syncTownState(this.currentState);
      }
    }
  }

  /** Streams deferred `_t2.._t5` building tiers & any remaining cold-boot models in frame-friendly slices. */
  public async streamHigherTierAssetsInBackground(): Promise<void> {
    await this.assets.streamRemainingModelsInBackground('/assets/models', () => {
      if (!this.currentState) return;
      let needsSync = this.refreshDeferredActorModels();
      if (!needsSync) {
        for (const b of this.buildingsMap.values()) {
          if (b.sig.endsWith(':0')) {
            needsSync = true;
            break;
          }
        }
      }
      if (needsSync) {
        this.lastLayoutSignature = '';
        this.syncTownState(this.currentState);
      }
    });
  }

  private readonly pendingAsyncModelRefreshes = new Set<string>();
  private readonly settledAsyncModelRefreshes = new Set<string>();
  private asyncModelRefreshFlushQueued = false;

  private scheduleCoalescedModelRefreshFlush(): void {
    if (this.asyncModelRefreshFlushQueued) return;
    this.asyncModelRefreshFlushQueued = true;
    queueMicrotask(() => {
      this.asyncModelRefreshFlushQueued = false;
      this.refreshDeferredActorModels();
      if (this.currentState) {
        this.lastLayoutSignature = '';
        this.syncTownState(this.currentState);
      }
    });
  }

  private requestAsyncBuildingModelRefresh(modelId: string): void {
    if (
      this.pendingAsyncModelRefreshes.has(modelId) ||
      this.settledAsyncModelRefreshes.has(modelId)
    ) {
      return;
    }
    this.pendingAsyncModelRefreshes.add(modelId);
    void this.assets
      .loadModel(modelId, '/assets/models')
      .then((tpl) => {
        this.pendingAsyncModelRefreshes.delete(modelId);
        this.settledAsyncModelRefreshes.add(modelId);
        if (!tpl.isFallback && this.assets.hasRealTemplate(modelId) && this.currentState) {
          this.scheduleCoalescedModelRefreshFlush();
        }
      })
      .catch(() => {
        this.pendingAsyncModelRefreshes.delete(modelId);
        this.settledAsyncModelRefreshes.add(modelId);
      });
  }

  public setVillagerCallbacks(callbacks: VillagerSystemCallbacks): void {
    this.externalVillagerCallbacks = callbacks;
    this.bindVillagerCallbacks();
  }

  public setWorldEventCallbacks(callbacks: WorldEventCallbacks): void {
    this.worldEventCallbacks = callbacks;
  }

  public triggerBuildingCollectPulse(buildingId: string, resource?: StorableItemId): void {
    this.queueBuildingJuice(buildingId, 'collect', 0.18);
    const obj = this.objectByPickKey.get(`building:${buildingId}`);
    if (!obj) return;
    const roofY = this.buildingRooftopHeights.get(buildingId) ?? obj.position.y + 1.8;
    this.vfx.emitCelebrationBurst(
      obj.position.x,
      Math.max(obj.position.y + 1.1, roofY - 0.3),
      obj.position.z,
      resourceSparkleHex(resource),
      9,
    );
  }

  public triggerNatureFindCollectBurst(
    worldX: number,
    worldY: number,
    worldZ: number,
    resource?: StorableItemId | SeedItemId,
  ): void {
    this.vfx.emitCelebrationBurst(
      worldX,
      worldY + 0.28,
      worldZ,
      resourceSparkleHex(resource),
      10,
    );
  }

  /**
   * Emits a warm celebratory sparkle burst over the daytime Traveling Cart on completed trades.
   */
  public triggerMerchantTradePulse(): void {
    if (!this.merchantEntry) return;
    this.vfx.emitCelebrationBurst(
      this.merchantEntry.x,
      this.merchantEntry.y + 1.45,
      this.merchantEntry.z,
      0xf7d060,
      14,
    );
    this.vfx.emitCelebrationBurst(
      this.merchantEntry.x,
      this.merchantEntry.y + 1.78,
      this.merchantEntry.z,
      0xffe896,
      8,
    );
  }

  /**
   * Emits a warm soil crumb & fresh sprout-leaf puff over the target Farm Plot when planting seeds.
   */
  public triggerPlantSeedVfx(buildingId: string): void {
    const pos = this.resolveBuildingWorldCenter(buildingId);
    if (!pos) return;
    this.queueBuildingJuice(buildingId, 'collect', 0.16);
    this.vfx.emitSeedPlantPuff(pos.x, pos.y + 0.34, pos.z);
  }

  /**
   * Emits cozy pen feedback sparkles or golden straw/grain puffs on livestock buy, feed, or breed.
   */
  public triggerLivestockVfx(
    buildingId: string,
    kind: 'buy' | 'feed' | 'breed',
  ): void {
    const pos = this.resolveBuildingWorldCenter(buildingId);
    if (!pos) return;
    this.queueBuildingJuice(
      buildingId,
      kind === 'feed' ? 'collect' : 'celebrate',
      kind === 'feed' ? 0.16 : 0.22,
    );
    if (kind === 'feed') {
      this.vfx.emitLivestockFeedPuff(pos.x, pos.y + 0.42, pos.z);
    } else if (kind === 'breed') {
      this.vfx.emitCelebrationBurst(pos.x, pos.y + 1.05, pos.z, 0xff9eb5, 11);
      this.vfx.emitCelebrationBurst(pos.x, pos.y + 0.85, pos.z, 0xffe49e, 6);
    } else {
      this.vfx.emitCelebrationBurst(pos.x, pos.y + 1.0, pos.z, 0xf7d060, 10);
      this.vfx.emitWorkImpact('wheat_chaff', pos.x, pos.y + 0.55, pos.z);
    }
  }

  /**
   * Emits a lively cerulean water droplet burst & expanding shader ripples on the fished pond.
   */
  public triggerFishingSplashVfx(pondId: string): void {
    const pond = this.currentState?.ponds.find((p) => p.id === pondId);
    if (!pond || pond.cells.length === 0) return;
    let wx: number;
    let wz: number;
    if (pond.shape) {
      wx = pond.shape.centerX;
      wz = pond.shape.centerZ;
    } else {
      let sumX = 0;
      let sumZ = 0;
      for (let i = 0; i < pond.cells.length; i += 1) {
        const c = pond.cells[i]!;
        sumX += (c.col + 0.5) * CELL_WORLD_SIZE;
        sumZ += (c.row + 0.5) * CELL_WORLD_SIZE;
      }
      wx = sumX / pond.cells.length;
      wz = sumZ / pond.cells.length;
    }
    this.vfx.emitFishingSplash(wx, WATER_SURFACE_Y + 0.05, wz);
    this.pondWater.spawnWake(wx, wz, 1.05, 2.2);
    this.pondWater.spawnWake(wx + 0.12, wz - 0.08, 0.72, 1.6);
    this.villagers?.notifyWorldEvent?.('FISH_CAUGHT', wx, wz, pondId, 5.2);
  }

  /**
   * Emits a bright multi-layer celebration sparkle burst & proud bounce over the Town Hall on Mayor Level-Up.
   */
  public triggerMayorLevelUpVfx(): void {
    const th = this.currentState?.tiles.find((t) => t.building?.type === 'TOWN_HALL')?.building;
    if (!th) return;
    const pos = this.resolveBuildingWorldCenter(th.id);
    if (!pos) return;
    this.queueBuildingJuice(th.id, 'celebrate', 0.36);
    this.vfx.emitCelebrationBurst(pos.x, pos.roofY + 0.1, pos.z, 0xffd54f, 20);
    this.vfx.emitCelebrationBurst(pos.x, pos.roofY + 0.45, pos.z, 0xfff3b0, 12);
    this.vfx.emitCelebrationBurst(pos.x, pos.roofY - 0.15, pos.z, 0x8be28b, 8);
  }

  private resolveBuildingWorldCenter(
    buildingId: string,
  ): { readonly x: number; readonly y: number; readonly z: number; readonly roofY: number } | null {
    const obj = this.objectByPickKey.get(`building:${buildingId}`);
    if (obj) {
      const roofY = this.buildingRooftopHeights.get(buildingId) ?? obj.position.y + 2.0;
      return { x: obj.position.x, y: obj.position.y, z: obj.position.z, roofY };
    }
    if (!this.currentState) return null;
    const b = getBuildingById(this.currentState, buildingId);
    if (!b) return null;
    const tile = getTileAt(this.currentState, b.row, b.col);
    const elev = tile ? baseElevationForTerrain(tile.terrain) : 0;
    const fw = buildingFootprintWidth(b);
    const fh = buildingFootprintHeight(b);
    return {
      x: (b.microCol + fw * 0.5) * CELL_WORLD_SIZE,
      y: elev,
      z: (b.microRow + fh * 0.5) * CELL_WORLD_SIZE,
      roofY: this.buildingRooftopHeights.get(buildingId) ?? elev + 2.2,
    };
  }

  public getNatureFindWorldPos(
    findId: string,
  ): { readonly x: number; readonly y: number; readonly z: number } | null {
    const entry = this.natureFindsMap.get(findId);
    if (!entry) return null;
    return { x: entry.x, y: entry.y, z: entry.z };
  }

  public getMerchantWorldAnchor(): {
    readonly x: number;
    readonly y: number;
    readonly z: number;
  } | null {
    if (!this.merchantEntry) return null;
    return {
      x: this.merchantEntry.x,
      y: this.merchantEntry.y + 1.78,
      z: this.merchantEntry.z,
    };
  }

  /**
   * Returns `true` once the Seed Wagon has finished rolling into its gate pullout
   * (`arriveProgress >= 0.84`) so floating world badges don't hover ahead of a rolling cart.
   */
  public isMerchantParked(): boolean {
    return this.merchantEntry !== null && this.merchantEntry.arriveProgress >= 0.84;
  }

  /**
   * Replays the Seed Wagon forward perimeter-road arrival roll-in (used on daytime town entry
   * and developer refresh so players witness the wagon rolling up to the South Gate).
   */
  public playMerchantArrivalIntro(): void {
    const entry = this.merchantEntry;
    if (!entry) return;
    entry.arriveProgress = 0;
    entry.lastWheelDist = 0;
    entry.nextDustDist = 0.8;
    entry.emittedBrakeDust = false;
    this.applyMerchantArrivalPose(entry, 0, false);
    this.worldEventCallbacks.onMerchantArriving?.(entry.x, entry.z);
  }

  private queueBuildingJuice(
    buildingId: string,
    kind: BuildingJuiceAnim['kind'],
    duration: number,
  ): void {
    const idx = this.buildingJuiceAnims.findIndex((a) => a.buildingId === buildingId);
    if (idx >= 0) {
      this.buildingJuiceAnims[idx] = { buildingId, kind, age: 0, duration };
    } else {
      this.buildingJuiceAnims.push({ buildingId, kind, age: 0, duration });
    }
  }

  public setReadOnly(readOnly: boolean): void {
    this.isReadOnly = readOnly;
    if (readOnly) {
      this.sleepZzz.clear();
    }
    this.villagers.setReadOnly(readOnly);
  }

  public applyCameraPreset(preset: CameraPresetName, instant = false): void {
    this.cameraController.applyPreset(preset, instant);
  }

  public resize(cssWidth: number, cssHeight: number, dpr = 1): void {
    this.cameraController.setViewportSize(cssWidth, cssHeight);
    this.pipeline.resize(cssWidth, cssHeight, dpr);
  }

  private getCachedPathsSplit(
    state: TownState,
  ): { readonly flatRoadsKey: string; readonly pathConstructsKey: string } {
    if (
      state.paths === this.lastPathsRef &&
      (state.pathRotations ?? null) === this.lastPathRotationsRef
    ) {
      return this.cachedPathsSplit;
    }
    this.lastPathsRef = state.paths;
    this.lastPathRotationsRef = state.pathRotations ?? null;
    this.cachedPathsSplit = computePathsSplitKeys(state.paths, state.pathRotations);
    return this.cachedPathsSplit;
  }

  public syncTownState(
    state: TownState,
    options: SyncTownSceneOptions = {},
  ): void {
    this.currentState = state;
    const forceRebuild = Boolean(options.forceRebuild);
    const cachedPaths = this.getCachedPathsSplit(state);
    const keys = computeWorldDirtyKeys(state, options.lanternSpots, cachedPaths);

    if (!forceRebuild && keys.layoutSignature === this.lastLayoutSignature) {
      this.sheepFlocks.syncTownState(state, computeMapMicroBounds(state), false);
      this.villagers.syncTownState(state);
      this.updateDynamicBuildingPiles(state);
      this.wildlife.syncTownState(state, false);
      return;
    }
    this.lastLayoutSignature = keys.layoutSignature;

    const shouldEmitDiffVfx = this.hasBuiltStaticWorldOnce && !forceRebuild;
    if (forceRebuild) {
      this.vfx.clear();
      this.sleepZzz.clear();
      this.buildingJuiceAnims = [];
      this.villagers.clearAll();
      this.clearAllHighlightState();
      this.clearStaticWorld();
    }

    const bounds = computeMapMicroBounds(state);
    const boundsChanged = forceRebuild || keys.boundsKey !== this.lastBoundsKey;
    if (boundsChanged) {
      this.lastBoundsKey = keys.boundsKey;
      this.cameraController.setMapBounds(bounds);
      this.lighting.setIslandBounds(bounds);
    }

    let shadowsDirty = forceRebuild;
    let heavyRebuild = forceRebuild;
    let lightsNeedRefresh = forceRebuild;
    let registriesNeedRefresh = forceRebuild;
    let occupancyNeedRefresh = forceRebuild;
    let selectionNeedsRebind = forceRebuild;
    let hoverNeedsClear = forceRebuild;

    const pondsChanged = forceRebuild || keys.pondsKey !== this.lastPondsKey;
    const elevationChanged = boundsChanged || pondsChanged;

    // 1. Terrain Layer (rebuilds ONLY on TH expansion, pond add/fill, or rim pad change)
    const terrainChanged = forceRebuild || keys.terrainKey !== this.lastTerrainKey;
    if (terrainChanged) {
      this.lastTerrainKey = keys.terrainKey;
      this.rebuildTerrainLayer(state);
      this.layerRebuildCounts.terrain += 1;
      shadowsDirty = true;
      heavyRebuild = true;
      if (elevationChanged) {
        selectionNeedsRebind = true;
        hoverNeedsClear = true;
      }
    }

    // 2. Pond Water & Compact Pond Proxies (rebuilds ONLY on pond add/fill)
    if (pondsChanged) {
      this.lastPondsKey = keys.pondsKey;
      this.rebuildPondsLayer(state);
      this.layerRebuildCounts.ponds += 1;
      shadowsDirty = true;
      registriesNeedRefresh = true;
      if (this.selectionKey.startsWith('pond:')) selectionNeedsRebind = true;
      if (this.hoverKey.startsWith('pond:')) hoverNeedsClear = true;
    }

    // 3. Outer 4-Biome Horizon & Dense North Forest Belt (rebuilds ONLY on TH expansion / ponds)
    const horizonChanged = forceRebuild || keys.horizonKey !== this.lastHorizonKey;
    if (horizonChanged) {
      this.lastHorizonKey = keys.horizonKey;
      this.rebuildHorizonLayer(state, bounds);
      this.layerRebuildCounts.horizon += 1;
      shadowsDirty = true;
      heavyRebuild = true;
    }

    // 4. Unbuilt Rim Forest/Rock Plots & Edge Feathering (rebuilds ONLY on rim change / TH expansion)
    const rimChanged = forceRebuild || keys.rimKey !== this.lastRimKey;
    if (rimChanged) {
      if (this.selectionStandIn.key.startsWith('rim:')) {
        this.selection.clear();
        this.releaseStandInSlot(this.selectionStandIn);
        this.selectionKey = '';
        selectionNeedsRebind = true;
      }
      if (this.hoverKey.startsWith('rim:')) hoverNeedsClear = true;
      this.lastRimKey = keys.rimKey;
      this.rebuildRimLayer(state, bounds);
      this.layerRebuildCounts.rim += 1;
      this.wildlife.setPerchPoints(this.rimPerchPoints);
      shadowsDirty = true;
      registriesNeedRefresh = true;
      occupancyNeedRefresh = true;
    }

    // Capture active highlight keys before per-entity incremental layers clear mutated targets
    const prevSelectionKey = this.selectionKey;
    const prevHoverKey = this.hoverKey;

    // 5. Incremental Per-Building Diff (only rebuilds buildings that were added/changed/completed/moved!)
    const buildingsRes = this.syncBuildingsLayer(
      state,
      bounds,
      shouldEmitDiffVfx,
      elevationChanged,
    );
    if (buildingsRes.changed) {
      shadowsDirty = true;
      lightsNeedRefresh = true;
      registriesNeedRefresh = true;
      occupancyNeedRefresh = true;
      if (
        prevSelectionKey.startsWith('building:') &&
        buildingsRes.touchedKeys.has(prevSelectionKey)
      ) {
        selectionNeedsRebind = true;
      }
      if (
        prevHoverKey.startsWith('building:') &&
        buildingsRes.touchedKeys.has(prevHoverKey)
      ) {
        hoverNeedsClear = true;
      }
    }

    // 6. Incremental Inland Wild Trees (O(1) in-place felling; full tree-layer rebuild only on grow/add/elevation)
    const treesRes = this.syncWildTreesLayer(
      state,
      bounds,
      shouldEmitDiffVfx,
      elevationChanged || forceRebuild,
    );
    if (treesRes.changed) {
      shadowsDirty = true;
      registriesNeedRefresh = true;
      occupancyNeedRefresh = true;
      if (
        prevSelectionKey.startsWith('tree:') &&
        (treesRes.fullRebuild || treesRes.removedKeys.has(prevSelectionKey))
      ) {
        selectionNeedsRebind = true;
      }
      if (
        prevHoverKey.startsWith('tree:') &&
        (treesRes.fullRebuild || treesRes.removedKeys.has(prevHoverKey))
      ) {
        hoverNeedsClear = true;
      }
    }

    // 7. Incremental Ground Obstacles Diff
    const obstaclesRes = this.syncObstaclesLayer(
      state,
      bounds,
      shouldEmitDiffVfx,
      elevationChanged || forceRebuild,
    );
    if (obstaclesRes.changed) {
      shadowsDirty = true;
      registriesNeedRefresh = true;
      occupancyNeedRefresh = true;
      if (
        prevSelectionKey.startsWith('obstacle:') &&
        obstaclesRes.touchedKeys.has(prevSelectionKey)
      ) {
        selectionNeedsRebind = true;
      }
      if (
        prevHoverKey.startsWith('obstacle:') &&
        obstaclesRes.touchedKeys.has(prevHoverKey)
      ) {
        hoverNeedsClear = true;
      }
    }

    // 7B. Traveling Merchant Wagon outside South Gate (dawn-to-dusk)
    const merchantRes = this.syncTravelingMerchantLayer(
      state,
      bounds,
      keys.merchantKey,
      elevationChanged || forceRebuild,
      forceRebuild,
    );
    if (merchantRes.changed) {
      shadowsDirty = true;
      lightsNeedRefresh = true;
      registriesNeedRefresh = true;
      if (prevSelectionKey === 'merchant') selectionNeedsRebind = true;
      if (prevHoverKey === 'merchant') hoverNeedsClear = true;
    }

    // 7C. Instant 1-Tap Nature Finds (Wild Berries, Fallen Branch, Loose Pebbles)
    const findsRes = this.syncNatureFindsLayer(
      state,
      bounds,
      elevationChanged || forceRebuild,
    );
    if (findsRes.changed) {
      shadowsDirty = true;
      registriesNeedRefresh = true;
      occupancyNeedRefresh = true;
      if (
        prevSelectionKey.startsWith('nature_find:') &&
        findsRes.touchedKeys.has(prevSelectionKey)
      ) {
        selectionNeedsRebind = true;
      }
      if (
        prevHoverKey.startsWith('nature_find:') &&
        findsRes.touchedKeys.has(prevHoverKey)
      ) {
        hoverNeedsClear = true;
      }
    }

    // 8. Flat Road Ribbons (DIRT_PATH / COBBLE_PATH — incremental sector rebuild, zero shadow invalidation!)
    const flatRoadsChanged =
      forceRebuild || elevationChanged || keys.flatRoadsKey !== this.lastFlatRoadsKey;
    if (flatRoadsChanged) {
      this.lastFlatRoadsKey = keys.flatRoadsKey;
      this.rebuildFlatRoadsLayer(state, bounds, forceRebuild);
      this.layerRebuildCounts.flatRoads += 1;
      registriesNeedRefresh = true;
      occupancyNeedRefresh = true;
      if (this.selectionKey.startsWith('path:')) selectionNeedsRebind = true;
      if (this.hoverKey.startsWith('path:')) hoverNeedsClear = true;
    } else if (
      buildingsRes.changed ||
      treesRes.changed ||
      obstaclesRes.changed ||
      keys.pathConstructsKey !== this.lastPathConstructsKey
    ) {
      // Incremental meld / gate / pocket-fixture sync (rebuilds 0 sectors when no road-adjacent cell changed!)
      this.roadRibbonSystem.sync(state, false);
    }

    if (flatRoadsChanged || buildingsRes.changed) {
      this.syncBakedDirtPatches(state);
      this.territoryBorderOverlay.sync(state);
    }

    // 9. Vertical Path Constructs & Lights (Fences, Walls, Gates, Hedges, Benches, Torches, Lamps)
    const pathConstructsChanged =
      forceRebuild || elevationChanged || keys.pathConstructsKey !== this.lastPathConstructsKey;
    if (pathConstructsChanged) {
      if (this.selectionStandIn.key.startsWith('path:')) {
        this.selection.clear();
        this.releaseStandInSlot(this.selectionStandIn);
        this.selectionKey = '';
        selectionNeedsRebind = true;
      }
      this.lastPathConstructsKey = keys.pathConstructsKey;
      const constructsRes = this.rebuildPathConstructsLayer(state, bounds, forceRebuild);
      this.layerRebuildCounts.pathConstructs += 1;
      shadowsDirty = true;
      if (constructsRes.lightsChanged) {
        lightsNeedRefresh = true;
      }
      registriesNeedRefresh = true;
      occupancyNeedRefresh = true;
      if (this.selectionKey.startsWith('path:')) selectionNeedsRebind = true;
      if (this.hoverKey.startsWith('path:')) hoverNeedsClear = true;
    }

    if (
      forceRebuild ||
      elevationChanged ||
      flatRoadsChanged ||
      pathConstructsChanged ||
      buildingsRes.changed ||
      treesRes.changed ||
      obstaclesRes.changed
    ) {
      this.syncAdaptiveMeadowZones(state, bounds, forceRebuild || elevationChanged);
    }

    // 10. Default TH5+ Plaza Lantern Posts
    const plazaLanternsChanged =
      forceRebuild || keys.plazaLanternsKey !== this.lastPlazaLanternsKey;
    if (plazaLanternsChanged) {
      this.lastPlazaLanternsKey = keys.plazaLanternsKey;
      this.rebuildPlazaLanternsLayer(state, bounds, options.lanternSpots);
      this.layerRebuildCounts.plazaLanterns += 1;
      shadowsDirty = true;
      lightsNeedRefresh = true;
      occupancyNeedRefresh = true;
    }

    // 11. Base Pond/Meadow Decorative Flora & Meadow Grass Tufts (built once per elevation/TH change!)
    const floraBaseChanged = forceRebuild || keys.floraBaseKey !== this.lastFloraBaseKey;
    if (floraBaseChanged) {
      this.lastFloraBaseKey = keys.floraBaseKey;
      this.rebuildFloraAndTuftsBaseLayer(state, bounds);
      this.layerRebuildCounts.floraBase += 1;
      occupancyNeedRefresh = true;
      heavyRebuild = true;
    }

    // 12. O(occupied) In-Place Grass Tuft & Meadow Flora Masking (zero geometry rebuild!)
    if (occupancyNeedRefresh) {
      this.patchFloraAndTuftsOccupancy();
    }

    // 13. Fast Derived Pick Proxies, Magnet Candidates & Night Light Socket Table Refresh
    if (registriesNeedRefresh || lightsNeedRefresh) {
      this.refreshDerivedRegistries(lightsNeedRefresh);
    }

    // 14. Sync Multi-Species Livestock Pens, Wildlife (O(1) Uint8Array), Live Villagers & Dynamic Stock/Crops/Troughs
    this.sheepFlocks.syncTownState(
      state,
      bounds,
      forceRebuild || elevationChanged || buildingsRes.pasturesChanged,
    );
    this.wildlife.syncTownState(state, forceRebuild);
    this.villagers.syncTownState(state);
    this.updateDynamicBuildingPiles(state);

    if (shadowsDirty) {
      this.pipeline.invalidateShadows();
    }
    if (heavyRebuild) {
      this.qualityController.notifyTransientLoad();
    }

    // 15. Cleanly refresh hover/selection only if their target was touched
    if (hoverNeedsClear && this.hoverKey !== '') {
      this.hover.clear();
      this.hoverKey = '';
      this.pondWater.setHoveredPond(null);
    }
    if (selectionNeedsRebind && this.lastSelectionSpec) {
      this.setSelectionHighlight(this.lastSelectionSpec, false);
    }

    this.hasBuiltStaticWorldOnce = true;
  }

  private clearAllHighlightState(): void {
    this.hover.clear();
    this.hoverKey = '';
    this.pondWater.setHoveredPond(null);
    this.selection.clear();
    this.releaseStandInSlot(this.selectionStandIn);
    this.selectionKey = '';
    this.pondWater.setHighlightedPond(null);
  }

  private rebuildTerrainLayer(state: TownState): void {
    this.territoryBorderOverlay.sync(state);
    this.placementTerritoryGrid.syncBounds(state);
    if (this.islandBundle) {
      this.scene.remove(this.islandBundle.group);
      this.islandBundle.dispose();
      this.islandBundle = null;
    }
    this.islandBundle = buildFloatingIslandSlice(state, this.sharedUniforms);
    this.scene.add(this.islandBundle.group);
  }

  private rebuildPondsLayer(state: TownState): void {
    this.pondWater.rebuildPonds(state.ponds);
    for (let i = 0; i < this.pondProxies.length; i += 1) {
      this.proxyGroup.remove(this.pondProxies[i]!);
    }
    this.pondProxies.length = 0;

    // 1 compact AABB proxy per pond (pixel-accurate organic check via evaluatePondFieldForPond on hit!)
    for (let i = 0; i < state.ponds.length; i += 1) {
      const pond = state.ponds[i]!;
      if (pond.cells.length === 0) continue;
      let minX: number;
      let maxX: number;
      let minZ: number;
      let maxZ: number;
      if (pond.shape) {
        const reach =
          (pond.shape.baseRadius * 1.28) / Math.max(0.72, pond.shape.aspect) * 1.18 + 0.2;
        minX = pond.shape.centerX - reach;
        maxX = pond.shape.centerX + reach;
        minZ = pond.shape.centerZ - reach;
        maxZ = pond.shape.centerZ + reach;
      } else {
        let minR = Infinity;
        let maxR = -Infinity;
        let minC = Infinity;
        let maxC = -Infinity;
        for (let j = 0; j < pond.cells.length; j += 1) {
          const c = pond.cells[j]!;
          if (c.row < minR) minR = c.row;
          if (c.row > maxR) maxR = c.row;
          if (c.col < minC) minC = c.col;
          if (c.col > maxC) maxC = c.col;
        }
        minX = minC * CELL_WORLD_SIZE - 0.12;
        maxX = (maxC + 1) * CELL_WORLD_SIZE + 0.12;
        minZ = minR * CELL_WORLD_SIZE - 0.12;
        maxZ = (maxR + 1) * CELL_WORLD_SIZE + 0.12;
      }
      const pick: NonNullable<WorldPickResult> = { kind: 'pond', pondId: pond.id };
      const proxy = this.createBoxProxy(
        pick,
        (minX + maxX) * 0.5,
        -0.18,
        (minZ + maxZ) * 0.5,
        maxX - minX,
        0.38,
        maxZ - minZ,
      );
      this.proxyGroup.add(proxy);
      this.pondProxies.push(proxy);
    }
  }

  private rebuildHorizonLayer(
    state: TownState,
    bounds: ReturnType<typeof computeMapMicroBounds>,
  ): void {
    this.disposeInstancedMeshList(this.horizonGroup, this.horizonInstancedMeshes);
    const buckets = new Map<string, QueuedBatchBucket>();

    // 1. Solid Continuous Twin-Rail Wooden Outer Border Fence with Fixed-Axis Centered Wooden Gates
    //    on BOTH South-facing sides (SE & SW). Both gates stay locked to `SOUTH_BORDER_GATE_AXIS_WORLD`
    //    (`17.5u`, spanning `17.0..18.0u` = exact `1.0u` / `2`-subunit path width) so a straight TH1
    //    road from Town Hall to either gate stays pixel-aligned across all TH1..TH10 expansions!
    const minX = bounds.grassMinMicroCol * CELL_WORLD_SIZE;
    const maxX = (bounds.grassMaxMicroCol + 1) * CELL_WORLD_SIZE;
    const minZ = bounds.grassMinMicroRow * CELL_WORLD_SIZE;
    const maxZ = (bounds.grassMaxMicroRow + 1) * CELL_WORLD_SIZE;
    const seBorderX = maxX + CELL_WORLD_SIZE * 0.5;
    const swBorderZ = maxZ + CELL_WORLD_SIZE * 0.5;
    const railUnitLen = 0.255;
    const gatePostOffset = 0.39; // exact twin archway post center inside `wood_gate.glb`
    const gateCenterZ = Math.max(
      minZ + 1.5,
      Math.min(maxZ - 1.5, SOUTH_BORDER_GATE_AXIS_WORLD),
    );
    const gateCenterX = Math.max(
      minX + 1.5,
      Math.min(maxX - 1.5, SOUTH_BORDER_GATE_AXIS_WORLD),
    );

    // SE border run (`x = maxX + 0.25`, `z` from `minZ` down through SE Gate to shared South corner)
    {
      const gatePostNorth = gateCenterZ - gatePostOffset;
      const gatePostSouth = gateCenterZ + gatePostOffset;
      const lastPreGateZ = Math.floor(gateCenterZ - 1.5 + 1e-4);
      const firstPostGateZ = Math.ceil(gateCenterZ + 1.5 - 1e-4);
      const lastPostZ = Math.floor(maxZ - 1.0 + 1e-4);

      // North arm (`minZ -> lastPreGateZ -> gatePostNorth`)
      for (let z = minZ; z <= lastPreGateZ + 0.001; z += 1.0) {
        const py = evaluateTerrainElevation(state.ponds, seBorderX, z, bounds);
        this.queueInstancedAssetInto(buckets, 'wood_fence', seBorderX, py, z, 0, 1, 1, 1, {
          shadowMode: 'static_only',
        });
        const nextZ = z + 1.0 <= lastPreGateZ + 0.001 ? z + 1.0 : gatePostNorth;
        const span = Math.max(0.1, nextZ - z);
        this.queueInstancedAssetInto(
          buckets,
          'wood_fence_arm',
          seBorderX,
          py,
          z,
          -Math.PI * 0.5,
          span / railUnitLen,
          1,
          1,
          { shadowMode: 'static_only' },
        );
      }

      // SE Wooden Border Gate (aligned to `z = 17.5`, matching 1-wide straight path from TH1 center)
      const yGateSE = evaluateTerrainElevation(state.ponds, seBorderX, gateCenterZ, bounds);
      this.queueInstancedAssetInto(
        buckets,
        'wood_gate',
        seBorderX,
        yGateSE,
        gateCenterZ,
        Math.PI * 0.5,
        1,
        1,
        1,
        { shadowMode: 'static_only' },
      );

      // Rail bridging gate's south archway post (`gatePostSouth`) to first south fence post
      const firstSouthSpan = Math.max(0.1, firstPostGateZ - gatePostSouth);
      this.queueInstancedAssetInto(
        buckets,
        'wood_fence_arm',
        seBorderX,
        evaluateTerrainElevation(state.ponds, seBorderX, gatePostSouth, bounds),
        gatePostSouth,
        -Math.PI * 0.5,
        firstSouthSpan / railUnitLen,
        1,
        1,
        { shadowMode: 'static_only' },
      );

      // South arm (`firstPostGateZ -> lastPostZ -> shared South corner swBorderZ`)
      for (let z = firstPostGateZ; z <= lastPostZ + 0.001; z += 1.0) {
        const py = evaluateTerrainElevation(state.ponds, seBorderX, z, bounds);
        this.queueInstancedAssetInto(buckets, 'wood_fence', seBorderX, py, z, 0, 1, 1, 1, {
          shadowMode: 'static_only',
        });
        const nextZ = z + 1.0 <= lastPostZ + 0.001 ? z + 1.0 : swBorderZ;
        const span = Math.max(0.1, nextZ - z);
        this.queueInstancedAssetInto(
          buckets,
          'wood_fence_arm',
          seBorderX,
          py,
          z,
          -Math.PI * 0.5,
          span / railUnitLen,
          1,
          1,
          { shadowMode: 'static_only' },
        );
      }

      // Shared South corner post `(seBorderX, swBorderZ)`
      const yCorner = evaluateTerrainElevation(state.ponds, seBorderX, swBorderZ, bounds);
      this.queueInstancedAssetInto(buckets, 'wood_fence', seBorderX, yCorner, swBorderZ, 0, 1, 1, 1, {
        shadowMode: 'static_only',
      });
    }

    // SW border run (`z = maxZ + 0.25`, `x` from `minX` across through SW Gate to shared South corner)
    {
      const gatePostWest = gateCenterX - gatePostOffset;
      const gatePostEast = gateCenterX + gatePostOffset;
      const lastPreGateX = Math.floor(gateCenterX - 1.5 + 1e-4);
      const firstPostGateX = Math.ceil(gateCenterX + 1.5 - 1e-4);
      const lastPostX = Math.floor(maxX - 1.0 + 1e-4);

      // West arm (`minX -> lastPreGateX -> gatePostWest`)
      for (let x = minX; x <= lastPreGateX + 0.001; x += 1.0) {
        const py = evaluateTerrainElevation(state.ponds, x, swBorderZ, bounds);
        this.queueInstancedAssetInto(buckets, 'wood_fence', x, py, swBorderZ, 0, 1, 1, 1, {
          shadowMode: 'static_only',
        });
        const nextX = x + 1.0 <= lastPreGateX + 0.001 ? x + 1.0 : gatePostWest;
        const span = Math.max(0.1, nextX - x);
        this.queueInstancedAssetInto(
          buckets,
          'wood_fence_arm',
          x,
          py,
          swBorderZ,
          0,
          span / railUnitLen,
          1,
          1,
          { shadowMode: 'static_only' },
        );
      }

      // SW Wooden Border Gate (aligned to `x = 17.5`, matching 1-wide straight path from TH1 center)
      const yGateSW = evaluateTerrainElevation(state.ponds, gateCenterX, swBorderZ, bounds);
      this.queueInstancedAssetInto(
        buckets,
        'wood_gate',
        gateCenterX,
        yGateSW,
        swBorderZ,
        0,
        1,
        1,
        1,
        { shadowMode: 'static_only' },
      );

      // Rail bridging gate's east archway post (`gatePostEast`) to first east fence post
      const firstEastSpan = Math.max(0.1, firstPostGateX - gatePostEast);
      this.queueInstancedAssetInto(
        buckets,
        'wood_fence_arm',
        gatePostEast,
        evaluateTerrainElevation(state.ponds, gatePostEast, swBorderZ, bounds),
        swBorderZ,
        0,
        firstEastSpan / railUnitLen,
        1,
        1,
        { shadowMode: 'static_only' },
      );

      // East arm (`firstPostGateX -> lastPostX -> shared South corner seBorderX`)
      for (let x = firstPostGateX; x <= lastPostX + 0.001; x += 1.0) {
        const py = evaluateTerrainElevation(state.ponds, x, swBorderZ, bounds);
        this.queueInstancedAssetInto(buckets, 'wood_fence', x, py, swBorderZ, 0, 1, 1, 1, {
          shadowMode: 'static_only',
        });
        const nextX = x + 1.0 <= lastPostX + 0.001 ? x + 1.0 : seBorderX;
        const span = Math.max(0.1, nextX - x);
        this.queueInstancedAssetInto(
          buckets,
          'wood_fence_arm',
          x,
          py,
          swBorderZ,
          0,
          span / railUnitLen,
          1,
          1,
          { shadowMode: 'static_only' },
        );
      }
    }

    // 2. Surrounded 4-Biome Scenery & Dense North Forest Belt
    //    Near-rim outer props (<= 10u outside playable bounds) bake once into staticShadowTarget;
    //    distant mist/horizon props (> 10u out) skip shadow passes completely!
    this.populateSurroundingBiomeSceneryInto(state, bounds, buckets);
    this.flushInstancedBatchesInto(buckets, this.horizonGroup, this.horizonInstancedMeshes);
  }

  private rebuildRimLayer(
    state: TownState,
    bounds: ReturnType<typeof computeMapMicroBounds>,
  ): void {
    this.disposeInstancedMeshList(this.rimGroup, this.rimInstancedMeshes);
    for (let i = 0; i < this.rimProxies.length; i += 1) {
      this.proxyGroup.remove(this.rimProxies[i]!);
    }
    this.rimProxies.length = 0;
    this.rimDeferredStandIns.clear();
    this.rimPickCenters.clear();
    this.rimPerchPoints = [];
    this.rimOccupiedCells = [];

    const buckets = new Map<string, QueuedBatchBucket>();
    this.populateOuterRimWildernessInto(state, bounds, buckets);
    this.flushInstancedBatchesInto(buckets, this.rimGroup, this.rimInstancedMeshes, {
      standInMap: this.rimDeferredStandIns,
    });
  }

  private disposeBuildingEntry(entry: ManagedBuildingEntry): void {
    this.buildingsGroup.remove(entry.group);
    if (entry.entranceApron) {
      this.buildingsGroup.remove(entry.entranceApron);
      entry.entranceApron.geometry.dispose();
    }
    this.proxyGroup.remove(entry.proxy);
    for (let i = 0; i < entry.extraInstancedMeshes.length; i += 1) {
      const m = entry.extraInstancedMeshes[i]!;
      this.buildingsGroup.remove(m);
      m.dispose();
    }
  }

  private buildManagedBuildingEntry(
    state: TownState,
    tile: TownState['tiles'][number],
    bounds: ReturnType<typeof computeMapMicroBounds>,
    sig: string,
  ): ManagedBuildingEntry {
    const b = tile.building!;
    const fw = buildingFootprintWidth(b);
    const fh = buildingFootprintHeight(b);
    const worldFw = fw * CELL_WORLD_SIZE;
    const worldFh = fh * CELL_WORLD_SIZE;
    const occupiedCells: string[] = [];
    for (let r = b.microRow; r < b.microRow + fh; r += 1) {
      for (let c = b.microCol; c < b.microCol + fw; c += 1) {
        occupiedCells.push(`${r}_${c}`);
      }
    }

    const cx = (b.microCol + fw * 0.5) * CELL_WORLD_SIZE;
    const cz = (b.microRow + fh * 0.5) * CELL_WORLD_SIZE;
    const elev = baseElevationForTerrain(tile.terrain);
    const isRotated = effectiveBuildingRotated(b);
    const rotY = isRotated ? Math.PI * 0.5 : 0;

    const buildingGroup = new THREE.Group();
    buildingGroup.name = `Building_${b.id}`;
    buildingGroup.position.set(cx, elev, cz);
    buildingGroup.rotation.y = rotY;
    const pick: NonNullable<WorldPickResult> = {
      kind: 'building',
      buildingId: b.id,
      row: tile.row,
      col: tile.col,
    };
    buildingGroup.userData.pick = pick;

    let baseModelId: string | null = null;
    let extraSockets: readonly import('./assetRegistry').LocalLightSocket[] = [];
    const rotors: AnimatedRotor[] = [];
    let wellWindlass: WellWindlassEntry | null = null;
    let quarryHoist: QuarryHoistEntry | null = null;
    let sawmillMachine: SawmillMachineryEntry | null = null;
    let stockEntry: BuildingStockVisualEntry | null = null;

    let explicitSmokeSocketRef: THREE.Object3D | null = null;
    const buildingFlameNodes: THREE.Object3D[] = [];
    let entranceApron: THREE.Mesh | null = null;
    if (b.isUnderConstruction) {
      const scaf = this.assets.instantiate(scaffoldIdForFootprint(fw, fh));
      buildingGroup.add(scaf);
    } else {
      const built = this.v2Kit.buildBuildingVisual(b.type, b.level, this.assets);
      baseModelId = built.baseModelId;
      extraSockets = built.extraSockets;
      if (b.type === 'FARM_PLOT') {
        built.group.position.y = FARM_PLOT_GROUND_CLEARANCE_Y;
        built.group.traverse((obj) => {
          const mesh = obj as THREE.Mesh;
          if (!mesh.isMesh) return;
          if (Array.isArray(mesh.material)) {
            let replaced = false;
            const nextMats = mesh.material.map((m) => {
              if (m && (m.name || '').includes('Quack_road')) {
                replaced = true;
                return this.farmPlotSoilMat;
              }
              return m;
            });
            if (replaced) {
              mesh.material = nextMats;
              mesh.renderOrder = 2;
            }
          } else if (mesh.material && (mesh.material.name || '').includes('Quack_road')) {
            mesh.material = this.farmPlotSoilMat;
            mesh.renderOrder = 2;
          }
        });
      }
      if (isLivestockBuildingType(b.type)) {
        const visScale = livestockPenVisualScaleForLevel(b.level);
        if (Math.abs(visScale - 1) > 1e-4) {
          built.group.scale.setScalar(visScale);
        }
      }
      buildingGroup.add(built.group);
      const adjApronKind = buildingContextualApronKind(state, b);
      applyBakedDirtPatchVisibility(
        built.group,
        shouldSuppressBakedDirtForBuilding(state, b, adjApronKind),
      );
      if (b.type === 'LOGGING_CAMP' || b.type === 'STONE_QUARRY') {
        const rimVariant = rimDirtTrailVariantFor(tile.row, tile.col);
        applyRimDirtTrailVisibility(built.group, rimVariant);
        entranceApron = new THREE.Mesh(
          buildRimCampEntranceApronGeometry(b.type, rimVariant),
          this.rimCampApronMat,
        );
        entranceApron.name = `RimCampApron_${b.id}`;
        entranceApron.position.set(cx, elev, cz);
        entranceApron.rotation.y = rotY;
        entranceApron.renderOrder = 1;
        disableShadowLayers(entranceApron);
      }
      const sawmillActive = b.type === 'SAWMILL' ? isSawmillActivelyProcessing(state, b) : false;
      for (const r of built.extraRotors) {
        routeSubtreeToDynamicShadow(r.node);
        const initMult =
          b.type === 'SAWMILL'
            ? sawmillActive
              ? 1.0
              : 0.0
            : b.assignedWorkers > 0 && isBuildingOperational(b)
              ? 1.0
              : 0.14;
        rotors.push({
          ...r,
          currentSpeed: r.speed * initMult,
          buildingId: b.id,
        });
      }

      const primaryStocks: (THREE.Object3D | null)[] = [null, null, null, null];
      const secondaryStocks: (THREE.Object3D | null)[] = [null, null, null, null];
      const bedSlots: (THREE.Object3D | null)[] = Array.from({ length: 12 }, () => null);
      const troughNodes: (THREE.Object3D | null)[] = [null, null, null];
      let hasAnyStock = false;
      let quarryCranePivot: THREE.Object3D | null = null;
      let quarryHoistCable: THREE.Object3D | null = null;
      let quarryHoistRock: THREE.Object3D | null = null;
      let quarryWorkStone: THREE.Object3D | null = null;
      let sawmillSaw: THREE.Object3D | null = null;
      let sawmillBlade: THREE.Object3D | null = null;
      let sawmillCarriage: THREE.Object3D | null = null;
      let sawmillCapstan: THREE.Object3D | null = null;
      let sawmillBeam: THREE.Object3D | null = null;
      let sawmillPumpBar: THREE.Object3D | null = null;
      let explicitSmokeSocket: THREE.Object3D | null = null;
      let barrelWaterFill: THREE.Object3D | null = null;

      built.group.traverse((obj) => {
        if (b.type === 'TOWN_WELL' && obj.name === 'Well_Windlass') {
          routeSubtreeToDynamicShadow(obj);
          wellWindlass = {
            buildingId: b.id,
            node: obj,
          };
        } else if (
          obj.name === 'Windmill_Sails' ||
          (b.type === 'WINDMILL' && obj.name.startsWith('Rotor_'))
        ) {
          routeSubtreeToDynamicShadow(obj);
          const initMult =
            b.type === 'WINDMILL'
              ? computeWindmillTargetSpeedMultiplier(state, b)
              : b.assignedWorkers > 0 && isBuildingOperational(b)
                ? 1.0
                : 0.14;
          rotors.push({
            node: obj,
            axis: 'z',
            speed: 0.72,
            currentSpeed: 0.72 * initMult,
            buildingId: b.id,
          });
        } else if (
          obj.name === 'Sawmill_Wheel' &&
          !built.extraRotors.some((r) => r.node === obj)
        ) {
          routeSubtreeToDynamicShadow(obj);
          rotors.push({
            node: obj,
            axis: 'x',
            speed: 1.35,
            currentSpeed: sawmillActive ? 1.35 : 0,
            buildingId: b.id,
          });
        } else if (
          obj.name.startsWith('Smoke_') ||
          obj.name === 'Chimney_Top' ||
          obj.name === 'Chimney_Socket'
        ) {
          explicitSmokeSocket = obj;
        } else if (obj.name === 'Flame') {
          buildingFlameNodes.push(obj);
        } else if (obj.name === 'Quarry_CranePivot') {
          quarryCranePivot = obj;
        } else if (obj.name === 'Quarry_HoistCable') {
          quarryHoistCable = obj;
        } else if (obj.name === 'Quarry_HoistRock') {
          quarryHoistRock = obj;
        } else if (obj.name === 'Quarry_WorkStone') {
          quarryWorkStone = obj;
        } else if (obj.name === 'Sawmill_Saw') {
          sawmillSaw = obj;
        } else if (obj.name === 'Sawmill_Blade') {
          sawmillBlade = obj;
        } else if (obj.name === 'Sawmill_Carriage') {
          sawmillCarriage = obj;
        } else if (obj.name === 'Sawmill_Capstan') {
          sawmillCapstan = obj;
        } else if (obj.name === 'Sawmill_Beam') {
          sawmillBeam = obj;
        } else if (obj.name === 'Sawmill_PumpBar') {
          sawmillPumpBar = obj;
        } else if (obj.name.startsWith('Stock_Primary_')) {
          const idx = Number(obj.name.slice('Stock_Primary_'.length)) - 1;
          if (idx >= 0 && idx < 4) {
            routeSubtreeToDynamicShadow(obj);
            primaryStocks[idx] = obj;
            hasAnyStock = true;
          }
        } else if (obj.name.startsWith('Stock_Secondary_')) {
          const idx = Number(obj.name.slice('Stock_Secondary_'.length)) - 1;
          if (idx >= 0 && idx < 4) {
            routeSubtreeToDynamicShadow(obj);
            secondaryStocks[idx] = obj;
            hasAnyStock = true;
          }
        } else if (obj.name.startsWith('BedSlot_')) {
          const idx = Number(obj.name.slice('BedSlot_'.length)) - 1;
          if (idx >= 0 && idx < 12) {
            bedSlots[idx] = obj;
            hasAnyStock = true;
          }
        } else if (obj.name.startsWith('Trough_Feed_')) {
          const idx = Number(obj.name.slice('Trough_Feed_'.length)) - 1;
          if (idx >= 0 && idx < 3) {
            routeSubtreeToDynamicShadow(obj);
            troughNodes[idx] = obj;
            hasAnyStock = true;
          }
        }
      });

      if (
        b.type === 'STONE_QUARRY' &&
        quarryCranePivot &&
        quarryHoistCable &&
        quarryHoistRock &&
        quarryWorkStone
      ) {
        const craneNode = quarryCranePivot as THREE.Object3D;
        const cableNode = quarryHoistCable as THREE.Object3D;
        const rockNode = quarryHoistRock as THREE.Object3D;
        const workNode = quarryWorkStone as THREE.Object3D;
        routeSubtreeToDynamicShadow(craneNode);
        routeSubtreeToDynamicShadow(cableNode);
        routeSubtreeToDynamicShadow(rockNode);
        routeSubtreeToDynamicShadow(workNode);

        const pivotY = craneNode.position.y;
        const workBaseScale = workNode.scale.clone();
        const phase = deterministicUnit(b.microCol, b.microRow, 733) * QUARRY_HOIST_CYCLE_SECONDS;
        const active = isQuarryActivelyHoisting(state, b);
        const restDrop = Math.min(Math.max(0.55, pivotY - 0.26), 0.74);

        if (active) {
          const pose = evaluateQuarryHoistPose(phase / QUARRY_HOIST_CYCLE_SECONDS, pivotY);
          craneNode.rotation.y = pose.rotY;
          cableNode.scale.y = Math.max(0.05, pose.drop);
          rockNode.position.y = -pose.drop;
          rockNode.visible = pose.hoistRockVisible;
          workNode.visible = pose.workStoneVisible;
          workNode.scale.copy(workBaseScale).multiplyScalar(pose.workStoneScale);
          quarryHoist = {
            buildingId: b.id,
            cranePivot: craneNode,
            cable: cableNode,
            hoistRock: rockNode,
            workStone: workNode,
            pivotY,
            workBaseScale,
            cycleTime: phase,
            currentRotY: pose.rotY,
            currentDrop: pose.drop,
            currentWorkScale: pose.workStoneScale,
            activeBlend: 1,
          };
        } else {
          craneNode.rotation.y = 0;
          cableNode.scale.y = Math.max(0.05, restDrop);
          rockNode.position.y = -restDrop;
          rockNode.visible = false;
          workNode.visible = true;
          workNode.scale.copy(workBaseScale);
          quarryHoist = {
            buildingId: b.id,
            cranePivot: craneNode,
            cable: cableNode,
            hoistRock: rockNode,
            workStone: workNode,
            pivotY,
            workBaseScale,
            cycleTime: phase,
            currentRotY: 0,
            currentDrop: restDrop,
            currentWorkScale: 1,
            activeBlend: 0,
          };
        }
      }

      if (
        b.type === 'SAWMILL' &&
        (sawmillSaw ||
          sawmillBlade ||
          sawmillCarriage ||
          sawmillCapstan ||
          sawmillBeam ||
          sawmillPumpBar)
      ) {
        const sawNode = sawmillSaw as THREE.Object3D | null;
        const bladeNode = sawmillBlade as THREE.Object3D | null;
        const carriageNode = sawmillCarriage as THREE.Object3D | null;
        const capstanNode = sawmillCapstan as THREE.Object3D | null;
        const beamNode = sawmillBeam as THREE.Object3D | null;
        const pumpBarNode = sawmillPumpBar as THREE.Object3D | null;
        if (sawNode) routeSubtreeToDynamicShadow(sawNode);
        if (bladeNode) routeSubtreeToDynamicShadow(bladeNode);
        if (carriageNode) routeSubtreeToDynamicShadow(carriageNode);
        if (capstanNode) routeSubtreeToDynamicShadow(capstanNode);
        if (beamNode) routeSubtreeToDynamicShadow(beamNode);
        if (pumpBarNode) routeSubtreeToDynamicShadow(pumpBarNode);

        const active = isSawmillActivelyProcessing(state, b);
        const initPhase =
          deterministicUnit(b.microCol, b.microRow, 751) * SAWMILL_CARRIAGE_CYCLE_SECONDS;
        const carriageBaseZ = carriageNode ? carriageNode.position.z : 0;
        if (carriageNode) {
          carriageNode.position.z = active
            ? carriageBaseZ + evaluateSawmillCarriageOffset(initPhase)
            : carriageBaseZ;
        }
        sawmillMachine = {
          buildingId: b.id,
          saw: sawNode,
          sawBaseY: sawNode ? sawNode.position.y : 0,
          blade: bladeNode,
          carriage: carriageNode,
          carriageBaseZ,
          capstan: capstanNode,
          beam: beamNode,
          pumpBar: pumpBarNode,
          pumpBarBaseY: pumpBarNode ? pumpBarNode.position.y : 0,
          activity: active ? 1.0 : 0.0,
          phaseTime: initPhase,
        };
      }

      if (b.type === 'FARM_PLOT') {
        const barrelLoc = farmWaterBarrelLocalOffsetForLevel(b.level);
        const barrelGroup = this.assets.instantiate('prop_water_barrel');
        barrelGroup.name = `FarmWaterBarrel_${b.id}`;
        barrelGroup.position.set(barrelLoc.lx, FARM_PLOT_GROUND_CLEARANCE_Y, barrelLoc.lz);
        barrelGroup.traverse((obj) => {
          if (obj.name === 'Barrel_WaterFill') {
            routeSubtreeToDynamicShadow(obj);
            barrelWaterFill = obj;
          }
        });
        applyFarmBarrelWaterFill(barrelWaterFill, b.waterCurrent, b.level);
        buildingGroup.add(barrelGroup);
        hasAnyStock = true;
      }

      if (hasAnyStock) {
        stockEntry = {
          buildingId: b.id,
          primary: primaryStocks,
          secondary: secondaryStocks,
          bedSlots,
          bedMountedKeys: Array.from({ length: 12 }, () => null),
          bedMountedMeshes: Array.from({ length: 12 }, () => null),
          troughNodes,
          barrelWaterFill,
        };
      }
      explicitSmokeSocketRef = explicitSmokeSocket;
    }

    buildingGroup.updateMatrixWorld(true);
    if (
      (this.hiddenMovingBuildingId && b.id === this.hiddenMovingBuildingId) ||
      (this.hiddenSwapBuildingId && b.id === this.hiddenSwapBuildingId)
    ) {
      buildingGroup.visible = false;
    }
    this.buildingsGroup.add(buildingGroup);
    if (entranceApron) {
      entranceApron.visible = buildingGroup.visible;
      this.buildingsGroup.add(entranceApron);
    }

    let smokeEmitter: SmokeEmitter | null = null;
    if (isBuildingOperational(b)) {
      const chim = chimneyLocalOffsetFor(b.type, b.level);
      const eveningOnly = chim ? chim.eveningOnly : false;
      const initFlameActive = eveningOnly ? false : isBuildingEmittingWorkshopSmoke(state, b);
      for (let fi = 0; fi < buildingFlameNodes.length; fi += 1) {
        buildingFlameNodes[fi]!.visible = initFlameActive;
      }
      if (explicitSmokeSocketRef && (chim || b.type === 'SMOKEHOUSE' || b.type === 'BAKERY')) {
        const wPos = new THREE.Vector3();
        (explicitSmokeSocketRef as THREE.Object3D).getWorldPosition(wPos);
        smokeEmitter = {
          buildingId: b.id,
          buildingType: b.type,
          x: wPos.x,
          y: wPos.y,
          z: wPos.z,
          warmHearth: chim ? chim.warmHearth : true,
          eveningOnly,
          flameNodes: buildingFlameNodes,
          cooldown: 0.35 + deterministicUnit(b.microCol, b.microRow, 613) * 1.4,
        };
      } else if (chim) {
        const wPos = new THREE.Vector3(chim.x, chim.y, chim.z).applyMatrix4(
          buildingGroup.matrixWorld,
        );
        smokeEmitter = {
          buildingId: b.id,
          buildingType: b.type,
          x: wPos.x,
          y: wPos.y,
          z: wPos.z,
          warmHearth: chim.warmHearth,
          eveningOnly,
          flameNodes: buildingFlameNodes,
          cooldown: 0.35 + deterministicUnit(b.microCol, b.microRow, 613) * 1.4,
        };
      }
    } else if (buildingFlameNodes.length > 0) {
      for (let fi = 0; fi < buildingFlameNodes.length; fi += 1) {
        buildingFlameNodes[fi]!.visible = false;
      }
    }

    const bb = new THREE.Box3().setFromObject(buildingGroup);
    const minX = Math.min(b.microCol * CELL_WORLD_SIZE + 0.04, bb.min.x);
    const maxX = Math.max((b.microCol + fw) * CELL_WORLD_SIZE - 0.04, bb.max.x);
    const minZ = Math.min(b.microRow * CELL_WORLD_SIZE + 0.04, bb.min.z);
    const maxZ = Math.max((b.microRow + fh) * CELL_WORLD_SIZE - 0.04, bb.max.z);
    const topY = Number.isFinite(bb.max.y)
      ? Math.max(elev + 0.25, bb.max.y + 0.02)
      : elev + 0.25;
    const rooftopHeight = Number.isFinite(bb.max.y)
      ? Math.max(elev + 1.65, Math.min(elev + 4.35, bb.max.y + 0.35))
      : elev +
        (b.isUnderConstruction ? 2.25 : worldFw <= 3 ? 2.45 : worldFw === 4 ? 2.85 : 3.35);

    const proxyHeight = Math.max(0.25, topY - elev);
    const proxy = this.createBoxProxy(
      pick,
      (minX + maxX) * 0.5,
      elev + proxyHeight * 0.5,
      (minZ + maxZ) * 0.5,
      maxX - minX,
      proxyHeight,
      maxZ - minZ,
    );
    proxy.userData.buildingMeta = {
      group: buildingGroup,
      baseModelId,
    } satisfies BuildingProxyMeta;
    this.proxyGroup.add(proxy);

    const magnetCandidate: MagnetCandidate = {
      pick,
      x: cx,
      y: elev + (topY - elev) * 0.45,
      z: cz,
      radius: Math.max(worldFw, worldFh) * 0.5,
      isSmallProp: false,
    };

    const lightSockets: RegisteredLightSocket[] = [];
    if (isBuildingOperational(b)) {
      const phaseSeed = b.microRow * 0.7 + b.microCol * 1.3;
      const coalesceGroup = `bldg_${b.id}`;
      if (baseModelId) {
        lightSockets.push(
          ...this.assets.collectWorldLightSockets(
            baseModelId,
            buildingGroup.matrixWorld,
            phaseSeed,
            coalesceGroup,
          ),
        );
      }
      const hasNativeWindowLight = lightSockets.some((ls) => ls.kind === 'window');
      const tmpVec = new THREE.Vector3();
      for (let si = 0; si < extraSockets.length; si += 1) {
        const s = extraSockets[si]!;
        if (s.kind === 'window' && hasNativeWindowLight) continue;
        tmpVec.copy(s.localPosition).applyMatrix4(buildingGroup.matrixWorld);
        lightSockets.push({
          x: tmpVec.x,
          y: tmpVec.y,
          z: tmpVec.z,
          radius: s.radius,
          kind: s.kind,
          phase: phaseSeed + si * 1.37,
          coalesceGroup,
        });
      }
    }

    // Per-building rim framing trees:
    // - All levels of Logging Camp keep the 8 untouched DF1-B U-shaped perimeter trees standing in
    //   their locked coordinates (rotated cleanly on West Rim!) for true DF1-B forest cutout continuity.
    // - All levels of Stone Quarry keep the 7 untouched RM1 soil-rooted perimeter trees framing the
    //   carved mountain massif (6 rear/flank alpine pines + sunlit front-left oak — zero trees on rocks!).
    const extraInstancedMeshes: THREE.InstancedMesh[] = [];
    const extraBuckets = new Map<string, QueuedBatchBucket>();
    if (b.type === 'LOGGING_CAMP') {
      const cosR = Math.cos(rotY);
      const sinR = Math.sin(rotY);
      const standingDf1bTrees: readonly [string, number, number, number, number][] = [
        ['tree_oak_ancient',  -2.02,  1.98, 1.54, 0.7],
        ['tree_pine_ancient', -0.78,  2.10, 1.62, 2.3],
        ['tree_pine_mature',   0.64,  2.12, 1.42, 3.8],
        ['tree_pine_mature',   1.86,  2.06, 1.36, 5.2],
        ['tree_pine_young',    2.18,  1.18, 1.18, 2.9],
        ['tree_pine_mature',  -2.08,  0.68, 1.38, 1.1],
        ['tree_pine_mature',  -2.12, -0.44, 1.32, 1.5],
        ['tree_oak_young',    -2.06, -1.42, 1.20, 2.0],
      ];
      for (const [tid, bx, by, sc, baseYaw] of standingDf1bTrees) {
        const lx = bx;
        const lz = -by;
        const tx = cx + lx * cosR + lz * sinR;
        const tz = cz - lx * sinR + lz * cosR;
        const ty = evaluateTerrainElevation(state.ponds, tx, tz, bounds);
        this.queueInstancedAssetInto(extraBuckets, tid, tx, ty - 0.05, tz, rotY + baseYaw, sc, sc, sc);
      }
    } else if (b.type === 'STONE_QUARRY') {
      const cosR = Math.cos(rotY);
      const sinR = Math.sin(rotY);
      const standingRm1Trees: readonly [string, number, number, number, number][] = [
        ['tree_pine_ancient', -2.08,  1.98, 1.54, 0.6],
        ['tree_pine_mature',  -0.92,  2.18, 1.40, 1.9],
        ['tree_pine_mature',   0.78,  2.16, 1.38, 3.3],
        ['tree_pine_mature',   1.96,  1.98, 1.38, 2.2],
        ['tree_pine_young',    2.18,  1.06, 1.14, 4.8],
        ['tree_pine_mature',  -2.18,  0.64, 1.34, 3.6],
        ['tree_oak_mature',   -2.10, -0.68, 1.22, 1.2],
        ['tree_pine_young',   -2.04, -1.56, 1.08, 4.1],
      ];
      for (const [tid, bx, by, sc, baseYaw] of standingRm1Trees) {
        const lx = bx;
        const lz = -by;
        const tx = cx + lx * cosR + lz * sinR;
        const tz = cz - lx * sinR + lz * cosR;
        const ty = evaluateTerrainElevation(state.ponds, tx, tz, bounds);
        this.queueInstancedAssetInto(extraBuckets, tid, tx, ty - 0.05, tz, rotY + baseYaw, sc, sc, sc);
      }
    }
    // Rim buildings sit flat at y = 0 matching the town meadow — zero hillside stepping-stone ramp needed.
    if (extraBuckets.size > 0) {
      this.flushInstancedBatchesInto(extraBuckets, this.buildingsGroup, extraInstancedMeshes);
    }

    return {
      buildingId: b.id,
      buildingType: b.type,
      sig,
      snap: {
        microRow: b.microRow,
        microCol: b.microCol,
        rotated: isRotated,
        isUnderConstruction: b.isUnderConstruction,
        level: b.level,
      },
      group: buildingGroup,
      entranceApron,
      extraInstancedMeshes,
      proxy,
      pickKey: pickKeyFor(pick),
      rooftopHeight,
      magnetCandidate,
      rotors,
      wellWindlass,
      quarryHoist,
      sawmillMachine,
      stockEntry,
      smokeEmitter,
      lightSockets,
      occupiedCells,
    };
  }

  private syncBuildingsLayer(
    state: TownState,
    bounds: ReturnType<typeof computeMapMicroBounds>,
    shouldEmitDiffVfx: boolean,
    terrainChanged: boolean,
  ): {
    readonly changed: boolean;
    readonly pasturesChanged: boolean;
    readonly touchedKeys: Set<string>;
  } {
    let changed = false;
    let pasturesChanged = false;
    const touchedKeys = new Set<string>();
    const activeIds = new Set<string>();

    for (let i = 0; i < state.tiles.length; i += 1) {
      const tile = state.tiles[i]!;
      const b = tile.building;
      if (!b) continue;
      activeIds.add(b.id);

      const bModelId = buildingModelIdFor(b.type, b.level);
      const baseModelReady = b.isUnderConstruction || this.assets.hasRealTemplate(bModelId);
      if (!baseModelReady) {
        this.requestAsyncBuildingModelRefresh(bModelId);
      }
      const barrelReady =
        b.type !== 'FARM_PLOT' ||
        b.isUnderConstruction ||
        this.assets.hasRealTemplate('prop_water_barrel');
      if (!barrelReady) {
        this.requestAsyncBuildingModelRefresh('prop_water_barrel');
      }
      const modelReady = baseModelReady && barrelReady;
      const isRotated = effectiveBuildingRotated(b);
      const sig = `${b.type}:${b.level}:${b.microRow}:${b.microCol}:${isRotated ? 1 : 0}:${b.isUnderConstruction ? 1 : 0}:${b.isUpgrading ? 1 : 0}:${tile.terrain}:${modelReady ? 1 : 0}`;
      const existing = this.buildingsMap.get(b.id);
      const needsRimRebuild = terrainChanged && (tile.terrain === 'FOREST' || tile.terrain === 'ROCK');
      if (existing && existing.sig === sig && !needsRimRebuild) {
        continue;
      }

      changed = true;
      this.layerRebuildCounts.buildingUpdates += 1;
      const pKey = `building:${b.id}`;
      touchedKeys.add(pKey);
      if (isLivestockBuildingType(b.type)) pasturesChanged = true;

      if (this.selectionKey === pKey) {
        this.selection.clear();
        this.selectionKey = '';
      }
      if (this.hoverKey === pKey) {
        this.hover.clear();
        this.hoverKey = '';
      }

      const prevSnap = existing?.snap;
      if (existing) {
        this.disposeBuildingEntry(existing);
      }

      const nextEntry = this.buildManagedBuildingEntry(state, tile, bounds, sig);
      if (
        (this.hiddenMovingBuildingId && b.id === this.hiddenMovingBuildingId) ||
        (this.hiddenSwapBuildingId && b.id === this.hiddenSwapBuildingId)
      ) {
        nextEntry.group.visible = false;
      }
      this.buildingsMap.set(b.id, nextEntry);

      if (shouldEmitDiffVfx) {
        const fw = buildingFootprintWidth(b);
        const fh = buildingFootprintHeight(b);
        const cx = (b.microCol + fw * 0.5) * CELL_WORLD_SIZE;
        const cz = (b.microRow + fh * 0.5) * CELL_WORLD_SIZE;
        const elev = baseElevationForTerrain(tile.terrain);
        if (
          !prevSnap ||
          prevSnap.microRow !== b.microRow ||
          prevSnap.microCol !== b.microCol ||
          prevSnap.rotated !== isRotated
        ) {
          this.queueBuildingJuice(b.id, 'settle', 0.22);
          this.vfx.emitPlacementDust(
            cx,
            elev + 0.06,
            cz,
            Math.max(fw, fh) * CELL_WORLD_SIZE * 0.48,
          );
        } else if (prevSnap.isUnderConstruction && !b.isUnderConstruction) {
          const isUpgrade = b.level > prevSnap.level;
          const isTierEvolve =
            isUpgrade &&
            buildingVisualTierForLevel(b.type, b.level) >
              buildingVisualTierForLevel(b.type, prevSnap.level);
          const roofY = Math.max(elev + 1.2, nextEntry.rooftopHeight);
          if (isUpgrade) {
            this.queueBuildingJuice(b.id, 'celebrate', isTierEvolve ? 0.36 : 0.30);
            this.vfx.emitUpgradeCelebration(
              cx,
              roofY,
              cz,
              elev,
              Math.max(fw, fh) * 0.25,
              isTierEvolve,
            );
          } else {
            this.queueBuildingJuice(b.id, 'celebrate', 0.28);
            this.vfx.emitCelebrationBurst(cx, roofY, cz, 0xf7d060, 14);
            this.vfx.emitPlacementDust(cx, elev, cz, Math.max(fw, fh) * 0.22);
          }
          this.villagers?.notifyWorldEvent?.('CONSTRUCTION_COMPLETE', cx, cz, b.id, 6.5);
          this.worldEventCallbacks.onBuildingCompleted?.(cx, cz, {
            buildingId: b.id,
            buildingType: b.type,
            x: cx,
            y: roofY,
            z: cz,
            isUpgrade,
            isTierEvolve,
            newLevel: b.level,
          });
        }
      }
    }

    for (const [id, entry] of this.buildingsMap) {
      if (activeIds.has(id)) continue;
      changed = true;
      this.layerRebuildCounts.buildingUpdates += 1;
      touchedKeys.add(entry.pickKey);
      if (isLivestockBuildingType(entry.buildingType)) {
        pasturesChanged = true;
      }
      if (this.selectionKey === entry.pickKey) {
        this.selection.clear();
        this.selectionKey = '';
      }
      if (this.hoverKey === entry.pickKey) {
        this.hover.clear();
        this.hoverKey = '';
      }
      this.disposeBuildingEntry(entry);
      this.buildingsMap.delete(id);
    }

    if (changed) {
      this.animatedRotors = [];
      this.wellWindlasses = [];
      this.quarryHoists = [];
      this.sawmillMachines = [];
      this.buildingStockEntries = [];
      this.smokeEmitters = [];
      for (const entry of this.buildingsMap.values()) {
        for (let i = 0; i < entry.rotors.length; i += 1) {
          this.animatedRotors.push(entry.rotors[i]!);
        }
        if (entry.wellWindlass) this.wellWindlasses.push(entry.wellWindlass);
        if (entry.quarryHoist) this.quarryHoists.push(entry.quarryHoist);
        if (entry.sawmillMachine) this.sawmillMachines.push(entry.sawmillMachine);
        if (entry.stockEntry) this.buildingStockEntries.push(entry.stockEntry);
        if (entry.smokeEmitter) this.smokeEmitters.push(entry.smokeEmitter);
      }
    }

    return { changed, pasturesChanged, touchedKeys };
  }

  private syncBakedDirtPatches(state: TownState): void {
    for (let i = 0; i < state.tiles.length; i += 1) {
      const b = state.tiles[i]!.building;
      if (!b || b.isUnderConstruction) continue;
      const entry = this.buildingsMap.get(b.id);
      if (!entry) continue;
      const adjKind = buildingContextualApronKind(state, b);
      const suppress = shouldSuppressBakedDirtForBuilding(state, b, adjKind);
      applyBakedDirtPatchVisibility(entry.group, suppress);
    }
  }

  private emitTreeFelledVfx(entry: ManagedWildTreeEntry): void {
    const treeObj = this.assets.instantiate(entry.modelId);
    treeObj.position.set(entry.x, entry.y, entry.z);
    treeObj.rotation.y = entry.rotStep;
    treeObj.scale.setScalar(entry.scaleJit);
    routeFoliageShadowLayers(treeObj);
    // Keep falling trunk off staticShadowTarget so it casts a live tipping shadow with zero ghost imprint
    routeSubtreeToDynamicShadow(treeObj);
    const fallYaw = ((entry.seed >>> 4) % 12) * ((Math.PI * 2) / 12) + 0.35;
    this.vfx.spawnFallingTree(treeObj, entry.x, entry.y, entry.z, fallYaw);
    this.vfx.emitTreeFallBurst(entry.x, entry.y + 1.05, entry.z, entry.species);
    this.worldEventCallbacks.onTreeFelled?.(entry.x, entry.z);
  }

  private syncWildTreesLayer(
    state: TownState,
    bounds: ReturnType<typeof computeMapMicroBounds>,
    shouldEmitDiffVfx: boolean,
    forceFullTreeRebuild: boolean,
  ): {
    readonly changed: boolean;
    readonly fullRebuild: boolean;
    readonly removedKeys: Set<string>;
  } {
    const removedKeys = new Set<string>();
    const nextById = new Map<string, TownState['wildTrees'][number]>();
    let hasAddedOrGrown = false;

    for (let i = 0; i < state.wildTrees.length; i += 1) {
      const tr = state.wildTrees[i]!;
      nextById.set(tr.id, tr);
      const prev = this.wildTreeEntries.get(tr.id);
      if (!prev || prev.stage !== tr.stage || prev.species !== tr.species) {
        hasAddedOrGrown = true;
      }
    }

    const removedEntries: ManagedWildTreeEntry[] = [];
    for (const [id, prev] of this.wildTreeEntries) {
      if (!nextById.has(id)) {
        removedEntries.push(prev);
        removedKeys.add(prev.pickKey);
      }
    }

    if (!forceFullTreeRebuild && !hasAddedOrGrown && removedEntries.length === 0) {
      return { changed: false, fullRebuild: false, removedKeys };
    }

    // O(1) IN-PLACE FELLING FAST PATH: zero-scale felled tree instances without rebuilding any other meshes!
    if (!forceFullTreeRebuild && !hasAddedOrGrown && removedEntries.length > 0) {
      for (let i = 0; i < removedEntries.length; i += 1) {
        const entry = removedEntries[i]!;
        if (this.selectionStandIn.key === entry.pickKey) {
          this.selection.clear();
          this.releaseStandInSlot(this.selectionStandIn);
          this.selectionKey = '';
        } else if (this.selectionKey === entry.pickKey) {
          this.selection.clear();
          this.selectionKey = '';
        }
        if (this.hoverKey === entry.pickKey) {
          this.hover.clear();
          this.hoverKey = '';
        }

        if (shouldEmitDiffVfx) {
          this.emitTreeFelledVfx(entry);
        }

        for (let r = 0; r < entry.standInEntry.instanceRefs.length; r += 1) {
          const ref = entry.standInEntry.instanceRefs[r]!;
          ref.mesh.setMatrixAt(ref.index, ZERO_SCALE_MATRIX);
          ref.mesh.instanceMatrix.needsUpdate = true;
        }
        for (let r = 0; r < entry.extraInstanceRefs.length; r += 1) {
          const ref = entry.extraInstanceRefs[r]!;
          ref.mesh.setMatrixAt(ref.index, ZERO_SCALE_MATRIX);
          ref.mesh.instanceMatrix.needsUpdate = true;
        }
        for (let p = 0; p < entry.proxies.length; p += 1) {
          this.proxyGroup.remove(entry.proxies[p]!);
        }
        this.wildTreeEntries.delete(entry.treeId);
        this.layerRebuildCounts.treeInPlaceRemovals += 1;
      }
      return { changed: true, fullRebuild: false, removedKeys };
    }

    // Full wild-tree layer rebuild (initial load, TH expansion, tree growth, or new tree regrowth)
    if (shouldEmitDiffVfx) {
      for (let i = 0; i < removedEntries.length; i += 1) {
        this.emitTreeFelledVfx(removedEntries[i]!);
      }
    }
    if (this.selectionStandIn.key.startsWith('tree:')) {
      this.selection.clear();
      this.releaseStandInSlot(this.selectionStandIn);
      this.selectionKey = '';
    }
    for (const prev of this.wildTreeEntries.values()) {
      for (let p = 0; p < prev.proxies.length; p += 1) {
        this.proxyGroup.remove(prev.proxies[p]!);
      }
    }
    this.wildTreeEntries.clear();
    this.disposeInstancedMeshList(this.wildTreesGroup, this.wildTreeInstancedMeshes);

    const buckets = new Map<string, QueuedBatchBucket>();
    const standInMap = new Map<string, DeferredStandInEntry>();
    const extraRefsMap = new Map<string, InstancedSlotRef[]>();

    for (let i = 0; i < state.wildTrees.length; i += 1) {
      const tree = state.wildTrees[i]!;
      const occupiedCells: string[] = [];
      for (let dr = 0; dr < 2; dr += 1) {
        for (let dc = 0; dc < 2; dc += 1) {
          occupiedCells.push(`${tree.microRow + dr}_${tree.microCol + dc}`);
        }
      }
      const id = treeModelId(tree.species, tree.stage);
      const jx = (((tree.variantSeed >>> 0) % 100) / 100 - 0.5) * 0.14;
      const jz = (((tree.variantSeed >>> 8) % 100) / 100 - 0.5) * 0.14;
      const rotStep = ((tree.variantSeed >>> 16) % 8) * (Math.PI * 0.25);
      const scaleJit = 0.94 + (((tree.variantSeed >>> 20) % 100) / 100) * 0.11;

      const wx = (tree.microCol + 1.0) * CELL_WORLD_SIZE + jx;
      const wz = (tree.microRow + 1.0) * CELL_WORLD_SIZE + jz;
      const wy = evaluateTerrainElevation(state.ponds, wx, wz, bounds);
      const pick: NonNullable<WorldPickResult> = { kind: 'tree', treeId: tree.id };
      const pickKey = pickKeyFor(pick);

      const standInEntry: DeferredStandInEntry = {
        x: wx,
        y: wy - 0.02,
        z: wz,
        instanceRefs: [],
        createStandIn: () => {
          const standIn = this.assets.instantiate(id);
          standIn.position.set(wx, wy - 0.02, wz);
          standIn.rotation.y = rotStep;
          standIn.scale.setScalar(scaleJit);
          routeFoliageShadowLayers(standIn);
          standIn.userData.pick = pick;
          return standIn;
        },
      };
      standInMap.set(pickKey, standInEntry);

      this.queueInstancedAssetInto(buckets, id, wx, wy - 0.02, wz, rotStep, scaleJit, scaleJit, scaleJit, {
        ownerKey: pickKey,
      });

      const tpl = this.assets.getTemplate(id);
      const lb = tpl?.localBounds;
      const canopyR = lb
        ? Math.max(lb.max.x - lb.min.x, lb.max.z - lb.min.z) * 0.5 * scaleJit
        : 0.9 * scaleJit;
      const radius = Math.max(0.48, Math.min(1.45, canopyR * 0.88));
      const maxLocalY = lb ? lb.max.y * scaleJit : 1.8 * scaleJit;
      const height = Math.max(0.95, maxLocalY + 0.06);
      const trunkH = Math.max(0.35, height * 0.40);
      const canopyH = Math.max(0.45, height - trunkH);

      const trunkProxy = this.createCylProxy(pick, wx, wy - 0.04, wz, 0.28, trunkH + 0.08);
      const canopyProxy = this.createCylProxy(pick, wx, wy + trunkH, wz, radius, canopyH);
      this.proxyGroup.add(trunkProxy, canopyProxy);

      const bushOwnerKey = `tree_bush:${tree.id}`;
      if (
        (tree.stage === 'MATURE' || tree.stage === 'ANCIENT') &&
        deterministicUnit(tree.microCol, tree.microRow, 409) < 0.44
      ) {
        const bushId =
          deterministicUnit(tree.microCol, tree.microRow, 419) < 0.52
            ? 'bush_fern'
            : 'bush_berry';
        const angle = deterministicUnit(tree.microCol, tree.microRow, 431) * Math.PI * 2;
        const bx = wx + Math.cos(angle) * 0.78;
        const bz = wz + Math.sin(angle) * 0.78;
        if (evaluateAllPondsField(state.ponds, bx, bz) < 0.18) {
          const by = evaluateTerrainElevation(state.ponds, bx, bz, bounds);
          const bushScale = 0.85 + deterministicUnit(tree.microCol, tree.microRow, 443) * 0.3;
          this.queueInstancedAssetInto(buckets, bushId, bx, by, bz, angle, bushScale, bushScale, bushScale, {
            ownerKey: bushOwnerKey,
            shadowMode: 'default',
          });
        }
      }

      const entry: ManagedWildTreeEntry = {
        treeId: tree.id,
        pickKey,
        modelId: id,
        species: tree.species,
        stage: tree.stage,
        seed: tree.variantSeed,
        x: wx,
        y: wy - 0.02,
        z: wz,
        rotStep,
        scaleJit,
        topHeight: wy + height,
        proxyRadius: radius,
        proxies: [trunkProxy, canopyProxy],
        magnetCandidate: {
          pick,
          x: wx,
          y: wy + height * 0.52,
          z: wz,
          radius: Math.min(0.65, radius * 0.5),
          isSmallProp: true,
        },
        standInEntry,
        extraInstanceRefs: [],
        occupiedCells,
      };
      this.wildTreeEntries.set(tree.id, entry);
    }

    this.flushInstancedBatchesInto(buckets, this.wildTreesGroup, this.wildTreeInstancedMeshes, {
      standInMap,
      extraRefsMap,
    });
    for (const entry of this.wildTreeEntries.values()) {
      const bushRefs = extraRefsMap.get(`tree_bush:${entry.treeId}`);
      if (bushRefs) {
        entry.extraInstanceRefs.push(...bushRefs);
      }
    }
    this.layerRebuildCounts.treeFullRebuilds += 1;
    return { changed: true, fullRebuild: true, removedKeys };
  }

  private syncObstaclesLayer(
    state: TownState,
    bounds: ReturnType<typeof computeMapMicroBounds>,
    shouldEmitDiffVfx: boolean,
    forceAll: boolean,
  ): { readonly changed: boolean; readonly touchedKeys: Set<string> } {
    let changed = false;
    const touchedKeys = new Set<string>();
    const activeIds = new Set<string>();

    for (let i = 0; i < state.groundObstacles.length; i += 1) {
      const obs = state.groundObstacles[i]!;
      activeIds.add(obs.id);
      const existing = this.obstaclesMap.get(obs.id);
      if (existing && existing.kind === obs.kind && !forceAll) {
        continue;
      }

      changed = true;
      this.layerRebuildCounts.obstacleUpdates += 1;
      const pick: NonNullable<WorldPickResult> = { kind: 'obstacle', obstacleId: obs.id };
      const obsKey = pickKeyFor(pick);
      touchedKeys.add(obsKey);

      if (existing) {
        if (this.selectionKey === obsKey) {
          this.selection.clear();
          this.selectionKey = '';
        }
        if (this.hoverKey === obsKey) {
          this.hover.clear();
          this.hoverKey = '';
        }
        this.obstaclesGroup.remove(existing.group);
        this.proxyGroup.remove(existing.proxy);
      }

      const fp = GROUND_OBSTACLE_SPECS[obs.kind].footprintSize;
      const occupiedCells: string[] = [];
      for (let dr = 0; dr < fp; dr += 1) {
        for (let dc = 0; dc < fp; dc += 1) {
          occupiedCells.push(`${obs.microRow + dr}_${obs.microCol + dc}`);
        }
      }
      const mesh = this.v2Kit.buildClearableObstacle(obs.kind, this.assets);
      const jx = (((obs.variantSeed >>> 0) % 100) / 100 - 0.5) * 0.14 * fp * CELL_WORLD_SIZE;
      const jz = (((obs.variantSeed >>> 8) % 100) / 100 - 0.5) * 0.14 * fp * CELL_WORLD_SIZE;
      const rotY = ((obs.variantSeed >>> 16) % 8) * (Math.PI * 0.25);
      const scaleJit = 0.94 + (((obs.variantSeed >>> 20) % 100) / 100) * 0.14;
      const wx = (obs.microCol + fp * 0.5) * CELL_WORLD_SIZE + jx;
      const wz = (obs.microRow + fp * 0.5) * CELL_WORLD_SIZE + jz;
      const wy = evaluateTerrainElevation(state.ponds, wx, wz, bounds);
      mesh.position.set(wx, wy - 0.02, wz);
      mesh.rotation.y = rotY;
      mesh.scale.setScalar(scaleJit);
      routeFoliageShadowLayers(mesh);
      mesh.userData.pick = pick;
      this.obstaclesGroup.add(mesh);

      const proxyR = fp === 2 ? 0.50 : 0.26;
      const proxyH = fp === 2 ? 0.92 : 0.58;
      const proxy = this.createCylProxy(pick, wx, wy, wz, proxyR, proxyH);
      this.proxyGroup.add(proxy);

      this.obstaclesMap.set(obs.id, {
        obstacleId: obs.id,
        pickKey: obsKey,
        kind: obs.kind,
        x: wx,
        y: wy - 0.02,
        z: wz,
        group: mesh,
        proxy,
        proxyRadius: proxyR,
        magnetCandidate: {
          pick,
          x: wx,
          y: wy + (fp === 2 ? 0.42 : 0.24),
          z: wz,
          radius: proxyR * 0.85,
          isSmallProp: true,
        },
        occupiedCells,
      });
    }

    for (const [id, entry] of this.obstaclesMap) {
      if (activeIds.has(id)) continue;
      changed = true;
      this.layerRebuildCounts.obstacleUpdates += 1;
      touchedKeys.add(entry.pickKey);
      if (this.selectionKey === entry.pickKey) {
        this.selection.clear();
        this.selectionKey = '';
      }
      if (this.hoverKey === entry.pickKey) {
        this.hover.clear();
        this.hoverKey = '';
      }
      if (shouldEmitDiffVfx) {
        if (entry.kind === 'FIELD_STONE' || entry.kind === 'MOSSY_BOULDER') {
          this.vfx.emitBoulderCrumble(entry.x, entry.y + 0.28, entry.z);
        } else {
          this.vfx.emitTreeFallBurst(entry.x, entry.y + 0.35, entry.z, 'OAK');
        }
        this.worldEventCallbacks.onObstacleCleared?.(entry.kind, entry.x, entry.z);
      }
      this.obstaclesGroup.remove(entry.group);
      this.proxyGroup.remove(entry.proxy);
      this.obstaclesMap.delete(id);
    }

    return { changed, touchedKeys };
  }

  private syncTravelingMerchantLayer(
    state: TownState,
    bounds: ReturnType<typeof computeMapMicroBounds>,
    merchantKey: string,
    forceAll: boolean,
    suppressAnim = forceAll,
  ): { readonly changed: boolean } {
    const merchant = state.travelingMerchant ?? null;
    if (!merchant) {
      if (!this.merchantEntry) return { changed: false };
      const prevEntry = this.merchantEntry;
      if (this.selectionKey === 'merchant') {
        this.selection.clear();
        this.selectionKey = '';
      }
      if (this.hoverKey === 'merchant') {
        this.hover.clear();
        this.hoverKey = '';
      }
      this.proxyGroup.remove(prevEntry.proxy);
      this.merchantEntry = null;
      if (this.departingMerchant) {
        this.merchantGroup.remove(this.departingMerchant.group);
        this.departingMerchant = null;
      }
      if (!suppressAnim && this.hasBuiltStaticWorldOnce) {
        this.departingMerchant = {
          group: prevEntry.group,
          rig: prevEntry.rig,
          bounds: prevEntry.bounds,
          startX: prevEntry.group.position.x,
          startZ: prevEntry.group.position.z,
          forwardX: prevEntry.forwardX,
          forwardZ: prevEntry.forwardZ,
          baseY: prevEntry.y,
          baseWheelDist: prevEntry.lastWheelDist,
          progress: 0,
          nextDustDist: 0.9,
          emittedPackDust: false,
        };
        this.villagers.notifyWorldEvent('CART_DEPARTING', prevEntry.x, prevEntry.z, null, 7.5);
        this.worldEventCallbacks.onMerchantDeparting?.(prevEntry.x, prevEntry.z);
      } else {
        this.merchantGroup.remove(prevEntry.group);
      }
      this.layerRebuildCounts.merchantUpdates += 1;
      return { changed: true };
    }

    const merchantLoaded = this.assets.hasRealTemplate('merchant_wagon');
    if (!merchantLoaded) {
      this.requestAsyncBuildingModelRefresh('merchant_wagon');
    }
    if (
      this.merchantEntry &&
      this.merchantEntry.key === merchantKey &&
      this.merchantEntry.loaded === merchantLoaded &&
      !forceAll
    ) {
      return { changed: false };
    }

    const hadMerchantBefore = this.merchantEntry !== null;
    const prevInFlightArriveProgress =
      this.merchantEntry &&
      this.merchantEntry.key === merchantKey &&
      this.merchantEntry.arriveProgress < 1
        ? this.merchantEntry.arriveProgress
        : null;
    if (this.merchantEntry) {
      if (this.selectionKey === 'merchant') {
        this.selection.clear();
        this.selectionKey = '';
      }
      if (this.hoverKey === 'merchant') {
        this.hover.clear();
        this.hoverKey = '';
      }
      this.merchantGroup.remove(this.merchantEntry.group);
      this.proxyGroup.remove(this.merchantEntry.proxy);
      this.merchantEntry = null;
    }
    if (this.departingMerchant) {
      this.merchantGroup.remove(this.departingMerchant.group);
      this.departingMerchant = null;
    }

    const pos = getTravelingMerchantWorldPos(bounds, merchant.gateSide);
    const wy = evaluateTerrainElevation(state.ponds, pos.x, pos.z, bounds);
    const forwardX = Math.cos(pos.yaw);
    const forwardZ = -Math.sin(pos.yaw);
    const shouldAnimateArrival = this.hasBuiltStaticWorldOnce && !forceAll && !hadMerchantBefore;
    const startX = pos.x - forwardX * MERCHANT_APPROACH_DIST;
    const startZ = pos.z - forwardZ * MERCHANT_APPROACH_DIST;

    const wagon = this.assets.instantiate('merchant_wagon');
    routeSubtreeToDynamicShadow(wagon);
    wagon.position.set(pos.x, wy - 0.01, pos.z);
    wagon.rotation.y = pos.yaw;
    wagon.updateMatrixWorld(true);
    const lightSockets = this.assets.collectWorldLightSockets(
      'merchant_wagon',
      wagon.matrixWorld,
      4.2,
    );
    const rig = resolveMerchantWagonRig(wagon);
    const pick: NonNullable<WorldPickResult> = { kind: 'merchant' };
    wagon.userData.pick = pick;
    this.merchantGroup.add(wagon);

    const proxySX = merchant.gateSide === 'SW' ? 2.55 : 1.80;
    const proxySZ = merchant.gateSide === 'SW' ? 1.80 : 2.55;
    const proxy = this.createBoxProxy(pick, pos.x, wy + 0.88, pos.z, proxySX, 1.76, proxySZ);
    this.proxyGroup.add(proxy);

    const initialArriveProgress =
      prevInFlightArriveProgress !== null
        ? prevInFlightArriveProgress
        : shouldAnimateArrival
          ? 0
          : 1;

    const entry: ManagedMerchantEntry = {
      key: merchantKey,
      loaded: merchantLoaded,
      gateSide: merchant.gateSide,
      bounds,
      x: pos.x,
      y: wy - 0.01,
      z: pos.z,
      yaw: pos.yaw,
      forwardX,
      forwardZ,
      group: wagon,
      rig,
      proxy,
      magnetCandidate: {
        pick,
        x: pos.x,
        y: wy + 0.85,
        z: pos.z,
        radius: 1.25,
        isSmallProp: false,
      },
      lightSockets,
      arriveProgress: initialArriveProgress,
      startX,
      startZ,
      lastWheelDist: initialArriveProgress >= 1 ? MERCHANT_APPROACH_DIST : 0,
      nextDustDist: 0.8,
      emittedBrakeDust: initialArriveProgress >= 1,
    };
    this.merchantEntry = entry;
    this.applyMerchantArrivalPose(entry, initialArriveProgress, false);
    if (shouldAnimateArrival) {
      this.worldEventCallbacks.onMerchantArriving?.(pos.x, pos.z);
    }
    this.layerRebuildCounts.merchantUpdates += 1;
    return { changed: true };
  }

  private applyMerchantArrivalPose(
    entry: ManagedMerchantEntry,
    rawProgress: number,
    emitDust: boolean,
  ): void {
    const t = Math.max(0, Math.min(1, rawProgress));
    const ponds = this.currentState?.ponds ?? [];
    const rig = entry.rig;

    // Phase 1 (`0.00 -> 0.80`): Roll forward along the perimeter road & brake smoothly at gate
    const rollT = Math.min(1, t / 0.80);
    const ease = 1 - Math.pow(1 - rollT, 2.6);
    const dist = MERCHANT_APPROACH_DIST * ease;
    entry.lastWheelDist = dist;

    const wx = entry.startX + entry.forwardX * dist;
    const wz = entry.startZ + entry.forwardZ * dist;
    const wy =
      rollT >= 1
        ? entry.y
        : evaluateTerrainElevation(ponds, wx, wz, entry.bounds) - 0.01;

    const entryScale = t >= 0.14 ? 1 : 0.86 + 0.14 * (t / 0.14);
    entry.group.position.set(wx, wy, wz);
    entry.group.scale.setScalar(entryScale);
    entry.proxy.position.set(wx, wy + 0.89, wz);
    entry.magnetCandidate.x = wx;
    entry.magnetCandidate.y = wy + 0.86;
    entry.magnetCandidate.z = wz;

    // Spoked wheels roll forward without ground slip (`rotation.z = -dist / wheel_r`)
    const wheelAngle = -dist / MERCHANT_WHEEL_RADIUS;
    if (rig.wheelFront) rig.wheelFront.rotation.z = wheelAngle;
    if (rig.wheelRear) rig.wheelRear.rotation.z = wheelAngle;

    // Hitch shafts stay lifted horizontal while rolling, then lower onto the grass at stop (`0.72 -> 0.90`)
    if (rig.hitchShafts) {
      const lowerT = Math.max(0, Math.min(1, (t - 0.72) / 0.18));
      const smoothLower = lowerT * lowerT * (3 - 2 * lowerT);
      rig.hitchShafts.rotation.z = MERCHANT_HITCH_LIFT_RAD * (1 - smoothLower);
    }

    // Chassis spring sway over turf + subtle forward brake dip (`0.66 -> 0.88`)
    if (rig.body) {
      if (t >= 0.96) {
        rig.body.position.set(0, 0, 0);
        rig.body.rotation.set(0, 0, 0);
      } else {
        const rollingDamp = Math.max(0, 1 - rollT * 0.82);
        const rollX = Math.sin(dist * 2.35) * 0.032 * rollingDamp;
        const bobY = Math.abs(Math.sin(dist * 3.8)) * 0.024 * rollingDamp;
        const brakePhase = Math.max(0, Math.min(1, (t - 0.66) / 0.22));
        const brakePitch = -0.052 * Math.sin(brakePhase * Math.PI);
        rig.body.rotation.set(rollX, 0, brakePitch);
        rig.body.position.set(-MERCHANT_WHEEL_RADIUS * Math.sin(brakePitch), bobY, 0);
      }
    }

    // Phase 2 (`0.80 -> 1.00`): Unpack grounded oak trade barrel & plump seed sack beside counter!
    if (rig.stallDisplay) {
      if (t <= 0.80) {
        rig.stallDisplay.visible = false;
        rig.stallDisplay.scale.set(0.001, 0.001, 0.001);
      } else if (t >= 1) {
        rig.stallDisplay.visible = true;
        rig.stallDisplay.scale.set(1, 1, 1);
      } else {
        const s = (t - 0.80) / 0.20;
        const c1 = 1.9;
        const c3 = c1 + 1;
        const u = s - 1;
        const pop = Math.max(0.02, 1 + c3 * u * u * u + c1 * u * u);
        const xz = Math.max(0.02, pop * (1.06 - 0.06 * s));
        rig.stallDisplay.visible = true;
        rig.stallDisplay.scale.set(xz, pop, xz);
      }
    }

    if (emitDust) {
      if (rollT < 0.96 && dist >= entry.nextDustDist) {
        entry.nextDustDist = dist + 1.65;
        this.vfx.emitPlacementDust(
          wx - entry.forwardX * 0.72,
          wy + 0.02,
          wz - entry.forwardZ * 0.72,
          0.48,
        );
      }
      if (t >= 0.80 && !entry.emittedBrakeDust) {
        entry.emittedBrakeDust = true;
        this.vfx.emitPlacementDust(entry.x, entry.y + 0.02, entry.z, 0.82);
      }
    }
    if (this.selectionKey === 'merchant' && this.currentState) {
      this.setSelectionHighlight({ kind: 'merchant' }, false);
    }
  }

  private syncNatureFindsLayer(
    state: TownState,
    bounds: ReturnType<typeof computeMapMicroBounds>,
    forceAll: boolean,
  ): { readonly changed: boolean; readonly touchedKeys: Set<string> } {
    let changed = false;
    const touchedKeys = new Set<string>();
    const activeIds = new Set<string>();
    const finds = state.natureFinds ?? [];

    for (let i = 0; i < finds.length; i += 1) {
      const find = finds[i]!;
      activeIds.add(find.id);
      const modelId =
        find.kind === 'WILD_SEEDS'
          ? 'forage_berries'
          : find.kind === 'FALLEN_BRANCH'
            ? 'forage_branch'
            : 'forage_pebbles';
      const loaded = this.assets.hasRealTemplate(modelId);
      if (!loaded) {
        this.requestAsyncBuildingModelRefresh(modelId);
      }
      const existing = this.natureFindsMap.get(find.id);
      if (existing && existing.kind === find.kind && existing.loaded === loaded && !forceAll) {
        continue;
      }

      changed = true;
      this.layerRebuildCounts.natureFindUpdates += 1;
      const pick: NonNullable<WorldPickResult> = { kind: 'nature_find', findId: find.id };
      const findKey = pickKeyFor(pick);
      touchedKeys.add(findKey);

      if (existing) {
        if (this.selectionKey === findKey) {
          this.selection.clear();
          this.selectionKey = '';
        }
        if (this.hoverKey === findKey) {
          this.hover.clear();
          this.hoverKey = '';
        }
        this.natureFindsGroup.remove(existing.group);
        this.proxyGroup.remove(existing.proxy);
      }

      const mesh = this.assets.instantiate(modelId);
      const jx = (((find.variantSeed >>> 0) % 100) / 100 - 0.5) * 0.16;
      const jz = (((find.variantSeed >>> 8) % 100) / 100 - 0.5) * 0.16;
      const rotY = ((find.variantSeed >>> 16) % 8) * (Math.PI * 0.25);
      const baseScale = find.kind === 'WILD_SEEDS' ? 1.18 : find.kind === 'FALLEN_BRANCH' ? 1.22 : 1.18;
      const scaleJit = baseScale * (0.95 + (((find.variantSeed >>> 20) % 100) / 100) * 0.10);
      const wx = (find.microCol + 0.5) * CELL_WORLD_SIZE + jx;
      const wz = (find.microRow + 0.5) * CELL_WORLD_SIZE + jz;
      const wy = evaluateTerrainElevation(state.ponds, wx, wz, bounds);
      mesh.position.set(wx, wy - 0.01, wz);
      mesh.rotation.y = rotY;
      mesh.scale.setScalar(scaleJit);
      routeFoliageShadowLayers(mesh);
      mesh.userData.pick = pick;
      this.natureFindsGroup.add(mesh);

      const proxy = this.createCylProxy(pick, wx, wy, wz, 0.44, 0.58);
      this.proxyGroup.add(proxy);

      this.natureFindsMap.set(find.id, {
        findId: find.id,
        pickKey: findKey,
        kind: find.kind,
        modelId,
        loaded,
        x: wx,
        y: wy - 0.01,
        z: wz,
        group: mesh,
        proxy,
        magnetCandidate: {
          pick,
          x: wx,
          y: wy + 0.22,
          z: wz,
          radius: 0.40,
          isSmallProp: true,
        },
        occupiedCells: [`${find.microRow}_${find.microCol}`],
        glintTimer: 0.7 + (((find.variantSeed >>> 4) % 100) / 100) * 1.9,
      });
    }

    for (const [id, entry] of this.natureFindsMap) {
      if (activeIds.has(id)) continue;
      changed = true;
      this.layerRebuildCounts.natureFindUpdates += 1;
      touchedKeys.add(entry.pickKey);
      if (this.selectionKey === entry.pickKey) {
        this.selection.clear();
        this.selectionKey = '';
      }
      if (this.hoverKey === entry.pickKey) {
        this.hover.clear();
        this.hoverKey = '';
      }
      this.natureFindsGroup.remove(entry.group);
      this.proxyGroup.remove(entry.proxy);
      this.natureFindsMap.delete(id);
    }

    return { changed, touchedKeys };
  }

  private syncAdaptiveMeadowZones(
    state: TownState,
    bounds: ReturnType<typeof computeMapMicroBounds>,
    forceRebuild = false,
  ): void {
    if (this.adaptiveTerrainSystem.group.parent !== this.flatRoadsGroup) {
      this.flatRoadsGroup.add(this.adaptiveTerrainSystem.group);
    }
    const terrainHeightAt =
      state.ponds.length > 0
        ? (wx: number, wz: number) => evaluateTerrainElevation(state.ponds, wx, wz, bounds)
        : undefined;
    this.adaptiveTerrainSystem.syncFromTownState(state, forceRebuild, terrainHeightAt);
  }

  private rebuildFlatRoadsLayer(
    state: TownState,
    bounds: ReturnType<typeof computeMapMicroBounds>,
    forceRebuild = false,
  ): void {
    this.flatRoadOccupiedCells = [];
    this.flatRoadMagnetCandidates = [];

    if (this.roadRibbonSystem.group.parent !== this.flatRoadsGroup) {
      this.flatRoadsGroup.add(this.roadRibbonSystem.group);
    }
    this.roadRibbonSystem.sync(state, forceRebuild);

    const hasPonds = state.ponds.length > 0;
    for (const [key, pathType] of Object.entries(state.paths)) {
      if (pathType !== 'DIRT_PATH' && pathType !== 'COBBLE_PATH') continue;
      const sep = key.indexOf('_');
      if (sep <= 0) continue;
      const mr = Number(key.slice(0, sep));
      const mc = Number(key.slice(sep + 1));
      if (!Number.isFinite(mr) || !Number.isFinite(mc)) continue;

      const span = isTwoByTwoPathType(pathType) ? 2 : 1;
      for (let dr = 0; dr < span; dr += 1) {
        for (let dc = 0; dc < span; dc += 1) {
          this.flatRoadOccupiedCells.push(`${mr + dr}_${mc + dc}`);
        }
      }
      const cxWorld = (mc + span * 0.5) * CELL_WORLD_SIZE;
      const czWorld = (mr + span * 0.5) * CELL_WORLD_SIZE;
      const elev = hasPonds
        ? evaluateTerrainElevation(state.ponds, cxWorld, czWorld, bounds)
        : 0;
      this.flatRoadMagnetCandidates.push({
        pick: { kind: 'path', microRow: mr, microCol: mc, pathType },
        x: cxWorld,
        y: elev + 0.08,
        z: czWorld,
        radius: CELL_WORLD_SIZE * span * 0.46,
        isSmallProp: true,
      });
    }
  }

  private rebuildPathConstructsLayer(
    state: TownState,
    bounds: ReturnType<typeof computeMapMicroBounds>,
    forceRebuild = false,
  ): { readonly lightsChanged: boolean } {
    this.disposeInstancedMeshList(this.pathConstructsGroup, this.pathConstructInstancedMeshes);

    if (forceRebuild) {
      for (const entry of this.managedPathConstructs.values()) {
        this.pathConstructsGroup.remove(entry.group);
        if (entry.proxy) this.proxyGroup.remove(entry.proxy);
      }
      this.managedPathConstructs.clear();
      for (const entry of this.instancedConstructProxies.values()) {
        this.proxyGroup.remove(entry.proxy);
      }
      this.instancedConstructProxies.clear();
    }

    this.pathConstructStandIns.clear();
    this.pathConstructMagnetCandidates = [];
    this.pathConstructOccupiedCells = [];

    const activeInstancedKeys = new Set<string>();
    const activeManagedKeys = new Set<string>();
    const buckets = new Map<string, QueuedBatchBucket>();
    const tmpSocketVec = new THREE.Vector3();
    const hasPonds = state.ponds.length > 0;
    const dirs: readonly [number, number, number][] = [
      [0, 1, 0],
      [0, -1, Math.PI],
      [1, 0, -Math.PI * 0.5],
      [-1, 0, Math.PI * 0.5],
    ];

    for (const [key, pathType] of Object.entries(state.paths)) {
      if (pathType === 'DIRT_PATH' || pathType === 'COBBLE_PATH') continue;
      const sep = key.indexOf('_');
      if (sep <= 0) continue;
      const mr = Number(key.slice(0, sep));
      const mc = Number(key.slice(sep + 1));
      if (!Number.isFinite(mr) || !Number.isFinite(mc)) continue;

      const rotated =
        isTwoByOnePathType(pathType) && Boolean(state.pathRotations?.[key]);
      const pfw = pathFootprintWidth(pathType, rotated);
      const pfh = pathFootprintHeight(pathType, rotated);
      for (let dr = 0; dr < pfh; dr += 1) {
        for (let dc = 0; dc < pfw; dc += 1) {
          this.pathConstructOccupiedCells.push(`${mr + dr}_${mc + dc}`);
        }
      }

      const cxWorld = (mc + pfw * 0.5) * CELL_WORLD_SIZE;
      const czWorld = (mr + pfh * 0.5) * CELL_WORLD_SIZE;
      const elev = hasPonds
        ? evaluateTerrainElevation(state.ponds, cxWorld, czWorld, bounds)
        : 0;
      const pathPick: NonNullable<WorldPickResult> = {
        kind: 'path',
        microRow: mr,
        microCol: mc,
        pathType,
      };
      const pathKey = pickKeyFor(pathPick);
      const constructH = PATH_CONSTRUCT_PROXY_HEIGHT[pathType];

      if (
        pathType === 'WOOD_FENCE' ||
        pathType === 'STONE_WALL' ||
        pathType === 'TRIMMED_HEDGE'
      ) {
        activeInstancedKeys.add(pathKey);
        const isWood = pathType === 'WOOD_FENCE';
        const isHedge = pathType === 'TRIMMED_HEDGE';
        const postId = isWood
          ? 'wood_fence'
          : isHedge
            ? 'trimmed_hedge'
            : 'stone_wall';
        const armId = isWood
          ? 'wood_fence_arm'
          : isHedge
            ? 'trimmed_hedge_arm'
            : 'stone_wall_arm';
        const armHeightStagger = ((mr + mc) & 1) * 0.002;
        const px = cxWorld;
        const pz = czWorld;
        const connectedArms: { readonly rotY: number; readonly scaleX: number }[] = [];
        const kinds = dirs.map(([dr, dc]) =>
          getWallConnectionKind(state, mr + dr, mc + dc, undefined, undefined, pathType),
        );
        for (let di = 0; di < dirs.length; di += 1) {
          const kind = kinds[di]!;
          if (kind === 'none') continue;
          const [dr, dc, rotY] = dirs[di]!;
          const nbPath = kind === 'path' ? getPathAt(state, mr + dr, mc + dc) : undefined;
          const isGateNeighbor =
            nbPath === 'WOOD_GATE' ||
            nbPath === 'STONE_GATE' ||
            nbPath === 'STONE_ARCH_GATE';
          // Player-to-player meets halfway at 0.255u (`sx=1.0`); gate posts sit at `±0.39u` (0.36u from
          // adjacent wall center -> `0.38 / 0.255`); building sockets & south outer border sit 0.50u away!
          const scaleX =
            isWood && (kind === 'building' || kind === 'border')
              ? 0.50 / 0.255
              : (isWood || pathType === 'STONE_WALL') && isGateNeighbor
                ? 0.38 / 0.255
                : 1.0;
          connectedArms.push({ rotY, scaleX });
        }

        // Exact 1.0u post/pier spacing on straight wooden fence & mossy cobblestone wall runs:
        // keep posts/piers at corners, terminals, T-junctions, and every 1.0u along straight spans.
        const [kE, kW, kS, kN] = kinds;
        const isStraightRun =
          (kE === 'path' && kW === 'path' && kN === 'none' && kS === 'none') ||
          (kN === 'path' && kS === 'path' && kE === 'none' && kW === 'none');
        const usesPierRhythm = isWood || pathType === 'STONE_WALL';
        const showPost = !usesPierRhythm || !isStraightRun || ((mr + mc) & 1) === 0;
        // Solid 2x2 interior quad fill for full-bounds Trimmed Hedges (zero center dimple on 2x2+ blocks!)
        const hasHedgeQuadFill =
          isHedge &&
          kE === 'path' &&
          kS === 'path' &&
          getPathAt(state, mr + 1, mc + 1) === 'TRIMMED_HEDGE';

        this.pathConstructStandIns.set(pathKey, {
          x: px,
          y: elev,
          z: pz,
          instanceRefs: [],
          createStandIn: () => {
            const postGroup = new THREE.Group();
            postGroup.position.set(px, elev, pz);
            if (showPost) {
              const post = this.assets.instantiate(postId);
              postGroup.add(post);
            }
            for (const { rotY, scaleX } of connectedArms) {
              const arm = this.assets.instantiate(armId);
              arm.rotation.y = rotY;
              arm.scale.set(scaleX, 1, 1);
              arm.position.y = armHeightStagger;
              postGroup.add(arm);
            }
            if (hasHedgeQuadFill) {
              const quadFill = this.assets.instantiate(postId);
              quadFill.position.set(CELL_WORLD_SIZE * 0.5, -0.001, CELL_WORLD_SIZE * 0.5);
              postGroup.add(quadFill);
            }
            if (isHedge) {
              routeFoliageShadowLayers(postGroup);
            }
            return postGroup;
          },
        });
        if (showPost) {
          this.queueInstancedAssetInto(buckets, postId, px, elev, pz, 0, 1, 1, 1, {
            ownerKey: pathKey,
          });
        }
        if (hasHedgeQuadFill) {
          this.queueInstancedAssetInto(
            buckets,
            postId,
            px + CELL_WORLD_SIZE * 0.5,
            elev - 0.001,
            pz + CELL_WORLD_SIZE * 0.5,
            0,
            1,
            1,
            1,
            { ownerKey: pathKey },
          );
        }
        for (const { rotY, scaleX } of connectedArms) {
          this.queueInstancedAssetInto(
            buckets,
            armId,
            px,
            elev + armHeightStagger,
            pz,
            rotY,
            scaleX,
            1,
            1,
            { ownerKey: pathKey },
          );
        }

        if (constructH !== undefined) {
          const proxySig = `${pathType}:${mr}:${mc}:${elev.toFixed(3)}`;
          const prevProxy = this.instancedConstructProxies.get(pathKey);
          if (!prevProxy || prevProxy.sig !== proxySig) {
            if (prevProxy) this.proxyGroup.remove(prevProxy.proxy);
            const proxy = this.createBoxProxy(
              pathPick,
              cxWorld,
              elev + constructH * 0.5,
              czWorld,
              pfw * CELL_WORLD_SIZE * 0.9,
              constructH,
              pfh * CELL_WORLD_SIZE * 0.9,
            );
            this.proxyGroup.add(proxy);
            this.instancedConstructProxies.set(pathKey, { sig: proxySig, proxy });
          }
        }
        this.pathConstructMagnetCandidates.push({
          pick: pathPick,
          x: cxWorld,
          y: elev + (constructH !== undefined ? constructH * 0.45 : 0.08),
          z: czWorld,
          radius: Math.max(pfw, pfh) * CELL_WORLD_SIZE * 0.46,
          isSmallProp: true,
        });
      } else {
        activeManagedKeys.add(pathKey);
        let effRot = rotated;
        if (pathType === 'WOOD_GATE' || pathType === 'STONE_GATE' || pathType === 'STONE_ARCH_GATE') {
          const connN = doesWallConnectTo(state, mr - 1, mc);
          const connS = doesWallConnectTo(state, mr + 1, mc);
          const connE = doesWallConnectTo(state, mr, mc + 1);
          const connW = doesWallConnectTo(state, mr, mc - 1);
          effRot = rotated || ((connN || connS) && !(connE || connW));
        }
        const sig = `${pathType}:${mr}:${mc}:${effRot ? 1 : 0}:${elev.toFixed(3)}`;
        let entry = this.managedPathConstructs.get(pathKey);
        if (!entry || entry.sig !== sig) {
          if (entry) {
            this.pathConstructsGroup.remove(entry.group);
            if (entry.proxy) this.proxyGroup.remove(entry.proxy);
          }
          const built = this.v2Kit.buildPathOrDecor(pathType, state, mr, mc, this.assets, rotated);
          built.group.position.set(cxWorld, elev, czWorld);
          built.group.updateMatrixWorld(true);
          routeFoliageShadowLayers(built.group);
          this.pathConstructsGroup.add(built.group);

          const flameEntry: TorchFlameEntry | null = built.flameNode
            ? { node: built.flameNode, phase: mr * 1.13 + mc * 0.77 }
            : null;
          const lightSockets: RegisteredLightSocket[] = [];
          if (PATH_DEFINITIONS[pathType].emitsNightLight) {
            for (let si = 0; si < built.sockets.length; si += 1) {
              const s = built.sockets[si]!;
              tmpSocketVec.copy(s.localPosition).applyMatrix4(built.group.matrixWorld);
              lightSockets.push({
                x: tmpSocketVec.x,
                y: tmpSocketVec.y,
                z: tmpSocketVec.z,
                radius: s.radius,
                kind: s.kind,
                phase: mr * 0.9 + mc * 1.1 + si,
                priority: 0,
              });
            }
          }

          let proxy: THREE.Mesh | null = null;
          if (constructH !== undefined) {
            proxy = this.createBoxProxy(
              pathPick,
              cxWorld,
              elev + constructH * 0.5,
              czWorld,
              pfw * CELL_WORLD_SIZE * 0.9,
              constructH,
              pfh * CELL_WORLD_SIZE * 0.9,
            );
            this.proxyGroup.add(proxy);
          }

          const magnetCandidate: MagnetCandidate = {
            pick: pathPick,
            x: cxWorld,
            y: elev + (constructH !== undefined ? constructH * 0.45 : 0.08),
            z: czWorld,
            radius: Math.max(pfw, pfh) * CELL_WORLD_SIZE * 0.46,
            isSmallProp: true,
          };

          entry = {
            pathKey,
            sig,
            group: built.group,
            proxy,
            flameEntry,
            lightSockets,
            magnetCandidate,
            lightSig: lightSockets.length > 0 ? sig : '',
          };
          this.managedPathConstructs.set(pathKey, entry);
        }
        this.pathConstructMagnetCandidates.push(entry.magnetCandidate);
      }
    }

    // Prune deleted instanced proxies & non-instanced constructs cleanly
    for (const [pk, entry] of this.instancedConstructProxies) {
      if (!activeInstancedKeys.has(pk)) {
        this.proxyGroup.remove(entry.proxy);
        this.instancedConstructProxies.delete(pk);
      }
    }
    for (const [pk, entry] of this.managedPathConstructs) {
      if (!activeManagedKeys.has(pk)) {
        this.pathConstructsGroup.remove(entry.group);
        if (entry.proxy) this.proxyGroup.remove(entry.proxy);
        this.managedPathConstructs.delete(pk);
      }
    }

    // Refresh compact flat derived lists from retained maps
    this.pathConstructProxies.length = 0;
    this.pathConstructObjects.clear();
    this.pathConstructLightSockets = [];
    this.torchFlames = [];
    const lightSigParts: string[] = [];

    for (const entry of this.instancedConstructProxies.values()) {
      this.pathConstructProxies.push(entry.proxy);
    }
    for (const entry of this.managedPathConstructs.values()) {
      this.pathConstructObjects.set(entry.pathKey, entry.group);
      if (entry.proxy) this.pathConstructProxies.push(entry.proxy);
      if (entry.flameEntry) this.torchFlames.push(entry.flameEntry);
      if (entry.lightSockets.length > 0) {
        for (let i = 0; i < entry.lightSockets.length; i += 1) {
          this.pathConstructLightSockets.push(entry.lightSockets[i]!);
        }
        lightSigParts.push(entry.lightSig);
      }
    }

    lightSigParts.sort();
    const nextLightSig = lightSigParts.join('|');
    const lightsChanged = forceRebuild || nextLightSig !== this.lastPathConstructLightSig;
    this.lastPathConstructLightSig = nextLightSig;

    this.flushInstancedBatchesInto(
      buckets,
      this.pathConstructsGroup,
      this.pathConstructInstancedMeshes,
      { standInMap: this.pathConstructStandIns },
    );

    return { lightsChanged };
  }

  private rebuildPlazaLanternsLayer(
    state: TownState,
    bounds: ReturnType<typeof computeMapMicroBounds>,
    lanternSpotsOverride?: readonly GridCoord[],
  ): void {
    this.disposeInstancedMeshList(this.plazaLanternsGroup, this.plazaLanternInstancedMeshes);
    this.plazaLanternLightSockets = [];
    this.plazaLanternOccupiedCells = [];

    const thBuilding = state.tiles.find((t) => t.building?.type === 'TOWN_HALL')?.building;
    const defaultLanterns: GridCoord[] =
      thBuilding && thBuilding.level >= 5 && thBuilding.microRow === 40 && thBuilding.microCol === 40
        ? [
            { row: 50, col: 40 },
            { row: 50, col: 48 },
          ]
        : [];
    const lanternSpots = lanternSpotsOverride ?? defaultLanterns;
    if (lanternSpots.length === 0) return;

    const buckets = new Map<string, QueuedBatchBucket>();
    for (let i = 0; i < lanternSpots.length; i += 1) {
      const spot = lanternSpots[i]!;
      if (isCellOccupiedByBuilding(state, spot.row, spot.col)) continue;
      if (getWildTreeAtMicro(state, spot.row, spot.col)) continue;
      if (getPondAtMicro(state, spot.row, spot.col)) continue;
      if (getResolvedPathAt(state, spot.row, spot.col)) continue;

      this.plazaLanternOccupiedCells.push(`${spot.row}_${spot.col}`);
      const lx = (spot.col + 0.5) * CELL_WORLD_SIZE;
      const lz = (spot.row + 0.5) * CELL_WORLD_SIZE;
      const ly = evaluateTerrainElevation(state.ponds, lx, lz, bounds);
      const rotY = i % 2 === 0 ? 0 : Math.PI * 0.5;
      this.queueInstancedAssetInto(buckets, 'lantern_post', lx, ly, lz, rotY, 1, 1, 1);

      TMP_BATCH_POS.set(lx, ly, lz);
      TMP_BATCH_EULER.set(0, rotY, 0);
      TMP_BATCH_QUAT.setFromEuler(TMP_BATCH_EULER);
      TMP_BATCH_SCALE.set(1, 1, 1);
      TMP_BATCH_WORLD.compose(TMP_BATCH_POS, TMP_BATCH_QUAT, TMP_BATCH_SCALE);
      this.plazaLanternLightSockets.push(
        ...this.assets.collectWorldLightSockets('lantern_post', TMP_BATCH_WORLD, i * 2.1),
      );
    }

    this.flushInstancedBatchesInto(
      buckets,
      this.plazaLanternsGroup,
      this.plazaLanternInstancedMeshes,
    );
  }

  private rebuildFloraAndTuftsBaseLayer(
    state: TownState,
    bounds: ReturnType<typeof computeMapMicroBounds>,
  ): void {
    this.disposeInstancedMeshList(this.meadowFloraGroup, this.meadowFloraInstancedMeshes);
    this.floraSlotsByCell.clear();
    this.hiddenFloraCells.clear();

    if (this.tuftInstMesh) {
      this.meadowFloraGroup.remove(this.tuftInstMesh);
      this.tuftInstMesh.dispose();
      this.tuftInstMesh = null;
    }
    if (this.tuftGeo) {
      this.tuftGeo.dispose();
      this.tuftGeo = null;
    }
    if (this.tuftMat) {
      this.tuftMat.dispose();
      this.tuftMat = null;
    }
    this.tuftBaseMatrices = [];
    this.tuftIndicesByCell.clear();
    this.hiddenTuftCells.clear();
    this.maxTuftCount = 0;

    // 1. Pond reeds, lily pads & sparse clustered meadow wildflowers/ferns (base built once per terrain/TH!)
    const floraBuckets = new Map<string, QueuedBatchBucket>();
    this.populatePondAndMeadowFloraInto(state, bounds, floraBuckets);
    this.flushInstancedBatchesInto(
      floraBuckets,
      this.meadowFloraGroup,
      this.meadowFloraInstancedMeshes,
      { cellRefsMap: this.floraSlotsByCell },
    );

    // 2. Base Instanced Meadow Grass Tufts (masking handled in-place via `patchFloraAndTuftsOccupancy`!)
    this.buildBaseInstancedGrassTufts(state, bounds);
  }

  private patchFloraAndTuftsOccupancy(): void {
    const occupied = new Set<string>();
    for (let i = 0; i < this.rimOccupiedCells.length; i += 1) occupied.add(this.rimOccupiedCells[i]!);
    for (let i = 0; i < this.flatRoadOccupiedCells.length; i += 1) occupied.add(this.flatRoadOccupiedCells[i]!);
    for (let i = 0; i < this.pathConstructOccupiedCells.length; i += 1) occupied.add(this.pathConstructOccupiedCells[i]!);
    for (let i = 0; i < this.plazaLanternOccupiedCells.length; i += 1) occupied.add(this.plazaLanternOccupiedCells[i]!);
    for (const entry of this.buildingsMap.values()) {
      for (let i = 0; i < entry.occupiedCells.length; i += 1) occupied.add(entry.occupiedCells[i]!);
    }
    for (const entry of this.wildTreeEntries.values()) {
      for (let i = 0; i < entry.occupiedCells.length; i += 1) occupied.add(entry.occupiedCells[i]!);
    }
    for (const entry of this.obstaclesMap.values()) {
      for (let i = 0; i < entry.occupiedCells.length; i += 1) occupied.add(entry.occupiedCells[i]!);
    }
    for (const entry of this.natureFindsMap.values()) {
      for (let i = 0; i < entry.occupiedCells.length; i += 1) occupied.add(entry.occupiedCells[i]!);
    }

    // Patch meadow grass tufts strictly for cells whose occupancy flipped
    if (this.tuftInstMesh) {
      let tuftsDirty = false;
      for (const cellKey of this.hiddenTuftCells) {
        if (!occupied.has(cellKey)) {
          const indices = this.tuftIndicesByCell.get(cellKey);
          if (indices) {
            for (let i = 0; i < indices.length; i += 1) {
              const idx = indices[i]!;
              this.tuftInstMesh.setMatrixAt(idx, this.tuftBaseMatrices[idx]!);
            }
            tuftsDirty = true;
          }
          this.hiddenTuftCells.delete(cellKey);
        }
      }
      for (const cellKey of occupied) {
        if (this.hiddenTuftCells.has(cellKey)) continue;
        const indices = this.tuftIndicesByCell.get(cellKey);
        if (indices) {
          for (let i = 0; i < indices.length; i += 1) {
            this.tuftInstMesh.setMatrixAt(indices[i]!, ZERO_SCALE_MATRIX);
          }
          this.hiddenTuftCells.add(cellKey);
          tuftsDirty = true;
        }
      }
      if (tuftsDirty) {
        this.tuftInstMesh.instanceMatrix.needsUpdate = true;
      }
    }

    // Patch pond reeds & meadow wildflowers/ferns in-place
    const dirtyFloraMeshes = new Set<THREE.InstancedMesh>();
    for (const cellKey of this.hiddenFloraCells) {
      if (!occupied.has(cellKey)) {
        const refs = this.floraSlotsByCell.get(cellKey);
        if (refs) {
          for (let i = 0; i < refs.length; i += 1) {
            const ref = refs[i]!;
            ref.mesh.setMatrixAt(ref.index, ref.matrix);
            dirtyFloraMeshes.add(ref.mesh);
          }
        }
        this.hiddenFloraCells.delete(cellKey);
      }
    }
    for (const cellKey of occupied) {
      if (this.hiddenFloraCells.has(cellKey)) continue;
      const refs = this.floraSlotsByCell.get(cellKey);
      if (refs) {
        for (let i = 0; i < refs.length; i += 1) {
          const ref = refs[i]!;
          ref.mesh.setMatrixAt(ref.index, ZERO_SCALE_MATRIX);
          dirtyFloraMeshes.add(ref.mesh);
        }
        this.hiddenFloraCells.add(cellKey);
      }
    }
    for (const m of dirtyFloraMeshes) {
      m.instanceMatrix.needsUpdate = true;
    }
  }

  private refreshDerivedRegistries(refreshLights: boolean): void {
    this.pickProxies = [];
    this.magnetCandidates = [];
    this.objectByPickKey.clear();
    this.deferredStandIns.clear();
    this.pickCenterByKey.clear();
    this.proxyRadiusByKey.clear();
    this.buildingRooftopHeights.clear();
    this.treeTopHeights.clear();

    for (let i = 0; i < this.pondProxies.length; i += 1) {
      this.pickProxies.push(this.pondProxies[i]!);
    }

    for (let i = 0; i < this.rimProxies.length; i += 1) {
      this.pickProxies.push(this.rimProxies[i]!);
    }
    for (const [k, v] of this.rimDeferredStandIns) this.deferredStandIns.set(k, v);
    for (const [k, v] of this.rimPickCenters) this.pickCenterByKey.set(k, v);

    for (const entry of this.buildingsMap.values()) {
      this.pickProxies.push(entry.proxy);
      this.objectByPickKey.set(entry.pickKey, entry.group);
      this.buildingRooftopHeights.set(entry.buildingId, entry.rooftopHeight);
      this.magnetCandidates.push(entry.magnetCandidate);
    }

    for (const entry of this.wildTreeEntries.values()) {
      for (let i = 0; i < entry.proxies.length; i += 1) {
        this.pickProxies.push(entry.proxies[i]!);
      }
      this.deferredStandIns.set(entry.pickKey, entry.standInEntry);
      this.pickCenterByKey.set(entry.pickKey, { x: entry.x, y: entry.y, z: entry.z });
      this.proxyRadiusByKey.set(entry.pickKey, entry.proxyRadius);
      this.treeTopHeights.set(entry.treeId, entry.topHeight);
      this.magnetCandidates.push(entry.magnetCandidate);
    }

    for (const entry of this.obstaclesMap.values()) {
      this.pickProxies.push(entry.proxy);
      this.objectByPickKey.set(entry.pickKey, entry.group);
      this.pickCenterByKey.set(entry.pickKey, { x: entry.x, y: entry.y, z: entry.z });
      this.proxyRadiusByKey.set(entry.pickKey, entry.proxyRadius);
      this.magnetCandidates.push(entry.magnetCandidate);
    }

    if (this.merchantEntry) {
      this.pickProxies.push(this.merchantEntry.proxy);
      this.objectByPickKey.set('merchant', this.merchantEntry.group);
      this.pickCenterByKey.set('merchant', {
        x: this.merchantEntry.x,
        y: this.merchantEntry.y,
        z: this.merchantEntry.z,
      });
      this.magnetCandidates.push(this.merchantEntry.magnetCandidate);
    }

    for (const entry of this.natureFindsMap.values()) {
      this.pickProxies.push(entry.proxy);
      this.objectByPickKey.set(entry.pickKey, entry.group);
      this.pickCenterByKey.set(entry.pickKey, { x: entry.x, y: entry.y, z: entry.z });
      this.proxyRadiusByKey.set(entry.pickKey, 0.44);
      this.magnetCandidates.push(entry.magnetCandidate);
    }

    for (let i = 0; i < this.pathConstructProxies.length; i += 1) {
      this.pickProxies.push(this.pathConstructProxies[i]!);
    }
    for (const [k, v] of this.pathConstructObjects) this.objectByPickKey.set(k, v);
    for (const [k, v] of this.pathConstructStandIns) this.deferredStandIns.set(k, v);
    for (let i = 0; i < this.pathConstructMagnetCandidates.length; i += 1) {
      this.magnetCandidates.push(this.pathConstructMagnetCandidates[i]!);
    }
    for (let i = 0; i < this.flatRoadMagnetCandidates.length; i += 1) {
      this.magnetCandidates.push(this.flatRoadMagnetCandidates[i]!);
    }

    if (refreshLights) {
      const collectedLights: RegisteredLightSocket[] = [];
      for (const entry of this.buildingsMap.values()) {
        for (let i = 0; i < entry.lightSockets.length; i += 1) {
          collectedLights.push(entry.lightSockets[i]!);
        }
      }
      for (let i = 0; i < this.pathConstructLightSockets.length; i += 1) {
        collectedLights.push(this.pathConstructLightSockets[i]!);
      }
      for (let i = 0; i < this.plazaLanternLightSockets.length; i += 1) {
        collectedLights.push(this.plazaLanternLightSockets[i]!);
      }
      if (this.merchantEntry) {
        for (let i = 0; i < this.merchantEntry.lightSockets.length; i += 1) {
          collectedLights.push(this.merchantEntry.lightSockets[i]!);
        }
      }

      const camFocus = this.cameraController.target;
      this.lighting.setLightSockets(collectedLights, { x: camFocus.x, z: camFocus.z });
      this.villagers.setLanternPoints(
        collectedLights
          .filter((s) => s.kind === 'lantern' || s.kind === 'hearth')
          .map((s) => ({ x: s.x, z: s.z })),
      );
    }
  }

  private populateOuterRimWildernessInto(
    state: TownState,
    bounds: ReturnType<typeof computeMapMicroBounds>,
    buckets: Map<string, QueuedBatchBucket>,
  ): void {
    interface RimPropPlacement {
      readonly modelId: string;
      readonly wx: number;
      readonly wy: number;
      readonly wz: number;
      readonly rotY: number;
      readonly sx: number;
      readonly sy: number;
      readonly sz: number;
      readonly isFoliage: boolean;
    }

    for (const tile of state.tiles) {
      if (tile.building) continue;
      if (tile.terrain !== 'FOREST' && tile.terrain !== 'ROCK') continue;

      const baseC = tile.col * PLOT_WORLD_SIZE;
      const baseR = tile.row * PLOT_WORLD_SIZE;
      const pick: NonNullable<WorldPickResult> = {
        kind: 'rim_plot',
        row: tile.row,
        col: tile.col,
        terrain: tile.terrain,
      };
      const rimKey = pickKeyFor(pick);
      const plotProps: RimPropPlacement[] = [];

      const pushRimProp = (
        modelId: string,
        wx: number,
        wy: number,
        wz: number,
        rotY: number,
        sx: number,
        sy = sx,
        sz = sx,
        isFoliage = false,
      ): void => {
        plotProps.push({ modelId, wx, wy, wz, rotY, sx, sy, sz, isFoliage });
        this.queueInstancedAssetInto(buckets, modelId, wx, wy, wz, rotY, sx, sy, sz, {
          ownerKey: rimKey,
        });
        if (modelId.startsWith('tree_')) {
          const lb = this.assets.getTemplate(modelId)?.localBounds;
          if (lb && (lb.max.y - lb.min.y) * sy >= 2.4) {
            this.rimPerchPoints.push({ x: wx, y: wy + lb.max.y * sy - 0.12, z: wz });
          }
        }
      };

      const plotCenterX = baseC + PLOT_WORLD_SIZE * 0.5;
      const plotCenterZ = baseR + PLOT_WORLD_SIZE * 0.5;
      // Match rim building orientation (`0` on North Rim facing South `+Z`, `+PI/2` on West Rim
      // `col === 1 && row > 1` facing East `+X` into the meadow) so building a Logging Camp or
      // Stone Quarry carves out the exact trees/rock with zero 90° jump!
      const plotRotY = computeRimPlotRotationY(tile.row, tile.col);
      const cosR = Math.cos(plotRotY);
      const sinR = Math.sin(plotRotY);
      const rimLocalToWorld = (bx: number, by: number): { readonly wx: number; readonly wz: number } => {
        const lx = bx;
        const lz = -by;
        return {
          wx: plotCenterX + lx * cosR + lz * sinR,
          wz: plotCenterZ - lx * sinR + lz * cosR,
        };
      };
      const centerY = evaluateTerrainElevation(state.ponds, plotCenterX, plotCenterZ, bounds);
      // Camera-ray seam clearance on West Rim (`col === 1`): clamp NE-corner trees on `(row, 1)` to low
      // saplings when northern neighbor `(row - 1, 1)` has a building so its cabin & workyard stay 100% unobstructed.
      const northNeighborHasBuilding =
        tile.col === 1 &&
        tile.row > 2 &&
        Boolean(getTileAt(state, tile.row - 1, 1)?.building);

      if (tile.terrain === 'ROCK') {
        // Locked RM1 Rocky Mountain Forest: ONE cohesive sculpted stratified granite bedrock ridge
        // framed by 10 soil-rooted lush trees (strictly zero trees on top of rocks!).
        pushRimProp('rim_rock_base', plotCenterX, centerY, plotCenterZ, plotRotY, 1, 1, 1, false);
        for (let rr = 1; rr <= 4; rr += 1) {
          for (let cc = 1; cc <= 4; cc += 1) {
            this.rimOccupiedCells.push(
              `${Math.floor((baseR + rr * 0.9) / CELL_WORLD_SIZE)}_${Math.floor((baseC + cc * 0.9) / CELL_WORLD_SIZE)}`,
            );
          }
        }
        const rm1OuterTrees: readonly [string, number, number, number, number][] = [
          ['tree_pine_ancient', -2.04,  1.88, 1.56, 0.6],
          ['tree_pine_mature',  -1.08,  2.14, 1.38, 1.9],
          ['tree_pine_ancient',  1.26,  2.06, 1.52, 3.3],
          ['tree_pine_ancient',  2.06,  1.66, 1.56, 2.2],
          ['tree_pine_mature',  -2.08,  0.46, 1.38, 3.6],
          ['tree_pine_ancient',  2.08,  0.22, 1.44, 4.8],
          ['tree_oak_mature',   -1.98, -0.96, 1.24, 1.2],
          ['tree_pine_mature',   1.98, -1.04, 1.28, 2.9],
          ['tree_pine_young',   -1.66, -1.86, 1.04, 4.1],
          ['tree_oak_young',     1.64, -1.88, 0.98, 0.8],
        ];
        for (let i = 0; i < rm1OuterTrees.length; i += 1) {
          const [rawTid, bx, by, baseSc, baseYaw] = rm1OuterTrees[i]!;
          const jx = (deterministicUnit(baseC + i, baseR, 511) - 0.5) * 0.08;
          const jy = (deterministicUnit(baseC, baseR + i, 523) - 0.5) * 0.08;
          const { wx, wz } = rimLocalToWorld(bx + jx, by + jy);
          this.rimOccupiedCells.push(
            `${Math.floor(wz / CELL_WORLD_SIZE)}_${Math.floor(wx / CELL_WORLD_SIZE)}`,
          );
          const wy = evaluateTerrainElevation(state.ponds, wx, wz, bounds);
          let tid = rawTid;
          let sc = baseSc * (0.96 + deterministicUnit(baseC + i, baseR + i, 557) * 0.08);
          if (northNeighborHasBuilding && wx > baseC + 1.95 && wz < baseR + 2.45) {
            tid = rawTid.includes('pine') ? 'tree_pine_sapling' : 'tree_oak_sapling';
            sc = Math.min(sc, 0.72);
          }
          const yaw = plotRotY + baseYaw + deterministicUnit(baseC, baseR + i, 547) * 0.8;
          pushRimProp(tid, wx, wy - 0.05, wz, yaw, sc, sc, sc, true);
        }
      } else {
        // Locked DF1-B Deep Forest: Dappled Woodland Hollow & Root Bank with organic mossy
        // humus relief, half-buried nurse-log, buried woodland stones, painterly shrubs &
        // 13 multi-age mixed old-growth oaks & pines.
        pushRimProp('rim_forest_base', plotCenterX, centerY, plotCenterZ, plotRotY, 1, 1, 1, false);
        const df1bTrees: readonly [string, number, number, number, number][] = [
          // Standing outer old-growth perimeter
          ['tree_oak_ancient',  -1.88,  1.82, 1.64, 0.7],
          ['tree_pine_ancient', -0.44,  1.94, 1.74, 2.3],
          ['tree_oak_ancient',   1.02,  1.84, 1.60, 3.8],
          ['tree_pine_ancient',  1.96,  1.34, 1.56, 5.2],
          ['tree_pine_ancient', -1.96,  0.46, 1.58, 1.5],
          ['tree_oak_ancient',   1.84,  0.02, 1.50, 2.9],
          ['tree_pine_mature',  -1.86, -0.86, 1.42, 3.1],
          ['tree_oak_mature',    1.56, -1.24, 1.36, 1.2],
          // Interior harvestable timber stand
          ['tree_oak_ancient',  -0.82,  0.88, 1.48, 4.4],
          ['tree_pine_ancient',  0.68,  0.74, 1.52, 0.3],
          ['tree_pine_mature',   0.38, -0.58, 1.34, 4.7],
          ['tree_oak_young',    -1.36, -1.72, 1.12, 2.0],
          ['tree_pine_young',    0.94, -1.78, 1.04, 5.5],
        ];
        for (let i = 0; i < df1bTrees.length; i += 1) {
          const [rawTid, bx, by, baseSc, baseYaw] = df1bTrees[i]!;
          const jx = (deterministicUnit(baseC + i, baseR, 601) - 0.5) * 0.14;
          const jy = (deterministicUnit(baseC, baseR + i, 613) - 0.5) * 0.14;
          const { wx, wz } = rimLocalToWorld(bx + jx, by + jy);
          this.rimOccupiedCells.push(
            `${Math.floor(wz / CELL_WORLD_SIZE)}_${Math.floor(wx / CELL_WORLD_SIZE)}`,
          );
          const wy = evaluateTerrainElevation(state.ponds, wx, wz, bounds);
          let tid = rawTid;
          let sc = baseSc * (0.95 + deterministicUnit(baseC, baseR + i, 647) * 0.10);
          if (northNeighborHasBuilding && wx > baseC + 1.95 && wz < baseR + 2.45) {
            tid = rawTid.includes('pine') ? 'tree_pine_sapling' : 'tree_oak_sapling';
            sc = Math.min(sc, 0.72);
          }
          const yaw = plotRotY + baseYaw + deterministicUnit(baseC + i, baseR, 641) * 1.0;
          pushRimProp(tid, wx, wy - 0.05, wz, yaw, sc, sc, sc, true);
        }
      }

      const topY = RIM_TERRACE_ELEVATION + 2.6;
      const proxy = this.createBoxProxy(
        pick,
        plotCenterX,
        (topY - 0.2) * 0.5,
        plotCenterZ,
        PLOT_WORLD_SIZE - 0.1,
        topY + 0.2,
        PLOT_WORLD_SIZE - 0.1,
      );
      this.proxyGroup.add(proxy);
      this.rimProxies.push(proxy);
      this.rimPickCenters.set(rimKey, { x: plotCenterX, y: 0, z: plotCenterZ });
      const rowCopy = tile.row;
      const colCopy = tile.col;
      this.rimDeferredStandIns.set(rimKey, {
        x: plotCenterX,
        y: 0,
        z: plotCenterZ,
        instanceRefs: [],
        createStandIn: () => {
          const plotGroup = new THREE.Group();
          plotGroup.name = `RimPlot_${rowCopy}_${colCopy}`;
          plotGroup.position.set(plotCenterX, 0, plotCenterZ);
          for (const spec of plotProps) {
            const child = this.assets.instantiate(spec.modelId);
            child.position.set(spec.wx - plotCenterX, spec.wy, spec.wz - plotCenterZ);
            child.rotation.y = spec.rotY;
            child.scale.set(spec.sx, spec.sy, spec.sz);
            if (spec.isFoliage) routeFoliageShadowLayers(child);
            plotGroup.add(child);
          }
          return plotGroup;
        },
      });
    }
  }

  /**
   * Populates the surrounding 4-biome horizon (`-28u .. +116u` outside the playable `[5 .. max]` island):
   * - Outer beyond-rim trees within `10u` of playable bounds cast static cached shadows (`SHADOW_CASTER_LAYER`),
   *   avoiding expensive per-frame `FOLIAGE_SHADOW_LAYER` re-rasterization across ~1,300 distant canopies!
   * - Distant mist/horizon props (`> 10u` outside playable bounds) omit shadow casting cleanly.
   */
  private populateSurroundingBiomeSceneryInto(
    state: TownState,
    bounds: ReturnType<typeof computeMapMicroBounds>,
    buckets: Map<string, QueuedBatchBucket>,
  ): void {
    const { playMinX, playMaxX, playMinZ, playMaxZ, beltMinX, beltMinZ, beltMaxX, beltMaxZ } =
      computeDenseNorthForestBeltBounds(bounds);

    const fogBounds = { x: playMinX, y: playMaxX, z: playMinZ, w: playMaxZ };
    const playMidX = (playMinX + playMaxX) * 0.5;
    const playMidZ = (playMinZ + playMaxZ) * 0.5;
    const isOccludedBySolidMist = (wx: number, wz: number, reach = 2.4): boolean => {
      const innerX = Math.max(wx - reach, Math.min(wx + reach, playMidX));
      const innerZ = Math.max(wz - reach, Math.min(wz + reach, playMidZ));
      return evaluateAtmosphericMistFactor(innerX, innerZ, fogBounds) >= 0.985;
    };

    // Near-rim trees (< 0.78 mist) cast exact VBO-synchronized swaying shadows; deep-mist props skip shadows.
    const outerShadowMode = (wx: number, wz: number): BatchShadowMode =>
      evaluateAtmosphericMistFactor(wx, wz, fogBounds) < 0.78 ? 'default' : 'none';

    // 0. Dedicated Deep Old-Growth Beyond-Rim Forest Belt (pruning 100%-occluded deep-fog trees!)
    const denseNorthProps = collectDenseNorthForestBeltPlacements(state, bounds);
    for (let i = 0; i < denseNorthProps.length; i += 1) {
      const p = denseNorthProps[i]!;
      if (isOccludedBySolidMist(p.x, p.z, 2.5)) continue;
      this.queueInstancedAssetInto(buckets, p.modelId, p.x, p.y, p.z, p.yaw, p.sx, p.sy, p.sz, {
        shadowMode: outerShadowMode(p.x, p.z),
      });
    }

    const seMerchantPad = getTravelingMerchantWorldPos(bounds, 'SE');
    const swMerchantPad = getTravelingMerchantWorldPos(bounds, 'SW');

    const mountainTrees = [
      'tree_pine_ancient',
      'tree_pine_mature',
      'tree_oak_ancient',
      'tree_oak_mature',
      'tree_birch_mature',
    ] as const;
    const step = 4.5;
    let ix = 0;
    for (let bx = WORLD_EXTENT_MIN + 2; bx <= WORLD_EXTENT_MAX - 3; bx += step, ix += 1) {
      let iz = 0;
      for (let bz = WORLD_EXTENT_MIN + 2; bz <= WORLD_EXTENT_MAX - 3; bz += step, iz += 1) {
        const wx = bx + (deterministicUnit(ix, iz, 1409) - 0.5) * 3.1;
        const wz = bz + (deterministicUnit(ix, iz, 1423) - 0.5) * 3.1;

        if (
          wx >= playMinX - 0.4 &&
          wx <= playMaxX + 0.4 &&
          wz >= playMinZ - 0.4 &&
          wz <= playMaxZ + 0.4
        ) {
          continue;
        }
        if (isOccludedBySolidMist(wx, wz, 2.4)) {
          continue;
        }
        // Keep perimeter trader road lanes outside both South Gates clear for Seed Wagon arrival & departure
        if (
          (Math.abs(wx - seMerchantPad.x) < 2.25 && Math.abs(wz - seMerchantPad.z) < 13.5) ||
          (Math.abs(wz - swMerchantPad.z) < 2.25 && Math.abs(wx - swMerchantPad.x) < 13.5)
        ) {
          continue;
        }

        const wy = evaluateTerrainElevation(state.ponds, wx, wz, bounds);
        const w = evaluateSurroundingBiomeWeights(wx, wz);
        const roll = deterministicUnit(ix, iz, 1439);
        const yaw = deterministicUnit(ix, iz, 1451) * Math.PI * 2;
        const sMode = outerShadowMode(wx, wz);

        if (w.offshoreIsland > 0.35 && wy > 0.14) {
          if (roll < 0.38) {
            const tid = roll < 0.18 ? 'tree_pine_mature' : roll < 0.30 ? 'tree_oak_mature' : 'tree_birch_young';
            const sc = 1.05 + deterministicUnit(ix, iz, 1459) * 0.42;
            this.queueInstancedAssetInto(buckets, tid, wx, wy - 0.08, wz, yaw, sc, sc, sc, { shadowMode: 'none' });
          } else if (roll < 0.58) {
            const sc = 0.72 + deterministicUnit(ix, iz, 1471) * 0.48;
            this.queueInstancedAssetInto(buckets, 'rock_slab_b', wx, wy - 0.12, wz, yaw, sc, sc * 0.9, sc, { shadowMode: 'none' });
          }
          continue;
        }

        if (wy < -0.05) continue;

        if (
          (wx < playMinX - 0.35 || wz < playMinZ - 0.35) &&
          wx >= beltMinX - 0.6 &&
          wz >= beltMinZ - 0.6 &&
          wx <= beltMaxX + 0.6 &&
          wz <= beltMaxZ + 0.6 &&
          wy >= -0.05 &&
          w.offshoreIsland <= 0.2 &&
          w.coastal <= 0.5 &&
          w.canyon <= 0.5
        ) {
          continue;
        }

        if (w.mountainForest > 0.45 && (wx < playMinX - 0.4 || wz < playMinZ - 0.4)) {
          if (wy > 5.0) {
            if (roll < 0.44) {
              const sc = 0.95 + deterministicUnit(ix, iz, 1481) * 0.65;
              this.queueInstancedAssetInto(
                buckets,
                roll < 0.22 ? 'rock_slab_a' : 'rock_slab_b',
                wx,
                wy - 0.18,
                wz,
                yaw,
                sc * 1.1,
                sc * 0.95,
                sc,
                { shadowMode: sMode },
              );
            } else if (roll < 0.70) {
              const sc = 1.20 + deterministicUnit(ix, iz, 1487) * 0.38;
              this.queueInstancedAssetInto(buckets, 'tree_pine_mature', wx, wy - 0.10, wz, yaw, sc, sc, sc, { shadowMode: sMode });
            }
          } else if (roll < 0.74) {
            const tid = mountainTrees[Math.floor(roll * 17) % mountainTrees.length]!;
            const sc = 1.28 + deterministicUnit(ix, iz, 1493) * 0.50;
            this.queueInstancedAssetInto(buckets, tid, wx, wy - 0.10, wz, yaw, sc, sc, sc, { shadowMode: sMode });
          } else if (roll < 0.88) {
            const sc = 0.75 + deterministicUnit(ix, iz, 1499) * 0.40;
            this.queueInstancedAssetInto(
              buckets,
              roll < 0.81 ? 'rock_slab_b' : 'bush_fern',
              wx,
              wy - 0.08,
              wz,
              yaw,
              sc,
              sc,
              sc,
              { shadowMode: sMode },
            );
          }
          continue;
        }

        if (w.coastal > 0.42 && wx > playMaxX + 0.4 && wx < 72.5) {
          if (roll < 0.34) {
            const sc = 0.70 + deterministicUnit(ix, iz, 1511) * 0.55;
            this.queueInstancedAssetInto(
              buckets,
              roll < 0.18 ? 'rock_slab_b' : 'rock_slab_a',
              wx,
              wy - 0.12,
              wz,
              yaw,
              sc * 1.15,
              sc * 0.78,
              sc,
              { shadowMode: sMode },
            );
          } else if (roll < 0.52) {
            const sc = 0.96 + deterministicUnit(ix, iz, 1523) * 0.32;
            this.queueInstancedAssetInto(
              buckets,
              roll < 0.44 ? 'tree_pine_young' : 'tree_birch_young',
              wx,
              wy - 0.05,
              wz,
              yaw,
              sc,
              sc,
              sc,
              { shadowMode: sMode },
            );
          }
          continue;
        }

        if (w.canyon > 0.42 && wz > playMaxZ + 0.4) {
          if (roll < 0.40) {
            const sc = 0.76 + deterministicUnit(ix, iz, 1531) * 0.52;
            this.queueInstancedAssetInto(
              buckets,
              roll < 0.22 ? 'rock_slab_a' : 'rock_slab_b',
              wx,
              wy - 0.14,
              wz,
              yaw,
              sc * 1.2,
              sc * 0.85,
              sc,
              { shadowMode: sMode },
            );
          } else if (roll < 0.54) {
            const sc = 0.88 + deterministicUnit(ix, iz, 1543) * 0.28;
            this.queueInstancedAssetInto(
              buckets,
              roll < 0.47 ? 'bush_fern' : 'bush_berry',
              wx,
              wy - 0.03,
              wz,
              yaw,
              sc,
              sc,
              sc,
              { shadowMode: sMode },
            );
          }
          continue;
        }

        if (roll < 0.28 && wx < 70.0 && wz < 70.0) {
          const tid = roll < 0.12 ? 'tree_oak_young' : roll < 0.22 ? 'tree_birch_young' : 'tree_pine_young';
          const sc = 0.96 + deterministicUnit(ix, iz, 1553) * 0.28;
          this.queueInstancedAssetInto(buckets, tid, wx, wy - 0.05, wz, yaw, sc, sc, sc, { shadowMode: sMode });
        }
      }
    }
  }

  private populatePondAndMeadowFloraInto(
    state: TownState,
    _bounds: ReturnType<typeof computeMapMicroBounds>,
    buckets: Map<string, QueuedBatchBucket>,
  ): void {
    // Natural Pond Shoreline & Water Surface Dressing (asymmetric organic clusters scaled by tier!)
    for (let pIdx = 0; pIdx < state.ponds.length; pIdx += 1) {
      const pond = state.ponds[pIdx]!;
      if (pond.cells.length === 0) continue;

      const tier = inferPondSize(pond);
      const rawSeed =
        pond.shape?.shapeSeed ??
        (pond.cells[0]!.row * 7919 + pond.cells[0]!.col * 104729 + pIdx * 3571);
      // Well-mixed per-pond 32-bit hash so nearby ponds NEVER share identical cluster clock angles!
      const pSeed = (Math.imul(rawSeed ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(pIdx + 1, 0xc2b2ae35)) >>> 0;
      const u = (a: number, b: number): number =>
        deterministicUnit((pSeed + Math.imul(a, 2654435761)) | 0, (b * 101 + pIdx * 37) | 0, 7907);

      if (pond.shape) {
        const sh = pond.shape;
        const cosR = Math.cos(sh.rotation);
        const sinR = Math.sin(sh.rotation);
        const polarToWorld = (localAngle: number, radialFrac: number): [number, number] => {
          const rad = evaluatePondOrganicRadius(sh, localAngle) * radialFrac;
          const lx = Math.cos(localAngle) * rad;
          const lz = Math.sin(localAngle) * rad * sh.aspect;
          return [
            sh.centerX + lx * cosR - lz * sinR,
            sh.centerZ + lx * sinR + lz * cosR,
          ];
        };
        // Convert world compass angle into the pond's local frame so flora distributes independently of shape.rotation
        const worldAngleToLocal = (worldAng: number): number => worldAng - sh.rotation;

        // 1. Asymmetric Bank Focal Clusters (river boulders + tier-proportioned cattails + independent driftwood)
        // Leaving ~50-65% of the shoreline open sunny grass & pebbles for natural sightlines!
        const bankClusterCount =
          tier === 'LARGE'
            ? u(2, 11) < 0.6
              ? 4
              : 3
            : tier === 'MEDIUM'
              ? u(2, 13) < 0.55
                ? 3
                : 2
              : 2;
        const baseWorldAngle = u(1, 17) * Math.PI * 2;
        const bankWorldAngles: number[] = [];
        for (let k = 0; k < bankClusterCount; k += 1) {
          const arcStep = (Math.PI * 2) / bankClusterCount;
          // Irregular organic arc spacing so clusters never sit symmetrically across from each other
          const jitter = (u(10 + k, 23) - 0.5) * arcStep * 0.68;
          bankWorldAngles.push(baseWorldAngle + k * arcStep + jitter);
        }

        const rockScaleBase = tier === 'LARGE' ? 1.02 : tier === 'MEDIUM' ? 0.88 : 0.72;
        const reedScaleMin = tier === 'LARGE' ? 0.84 : tier === 'MEDIUM' ? 0.70 : 0.54;
        const reedScaleSpan = tier === 'LARGE' ? 0.24 : tier === 'MEDIUM' ? 0.22 : 0.18;

        for (let k = 0; k < bankWorldAngles.length; k += 1) {
          const worldAng = bankWorldAngles[k]!;
          const localAng = worldAngleToLocal(worldAng);

          // River boulders nestled right along the wet pebble bank edge
          const rocksInCluster =
            tier === 'LARGE' ? (u(30 + k, 41) < 0.65 ? 2 : 1) : 1;
          for (let ri = 0; ri < rocksInCluster; ri += 1) {
            const rAng =
              localAng +
              (ri === 0
                ? 0
                : (u(40 + k, 53 + ri) > 0.5 ? 1 : -1) * (0.24 + u(45 + k, ri) * 0.16));
            const rFrac = 0.96 + u(50 + k, 61 + ri) * 0.08;
            const [wx, wz] = polarToWorld(rAng, rFrac);
            const pf = evaluatePondFieldForPond(pond, wx, wz);
            if (pf < 0.26 || pf > 0.62) continue;
            const wy = evaluatePondBasinElevation(pf) - 0.012;
            const sc = rockScaleBase * (0.90 + u(60 + k, 71 + ri) * 0.40);
            this.queueInstancedAssetInto(
              buckets,
              'pond_shore_rocks',
              wx,
              wy,
              wz,
              u(70 + k, 83 + ri) * Math.PI * 2,
              sc,
              sc * (0.86 + u(75 + k, ri) * 0.22),
              sc,
              { shadowMode: 'static_only' },
            );
          }

          // Natural cattail & reed tufts tucked around selected bank shoulders:
          // On SMALL ponds, only 1 of the 2 pockets gets reeds (leaving the other a clean mossy boulder edge!)
          const hasReedsHere =
            tier === 'SMALL' ? k === 0 : !(tier === 'LARGE' && k === bankWorldAngles.length - 1 && u(88, 91) < 0.35);
          if (hasReedsHere) {
            const reedCount = tier === 'LARGE' ? 3 : tier === 'MEDIUM' ? 2 : 2;
            for (let ci = 0; ci < reedCount; ci += 1) {
              const spread = (u(90 + k, 101 + ci) - 0.5) * (tier === 'SMALL' ? 0.44 : 0.56);
              const rFrac = 0.98 + u(110 + k, 113 + ci) * 0.16;
              const [wx, wz] = polarToWorld(localAng + spread, rFrac);
              const pf = evaluatePondFieldForPond(pond, wx, wz);
              if (pf < 0.16 || pf > 0.54) continue;
              const wy = evaluatePondBasinElevation(pf) - 0.02;
              const sc = reedScaleMin + u(120 + k, 127 + ci) * reedScaleSpan;
              const mr = Math.floor(wz / CELL_WORLD_SIZE);
              const mc = Math.floor(wx / CELL_WORLD_SIZE);
              this.queueInstancedAssetInto(
                buckets,
                'reed_clump',
                wx,
                wy,
                wz,
                u(130 + k, 139 + ci) * Math.PI * 2,
                sc,
                sc,
                sc,
                { cellKey: `${mr}_${mc}`, shadowMode: 'none' },
              );
            }
          }
        }

        // Weathered creek driftwood resting at an independent open shoreline angle (Medium: 55%, Large: 1-2 logs)
        const driftCount =
          tier === 'LARGE'
            ? u(160, 163) < 0.45
              ? 2
              : 1
            : tier === 'MEDIUM' && u(161, 167) < 0.55
              ? 1
              : 0;
        const driftStartWorld = u(164, 169) * Math.PI * 2;
        for (let di = 0; di < driftCount; di += 1) {
          let chosenWorldAng = driftStartWorld + di * Math.PI * (0.85 + u(170 + di, 173) * 0.35);
          // Nudge away from boulder/reed clusters so driftwood rests cleanly along an open pebble bank
          for (let tries = 0; tries < 6; tries += 1) {
            const tooClose = bankWorldAngles.some((ba) => {
              const diff = Math.abs(Math.atan2(Math.sin(chosenWorldAng - ba), Math.cos(chosenWorldAng - ba)));
              return diff < 0.55;
            });
            if (!tooClose) break;
            chosenWorldAng += 0.62;
          }
          const driftLocalAng = worldAngleToLocal(chosenWorldAng);
          const [wx, wz] = polarToWorld(driftLocalAng, 1.02);
          const pf = evaluatePondFieldForPond(pond, wx, wz);
          if (pf >= 0.16 && pf <= 0.52) {
            const wy = evaluatePondBasinElevation(pf) - 0.03;
            const tangentYaw =
              -(chosenWorldAng + Math.PI * 0.5) + (u(175 + di, 179) - 0.5) * 0.42;
            const sc = (tier === 'LARGE' ? 0.94 : 0.80) + u(180 + di, 181) * 0.20;
            this.queueInstancedAssetInto(
              buckets,
              'pond_driftwood',
              wx,
              wy,
              wz,
              tangentYaw,
              sc,
              sc,
              sc,
              { shadowMode: 'static_only' },
            );
          }
        }

        // 2. Floating Lily Pad Patches tucked into calm shallow bays (mostly green leaves + rare lotus blooms)
        const lilyPatchCount =
          tier === 'LARGE'
            ? 3 + (u(195, 197) < 0.55 ? 1 : 0)
            : tier === 'MEDIUM'
              ? 2 + (u(195, 199) < 0.5 ? 1 : 0)
              : 1 + (u(195, 203) < 0.55 ? 1 : 0);
        const lilyBaseWorld = u(200, 211) * Math.PI * 2;
        let placedLotusBloom = false;
        for (let lp = 0; lp < lilyPatchCount; lp += 1) {
          const patchWorld =
            lilyBaseWorld +
            lp * ((Math.PI * 2) / lilyPatchCount) +
            (u(210 + lp, 223) - 0.5) * 0.72;
          const patchFrac = 0.52 + u(220 + lp, 227) * 0.26;
          const [px, pz] = polarToWorld(worldAngleToLocal(patchWorld), patchFrac);
          const padsInPatch = tier === 'LARGE' ? 3 : tier === 'MEDIUM' ? 2 : 2;
          const patchHasLotus =
            (!placedLotusBloom && lp === lilyPatchCount - 1) || u(230 + lp, 233) < 0.48;

          for (let pi = 0; pi < padsInPatch; pi += 1) {
            const offA = u(240 + lp * 7, 251 + pi) * Math.PI * 2;
            const offR = pi === 0 ? 0.0 : 0.30 + u(260 + lp * 7, 263 + pi) * 0.38;
            const wx = px + Math.cos(offA) * offR;
            const wz = pz + Math.sin(offA) * offR;
            const pf = evaluatePondFieldForPond(pond, wx, wz);
            if (pf < 0.48) continue;
            const isBloom = pi === 0 && patchHasLotus;
            if (isBloom) placedLotusBloom = true;
            const sc =
              (tier === 'SMALL' ? 0.72 : isBloom ? 0.90 : 0.80) +
              u(270 + lp * 7, 277 + pi) * 0.34;
            this.queueInstancedAssetInto(
              buckets,
              isBloom ? 'lily_pad' : 'pond_lily_leaf',
              wx,
              WATER_SURFACE_Y + 0.010,
              wz,
              u(280 + lp * 7, 283 + pi) * Math.PI * 2,
              sc,
              sc,
              sc,
              { shadowMode: 'none' },
            );
          }
        }
        continue;
      }

      // Legacy saved pond fallback (pre-shape saves without `pond.shape`)
      let minR = Infinity;
      let maxR = -Infinity;
      let minC = Infinity;
      let maxC = -Infinity;
      let sumX = 0;
      let sumZ = 0;
      for (const c of pond.cells) {
        if (c.row < minR) minR = c.row;
        if (c.row > maxR) maxR = c.row;
        if (c.col < minC) minC = c.col;
        if (c.col > maxC) maxC = c.col;
        sumX += (c.col + 0.5) * CELL_WORLD_SIZE;
        sumZ += (c.row + 0.5) * CELL_WORLD_SIZE;
      }
      const cx = sumX / pond.cells.length;
      const cz = sumZ / pond.cells.length;

      for (let r = minR - 2; r <= maxR + 2; r += 2) {
        for (let c = minC - 2; c <= maxC + 2; c += 2) {
          const wx = (c + 0.5) * CELL_WORLD_SIZE + (deterministicUnit(c, r, 701) - 0.5) * 0.38;
          const wz = (r + 0.5) * CELL_WORLD_SIZE + (deterministicUnit(c, r, 709) - 0.5) * 0.38;
          const pf = evaluatePondFieldForPond(pond, wx, wz);

          if (pf >= 0.3 && pf <= 0.58 && deterministicUnit(c, r, 719) < 0.52) {
            const wy = evaluatePondBasinElevation(pf) - 0.02;
            const sc = 0.96 + deterministicUnit(c, r, 733) * 0.32;
            this.queueInstancedAssetInto(
              buckets,
              deterministicUnit(c, r, 721) < 0.28 ? 'pond_shore_rocks' : 'reed_clump',
              wx,
              wy,
              wz,
              deterministicUnit(c, r, 727) * Math.PI * 2,
              sc,
              sc,
              sc,
              { cellKey: `${r}_${c}`, shadowMode: 'none' },
            );
          }

          const distCenter = Math.hypot(wx - cx, wz - cz);
          if (pf >= 0.54 && pf <= 0.9 && distCenter > 1.02 && deterministicUnit(c, r, 743) < 0.52) {
            const sc = 0.95 + deterministicUnit(c, r, 757) * 0.34;
            this.queueInstancedAssetInto(
              buckets,
              deterministicUnit(c, r, 747) < 0.35 ? 'lily_pad' : 'pond_lily_leaf',
              wx,
              WATER_SURFACE_Y + 0.010,
              wz,
              deterministicUnit(c, r, 751) * Math.PI * 2,
              sc,
              sc,
              sc,
              { shadowMode: 'none' },
            );
          }
        }
      }
    }

    // Clean painterly playable meadow: zero non-selectable 3D wildflowers, bushes, or ferns on playable grass
    // so every 3D object sitting on grass is unmistakably a selectable/removable prop!
  }

  private buildBaseInstancedGrassTufts(
    _state: TownState,
    _bounds: ReturnType<typeof computeMapMicroBounds>,
  ): void {
    // Intentionally retired for clean painterly meadow clarity: zero 3D decorative grass tufts
    // competing with clearable brambles, shrubs, field stones, and saplings.
  }

  // ---------------------------------------------------------------------------
  // Selection Proxies, Highlight, Build/Move Preview Ghost & 3D World Picking
  // ---------------------------------------------------------------------------

  private createBoxProxy(
    pick: NonNullable<WorldPickResult>,
    cx: number,
    cy: number,
    cz: number,
    sx: number,
    sy: number,
    sz: number,
  ): THREE.Mesh {
    const m = new THREE.Mesh(this.proxyBoxGeo, this.proxyMat);
    m.position.set(cx, cy, cz);
    m.scale.set(Math.max(0.05, sx), Math.max(0.05, sy), Math.max(0.05, sz));
    m.userData.pick = pick;
    m.userData.isPickProxy = true;
    m.visible = false;
    m.updateMatrixWorld(true);
    return m;
  }

  private createCylProxy(
    pick: NonNullable<WorldPickResult>,
    cx: number,
    baseY: number,
    cz: number,
    radius: number,
    height: number,
  ): THREE.Mesh {
    const m = new THREE.Mesh(this.proxyCylGeo, this.proxyMat);
    m.position.set(cx, baseY + height * 0.5, cz);
    m.scale.set(radius, height, radius);
    m.userData.pick = pick;
    m.userData.isPickProxy = true;
    m.visible = false;
    m.updateMatrixWorld(true);
    return m;
  }

  private makeTerrainFn(state: TownState): TerrainHeightFn {
    const bounds = computeMapMicroBounds(state);
    return (x, z) => Math.max(WATER_SURFACE_Y, evaluateTerrainElevation(state.ponds, x, z, bounds));
  }

  private resolveHighlightSpec(
    spec: SelectionHighlightSpec,
    state: TownState,
  ): {
    readonly shape: HighlightShape;
    readonly palette: (typeof SELECTION_PALETTES)[keyof typeof SELECTION_PALETTES];
    readonly key: string;
    readonly ringWidth: number;
    readonly pondId: string | null;
  } | null {
    if (spec.kind === 'building') {
      const tile = state.tiles.find((t) => t.building?.id === spec.buildingId);
      const b = tile?.building;
      if (!b) return null;
      const fw = buildingFootprintWidth(b);
      const fh = buildingFootprintHeight(b);
      const worldFw = fw * CELL_WORLD_SIZE;
      const worldFh = fh * CELL_WORLD_SIZE;
      return {
        shape: {
          type: 'rect',
          cx: (b.microCol + fw * 0.5) * CELL_WORLD_SIZE,
          cz: (b.microRow + fh * 0.5) * CELL_WORLD_SIZE,
          halfW: worldFw * 0.5,
          halfH: worldFh * 0.5,
          cornerRadius: 0,
          align: 'inset',
        },
        palette: SELECTION_PALETTES.building,
        key: `building:${b.id}`,
        ringWidth: 0.102,
        pondId: null,
      };
    }
    if (spec.kind === 'tree') {
      const tree = state.wildTrees.find((t) => t.id === spec.treeId);
      if (!tree) return null;
      const key = `tree:${tree.id}`;
      return {
        shape: {
          type: 'rect',
          cx: (tree.microCol + 1.0) * CELL_WORLD_SIZE,
          cz: (tree.microRow + 1.0) * CELL_WORLD_SIZE,
          halfW: CELL_WORLD_SIZE,
          halfH: CELL_WORLD_SIZE,
          cornerRadius: 0,
          align: 'inset',
        },
        palette: SELECTION_PALETTES.tree,
        key,
        ringWidth: 0.095,
        pondId: null,
      };
    }
    if (spec.kind === 'obstacle') {
      const obs = state.groundObstacles.find((o) => o.id === spec.obstacleId);
      if (!obs) return null;
      const fp = GROUND_OBSTACLE_SPECS[obs.kind].footprintSize;
      const key = `obstacle:${obs.id}`;
      return {
        shape: {
          type: 'rect',
          cx: (obs.microCol + fp * 0.5) * CELL_WORLD_SIZE,
          cz: (obs.microRow + fp * 0.5) * CELL_WORLD_SIZE,
          halfW: fp * CELL_WORLD_SIZE * 0.5,
          halfH: fp * CELL_WORLD_SIZE * 0.5,
          cornerRadius: 0,
          align: 'inset',
        },
        palette: SELECTION_PALETTES.tree,
        key,
        ringWidth: fp >= 2 ? 0.095 : 0.07,
        pondId: null,
      };
    }
    if (spec.kind === 'pond') {
      const pond = state.ponds.find((p) => p.id === spec.pondId);
      if (!pond || pond.cells.length === 0) return null;
      if (pond.shape) {
        const sh = pond.shape;
        const cosR = Math.cos(sh.rotation);
        const sinR = Math.sin(sh.rotation);
        const segs = 48;
        const pts: { readonly x: number; readonly z: number }[] = [];
        for (let i = 0; i < segs; i += 1) {
          const theta = (i / segs) * Math.PI * 2;
          const rad = evaluatePondOrganicRadius(sh, theta) * 1.24;
          const lx = Math.cos(theta) * rad;
          const lz = Math.sin(theta) * rad * sh.aspect;
          pts.push({
            x: sh.centerX + lx * cosR - lz * sinR,
            z: sh.centerZ + lx * sinR + lz * cosR,
          });
        }
        return {
          shape: {
            type: 'organic',
            cx: sh.centerX,
            cz: sh.centerZ,
            points: pts,
          },
          palette: SELECTION_PALETTES.pond,
          key: `pond:${pond.id}`,
          ringWidth: 0.17,
          pondId: pond.id,
        };
      }
      let minR = Infinity;
      let maxR = -Infinity;
      let minC = Infinity;
      let maxC = -Infinity;
      for (const c of pond.cells) {
        minR = Math.min(minR, c.row);
        maxR = Math.max(maxR, c.row);
        minC = Math.min(minC, c.col);
        maxC = Math.max(maxC, c.col);
      }
      const hw = (maxC - minC + 1) * CELL_WORLD_SIZE * 0.5 + 0.45;
      const hh = (maxR - minR + 1) * CELL_WORLD_SIZE * 0.5 + 0.45;
      return {
        shape: {
          type: 'rect',
          cx: (minC + maxC + 1) * CELL_WORLD_SIZE * 0.5,
          cz: (minR + maxR + 1) * CELL_WORLD_SIZE * 0.5,
          halfW: hw,
          halfH: hh,
          cornerRadius: Math.min(hw, hh) * 0.7,
        },
        palette: SELECTION_PALETTES.pond,
        key: `pond:${pond.id}`,
        ringWidth: 0.17,
        pondId: pond.id,
      };
    }
    if (spec.kind === 'rim_plot') {
      const tile = getTileAt(state, spec.row, spec.col);
      if (!tile || (tile.terrain !== 'FOREST' && tile.terrain !== 'ROCK') || tile.building !== null) {
        return null;
      }
      return {
        shape: {
          type: 'rect',
          cx: spec.col * PLOT_WORLD_SIZE + PLOT_WORLD_SIZE * 0.5,
          cz: spec.row * PLOT_WORLD_SIZE + PLOT_WORLD_SIZE * 0.5,
          halfW: PLOT_WORLD_SIZE * 0.5,
          halfH: PLOT_WORLD_SIZE * 0.5,
          cornerRadius: 0,
          align: 'inset',
        },
        palette: SELECTION_PALETTES.rim_plot,
        key: `rim:${spec.row}_${spec.col}`,
        ringWidth: 0.125,
        pondId: null,
      };
    }
    if (spec.kind === 'merchant') {
      const merchant = state.travelingMerchant;
      if (!merchant) return null;
      const bounds = computeMapMicroBounds(state);
      const pos = getTravelingMerchantWorldPos(bounds, merchant.gateSide);
      const liveX = this.merchantEntry ? this.merchantEntry.group.position.x : pos.x;
      const liveZ = this.merchantEntry ? this.merchantEntry.group.position.z : pos.z;
      const isSW = merchant.gateSide === 'SW';
      return {
        shape: {
          type: 'rect',
          cx: liveX,
          cz: liveZ,
          halfW: isSW ? 1.48 : 1.02,
          halfH: isSW ? 1.02 : 1.48,
          cornerRadius: 0,
          align: 'inset',
        },
        palette: SELECTION_PALETTES.building,
        key: 'merchant',
        ringWidth: 0.115,
        pondId: null,
      };
    }
    if (spec.kind === 'nature_find') {
      const find = (state.natureFinds ?? []).find((f) => f.id === spec.findId);
      if (!find) return null;
      const key = `nature_find:${find.id}`;
      return {
        shape: {
          type: 'rect',
          cx: (find.microCol + 0.5) * CELL_WORLD_SIZE,
          cz: (find.microRow + 0.5) * CELL_WORLD_SIZE,
          halfW: CELL_WORLD_SIZE * 0.5,
          halfH: CELL_WORLD_SIZE * 0.5,
          cornerRadius: 0,
          align: 'inset',
        },
        palette: SELECTION_PALETTES.tree,
        key,
        ringWidth: 0.07,
        pondId: null,
      };
    }
    const resolvedPath = getResolvedPathAt(state, spec.microRow, spec.microCol);
    if (!resolvedPath) return null;
    const pfw = pathFootprintWidth(resolvedPath.type, resolvedPath.rotated);
    const pfh = pathFootprintHeight(resolvedPath.type, resolvedPath.rotated);
    const anchorR = resolvedPath.anchorRow;
    const anchorC = resolvedPath.anchorCol;
    return {
      shape: {
        type: 'rect',
        cx: (anchorC + pfw * 0.5) * CELL_WORLD_SIZE,
        cz: (anchorR + pfh * 0.5) * CELL_WORLD_SIZE,
        halfW: pfw * CELL_WORLD_SIZE * 0.5,
        halfH: pfh * CELL_WORLD_SIZE * 0.5,
        cornerRadius: 0,
        align: 'inset',
      },
      palette: SELECTION_PALETTES.path,
      key: `path:${anchorR}_${anchorC}`,
      ringWidth: pfw >= 2 && pfh >= 2 ? 0.09 : 0.068,
      pondId: null,
    };
  }

  /**
   * Shows a subtle terrain-contoured hover ring + soft emissive rim lift on desktop
   * cursor hover with ZERO GLB instantiations, ZERO stand-in swaps, and ZERO shadow
   * invalidations (instanced wild trees, fences & rim plots receive crisp contoured
   * ring + ground glow without disturbing batched InstancedMeshes).
   */
  public setHoverHighlight(spec: SelectionHighlightSpec | null): void {
    const state = this.currentState;
    if (!spec || !state) {
      if (this.hoverKey !== '') {
        this.hover.clear();
        this.hoverKey = '';
        this.pondWater.setHoveredPond(null);
      }
      return;
    }

    const resolved = this.resolveHighlightSpec(spec, state);
    if (!resolved || resolved.key === this.selectionKey) {
      if (this.hoverKey !== '') {
        this.hover.clear();
        this.hoverKey = '';
        this.pondWater.setHoveredPond(null);
      }
      return;
    }

    if (resolved.key === this.hoverKey) return;
    this.hover.clear();
    // Strictly direct scene objects only (buildings, obstacles, non-instanced constructs) — never stand-ins!
    const target = this.objectByPickKey.get(resolved.key) ?? null;
    this.hoverKey = resolved.key;
    this.hover.show({
      shape: resolved.shape,
      palette: resolved.palette,
      terrain: this.makeTerrainFn(state),
      ringWidth: resolved.ringWidth * 0.82,
      target,
      bounce: false,
    });
    this.pondWater.setHoveredPond(resolved.pondId);
  }

  /**
   * Shows the unmistakable selection highlight (terrain-contoured ring + corner brackets,
   * soft ground glow, emissive rim lift and a 140ms micro-bounce). Passing the same target
   * again only refreshes geometry without re-bouncing.
   */
  public setSelectionHighlight(spec: SelectionHighlightSpec | null, bounce?: boolean): void {
    const state = this.currentState;
    if (!spec || !state) {
      this.selection.clear();
      this.releaseStandInSlot(this.selectionStandIn);
      this.pondWater.setHighlightedPond(null);
      this.selectionKey = '';
      this.lastSelectionSpec = null;
      return;
    }
    this.lastSelectionSpec = spec;

    const resolved = this.resolveHighlightSpec(spec, state);
    if (!resolved) {
      this.setSelectionHighlight(null);
      return;
    }

    // Release hover FIRST if hovering the exact same 3D target so original materials restore cleanly
    if (this.hoverKey === resolved.key) {
      this.hover.clear();
      this.hoverKey = '';
      this.pondWater.setHoveredPond(null);
    }

    const isNewTarget = resolved.key !== this.selectionKey;
    if (isNewTarget) {
      this.selection.clear();
    }
    const target = this.resolveTargetObjectForHighlight(this.selectionStandIn, resolved.key);
    this.selectionKey = resolved.key;
    this.selection.show({
      shape: resolved.shape,
      palette: resolved.palette,
      terrain: this.makeTerrainFn(state),
      ringWidth: resolved.ringWidth,
      target,
      bounce: bounce ?? isNewTarget,
    });
    this.pondWater.setHighlightedPond(resolved.pondId);
  }

  private cloneGhostMaterials(root: THREE.Group): THREE.ShaderMaterial[] {
    const clonedMats: THREE.ShaderMaterial[] = [];
    const seen = new Map<THREE.Material, THREE.ShaderMaterial>();
    const cloneOne = (mat: THREE.Material): THREE.Material => {
      const existing = seen.get(mat);
      if (existing) return existing;
      if (mat instanceof THREE.ShaderMaterial) {
        const copy = mat.clone();
        for (const [k, u] of Object.entries(this.sharedUniforms)) {
          if (k in copy.uniforms) copy.uniforms[k] = u;
        }
        copy.uniforms.uOverlayTint = { value: new THREE.Vector4(0, 0, 0, 0) };
        seen.set(mat, copy);
        clonedMats.push(copy);
        return copy;
      }
      return mat;
    };
    root.traverse((obj) => {
      obj.layers.disable(SHADOW_CASTER_LAYER);
      obj.layers.disable(FOLIAGE_SHADOW_LAYER);
      obj.layers.disable(DYNAMIC_SHADOW_LAYER);
      if (obj.name.startsWith('Stock_') || obj.name.startsWith('WheatPile_')) {
        obj.visible = false;
      }
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        if (Array.isArray(mesh.material)) mesh.material = mesh.material.map(cloneOne);
        else if (mesh.material) mesh.material = cloneOne(mesh.material);
      }
    });
    return clonedMats;
  }

  public setPlacementPreview(
    preview: PlacementPreviewState | null,
    level = 1,
    terrainElevation = 0,
    movingBuildingId: string | null = null,
    useConstructionScaffold = false,
  ): void {
    if (!preview) {
      this.clearPlacementPreview();
      return;
    }

    const previewLevel = Math.max(1, Math.floor(level));
    const fw = footprintWidthFor(preview.type, preview.rotated, previewLevel);
    const fh = footprintHeightFor(preview.type, preview.rotated, previewLevel);
    const scaffoldId = useConstructionScaffold ? scaffoldIdForFootprint(fw, fh) : null;
    const ghostKey = scaffoldId
      ? `scaffold:${scaffoldId}`
      : this.v2Kit.getBaseModelIdForBuilding(preview.type, previewLevel);

    if (!this.previewGhost || this.previewGhost.modelId !== ghostKey) {
      this.disposePreviewGhost();
      let ghostGroup: THREE.Group;
      if (scaffoldId) {
        ghostGroup = new THREE.Group();
        ghostGroup.name = `PreviewScaffold_${scaffoldId}`;
        ghostGroup.add(this.assets.instantiate(scaffoldId));
      } else {
        const built = this.v2Kit.buildBuildingVisual(preview.type, previewLevel, this.assets);
        ghostGroup = built.group;
        if (isLivestockBuildingType(preview.type)) {
          const visScale = livestockPenVisualScaleForLevel(previewLevel);
          if (Math.abs(visScale - 1) > 1e-4) {
            ghostGroup.scale.setScalar(visScale);
          }
        }
      }
      const clonedMats = this.cloneGhostMaterials(ghostGroup);
      this.overlayGroup.add(ghostGroup);
      this.previewGhost = {
        modelId: ghostKey,
        group: ghostGroup,
        materials: clonedMats,
      };
    }

    // Hide the source building mesh while dragging its Move ghost so footprints underneath are unmistakable
    this.setHiddenMovingBuilding(movingBuildingId);

    const state = this.currentState;
    const swapTargetId = preview.swapBuildingId ?? null;
    const bA = movingBuildingId && state ? getBuildingById(state, movingBuildingId) : undefined;
    const bB = swapTargetId && state ? getBuildingById(state, swapTargetId) : undefined;
    const isSwap = Boolean(preview.isValid && swapTargetId && movingBuildingId && bA && bB);

    const cx = (preview.microCol + fw * 0.5) * CELL_WORLD_SIZE;
    const cz = (preview.microRow + fh * 0.5) * CELL_WORLD_SIZE;
    const isRimPreview = isMacroPlotAlignedBuilding(preview.type);
    const previewMacroRow = Math.floor(preview.microRow / SUBDIVISIONS_PER_PLOT);
    const previewMacroCol = Math.floor(preview.microCol / SUBDIVISIONS_PER_PLOT);
    const previewRotY = isRimPreview
      ? computeRimPlotRotationY(previewMacroRow, previewMacroCol)
      : preview.rotated
        ? Math.PI * 0.5
        : 0;
    this.previewGhost.group.position.set(cx, terrainElevation + 0.08, cz);
    this.previewGhost.group.rotation.y = previewRotY;
    if (
      !useConstructionScaffold &&
      (preview.type === 'LOGGING_CAMP' || preview.type === 'STONE_QUARRY')
    ) {
      applyRimDirtTrailVisibility(
        this.previewGhost.group,
        rimDirtTrailVariantFor(previewMacroRow, previewMacroCol),
      );
    }

    const r = isSwap ? 0x4c / 255 : preview.isValid ? 0.54 : 0.88;
    const g = isSwap ? 0xc9 / 255 : preview.isValid ? 0.86 : 0.36;
    const b = isSwap ? 0xf0 / 255 : preview.isValid ? 0.48 : 0.30;
    const mixW = isSwap ? 0.35 : preview.isValid ? 0.30 : 0.46;
    for (const mat of this.previewGhost.materials) {
      (mat.uniforms.uOverlayTint!.value as THREE.Vector4).set(r, g, b, mixW);
    }

    // Dual-ghost swap preview: hide partner B and render B's ghost at A's original origin
    if (isSwap && bA && bB && state) {
      this.setHiddenSwapBuilding(bB.id);
      const bBw = buildingFootprintWidth(bB);
      const bBh = buildingFootprintHeight(bB);
      const swapModelKey = bB.isUnderConstruction
        ? `scaffold:${scaffoldIdForFootprint(bBw, bBh)}`
        : this.v2Kit.getBaseModelIdForBuilding(bB.type, bB.level);
      const nextSwapKey = `${bB.id}:${swapModelKey}`;
      if (!this.swapPreviewGhost || this.swapPreviewGhostKey !== nextSwapKey) {
        this.disposeSwapPreviewGhost();
        let swapGroup: THREE.Group;
        if (bB.isUnderConstruction) {
          swapGroup = new THREE.Group();
          swapGroup.name = `SwapPreviewScaffold_${bB.id}`;
          swapGroup.add(this.assets.instantiate(scaffoldIdForFootprint(bBw, bBh)));
        } else {
          swapGroup = this.v2Kit.buildBuildingVisual(bB.type, bB.level, this.assets).group;
        }
        this.swapPreviewMats = this.cloneGhostMaterials(swapGroup);
        this.swapPreviewGhost = swapGroup;
        this.swapPreviewGhostKey = nextSwapKey;
        this.overlayGroup.add(swapGroup);
      }

      const swapCx = (bA.microCol + bBw * 0.5) * CELL_WORLD_SIZE;
      const swapCz = (bA.microRow + bBh * 0.5) * CELL_WORLD_SIZE;
      const tileA = state.tiles.find((t) => t.building?.id === bA.id);
      const swapElev = tileA ? baseElevationForTerrain(tileA.terrain) : terrainElevation;
      const isSwapRim = isMacroPlotAlignedBuilding(bB.type);
      const swapMacroRow = Math.floor(bA.microRow / SUBDIVISIONS_PER_PLOT);
      const swapMacroCol = Math.floor(bA.microCol / SUBDIVISIONS_PER_PLOT);
      const swapRotY = isSwapRim
        ? computeRimPlotRotationY(swapMacroRow, swapMacroCol)
        : bB.rotated
          ? Math.PI * 0.5
          : 0;
      this.swapPreviewGhost.position.set(swapCx, swapElev + 0.08, swapCz);
      this.swapPreviewGhost.rotation.y = swapRotY;
      if (
        !bB.isUnderConstruction &&
        (bB.type === 'LOGGING_CAMP' || bB.type === 'STONE_QUARRY')
      ) {
        applyRimDirtTrailVisibility(
          this.swapPreviewGhost,
          rimDirtTrailVariantFor(swapMacroRow, swapMacroCol),
        );
      }
      for (const mat of this.swapPreviewMats) {
        (mat.uniforms.uOverlayTint!.value as THREE.Vector4).set(
          0x4c / 255,
          0xc9 / 255,
          0xf0 / 255,
          0.35,
        );
      }
    } else {
      this.setHiddenSwapBuilding(null);
      this.disposeSwapPreviewGhost();
    }

    // Crisp per-cell green / amber-road / sky-cyan swap / red footprint grid driven directly by core checkBuildingPlacementCell
    const gridKey = `${preview.type}:${previewLevel}:${preview.microRow}:${preview.microCol}:${preview.rotated ? 1 : 0}:${preview.isValid ? 1 : 0}:${movingBuildingId ?? ''}:${isSwap ? swapTargetId ?? '' : ''}:${useConstructionScaffold ? 1 : 0}:${this.lastLayoutSignature}`;
    if (gridKey !== this.previewGridKey || !this.previewGrid) {
      this.previewGridKey = gridKey;
      this.disposePreviewGrid();
      if (state) {
        const isRim = isMacroPlotAlignedBuilding(preview.type);
        const cells: PlacementGridCell[] = [];
        for (let rr = preview.microRow; rr < preview.microRow + fh; rr += 1) {
          for (let cc = preview.microCol; cc < preview.microCol + fw; cc += 1) {
            if (isSwap) {
              cells.push({
                row: rr,
                col: cc,
                blocked: false,
                state: 'swap',
              });
            } else {
              const cellState = this.placementCellState(
                state,
                rr,
                cc,
                preview.type,
                movingBuildingId,
              );
              cells.push({
                row: rr,
                col: cc,
                blocked: cellState === 'blocked',
                state: cellState,
              });
            }
          }
        }
        const meadowTerrain = this.makeTerrainFn(state);
        const terrain: TerrainHeightFn = isRim
          ? (x, z) => meadowTerrain(x, z)
          : (x, z) => Math.max(0, meadowTerrain(x, z));
        const geo = buildPlacementGridGeometry(
          cells,
          {
            minRow: preview.microRow,
            minCol: preview.microCol,
            maxRow: preview.microRow + fh - 1,
            maxCol: preview.microCol + fw - 1,
          },
          preview.isValid,
          terrain,
        );
        this.previewGrid = new THREE.Mesh(geo, this.gridMat);
        this.previewGrid.renderOrder = 10;
        this.previewGrid.frustumCulled = false;
        this.previewGridXray = new THREE.Mesh(geo, this.gridXrayMat);
        this.previewGridXray.renderOrder = 14;
        this.previewGridXray.frustumCulled = false;
        this.overlayGroup.add(this.previewGrid, this.previewGridXray);
      }
    }
  }

  private setHiddenMovingBuilding(buildingId: string | null): void {
    const prevId = this.hiddenMovingBuildingId ?? null;
    const nextId = buildingId ?? null;
    if (prevId === nextId) return;
    if (prevId && prevId !== (this.hiddenSwapBuildingId ?? null)) {
      const prevObj = this.objectByPickKey.get(`building:${prevId}`);
      if (prevObj) prevObj.visible = true;
      const prevEntry = this.buildingsMap.get(prevId);
      if (prevEntry?.entranceApron) prevEntry.entranceApron.visible = true;
    }
    this.hiddenMovingBuildingId = nextId;
    if (nextId) {
      const nextObj = this.objectByPickKey.get(`building:${nextId}`);
      if (nextObj) nextObj.visible = false;
      const nextEntry = this.buildingsMap.get(nextId);
      if (nextEntry?.entranceApron) nextEntry.entranceApron.visible = false;
    }
    this.sheepFlocks?.setHiddenPastureIds(
      this.hiddenMovingBuildingId,
      this.hiddenSwapBuildingId ?? null,
    );
    this.pipeline.invalidateShadows();
  }

  private setHiddenSwapBuilding(buildingId: string | null): void {
    const prevId = this.hiddenSwapBuildingId ?? null;
    const nextId = buildingId ?? null;
    if (prevId === nextId) return;
    if (prevId && prevId !== (this.hiddenMovingBuildingId ?? null)) {
      const prevObj = this.objectByPickKey.get(`building:${prevId}`);
      if (prevObj) prevObj.visible = true;
      const prevEntry = this.buildingsMap.get(prevId);
      if (prevEntry?.entranceApron) prevEntry.entranceApron.visible = true;
    }
    this.hiddenSwapBuildingId = nextId;
    if (nextId) {
      const nextObj = this.objectByPickKey.get(`building:${nextId}`);
      if (nextObj) nextObj.visible = false;
      const nextEntry = this.buildingsMap.get(nextId);
      if (nextEntry?.entranceApron) nextEntry.entranceApron.visible = false;
    }
    this.sheepFlocks?.setHiddenPastureIds(
      this.hiddenMovingBuildingId ?? null,
      this.hiddenSwapBuildingId,
    );
    this.pipeline.invalidateShadows();
  }

  private placementCellState(
    state: TownState,
    row: number,
    col: number,
    type: BuildingType,
    movingBuildingId: string | null,
  ): PlacementGridCellState {
    const status = checkBuildingPlacementCell(
      state,
      type,
      row,
      col,
      movingBuildingId ?? undefined,
    );
    if (status === 'OK') return 'ok';
    if (status === 'REFUND_ROAD') return 'refund_road';
    return 'blocked';
  }

  private disposePreviewGrid(): void {
    if (!this.previewGrid) return;
    this.overlayGroup.remove(this.previewGrid);
    if (this.previewGridXray) this.overlayGroup.remove(this.previewGridXray);
    this.previewGrid.geometry.dispose();
    this.previewGrid = null;
    this.previewGridXray = null;
  }

  private disposePreviewGhost(): void {
    if (!this.previewGhost) return;
    this.overlayGroup.remove(this.previewGhost.group);
    for (const m of this.previewGhost.materials) m.dispose();
    this.previewGhost = null;
  }

  private disposeSwapPreviewGhost(): void {
    if (this.swapPreviewGhost) {
      this.overlayGroup.remove(this.swapPreviewGhost);
      this.swapPreviewGhost = null;
    }
    if (this.swapPreviewMats && this.swapPreviewMats.length > 0) {
      for (const m of this.swapPreviewMats) m.dispose();
      this.swapPreviewMats.length = 0;
    }
    this.swapPreviewGhostKey = '';
  }

  private clearPlacementPreview(): void {
    this.setHiddenMovingBuilding(null);
    this.setHiddenSwapBuilding(null);
    this.disposeSwapPreviewGhost();
    this.disposePreviewGrid();
    this.previewGridKey = '';
    this.disposePreviewGhost();
  }

  public setPathCursor(coord: GridCoord | null, valid = true): void {
    if (this.pathCursorGrid) {
      this.overlayGroup.remove(this.pathCursorGrid);
      this.pathCursorGrid.geometry.dispose();
      this.pathCursorGrid = null;
    }
    if (!coord || !this.currentState) return;
    const terrain = this.makeTerrainFn(this.currentState);
    const geo = buildPlacementGridGeometry(
      [{ row: coord.row, col: coord.col, blocked: !valid }],
      { minRow: coord.row, minCol: coord.col, maxRow: coord.row, maxCol: coord.col },
      valid,
      (x, z) => Math.max(0, terrain(x, z)),
    );
    this.pathCursorGrid = new THREE.Mesh(geo, this.gridMat);
    this.pathCursorGrid.renderOrder = 10;
    this.overlayGroup.add(this.pathCursorGrid);
  }

  public setDirectionalPathOverlay(
    state: TownState | null,
    anchor: GridCoord | null,
    pathType: PathType | null,
    hoveredArrow: GridCoord | null = null,
  ): void {
    const effectiveState = state ?? this.currentState;
    if (!effectiveState || !anchor || !pathType || !isDirectionalChainPathType(pathType)) {
      this.directionalPathOverlay.clear();
      return;
    }
    const baseTerrain = this.makeTerrainFn(effectiveState);
    this.directionalPathOverlay.update(
      effectiveState,
      anchor,
      pathType,
      (x, z) => Math.max(0, baseTerrain(x, z)),
      hoveredArrow,
    );
  }

  public setDirectionalHoveredArrow(hovered: GridCoord | null): void {
    this.directionalPathOverlay.setHoveredArrow(hovered);
  }

  public setPlacementTerritoryGrid(visible: boolean, showSubGrid = false): void {
    this.placementTerritoryGrid.setMode(visible, showSubGrid);
    this.territoryBorderOverlay.setPlacementMode(visible);
    if (this.currentState) {
      this.territoryBorderOverlay.sync(this.currentState);
    }
  }

  public pickDirectionalArrowAtClientPoint(
    clientX: number,
    clientY: number,
    pointerType: 'mouse' | 'touch' | 'pen' | (string & {}) = 'touch',
  ): GridCoord | null {
    const proxies = this.directionalPathOverlay.getPickProxies();
    if (proxies.length === 0) return null;

    // 1. Direct 3D raycast against the <= 4 directional arrow pick proxies
    const raycaster = this.cameraController.getRaycasterForClientPoint(clientX, clientY);
    const hits = raycaster.intersectObjects([...proxies], false);
    for (const hit of hits) {
      const row = hit.object.userData.arrowRow;
      const col = hit.object.userData.arrowCol;
      if (typeof row === 'number' && typeof col === 'number') {
        return { row, col };
      }
    }

    // 2. Canvas-local screen-space fallback across visible arrow centers (cached rect — zero DOM reflow)
    const rect = this.cameraController.getCachedCanvasRect();
    const localX = clientX - rect.left;
    const localY = clientY - rect.top;
    const maxPx = pointerType === 'mouse' ? 10 : 24;
    let best: GridCoord | null = null;
    let bestDist = Infinity;

    for (const entry of this.directionalPathOverlay.getArrowWorldCenters()) {
      const p = this.cameraController.projectWorldToScreen(entry.x, entry.y, entry.z);
      if (!p.visible) continue;
      const d = Math.hypot(p.x - localX, p.y - localY);
      if (d <= maxPx && d < bestDist) {
        bestDist = d;
        best = entry.coord;
      }
    }
    return best;
  }

  public setPathHoverGhost(
    state: TownState | null,
    microRow: number,
    microCol: number,
    pathType: PathType | null,
    isBranchTarget = false,
    rotated = false,
    isEraseMode = false,
  ): void {
    if (!state) {
      this.clearPathHoverGhost();
      return;
    }

    if (isEraseMode) {
      const resolved = getResolvedPathAt(state, microRow, microCol);
      if (!resolved) {
        this.clearPathHoverGhost();
        return;
      }

      const anchorRow = resolved.anchorRow;
      const anchorCol = resolved.anchorCol;
      const pfw = pathFootprintWidth(resolved.type, resolved.rotated);
      const pfh = pathFootprintHeight(resolved.type, resolved.rotated);
      const key = `isEraseMode:1:${anchorRow}:${anchorCol}:${resolved.type}:${resolved.rotated ? 1 : 0}:${this.lastLayoutSignature}`;
      if (key === this.pathHoverGhostKey && this.pathHoverGhost) return;

      this.clearPathHoverGhost();
      this.pathHoverGhostKey = key;

      const ghostRoot = new THREE.Group();
      ghostRoot.name = 'PathEraseHoverGhost';
      const clonedMats: THREE.ShaderMaterial[] = [];
      const ownedGeos: THREE.BufferGeometry[] = [];
      const baseTerrain = this.makeTerrainFn(state);
      const surfaceTerrain: TerrainHeightFn = (x, z) => Math.max(0, baseTerrain(x, z));

      const wx = (anchorCol + pfw * 0.5) * CELL_WORLD_SIZE;
      const wz = (anchorRow + pfh * 0.5) * CELL_WORLD_SIZE;

      // 1. Crisp crimson-red translucent footprint pad (`0xe85d50`) hugging terrain surface
      const cells: PlacementGridCell[] = [];
      for (let dr = 0; dr < pfh; dr += 1) {
        for (let dc = 0; dc < pfw; dc += 1) {
          cells.push({
            row: anchorRow + dr,
            col: anchorCol + dc,
            blocked: true,
            state: 'blocked',
          });
        }
      }
      const padGeo = buildPlacementGridGeometry(
        cells,
        {
          minRow: anchorRow,
          minCol: anchorCol,
          maxRow: anchorRow + pfh - 1,
          maxCol: anchorCol + pfw - 1,
        },
        false,
        surfaceTerrain,
        0.072,
      );
      const padMat = createErasePadMaterial(0xe85d50, 0.42);
      ownedGeos.push(padGeo);
      clonedMats.push(padMat);
      const padMesh = new THREE.Mesh(padGeo, padMat);
      padMesh.renderOrder = 10;
      padMesh.frustumCulled = false;
      ghostRoot.add(padMesh);

      // 2. Crisp glowing crimson perimeter ring right over the resolved construct/road bounds
      const ringGeo = buildContourRingGeometry(
        {
          type: 'rect',
          cx: wx,
          cz: wz,
          halfW: pfw * CELL_WORLD_SIZE * 0.5,
          halfH: pfh * CELL_WORLD_SIZE * 0.5,
          cornerRadius: 0,
          align: 'inset',
        },
        surfaceTerrain,
        pfw >= 2 && pfh >= 2 ? 0.095 : 0.072,
        0.5,
        0.088,
      );
      const ringMat = createRingOverlayMaterial(0xe85d50, 0x6a1812, 0.96, {
        depthTest: true,
        pulse: 0.35,
      });
      ownedGeos.push(ringGeo);
      clonedMats.push(ringMat);
      const ringMesh = new THREE.Mesh(ringGeo, ringMat);
      ringMesh.renderOrder = 12;
      ringMesh.frustumCulled = false;
      ghostRoot.add(ringMesh);

      this.overlayGroup.add(ghostRoot);
      this.pathHoverGhost = {
        group: ghostRoot,
        materials: clonedMats,
        geometries: ownedGeos,
      };
      return;
    }

    if (!pathType) {
      this.clearPathHoverGhost();
      return;
    }

    const isRoad2x2 = isTwoByTwoPathType(pathType);
    const snapped = isRoad2x2 && !isBranchTarget ? snapRoadCoord(microRow, microCol) : { row: microRow, col: microCol };
    const anchorRow = snapped.row;
    const anchorCol = snapped.col;

    const effRot = isTwoByOnePathType(pathType) && rotated;
    const key = `${anchorRow}:${anchorCol}:${pathType}:${effRot ? 1 : 0}:${isBranchTarget ? 1 : 0}:${this.lastLayoutSignature}`;
    if (key === this.pathHoverGhostKey && this.pathHoverGhost) return;

    this.clearPathHoverGhost();
    this.pathHoverGhostKey = key;

    const ghostRoot = new THREE.Group();
    ghostRoot.name = 'PathHoverGhost';
    const clonedMats: THREE.ShaderMaterial[] = [];
    const ownedGeos: THREE.BufferGeometry[] = [];

    const bounds = computeMapMicroBounds(state);
    const pfw = isBranchTarget ? 1 : pathFootprintWidth(pathType, effRot);
    const pfh = isBranchTarget ? 1 : pathFootprintHeight(pathType, effRot);
    const wx = (anchorCol + pfw * 0.5) * CELL_WORLD_SIZE;
    const wz = (anchorRow + pfh * 0.5) * CELL_WORLD_SIZE;
    const elev = evaluateTerrainElevation(state.ponds, wx, wz, bounds);
    const baseTerrain = this.makeTerrainFn(state);
    const surfaceTerrain: TerrainHeightFn = (x, z) => Math.max(0, baseTerrain(x, z));

    if (isBranchTarget) {
      const resolved = getResolvedPathAt(state, microRow, microCol);
      const bfw = resolved ? pathFootprintWidth(resolved.type, resolved.rotated) : 1;
      const bfh = resolved ? pathFootprintHeight(resolved.type, resolved.rotated) : 1;
      const bAnchorR = resolved ? resolved.anchorRow : microRow;
      const bAnchorC = resolved ? resolved.anchorCol : microCol;
      const bwx = (bAnchorC + bfw * 0.5) * CELL_WORLD_SIZE;
      const bwz = (bAnchorR + bfh * 0.5) * CELL_WORLD_SIZE;
      // Soft golden branch ring snapped 100% flush to exact tile bounds
      const ringGeo = buildContourRingGeometry(
        {
          type: 'rect',
          cx: bwx,
          cz: bwz,
          halfW: bfw * CELL_WORLD_SIZE * 0.5,
          halfH: bfh * CELL_WORLD_SIZE * 0.5,
          cornerRadius: 0,
          align: 'inset',
        },
        surfaceTerrain,
        bfw >= 2 && bfh >= 2 ? 0.09 : 0.068,
        0.45,
        0.085,
      );
      ownedGeos.push(ringGeo);
      const ringMesh = new THREE.Mesh(ringGeo, this.branchRingMat);
      ringMesh.renderOrder = 12;
      ringMesh.frustumCulled = false;
      ghostRoot.add(ringMesh);
    } else {
      const valid = canPlacePath(state, anchorRow, anchorCol, undefined, pathType, effRot);
      const existing = getPathAt(state, anchorRow, anchorCol);
      const isUpgrade = valid && existing === 'DIRT_PATH' && pathType === 'COBBLE_PATH';
      const cellState: PlacementGridCellState = isUpgrade
        ? 'refund_road'
        : valid
          ? 'ok'
          : 'blocked';

      // 1. 1×1, 2×1, or 2×2 subunit footprint pad
      const cells: PlacementGridCell[] = [];
      for (let dr = 0; dr < pfh; dr += 1) {
        for (let dc = 0; dc < pfw; dc += 1) {
          cells.push({
            row: anchorRow + dr,
            col: anchorCol + dc,
            blocked: !valid,
            state: cellState,
          });
        }
      }
      const padGeo = buildPlacementGridGeometry(
        cells,
        {
          minRow: anchorRow,
          minCol: anchorCol,
          maxRow: anchorRow + pfh - 1,
          maxCol: anchorCol + pfw - 1,
        },
        valid,
        surfaceTerrain,
        0.072,
      );
      ownedGeos.push(padGeo);
      const padMesh = new THREE.Mesh(padGeo, this.gridMat);
      padMesh.renderOrder = 10;
      padMesh.frustumCulled = false;
      ghostRoot.add(padMesh);

      // 2. Live 3D ghost mesh (shadowless, auto-oriented & connected for walls/gates/benches/1.0u roads)
      let meshGroup: THREE.Group;
      if (pathType === 'DIRT_PATH' || pathType === 'COBBLE_PATH') {
        meshGroup = this.assets.instantiate(pathType === 'DIRT_PATH' ? 'path_dirt' : 'path_stone');
        meshGroup.position.set(wx, Math.max(0, elev) + 0.085, wz);
        meshGroup.scale.setScalar(1.0);
      } else if (pathType === 'WOOD_FENCE' || pathType === 'STONE_WALL') {
        const isWood = pathType === 'WOOD_FENCE';
        meshGroup = new THREE.Group();
        meshGroup.position.set(wx, Math.max(0, elev) + 0.08, wz);
        const post = this.assets.instantiate(isWood ? 'wood_fence' : 'stone_wall');
        meshGroup.add(post);
        const armId = isWood ? 'wood_fence_arm' : 'stone_wall_arm';
        const armHeightStagger = ((anchorRow + anchorCol) & 1) * 0.002;
        const dirs: readonly [number, number, number][] = [
          [0, 1, 0],
          [0, -1, Math.PI],
          [1, 0, -Math.PI * 0.5],
          [-1, 0, Math.PI * 0.5],
        ];
        for (const [dr, dc, rotY] of dirs) {
          const kind = getWallConnectionKind(
            state,
            anchorRow + dr,
            anchorCol + dc,
            undefined,
            undefined,
            pathType,
          );
          if (kind !== 'none') {
            const arm = this.assets.instantiate(armId);
            arm.rotation.y = rotY;
            const nbPath = kind === 'path' ? getPathAt(state, anchorRow + dr, anchorCol + dc) : undefined;
            const isGateNb =
              nbPath === 'WOOD_GATE' ||
              nbPath === 'STONE_GATE' ||
              nbPath === 'STONE_ARCH_GATE';
            const sx =
              isWood && (kind === 'building' || kind === 'border')
                ? 0.50 / 0.255
                : isGateNb
                  ? 0.38 / 0.255
                  : 1.0;
            arm.scale.set(sx, 1, 1);
            arm.position.y = armHeightStagger;
            meshGroup.add(arm);
          }
        }
      } else {
        const built = this.v2Kit.buildPathOrDecor(pathType, state, anchorRow, anchorCol, this.assets, effRot);
        meshGroup = built.group;
        meshGroup.position.set(wx, Math.max(0, elev) + 0.08, wz);
      }

      const tintR = !valid ? 0.92 : isUpgrade ? 0.96 : 0.36;
      const tintG = !valid ? 0.34 : isUpgrade ? 0.76 : 0.90;
      const tintB = !valid ? 0.28 : isUpgrade ? 0.30 : 0.48;
      const tintA = !valid ? 0.54 : isUpgrade ? 0.44 : 0.42;

      const seen = new Map<THREE.Material, THREE.ShaderMaterial>();
      const cloneOne = (mat: THREE.Material): THREE.Material => {
        const prev = seen.get(mat);
        if (prev) return prev;
        if (mat instanceof THREE.ShaderMaterial) {
          const copy = mat.clone();
          for (const [k, u] of Object.entries(this.sharedUniforms)) {
            if (k in copy.uniforms) copy.uniforms[k] = u;
          }
          copy.uniforms.uOverlayTint = {
            value: new THREE.Vector4(tintR, tintG, tintB, tintA),
          };
          seen.set(mat, copy);
          clonedMats.push(copy);
          return copy;
        }
        return mat;
      };
      disableShadowLayers(meshGroup);
      meshGroup.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const mesh = obj as THREE.Mesh;
          if (Array.isArray(mesh.material)) mesh.material = mesh.material.map(cloneOne);
          else if (mesh.material) mesh.material = cloneOne(mesh.material);
        }
      });
      ghostRoot.add(meshGroup);

      // 3. Subtle warm night light-radius ring for Wooden Torch & Street Lamp
      if (pathType === 'WOOD_TORCH' || pathType === 'STREET_LAMP') {
        const lightRadius = pathType === 'STREET_LAMP' ? 7.8 : 5.8;
        (this.lightRadiusRingMat.uniforms.uCore!.value as THREE.Color).setHex(
          valid ? 0xffd878 : 0xff705c,
        );
        this.lightRadiusRingMat.uniforms.uOpacity!.value = valid ? 0.58 : 0.30;
        const lightRingGeo = buildContourRingGeometry(
          { type: 'circle', cx: wx, cz: wz, radius: lightRadius },
          surfaceTerrain,
          0.14,
          0,
          0.078,
        );
        ownedGeos.push(lightRingGeo);
        const lightRingMesh = new THREE.Mesh(lightRingGeo, this.lightRadiusRingMat);
        lightRingMesh.renderOrder = 11;
        lightRingMesh.frustumCulled = false;
        ghostRoot.add(lightRingMesh);
      }
    }

    this.overlayGroup.add(ghostRoot);
    this.pathHoverGhost = {
      group: ghostRoot,
      materials: clonedMats,
      geometries: ownedGeos,
    };
  }

  private clearPathHoverGhost(): void {
    this.pathHoverGhostKey = '';
    if (!this.pathHoverGhost) return;
    this.overlayGroup.remove(this.pathHoverGhost.group);
    for (const m of this.pathHoverGhost.materials) m.dispose();
    for (const g of this.pathHoverGhost.geometries) g.dispose();
    this.pathHoverGhost = null;
  }

  /**
   * Pixel-accurate world picking: (1) true 3D depth-sorted proxies (tight 1x1 path/border/prop
   * constructs, split tree trunk/canopy cylinders, and exact Triangle-BVH-verified buildings with
   * foreground terrain cutoff so empty air beside roofs/spires or rear foundation skirts never
   * steal 1-tile paths), (2) exact ground cell paths & building courtyards before ponds,
   * (3) strictly capped canvas-local screen-space magnetic fallback (`22px` touch / `2px` mouse),
   * (4) sculpted ground fallbacks (wild trees / obstacles / nature finds / pond field / rim plot / grass).
   */
  public pickWorldAtClientPoint(
    clientX: number,
    clientY: number,
    pointerType = 'touch',
  ): WorldPickResult {
    const state = this.currentState;
    if (!state) return null;

    const bounds = computeMapMicroBounds(state);
    const raycaster = this.cameraController.getRaycasterForClientPoint(clientX, clientY);

    // Analytical ground hit (< 0.002ms incl. raised NE/NW rim & ponds) computed upfront so
    // Stage 1 rejects triangles strictly behind the foreground terrain surface.
    let wx: number | null = null;
    let wz: number | null = null;
    let groundDist = Infinity;
    const groundHit = intersectAnalyticalTerrain(
      raycaster.ray.origin,
      raycaster.ray.direction,
      state.ponds,
      bounds,
    );
    if (groundHit) {
      wx = groundHit.x;
      wz = groundHit.z;
      groundDist = Math.hypot(
        groundHit.x - raycaster.ray.origin.x,
        groundHit.y - raycaster.ray.origin.y,
        groundHit.z - raycaster.ray.origin.z,
      );
    } else {
      const planeHit = this.cameraController.screenToPlaneXZ(clientX, clientY, 0);
      if (planeHit) {
        wx = planeHit.x;
        wz = planeHit.z;
        groundDist = Math.hypot(
          planeHit.x - raycaster.ray.origin.x,
          -raycaster.ray.origin.y,
          planeHit.z - raycaster.ray.origin.z,
        );
      }
    }

    // 1. True 3D depth-sorted proxy volumes + exact visible Triangle BVH verification on buildings
    const isTouch = pointerType === 'touch';
    const groundY = groundHit ? groundHit.y : 0;
    const pathModeActive = Boolean(
      this.pathCursorGrid?.visible || this.pathHoverGhost?.group.visible,
    );
    const hits = raycaster.intersectObjects(this.pickProxies, false);
    let bestPrimaryDist = Infinity;
    let primary: NonNullable<WorldPickResult> | null = null;
    let secondary: NonNullable<WorldPickResult> | null = null;
    for (let i = 0; i < hits.length; i += 1) {
      const hit = hits[i]!;
      // hits are sorted ascending by proxy entry distance; once entry >= bestPrimaryDist,
      // no remaining proxy or mesh triangle inside it can be closer.
      if (hit.distance >= bestPrimaryDist) break;

      const pick = hit.object.userData.pick as NonNullable<WorldPickResult> | undefined;
      if (!pick) continue;

      if (pick.kind === 'building') {
        const meta = hit.object.userData.buildingMeta as BuildingProxyMeta | undefined;
        if (meta) {
          if (!meta.group.visible) continue;
          const meshDist = raycastObjectTriangleBvh(raycaster.ray, meta.group);
          if (meshDist === null) continue;
          if (meshDist > groundDist + 0.04) continue;
          if (
            !isTouch &&
            wx !== null &&
            wz !== null &&
            shouldPreferUncoveredAlleyPathOverBuildingHit({
              state,
              groundX: wx,
              groundY,
              groundZ: wz,
              rayOrigin: raycaster.ray.origin,
              rayDirection: raycaster.ray.direction,
              buildingId: pick.buildingId,
              meshDist,
              pathModeActive,
            })
          ) {
            continue;
          }
          if (meshDist < bestPrimaryDist) {
            bestPrimaryDist = meshDist;
            primary = pick;
          }
          continue;
        }
        if (hit.distance <= groundDist + 0.04 && hit.distance < bestPrimaryDist) {
          if (
            !isTouch &&
            wx !== null &&
            wz !== null &&
            shouldPreferUncoveredAlleyPathOverBuildingHit({
              state,
              groundX: wx,
              groundY,
              groundZ: wz,
              rayOrigin: raycaster.ray.origin,
              rayDirection: raycaster.ray.direction,
              buildingId: pick.buildingId,
              meshDist: hit.distance,
              pathModeActive,
            })
          ) {
            continue;
          }
          bestPrimaryDist = hit.distance;
          primary = pick;
        }
        continue;
      }

      if (
        pick.kind === 'tree' ||
        pick.kind === 'obstacle' ||
        pick.kind === 'path' ||
        pick.kind === 'merchant' ||
        pick.kind === 'nature_find'
      ) {
        if (hit.distance <= groundDist + 0.08 && hit.distance < bestPrimaryDist) {
          bestPrimaryDist = hit.distance;
          primary = pick;
        }
        continue;
      }

      if (pick.kind === 'pond') {
        // Verify compact pond AABB proxy against exact organic pond silhouette
        const pond = state.ponds.find((p) => p.id === pick.pondId);
        if (!pond || evaluatePondFieldForPond(pond, hit.point.x, hit.point.z) < 0.22) {
          continue;
        }
      }

      if (!secondary) secondary = pick;
    }
    if (primary) return primary;

    // 2. Exact ground micro-cell: 1-tile roads/paths & building courtyards before Stage 3 magnet
    if (wx === null || wz === null) return secondary;
    const mr = Math.floor(wz / CELL_WORLD_SIZE);
    const mc = Math.floor(wx / CELL_WORLD_SIZE);

    // Prioritize placed roads/paths (resolving 2×1 gates/benches to their anchor cell)
    const resolvedAtGround = getResolvedPathAt(state, mr, mc);
    if (resolvedAtGround) {
      return {
        kind: 'path',
        microRow: resolvedAtGround.anchorRow,
        microCol: resolvedAtGround.anchorCol,
        pathType: resolvedAtGround.type,
      };
    }

    // Bare courtyard dirt inside open-yard buildings (FARM_PLOT, TOWN_HALL, Storage, Pens)
    // resolves directly to the building before Stage 3 magnetic fallback so adjacent road
    // magnets never steal courtyard clicks.
    const buildingAtGround = getBuildingAtMicro(state, mr, mc);
    if (buildingAtGround && buildingAtGround.id !== this.hiddenMovingBuildingId) {
      return {
        kind: 'building',
        buildingId: buildingAtGround.id,
        row: buildingAtGround.row,
        col: buildingAtGround.col,
      };
    }

    if (secondary && secondary.kind === 'pond') return secondary;

    // 3. Strictly capped canvas-local magnetic near-miss fallback (cached rect + conservative world prefilter)
    const rect = this.cameraController.getCachedCanvasRect();
    const localX = clientX - rect.left;
    const localY = clientY - rect.top;
    const magnetPx = pointerType === 'mouse' ? MOUSE_MAGNET_RADIUS_PX : TOUCH_MAGNET_RADIUS_PX;
    const maxWorldPrefilter =
      magnetPx / Math.max(1, this.cameraController.cssPixelsPerWorldUnit) + 10.0;
    const maxWorldPrefilterSq = maxWorldPrefilter * maxWorldPrefilter;
    let best: NonNullable<WorldPickResult> | null = null;
    let bestScore = Infinity;
    for (let i = 0; i < this.magnetCandidates.length; i += 1) {
      const cand = this.magnetCandidates[i]!;
      if (cand.pick.kind === 'pond') continue;
      if (
        cand.pick.kind === 'building' &&
        this.hiddenMovingBuildingId &&
        cand.pick.buildingId === this.hiddenMovingBuildingId
      ) {
        continue;
      }
      const dxw = cand.x - wx;
      const dzw = cand.z - wz;
      if (dxw * dxw + dzw * dzw > maxWorldPrefilterSq) continue;
      const p = this.cameraController.projectWorldToScreen(cand.x, cand.y, cand.z);
      if (!p.visible) continue;
      const d = Math.hypot(p.x - localX, p.y - localY);
      if (d > magnetPx) continue;
      const score = cand.isSmallProp ? d - SMALL_PROP_MAGNET_BIAS_PX : d;
      if (score < bestScore) {
        bestScore = score;
        best = cand.pick;
      }
    }
    if (best && (!secondary || secondary.kind !== 'rim_plot' || best.kind === 'building')) {
      return best;
    }
    if (secondary) return secondary;

    // 4. Remaining ground-based fallbacks
    const treeAt = getWildTreeAtMicro(state, mr, mc);
    if (treeAt) return { kind: 'tree', treeId: treeAt.id };
    const obsAt = getGroundObstacleAtMicro(state, mr, mc);
    if (obsAt) return { kind: 'obstacle', obstacleId: obsAt.id };
    const findAt = (state.natureFinds ?? []).find((f) => f.microRow === mr && f.microCol === mc);
    if (findAt) return { kind: 'nature_find', findId: findAt.id };
    for (const pond of state.ponds) {
      if (evaluatePondFieldForPond(pond, wx, wz) >= 0.3) {
        return { kind: 'pond', pondId: pond.id };
      }
    }
    const pondAt = getPondAtMicro(state, mr, mc);
    if (pondAt) return { kind: 'pond', pondId: pondAt.id };

    const tile = getTileAt(
      state,
      Math.floor(mr / SUBDIVISIONS_PER_PLOT),
      Math.floor(mc / SUBDIVISIONS_PER_PLOT),
    );
    if (!tile) return null;
    if (tile.terrain === 'FOREST' || tile.terrain === 'ROCK') {
      if (tile.building) {
        return { kind: 'building', buildingId: tile.building.id, row: tile.row, col: tile.col };
      }
      return { kind: 'rim_plot', row: tile.row, col: tile.col, terrain: tile.terrain };
    }
    return { kind: 'grass', microRow: mr, microCol: mc };
  }

  /**
   * Maps a viewport client pointer cleanly to a target micro-grid cell for building/path placement.
   */
  public pickPlacementMicroCoord(
    clientX: number,
    clientY: number,
    buildingType?: BuildingType,
  ): { readonly microRow: number; readonly microCol: number; readonly elevation: number } | null {
    const state = this.currentState;
    if (!state) return null;

    const isRimBuilding = buildingType ? isMacroPlotAlignedBuilding(buildingType) : false;
    const planeY = isRimBuilding ? RIM_TERRACE_ELEVATION : 0;

    let wx: number | null = null;
    let wz: number | null = null;
    if (!buildingType) {
      const bounds = computeMapMicroBounds(state);
      const raycaster = this.cameraController.getRaycasterForClientPoint(clientX, clientY);
      const hit = intersectAnalyticalTerrain(
        raycaster.ray.origin,
        raycaster.ray.direction,
        state.ponds,
        bounds,
      );
      if (hit) {
        wx = hit.x;
        wz = hit.z;
      }
    }
    if (wx === null || wz === null) {
      const pt = this.cameraController.screenToPlaneXZ(clientX, clientY, planeY);
      if (!pt) return null;
      wx = pt.x;
      wz = pt.z;
    }

    if (isRimBuilding) {
      const macroR = Math.floor(wz / PLOT_WORLD_SIZE);
      const macroC = Math.floor(wx / PLOT_WORLD_SIZE);
      return {
        microRow: macroR * SUBDIVISIONS_PER_PLOT,
        microCol: macroC * SUBDIVISIONS_PER_PLOT,
        elevation: RIM_TERRACE_ELEVATION,
      };
    }

    return {
      microRow: Math.floor(wz / CELL_WORLD_SIZE),
      microCol: Math.floor(wx / CELL_WORLD_SIZE),
      elevation: 0,
    };
  }

  private lastVillagerHoverClientX = Number.NaN;
  private lastVillagerHoverClientY = Number.NaN;

  /**
   * Resolves cursor hover against live 3D villagers and feeds the isometric camera's world
   * position into `LiveVillagerSystem` so hovered villagers smoothly turn, look up at the
   * camera, wave/salute, and show one brief dialogue box before returning to their task.
   */
  public updateVillagerCursorHover(
    clientX: number | null,
    clientY: number | null,
  ): string | null {
    if (clientX === null || clientY === null || !this.currentState) {
      this.lastVillagerHoverClientX = Number.NaN;
      this.lastVillagerHoverClientY = Number.NaN;
      this.villagers.setCursorHover(null, this.cameraController.camera.position, true);
      return null;
    }
    const rect = this.cameraController.getCachedCanvasRect();
    const localX = clientX - rect.left;
    const localY = clientY - rect.top;
    if (localX < 0 || localY < 0 || localX > rect.width || localY > rect.height) {
      this.lastVillagerHoverClientX = Number.NaN;
      this.lastVillagerHoverClientY = Number.NaN;
      this.villagers.setCursorHover(null, this.cameraController.camera.position, true);
      return null;
    }
    const cursorMoved =
      !Number.isFinite(this.lastVillagerHoverClientX) ||
      Math.hypot(
        clientX - this.lastVillagerHoverClientX,
        clientY - this.lastVillagerHoverClientY,
      ) >= 4;
    if (cursorMoved) {
      this.lastVillagerHoverClientX = clientX;
      this.lastVillagerHoverClientY = clientY;
    }
    const rc = this.cameraController.getRaycasterForClientPoint(clientX, clientY);
    const hoveredId = this.villagers.pickVillagerAtCursor(
      rc.ray.origin,
      rc.ray.direction,
      (wx, wy, wz) => this.cameraController.projectWorldToScreen(wx, wy, wz),
      localX,
      localY,
      30,
    );
    this.villagers.setCursorHover(
      hoveredId,
      this.cameraController.camera.position,
      cursorMoved,
    );
    return this.villagers.getHoveredVillagerId();
  }

  public clearVillagerCursorHover(): void {
    this.lastVillagerHoverClientX = Number.NaN;
    this.lastVillagerHoverClientY = Number.NaN;
    this.villagers.setCursorHover(null, this.cameraController.camera.position, true);
  }

  public setMayorDisplayName(name: string | null | undefined): void {
    this.villagers?.setMayorDisplayName?.(name);
  }

  /**
   * Mobile touch (or open-ground click) tap-to-greet against live 3D villagers:
   * immediately triggers a 3.4s Stage-2 wave + contextual dialogue bubble.
   */
  public tryTapGreetVillager(
    clientX: number,
    clientY: number,
    maxRadiusPx = 36,
  ): {
    readonly villagerId: string;
    readonly worldX: number;
    readonly worldZ: number;
    readonly pitchMultiplier: number;
    readonly isTourGuide: boolean;
  } | null {
    if (!this.currentState) return null;
    const rect = this.cameraController.getCachedCanvasRect();
    const localX = clientX - rect.left;
    const localY = clientY - rect.top;
    if (localX < 0 || localY < 0 || localX > rect.width || localY > rect.height) {
      return null;
    }
    const rc = this.cameraController.getRaycasterForClientPoint(clientX, clientY);
    const hitId = this.villagers.pickVillagerAtCursor(
      rc.ray.origin,
      rc.ray.direction,
      (wx, wy, wz) => this.cameraController.projectWorldToScreen(wx, wy, wz),
      localX,
      localY,
      maxRadiusPx,
      true,
    );
    if (!hitId) return null;
    const pos = this.villagers.triggerVillagerTapGreeting(
      hitId,
      this.cameraController.camera.position,
      3.4,
    );
    if (!pos) return null;
    return {
      villagerId: hitId,
      worldX: pos.worldX,
      worldZ: pos.worldZ,
      pitchMultiplier: pos.pitchMultiplier,
      isTourGuide: pos.isTourGuide,
    };
  }

  public triggerVillagerTapGreetingById(
    villagerId: string,
    holdSeconds = 5.4,
  ): {
    readonly villagerId: string;
    readonly worldX: number;
    readonly worldZ: number;
    readonly pitchMultiplier: number;
    readonly isTourGuide: boolean;
  } | null {
    const pos = this.villagers.triggerVillagerTapGreeting(
      villagerId,
      this.cameraController.camera.position,
      holdSeconds,
    );
    if (!pos) return null;
    return {
      villagerId,
      worldX: pos.worldX,
      worldZ: pos.worldZ,
      pitchMultiplier: pos.pitchMultiplier,
      isTourGuide: pos.isTourGuide,
    };
  }

  public clearVillagerTapGreeting(): void {
    this.villagers.clearVillagerTapGreeting();
  }

  public consumeVillagerGreetAudioPos(): {
    readonly worldX: number;
    readonly worldZ: number;
    readonly pitchMultiplier: number;
  } | null {
    return this.villagers.consumePendingGreetAudioPos();
  }

  public getActiveVillagerDialogue(): VillagerDialogueBubble | null {
    return this.villagers.getActiveVillagerDialogue();
  }

  public getVillagerLiveSummary(villagerId: string): VillagerLiveSummary | null {
    return this.villagers.getVillagerLiveSummary(villagerId);
  }

  public getAllVillagerLiveSummaries(): readonly VillagerLiveSummary[] {
    return this.villagers.getAllVillagerLiveSummaries();
  }

  public getVillagerWorldPosition(
    villagerId: string,
  ): { readonly x: number; readonly y: number; readonly z: number } | null {
    return this.villagers.getVillagerWorldPosition(villagerId);
  }

  public getActiveVillagerChatCues(): readonly VillagerChatCue[] {
    return this.villagers.getActiveVillagerChatCues();
  }

  public renderFrame(
    dtSeconds: number,
    worldClockSeconds: number,
    dayNumber = 1,
  ): WorldClockSnapshot {
    const safeDt = Math.min(0.1, Math.max(0, dtSeconds));
    this.elapsedSeconds += safeDt;

    this.cameraController.update(safeDt);
    const camFocus = this.cameraController.target;
    const viewWidth = this.cameraController.viewWidthWorld;
    const viewHeight = this.cameraController.viewHeightWorld;
    this.lighting.setCameraFrustum({
      focusX: camFocus.x,
      focusZ: camFocus.z,
      viewWidth,
      viewHeight,
    });

    const snap = this.lighting.update(
      this.elapsedSeconds,
      worldClockSeconds,
      dayNumber,
    );

    const state = this.currentState;
    const isEvening = snap.phase === 'DUSK' || snap.phase === 'NIGHT';

    // Inertial spin-up / coast-down on Windmill Sails & Sawmill Wheels
    const hungerMult = state ? hungerProductionMultiplier(state) : 1.0;
    if (state && this.animatedRotors.length > 0) {
      const rotorLerp = 1 - Math.exp(-2.4 * safeDt);
      for (const rotor of this.animatedRotors) {
        const b = getBuildingById(state, rotor.buildingId);
        let targetMult: number;
        if (!b || b.type === 'SAWMILL') {
          targetMult = isSawmillActivelyProcessing(state, b) ? hungerMult : 0.0;
        } else if (b.type === 'WINDMILL') {
          targetMult = computeWindmillTargetSpeedMultiplier(state, b);
        } else if (b.assignedWorkers > 0 && isBuildingOperational(b)) {
          if (b.type === 'FARM_PLOT') {
            targetMult = isBuildingStorageFull(b) ? 0.18 : hungerMult;
          } else {
            targetMult = isBuildingStorageFull(b) ? 0.14 : hungerMult;
          }
        } else {
          targetMult = 0.14;
        }
        const targetSpeed = rotor.speed * targetMult;
        rotor.currentSpeed += (targetSpeed - rotor.currentSpeed) * rotorLerp;
        if (targetSpeed === 0 && Math.abs(rotor.currentSpeed) < 0.002) {
          rotor.currentSpeed = 0;
        }
        if (rotor.currentSpeed !== 0) {
          const deltaAngle = safeDt * rotor.currentSpeed;
          if (rotor.axis === 'z') {
            rotor.node.rotation.z += deltaAngle;
          } else {
            rotor.node.rotation.x += deltaAngle;
          }
        }
      }
    }

    // Town Well Windlass cranking rotation while any Farmer is actively filling a bucket at the well
    if (state && this.wellWindlasses.length > 0) {
      const distractedWaterFarms = this.villagers.getDistractedWaterFarmIds();
      for (let wi = 0; wi < this.wellWindlasses.length; wi += 1) {
        const ww = this.wellWindlasses[wi]!;
        let cranking = false;
        for (let ti = 0; ti < state.tiles.length; ti += 1) {
          const fb = state.tiles[ti]!.building;
          if (!fb || fb.type !== 'FARM_PLOT' || !isBuildingOperational(fb)) continue;
          const trip = fb.waterTrip;
          if (!trip || trip.phase !== 'TO_WELL') continue;
          if (distractedWaterFarms.has(fb.id)) continue;
          if (
            trip.wellBuildingId &&
            trip.wellBuildingId !== ww.buildingId &&
            Boolean(getBuildingById(state, trip.wellBuildingId))
          ) {
            continue;
          }
          if (trip.legTotalSeconds - trip.legElapsedSeconds <= WATER_WELL_FILL_PAUSE_SECONDS) {
            cranking = true;
            break;
          }
        }
        if (cranking) {
          ww.node.rotation.x += safeDt * 4.2;
        }
      }
    }

    // Smooth per-frame Farm Water Barrel fill tracking
    if (state && this.buildingStockEntries.length > 0) {
      const lerpAlpha = 1 - Math.exp(-14.0 * safeDt);
      for (let si = 0; si < this.buildingStockEntries.length; si += 1) {
        const entry = this.buildingStockEntries[si]!;
        const fillNode = entry.barrelWaterFill;
        if (!fillNode) continue;
        const fb = getBuildingById(state, entry.buildingId);
        if (!fb || fb.type !== 'FARM_PLOT' || !isBuildingOperational(fb)) continue;
        const target = evaluateFarmBarrelWaterFill(fb.waterCurrent, fb.level);
        fillNode.visible = target.visible;
        const dy = target.y - fillNode.position.y;
        if (Math.abs(dy) <= 1e-4) {
          fillNode.position.y = target.y;
        } else {
          fillNode.position.y += dy * lerpAlpha;
        }
      }
    }

    // Live Stone Quarry 7.6s pit-to-workbench crane hoist & Miner breaking-slab handoff cycle
    if (state && this.quarryHoists.length > 0) {
      const idleLerp = 1 - Math.exp(-3.4 * safeDt);
      const resumeLerp = 1 - Math.exp(-10.0 * safeDt);
      for (const qh of this.quarryHoists) {
        const b = getBuildingById(state, qh.buildingId);
        const active = isQuarryActivelyHoisting(state, b);
        if (active) {
          qh.cycleTime = (qh.cycleTime + safeDt) % QUARRY_HOIST_CYCLE_SECONDS;
          qh.activeBlend = Math.min(1, qh.activeBlend + safeDt * 2.8);
          const pose = evaluateQuarryHoistPose(qh.cycleTime / QUARRY_HOIST_CYCLE_SECONDS, qh.pivotY);
          const alpha = qh.activeBlend >= 0.99 ? 1.0 : resumeLerp;
          qh.currentRotY += (pose.rotY - qh.currentRotY) * alpha;
          qh.currentDrop += (pose.drop - qh.currentDrop) * alpha;
          qh.currentWorkScale += (pose.workStoneScale - qh.currentWorkScale) * alpha;

          qh.cranePivot.rotation.y = qh.currentRotY;
          qh.cable.scale.y = Math.max(0.05, qh.currentDrop);
          qh.hoistRock.position.y = -qh.currentDrop;
          qh.hoistRock.visible = pose.hoistRockVisible;
          qh.workStone.visible = pose.workStoneVisible;
          qh.workStone.scale.copy(qh.workBaseScale).multiplyScalar(qh.currentWorkScale);
        } else {
          qh.activeBlend = 0;
          const restDrop = Math.min(Math.max(0.55, qh.pivotY - 0.26), 0.74);
          qh.currentRotY += (0 - qh.currentRotY) * idleLerp;
          qh.currentDrop += (restDrop - qh.currentDrop) * idleLerp;
          qh.currentWorkScale += (1.0 - qh.currentWorkScale) * idleLerp;

          qh.cranePivot.rotation.y = qh.currentRotY;
          qh.cable.scale.y = Math.max(0.05, qh.currentDrop);
          qh.hoistRock.position.y = -qh.currentDrop;
          qh.hoistRock.visible = false;
          qh.workStone.visible = true;
          qh.workStone.scale.copy(qh.workBaseScale).multiplyScalar(qh.currentWorkScale);
        }
      }
    }

    // Live Sawmill reciprocating gang-saw, high-speed circular buzz-saw & 5.0s log-feed carriage
    if (state && this.sawmillMachines.length > 0) {
      const actLerp = 1 - Math.exp(-3.2 * safeDt);
      for (const sm of this.sawmillMachines) {
        const b = getBuildingById(state, sm.buildingId);
        const active = isSawmillActivelyProcessing(state, b);
        const targetAct = active ? 1.0 : 0.0;
        sm.activity += (targetAct - sm.activity) * actLerp;
        if (targetAct === 0 && sm.activity < 0.001) sm.activity = 0;
        if (targetAct === 1 && sm.activity > 0.999) sm.activity = 1;

        sm.phaseTime += safeDt * sm.activity;
        const sawWave = Math.sin(sm.phaseTime * 5.2);
        if (sm.saw) {
          sm.saw.position.y = sm.sawBaseY + sawWave * 0.14 * sm.activity;
        }
        if (sm.blade && sm.activity !== 0) {
          sm.blade.rotation.x += safeDt * 9.5 * sm.activity;
        }
        if (sm.capstan && sm.activity !== 0) {
          sm.capstan.rotation.y -= safeDt * 1.15 * sm.activity;
        }
        if (sm.beam) {
          sm.beam.rotation.z = -sawWave * 0.21 * sm.activity;
        }
        if (sm.pumpBar) {
          sm.pumpBar.position.y = sm.pumpBarBaseY - sawWave * 0.13 * sm.activity;
        }
        if (sm.carriage) {
          const targetOffset = evaluateSawmillCarriageOffset(sm.phaseTime) * sm.activity;
          sm.carriage.position.z = sm.carriageBaseZ + targetOffset;
        }
      }
    }

    // Active-only chimney/oven smoke puffs & idle-safe oven/smoker Flame meshes (pauses cleanly when idle, full, or unstaffed!)
    if (state && this.smokeEmitters.length > 0) {
      for (let i = 0; i < this.smokeEmitters.length; i += 1) {
        const em = this.smokeEmitters[i]!;
        let active = false;
        if (em.eveningOnly) {
          active = isEvening;
        } else {
          const b = getBuildingById(state, em.buildingId);
          active = isBuildingEmittingWorkshopSmoke(state, b);
        }
        if (em.flameNodes.length > 0) {
          for (let fi = 0; fi < em.flameNodes.length; fi += 1) {
            const fn = em.flameNodes[fi]!;
            if (fn.visible !== active) fn.visible = active;
          }
        }

        em.cooldown -= safeDt;
        if (em.cooldown > 0) continue;

        if (em.eveningOnly) {
          em.cooldown = isEvening ? 2.1 + Math.abs(Math.sin(this.elapsedSeconds + em.x)) * 1.4 : 1.5;
        } else {
          em.cooldown = active
            ? 0.95 + Math.abs(Math.sin(this.elapsedSeconds * 1.3 + em.z)) * 0.65
            : 1.25;
        }

        if (active) {
          this.vfx.emitSmokePuff(em.x, em.y, em.z, em.warmHearth);
        }
      }
    }

    // Tactile squash-and-stretch settle, completion pop & collect pulses
    if (this.buildingJuiceAnims.length > 0) {
      this.pipeline.invalidateShadows();
      for (let i = this.buildingJuiceAnims.length - 1; i >= 0; i -= 1) {
        const anim = this.buildingJuiceAnims[i]!;
        anim.age += safeDt;
        const obj = this.objectByPickKey.get(`building:${anim.buildingId}`);
        if (!obj || anim.age >= anim.duration) {
          if (obj && (anim.kind === 'celebrate' || this.selectionKey !== `building:${anim.buildingId}`)) {
            obj.scale.set(1, 1, 1);
          }
          this.buildingJuiceAnims.splice(i, 1);
          continue;
        }
        if (anim.kind !== 'celebrate' && this.selectionKey === `building:${anim.buildingId}`) continue;
        const t = Math.min(1, anim.age / anim.duration);
        if (anim.kind === 'settle') {
          const env = Math.exp(-t * 5.2) * Math.sin(t * Math.PI * 1.8);
          obj.scale.set(1 + env * 0.08, Math.max(0.84, 1 - env * 0.11), 1 + env * 0.08);
        } else if (anim.kind === 'celebrate') {
          const env = Math.sin(t * Math.PI) * (1 - t * 0.35);
          obj.scale.set(1 + env * 0.09, 1 + env * 0.13, 1 + env * 0.09);
        } else {
          const env = Math.sin(t * Math.PI);
          obj.scale.set(1 + env * 0.055, 1 + env * 0.075, 1 + env * 0.055);
        }
      }
    }

    // Seed Wagon forward perimeter-road arrival roll-in & departure roll-out
    if (this.merchantEntry && this.merchantEntry.arriveProgress < 1) {
      this.merchantEntry.arriveProgress = Math.min(
        1,
        this.merchantEntry.arriveProgress + safeDt / MERCHANT_ARRIVE_DURATION_SEC,
      );
      this.applyMerchantArrivalPose(this.merchantEntry, this.merchantEntry.arriveProgress, true);
    }
    if (this.departingMerchant) {
      const dep = this.departingMerchant;
      dep.progress = Math.min(1, dep.progress + safeDt / MERCHANT_DEPART_DURATION_SEC);
      const t = dep.progress;
      const rig = dep.rig;
      const ponds = this.currentState?.ponds ?? [];

      // Phase 1 (`0.00 -> 0.18`): Pack away grounded barrel & seed sack + lift front hitch shafts
      const packT = Math.min(1, t / 0.18);
      if (!dep.emittedPackDust) {
        dep.emittedPackDust = true;
        this.vfx.emitPlacementDust(dep.startX, dep.baseY + 0.02, dep.startZ, 0.56);
      }
      if (rig.stallDisplay) {
        if (packT >= 1) {
          rig.stallDisplay.visible = false;
          rig.stallDisplay.scale.set(0.001, 0.001, 0.001);
        } else {
          const packScale =
            packT < 0.25
              ? 1 + (packT / 0.25) * 0.08
              : Math.max(0.01, 1.08 * Math.pow(1 - (packT - 0.25) / 0.75, 2));
          rig.stallDisplay.visible = true;
          rig.stallDisplay.scale.setScalar(packScale);
        }
      }
      if (rig.hitchShafts) {
        const smoothLift = packT * packT * (3 - 2 * packT);
        rig.hitchShafts.rotation.z = MERCHANT_HITCH_LIFT_RAD * smoothLift;
      }

      // Phase 2 (`0.18 -> 1.00`): Accelerate smoothly into a steady forward trot down the perimeter road
      const rollU = Math.max(0, Math.min(1, (t - 0.18) / 0.82));
      // Exact C^1 quadratic acceleration (`0 -> 0.45`) into steady cruising velocity (`0.45 -> 1.0`)
      const ease =
        rollU < 0.45
          ? (rollU * rollU) / (0.45 * 1.55)
          : (2 * 0.45 * rollU - 0.45 * 0.45) / (0.45 * 1.55);
      const departRollDist = MERCHANT_DEPART_DIST * ease;
      const totalWheelDist = dep.baseWheelDist + departRollDist;

      const wx = dep.startX + dep.forwardX * departRollDist;
      const wz = dep.startZ + dep.forwardZ * departRollDist;
      const wy =
        rollU <= 0
          ? dep.baseY
          : evaluateTerrainElevation(ponds, wx, wz, dep.bounds) - 0.01;

      const wheelAngle = -totalWheelDist / MERCHANT_WHEEL_RADIUS;
      if (rig.wheelFront) rig.wheelFront.rotation.z = wheelAngle;
      if (rig.wheelRear) rig.wheelRear.rotation.z = wheelAngle;

      if (rig.body) {
        const tugPitch =
          t < 0.18
            ? 0.032 * Math.sin(packT * Math.PI)
            : 0.042 * Math.sin(Math.min(1, rollU / 0.34) * Math.PI);
        const speedEnv = Math.min(1, rollU / 0.25);
        const rollX = Math.sin(departRollDist * 2.35) * 0.030 * speedEnv;
        const bobY = Math.abs(Math.sin(departRollDist * 3.8)) * 0.022 * speedEnv;
        rig.body.rotation.set(rollX, 0, tugPitch);
        rig.body.position.set(-MERCHANT_WHEEL_RADIUS * Math.sin(tugPitch), bobY, 0);
      }

      if (departRollDist >= dep.nextDustDist && departRollDist < 8.8) {
        dep.nextDustDist = departRollDist + 1.7;
        this.vfx.emitPlacementDust(
          wx - dep.forwardX * 0.72,
          wy + 0.02,
          wz - dep.forwardZ * 0.72,
          0.44,
        );
      }

      // Hold 100% full scale down the perimeter road; taper gently only at the far horizon mist edge (`> 9.2u`)
      const horizonFade =
        rollU <= 0.82 ? 1 : Math.max(0.01, 1 - Math.pow((rollU - 0.82) / 0.18, 2));
      dep.group.position.set(wx, wy, wz);
      dep.group.scale.setScalar(horizonFade);

      if (t >= 1) {
        this.merchantGroup.remove(dep.group);
        this.departingMerchant = null;
      }
    }

    // Minimalistic ambient ground twinkle on active 1-tap Nature Finds (zero floating HUD clutter)
    if (this.natureFindsMap.size > 0) {
      for (const entry of this.natureFindsMap.values()) {
        entry.glintTimer -= safeDt;
        if (entry.glintTimer <= 0) {
          entry.glintTimer = 2.2 + Math.abs(Math.sin(this.elapsedSeconds * 1.7 + entry.x + entry.z)) * 1.1;
          this.vfx.emitNatureGlint(entry.x, entry.y, entry.z);
        }
      }
    }

    // Zero-bloat Dusk & Night fireflies drifting gently near pond banks & sunlit-by-day meadows
    const fireflyGlow = this.sharedUniforms.uWarmGlow.value;
    const twilightWarmth = this.sharedUniforms.uTwilightWarmth.value;
    const fireflyActive = fireflyGlow > 0.06 || twilightWarmth > 0.45;
    const fireflyIntensity = Math.max(
      fireflyGlow,
      twilightWarmth > 0.45 ? ((twilightWarmth - 0.45) / 0.55) * 0.45 : 0,
    );
    if (state && fireflyActive) {
      let spawnBudget = 0;
      if (!this.firefliesSeededNight) {
        this.firefliesSeededNight = true;
        spawnBudget = Math.max(
          4,
          Math.round(10 * Math.max(0.35, fireflyIntensity) * this.graphicsProfile.vfxBudgetScale),
        );
        this.fireflySpawnCooldown = 0.18;
      } else {
        this.fireflySpawnCooldown -=
          safeDt * (0.55 + fireflyIntensity * 0.95) * this.graphicsProfile.vfxBudgetScale;
        if (this.fireflySpawnCooldown <= 0) {
          spawnBudget = 1;
          this.fireflySpawnCooldown =
            0.16 + deterministicUnit(this.fireflySpawnSeq + 1, 211, 9091) * 0.18;
        }
      }

      if (spawnBudget > 0) {
        const bounds = computeMapMicroBounds(state);
        for (let si = 0; si < spawnBudget; si += 1) {
          this.fireflySpawnSeq += 1;
          const h1 = deterministicUnit(this.fireflySpawnSeq, 71, 9011);
          const h2 = deterministicUnit(this.fireflySpawnSeq, 137, 9043);
          const h3 = deterministicUnit(this.fireflySpawnSeq, 211, 9091);

          let fx = camFocus.x;
          let fy = 0.45;
          let fz = camFocus.z;
          let foundAnchor = false;

          if (state.ponds.length > 0 && h1 < 0.62) {
            const pond = state.ponds[this.fireflySpawnSeq % state.ponds.length]!;
            if (pond.shape) {
              const angle = h2 * Math.PI * 2;
              const bankR = pond.shape.baseRadius * (0.75 + h3 * 0.43);
              const cosR = Math.cos(pond.shape.rotation);
              const sinR = Math.sin(pond.shape.rotation);
              const lx = Math.cos(angle) * bankR;
              const lz = Math.sin(angle) * bankR * pond.shape.aspect;
              fx = pond.shape.centerX + lx * cosR - lz * sinR;
              fz = pond.shape.centerZ + lx * sinR + lz * cosR;
              const surfY = Math.max(
                WATER_SURFACE_Y,
                evaluateTerrainElevation(state.ponds, fx, fz, bounds),
              );
              fy = surfY + 0.24 + h2 * 0.64;
              foundAnchor = Math.hypot(fx - camFocus.x, fz - camFocus.z) <= viewWidth * 0.95 + 16;
            } else if (pond.cells.length > 0) {
              let sumX = 0;
              let sumZ = 0;
              for (let ci = 0; ci < pond.cells.length; ci += 1) {
                const cell = pond.cells[ci]!;
                sumX += (cell.col + 0.5) * CELL_WORLD_SIZE;
                sumZ += (cell.row + 0.5) * CELL_WORLD_SIZE;
              }
              const pcx = sumX / pond.cells.length;
              const pcz = sumZ / pond.cells.length;
              const angle = h2 * Math.PI * 2;
              const approxBaseR = Math.sqrt(pond.cells.length / Math.PI) * CELL_WORLD_SIZE;
              const bankR = approxBaseR * (0.75 + h3 * 0.43);
              fx = pcx + Math.cos(angle) * bankR;
              fz = pcz + Math.sin(angle) * bankR;
              const surfY = Math.max(
                WATER_SURFACE_Y,
                evaluateTerrainElevation(state.ponds, fx, fz, bounds),
              );
              fy = surfY + 0.24 + h2 * 0.64;
              foundAnchor = Math.hypot(fx - camFocus.x, fz - camFocus.z) <= viewWidth * 0.95 + 16;
            }
          }

          if (!foundAnchor) {
            const minX = (bounds.minMicroCol + 1) * CELL_WORLD_SIZE;
            const maxX = Math.max(minX + 1, bounds.maxMicroCol * CELL_WORLD_SIZE);
            const minZ = (bounds.minMicroRow + 1) * CELL_WORLD_SIZE;
            const maxZ = Math.max(minZ + 1, bounds.maxMicroRow * CELL_WORLD_SIZE);
            const spread = Math.min(18, Math.max(8, viewWidth * 0.42));
            fx = Math.min(maxX, Math.max(minX, camFocus.x + (h1 * 2 - 1) * spread));
            fz = Math.min(maxZ, Math.max(minZ, camFocus.z + (h2 * 2 - 1) * spread));
            const mc = Math.floor(fx / CELL_WORLD_SIZE);
            const mr = Math.floor(fz / CELL_WORLD_SIZE);
            if (!isCellOccupiedByBuilding(state, mr, mc)) {
              fy = evaluateTerrainElevation(state.ponds, fx, fz, bounds) + 0.32 + h3 * 0.78;
              foundAnchor = true;
            }
          }

          if (foundAnchor) {
            this.vfx.emitFirefly(fx, fy, fz);
          }
        }
      }
    } else if (fireflyGlow <= 0.04 && twilightWarmth <= 0.35) {
      this.firefliesSeededNight = false;
    }

    // Subtle dusk/night surface mist wisps drifting over natural ponds
    if (state && fireflyGlow > 0.12 && state.ponds.length > 0) {
      this.pondMistCooldown -= safeDt * Math.max(0.5, this.graphicsProfile.vfxBudgetScale);
      if (this.pondMistCooldown <= 0) {
        this.pondMistSeq += 1;
        const m1 = deterministicUnit(this.pondMistSeq, 53, 8117);
        const m2 = deterministicUnit(this.pondMistSeq, 109, 8231);
        const m3 = deterministicUnit(this.pondMistSeq, 179, 8353);
        this.pondMistCooldown = 1.4 + m1 * 1.0;
        const pond = state.ponds[this.pondMistSeq % state.ponds.length]!;
        let px = 0;
        let pz = 0;
        let hasPondPos = false;
        if (pond.shape) {
          const ang = m2 * Math.PI * 2;
          const r = pond.shape.baseRadius * (0.15 + m3 * 0.45);
          const cosR = Math.cos(pond.shape.rotation);
          const sinR = Math.sin(pond.shape.rotation);
          const lx = Math.cos(ang) * r;
          const lz = Math.sin(ang) * r * pond.shape.aspect;
          px = pond.shape.centerX + lx * cosR - lz * sinR;
          pz = pond.shape.centerZ + lx * sinR + lz * cosR;
          hasPondPos = true;
        } else if (pond.cells.length > 0) {
          const cell = pond.cells[this.pondMistSeq % pond.cells.length]!;
          px = (cell.col + 0.5) * CELL_WORLD_SIZE;
          pz = (cell.row + 0.5) * CELL_WORLD_SIZE;
          hasPondPos = true;
        }
        if (hasPondPos && Math.hypot(px - camFocus.x, pz - camFocus.z) <= viewWidth * 0.95 + 18) {
          this.vfx.emitPondMistWisp(px, 0.08, pz);
        }
      }
    }

    // Flicker placed Wooden Torch flames organically
    for (const tf of this.torchFlames) {
      const f = 0.88 + 0.16 * Math.sin(this.elapsedSeconds * 9.5 + tf.phase);
      const sway = Math.sin(this.elapsedSeconds * 6.2 + tf.phase) * 0.08;
      tf.node.scale.set(0.95 + sway * 0.4, f, 0.95 - sway * 0.4);
      tf.node.rotation.z = sway;
    }

    // Cull off-screen articulated actors outside the isometric ground footprint (+ upwind shadow/flight margin)
    // so zoomed-in views skip 12-node quaternion bone blending & Scene.updateMatrixWorld subtrees without clipping shadows!
    const lightDir = this.sharedUniforms.uLightDir.value;
    const actorCenterX = camFocus.x + lightDir.x * 3.2;
    const actorCenterZ = camFocus.z + lightDir.z * 3.2;
    const actorVisRadius = viewWidth * 0.72 + viewHeight * 0.65 + 16.0;
    const actorVisRadiusSq = actorVisRadius * actorVisRadius;
    const cullActorChildren = (children: readonly THREE.Object3D[]) => {
      for (let i = 0; i < children.length; i += 1) {
        const ch = children[i]!;
        // Island-wide instanced pools (e.g. drifting wind leaves at origin) use per-instance world matrices
        if ((ch as THREE.InstancedMesh).isInstancedMesh) continue;
        const dx = ch.position.x - actorCenterX;
        const dz = ch.position.z - actorCenterZ;
        ch.visible = dx * dx + dz * dz <= actorVisRadiusSq;
      }
    };
    cullActorChildren(this.villagers.group.children);
    cullActorChildren(this.wildlife.group.children);
    cullActorChildren(this.sheepFlocks.group.children);

    if (state) {
      this.sheepFlocks.update(safeDt, this.elapsedSeconds, state);
      if (this.wildlife?.getWildlifePerceptionSnapshot && this.villagers?.setWildlifeSnapshot) {
        const wf = this.wildlife.getWildlifePerceptionSnapshot();
        this.villagers.setWildlifeSnapshot(wf.ducks, wf.deer, wf.rabbits, wf.birds);
      }
      this.villagers.update(safeDt, this.elapsedSeconds, state, isEvening);
      if (this.villagers.consumeVisualPileDirtyFlag()) {
        this.updateDynamicBuildingPiles(state);
      }
      this.wildlife.setVillagerPositions(this.villagers.getAgentPositions());
    }
    this.wildlife.update(safeDt, this.elapsedSeconds);
    this.pondWater.update(safeDt);
    this.vfx.update(safeDt, this.elapsedSeconds);
    this.sleepZzz.update(safeDt, this.elapsedSeconds);
    this.hover.update(safeDt);
    this.selection.update(safeDt);

    const shadowMoved = this.lighting.didShadowFrustumMove;
    this.pipeline.render(
      this.scene,
      this.cameraController.camera,
      this.lighting.shadowCamera,
      safeDt,
      shadowMoved,
    );
    if (this.pendingScreenshotResolvers.length > 0) {
      const resolvers = this.pendingScreenshotResolvers.splice(0);
      let snapCanvas: HTMLCanvasElement | null = null;
      try {
        const src = this.canvasElement;
        if (src.width > 0 && src.height > 0) {
          snapCanvas = document.createElement('canvas');
          const scale = Math.min(1, 1280 / Math.max(src.width, src.height));
          snapCanvas.width = Math.max(1, Math.round(src.width * scale));
          snapCanvas.height = Math.max(1, Math.round(src.height * scale));
          const ctx2d = snapCanvas.getContext('2d');
          if (ctx2d) {
            ctx2d.drawImage(src, 0, 0, snapCanvas.width, snapCanvas.height);
          } else {
            snapCanvas = null;
          }
        }
      } catch {
        snapCanvas = null;
      }
      for (const resolve of resolvers) {
        resolve(snapCanvas);
      }
    }
    if (shadowMoved) {
      this.lighting.clearShadowDirtyFlag();
    }
    this.qualityController.recordFrameSample(
      safeDt * 1000,
      this.pipeline.latestGpuElapsedMs,
    );

    return snap;
  }

  private updateDynamicBuildingPiles(state: TownState): void {
    if (this.buildingStockEntries.length === 0) return;
    const materialCaps = calculateCoreMaterialCaps(state);
    const byId = new Map<string, typeof state.tiles[number]['building']>();
    for (const tile of state.tiles) {
      if (tile.building) byId.set(tile.building.id, tile.building);
    }
    let changed = false;
    for (const entry of this.buildingStockEntries) {
      const b = byId.get(entry.buildingId);
      let primaryStage: 0 | 1 | 2 | 3 | 4 = 0;
      let secondaryStage: 0 | 1 | 2 | 3 | 4 = 0;

      if (b && isBuildingOperational(b)) {
        switch (b.type) {
          case 'WOOD_STORAGE': {
            const wood = state.inventory.WOOD ?? 0;
            primaryStage = computeAdditiveStockStage(wood / Math.max(1, materialCaps.WOOD), wood);
            const lum = state.inventory.MILLED_LUMBER ?? 0;
            secondaryStage = computeAdditiveStockStage(
              lum / Math.max(1, materialCaps.MILLED_LUMBER),
              lum,
            );
            break;
          }
          case 'STONE_STORAGE': {
            const stone = state.inventory.STONE ?? 0;
            primaryStage = computeAdditiveStockStage(stone / Math.max(1, materialCaps.STONE), stone);
            const cut = state.inventory.CUT_STONE ?? 0;
            secondaryStage = computeAdditiveStockStage(
              cut / Math.max(1, materialCaps.CUT_STONE),
              cut,
            );
            break;
          }
          case 'GRANARY_BARN': {
            const wheat = state.inventory.WHEAT ?? 0;
            primaryStage = computeAdditiveStockStage(wheat / Math.max(1, materialCaps.WHEAT), wheat);
            const wool = state.inventory.WOOL ?? 0;
            const cloth = state.inventory.WOVEN_CLOTH ?? 0;
            const textileRatio = Math.max(
              wool / Math.max(1, materialCaps.WOOL),
              cloth / Math.max(1, materialCaps.WOVEN_CLOTH),
            );
            secondaryStage = computeAdditiveStockStage(textileRatio, wool + cloth);
            break;
          }
          default: {
            const maxBuf = Math.max(1, buildingMaxLocalUnits(b));
            const visualStored = Math.max(
              0,
              buildingStoredUnits(b) + this.villagers.getVisualPileAdjustment(b.id),
            );
            primaryStage = computeAdditiveStockStage(visualStored / maxBuf, visualStored);
            break;
          }
        }

        // Dynamic Planted Crop Beds (`BedSlot_1..6` -> `crop_<crop>_s<1..3>.glb`)
        if (b.type === 'FARM_PLOT' && b.cropBeds) {
          for (let bi = 0; bi < entry.bedSlots.length; bi += 1) {
            const slotNode = entry.bedSlots[bi];
            if (!slotNode) continue;
            const bed = b.cropBeds[bi];
            let desiredKey: string | null = null;
            if (bed && bed.seedId) {
              const cropSlug = SEED_DEFINITIONS[bed.seedId].cropId.toLowerCase();
              const ratio = bed.totalSeconds > 0 ? bed.elapsedSeconds / bed.totalSeconds : 1;
              const stage = ratio < 0.35 ? 1 : ratio < 0.95 ? 2 : 3;
              desiredKey = `crop_${cropSlug}_s${stage}`;
            }
            if (entry.bedMountedKeys[bi] !== desiredKey) {
              const prevMesh = entry.bedMountedMeshes[bi];
              if (prevMesh && prevMesh.parent) {
                prevMesh.parent.remove(prevMesh);
              }
              entry.bedMountedMeshes[bi] = null;
              entry.bedMountedKeys[bi] = desiredKey;
              if (desiredKey) {
                const cropMesh = this.assets.instantiate(desiredKey);
                routeFoliageShadowLayers(cropMesh);
                routeSubtreeToDynamicShadow(cropMesh);
                slotNode.add(cropMesh);
                entry.bedMountedMeshes[bi] = cropMesh;
              }
              changed = true;
            }
          }
        }

        // Dynamic Farm Plot Water Barrel fill (`Barrel_WaterFill`)
        if (b.type === 'FARM_PLOT' && entry.barrelWaterFill) {
          applyFarmBarrelWaterFill(entry.barrelWaterFill, b.waterCurrent, b.level);
        }

        // Breeding-free pasture pens keep troughs gently stocked for cozy visual charm
        if (isLivestockBuildingType(b.type)) {
          const troughStage = 2;
          for (let ti = 0; ti < entry.troughNodes.length; ti += 1) {
            const node = entry.troughNodes[ti];
            if (!node) continue;
            const want = ti < troughStage;
            if (node.visible !== want) {
              node.visible = want;
              changed = true;
            }
          }
        }
      }

      if (applyAdditiveStockStages(entry.primary, primaryStage)) changed = true;
      if (applyAdditiveStockStages(entry.secondary, secondaryStage)) changed = true;
    }
    if (changed) {
      this.pipeline.invalidateShadows();
    }
  }

  private clearStaticWorld(): void {
    this.disposeInstancedMeshList(this.horizonGroup, this.horizonInstancedMeshes);
    this.disposeInstancedMeshList(this.rimGroup, this.rimInstancedMeshes);
    this.disposeInstancedMeshList(this.wildTreesGroup, this.wildTreeInstancedMeshes);
    this.disposeInstancedMeshList(this.pathConstructsGroup, this.pathConstructInstancedMeshes);
    this.disposeInstancedMeshList(this.plazaLanternsGroup, this.plazaLanternInstancedMeshes);
    this.disposeInstancedMeshList(this.meadowFloraGroup, this.meadowFloraInstancedMeshes);

    for (const entry of this.buildingsMap.values()) {
      this.disposeBuildingEntry(entry);
    }
    this.buildingsMap.clear();
    this.wildTreeEntries.clear();
    this.obstaclesMap.clear();
    this.merchantEntry = null;
    this.departingMerchant = null;
    this.natureFindsMap.clear();

    this.roadRibbonSystem.clear();
    this.adaptiveTerrainSystem.clear();

    const layerGroups = [
      this.horizonGroup,
      this.rimGroup,
      this.buildingsGroup,
      this.wildTreesGroup,
      this.obstaclesGroup,
      this.flatRoadsGroup,
      this.pathConstructsGroup,
      this.plazaLanternsGroup,
      this.meadowFloraGroup,
      this.merchantGroup,
      this.natureFindsGroup,
    ];
    for (let i = 0; i < layerGroups.length; i += 1) {
      const g = layerGroups[i]!;
      while (g.children.length > 0) {
        g.remove(g.children[0]!);
      }
    }
    this.flatRoadsGroup.add(this.adaptiveTerrainSystem.group, this.roadRibbonSystem.group);
    while (this.proxyGroup.children.length > 0) {
      this.proxyGroup.remove(this.proxyGroup.children[0]!);
    }

    this.pondProxies.length = 0;
    this.rimProxies.length = 0;
    this.rimDeferredStandIns.clear();
    this.rimPickCenters.clear();
    this.rimPerchPoints = [];
    this.rimOccupiedCells = [];
    this.pathConstructProxies.length = 0;
    this.pathConstructObjects.clear();
    this.pathConstructStandIns.clear();
    this.managedPathConstructs.clear();
    this.instancedConstructProxies.clear();
    this.lastPathConstructLightSig = '';
    this.pathConstructMagnetCandidates = [];
    this.flatRoadMagnetCandidates = [];
    this.pathConstructLightSockets = [];
    this.pathConstructOccupiedCells = [];
    this.flatRoadOccupiedCells = [];
    this.plazaLanternLightSockets = [];
    this.plazaLanternOccupiedCells = [];
    this.floraSlotsByCell.clear();
    this.hiddenFloraCells.clear();

    this.pickProxies = [];
    this.objectByPickKey.clear();
    this.deferredStandIns.clear();
    this.pickCenterByKey.clear();
    this.proxyRadiusByKey.clear();
    this.buildingRooftopHeights.clear();
    this.treeTopHeights.clear();
    this.magnetCandidates = [];
    this.animatedRotors = [];
    this.wellWindlasses = [];
    this.quarryHoists = [];
    this.sawmillMachines = [];
    this.buildingStockEntries = [];
    this.smokeEmitters = [];
    this.torchFlames = [];

    if (this.tuftInstMesh) {
      this.tuftInstMesh.dispose();
      this.tuftInstMesh = null;
    }
    this.tuftBaseMatrices = [];
    this.tuftIndicesByCell.clear();
    this.hiddenTuftCells.clear();
    this.maxTuftCount = 0;
    if (this.tuftGeo) {
      this.tuftGeo.dispose();
      this.tuftGeo = null;
    }
    if (this.tuftMat) {
      this.tuftMat.dispose();
      this.tuftMat = null;
    }

    this.lastTerrainKey = '';
    this.lastPondsKey = '';
    this.lastHorizonKey = '';
    this.lastRimKey = '';
    this.lastFloraBaseKey = '';
    this.lastFlatRoadsKey = '';
    this.lastPathConstructsKey = '';
    this.lastPlazaLanternsKey = '';
    this.lastBoundsKey = '';
    this.lastPathsRef = null;
    this.lastPathRotationsRef = null;
  }

  public captureScreenCanvas(): Promise<HTMLCanvasElement | null> {
    try {
      // Render one fresh frame synchronously so the WebGL backbuffer is guaranteed
      // up-to-date and unswapped in this exact turn (even without preserveDrawingBuffer).
      this.pipeline.render(
        this.scene,
        this.cameraController.camera,
        this.lighting.shadowCamera,
        0,
        false,
      );
      const src = this.canvasElement;
      if (src.width > 0 && src.height > 0) {
        const snapCanvas = document.createElement('canvas');
        const scale = Math.min(1, 1280 / Math.max(src.width, src.height));
        snapCanvas.width = Math.max(1, Math.round(src.width * scale));
        snapCanvas.height = Math.max(1, Math.round(src.height * scale));
        const ctx2d = snapCanvas.getContext('2d');
        if (ctx2d) {
          ctx2d.drawImage(src, 0, 0, snapCanvas.width, snapCanvas.height);
          return Promise.resolve(snapCanvas);
        }
      }
    } catch {
      // Fall back to next rendered frame if synchronous capture throws
    }
    return new Promise((resolve) => {
      let settled = false;
      const done = (canvas: HTMLCanvasElement | null) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(canvas);
      };
      const timer = setTimeout(() => {
        const idx = this.pendingScreenshotResolvers.indexOf(done);
        if (idx !== -1) this.pendingScreenshotResolvers.splice(idx, 1);
        done(null);
      }, 4000);
      this.pendingScreenshotResolvers.push(done);
    });
  }

  public dispose(): void {
    if (this.pendingScreenshotResolvers.length > 0) {
      for (const resolve of this.pendingScreenshotResolvers.splice(0)) {
        resolve(null);
      }
    }
    this.canvasElement.removeEventListener('webglcontextrestored', this.onContextRestoredSceneBound, false);
    this.hover.clear();
    this.hoverKey = '';
    this.pondWater.setHoveredPond(null);
    this.selection.clear();
    this.releaseStandInSlot(this.selectionStandIn);
    this.selectionKey = '';
    this.clearStaticWorld();
    this.roadRibbonSystem.dispose();
    this.adaptiveTerrainSystem.dispose();
    this.qualityController.notifyTransientLoad();
    this.clearPlacementPreview();
    this.clearPathHoverGhost();
    this.setPathCursor(null);
    this.directionalPathOverlay.dispose();
    this.territoryBorderOverlay.dispose();
    this.placementTerritoryGrid.dispose();
    this.hover.dispose();
    this.selection.dispose();
    this.gridMat.dispose();
    this.gridXrayMat.dispose();
    this.branchRingMat.dispose();
    this.lightRadiusRingMat.dispose();
    this.proxyBoxGeo.dispose();
    this.proxyCylGeo.dispose();
    this.proxyMat.dispose();
    this.rimCampApronMat.dispose();
    this.farmPlotSoilMat.dispose();
    if (this.islandBundle) {
      this.scene.remove(this.islandBundle.group);
      this.islandBundle.dispose();
      this.islandBundle = null;
    }
    this.vfx.dispose();
    this.sleepZzz.dispose();
    this.sheepFlocks.dispose();
    this.v2Kit.dispose();
    this.wildlife.dispose();
    this.villagers.dispose();
    this.pondWater.dispose();
    this.assets.dispose();
    this.cameraController.dispose();
    this.pipeline.dispose();
  }
}

export type { TerrainType };
