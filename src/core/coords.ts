import {
  BUILDING_DEFINITIONS,
  CELL_WORLD_SIZE,
  SUBDIVISIONS_PER_PLOT,
  TOWN_HALL_START_COL,
  TOWN_HALL_START_ROW,
  isLivestockBuildingType,
  isRotatableBuilding,
  isStorageBuildingType,
  isWorkshopBuildingType,
} from './constants';
import { farmPlotFootprintSizeForLevel } from './farming';
import { livestockPenFootprintSizeForLevel } from './livestock';
import type {
  BuildingType,
  GridCoord,
  IsoPoint,
  MicroBounds,
  PlacedBuilding,
  TerrainType,
  TownState,
  WorldPoint3D,
} from './types';

export const BASE_TILE_WIDTH = 96;
export const BASE_TILE_HEIGHT = 48;
export const MICRO_TILE_WIDTH = BASE_TILE_WIDTH / SUBDIVISIONS_PER_PLOT;
export const MICRO_TILE_HEIGHT = BASE_TILE_HEIGHT / SUBDIVISIONS_PER_PLOT;
export const DEFAULT_TOWN_CENTER_ROW = TOWN_HALL_START_ROW;
export const DEFAULT_TOWN_CENTER_COL = TOWN_HALL_START_COL;
export const RIM_TERRACE_ELEVATION = 0;

export function isRimTerrain(terrain: TerrainType): boolean {
  return terrain === 'FOREST' || terrain === 'ROCK';
}

export function baseElevationForTerrain(terrain: TerrainType): number {
  return isRimTerrain(terrain) ? RIM_TERRACE_ELEVATION : 0;
}

export function pathKey(microRow: number, microCol: number): string {
  return `${microRow}_${microCol}`;
}

export function macroToMicroOrigin(macroRow: number, macroCol: number): GridCoord {
  return {
    row: macroRow * SUBDIVISIONS_PER_PLOT,
    col: macroCol * SUBDIVISIONS_PER_PLOT,
  };
}

export function microToMacro(microRow: number, microCol: number): GridCoord {
  return {
    row: Math.floor(microRow / SUBDIVISIONS_PER_PLOT),
    col: Math.floor(microCol / SUBDIVISIONS_PER_PLOT),
  };
}

export function computeMapMicroBounds(state: TownState): MicroBounds {
  let minMacroRow = Number.POSITIVE_INFINITY;
  let maxMacroRow = Number.NEGATIVE_INFINITY;
  let minMacroCol = Number.POSITIVE_INFINITY;
  let maxMacroCol = Number.NEGATIVE_INFINITY;
  let grassMinMacroRow = Number.POSITIVE_INFINITY;
  let grassMaxMacroRow = Number.NEGATIVE_INFINITY;
  let grassMinMacroCol = Number.POSITIVE_INFINITY;
  let grassMaxMacroCol = Number.NEGATIVE_INFINITY;

  for (const tile of state.tiles) {
    if (tile.row < minMacroRow) minMacroRow = tile.row;
    if (tile.row > maxMacroRow) maxMacroRow = tile.row;
    if (tile.col < minMacroCol) minMacroCol = tile.col;
    if (tile.col > maxMacroCol) maxMacroCol = tile.col;
    if (tile.terrain === 'GRASS') {
      if (tile.row < grassMinMacroRow) grassMinMacroRow = tile.row;
      if (tile.row > grassMaxMacroRow) grassMaxMacroRow = tile.row;
      if (tile.col < grassMinMacroCol) grassMinMacroCol = tile.col;
      if (tile.col > grassMaxMacroCol) grassMaxMacroCol = tile.col;
    }
  }

  if (!Number.isFinite(minMacroRow)) {
    return {
      minMacroRow: 0,
      maxMacroRow: 0,
      minMacroCol: 0,
      maxMacroCol: 0,
      minMicroRow: 0,
      maxMicroRow: SUBDIVISIONS_PER_PLOT - 1,
      minMicroCol: 0,
      maxMicroCol: SUBDIVISIONS_PER_PLOT - 1,
      grassMinMicroRow: 0,
      grassMaxMicroRow: SUBDIVISIONS_PER_PLOT - 1,
      grassMinMicroCol: 0,
      grassMaxMicroCol: SUBDIVISIONS_PER_PLOT - 1,
    };
  }

  const gMinR = Number.isFinite(grassMinMacroRow) ? grassMinMacroRow : minMacroRow;
  const gMaxR = Number.isFinite(grassMaxMacroRow) ? grassMaxMacroRow : maxMacroRow;
  const gMinC = Number.isFinite(grassMinMacroCol) ? grassMinMacroCol : minMacroCol;
  const gMaxC = Number.isFinite(grassMaxMacroCol) ? grassMaxMacroCol : maxMacroCol;

  return {
    minMacroRow,
    maxMacroRow,
    minMacroCol,
    maxMacroCol,
    minMicroRow: minMacroRow * SUBDIVISIONS_PER_PLOT,
    maxMicroRow: maxMacroRow * SUBDIVISIONS_PER_PLOT + (SUBDIVISIONS_PER_PLOT - 1),
    minMicroCol: minMacroCol * SUBDIVISIONS_PER_PLOT,
    maxMicroCol: maxMacroCol * SUBDIVISIONS_PER_PLOT + (SUBDIVISIONS_PER_PLOT - 1),
    grassMinMicroRow: gMinR * SUBDIVISIONS_PER_PLOT,
    grassMaxMicroRow: gMaxR * SUBDIVISIONS_PER_PLOT + (SUBDIVISIONS_PER_PLOT - 1),
    grassMinMicroCol: gMinC * SUBDIVISIONS_PER_PLOT,
    grassMaxMicroCol: gMaxC * SUBDIVISIONS_PER_PLOT + (SUBDIVISIONS_PER_PLOT - 1),
  };
}

/**
 * Footprint width (columns / SE axis) in `0.5u` subunits for `type`, `rotated`, and `level`.
 * Expanding `FARM_PLOT` scales `8×8 (Lv.1–2) -> 10×10 (Lv.3–5) -> 12×12 (Lv.6–10)`.
 */
export function footprintWidthFor(
  type: BuildingType,
  rotated = false,
  level = 1,
): number {
  if (type === 'FARM_PLOT') {
    return farmPlotFootprintSizeForLevel(level);
  }
  if (isLivestockBuildingType(type)) {
    return livestockPenFootprintSizeForLevel(level);
  }
  const bp = BUILDING_DEFINITIONS[type].blueprint;
  return rotated && isRotatableBuilding(type)
    ? bp.footprintHeight
    : bp.footprintWidth;
}

/**
 * Footprint height (rows / SW axis) in `0.5u` subunits for `type`, `rotated`, and `level`.
 */
export function footprintHeightFor(
  type: BuildingType,
  rotated = false,
  level = 1,
): number {
  if (type === 'FARM_PLOT') {
    return farmPlotFootprintSizeForLevel(level);
  }
  if (isLivestockBuildingType(type)) {
    return livestockPenFootprintSizeForLevel(level);
  }
  const bp = BUILDING_DEFINITIONS[type].blueprint;
  return rotated && isRotatableBuilding(type)
    ? bp.footprintWidth
    : bp.footprintHeight;
}

export function effectiveBuildingFootprintLevel(
  building: Pick<PlacedBuilding, 'type' | 'level'> & {
    readonly isUpgrading?: boolean;
  },
): number {
  if (!building.isUpgrading) return building.level;
  const maxLv = BUILDING_DEFINITIONS[building.type].maxLevel;
  return Math.min(maxLv, building.level + 1);
}

export function buildingFootprintWidth(
  building: Pick<PlacedBuilding, 'type' | 'rotated' | 'level'> & {
    readonly isUpgrading?: boolean;
  },
): number {
  return footprintWidthFor(
    building.type,
    building.rotated,
    effectiveBuildingFootprintLevel(building),
  );
}

export function buildingFootprintHeight(
  building: Pick<PlacedBuilding, 'type' | 'rotated' | 'level'> & {
    readonly isUpgrading?: boolean;
  },
): number {
  return footprintHeightFor(
    building.type,
    building.rotated,
    effectiveBuildingFootprintLevel(building),
  );
}

export function buildingDepotCoord(building: PlacedBuilding): GridCoord {
  const fw = buildingFootprintWidth(building);
  const fh = buildingFootprintHeight(building);
  if (
    building.type === 'FARM_PLOT' ||
    building.type === 'LOGGING_CAMP' ||
    building.type === 'STONE_QUARRY' ||
    isLivestockBuildingType(building.type) ||
    isStorageBuildingType(building.type) ||
    isWorkshopBuildingType(building.type)
  ) {
    return {
      row: building.microRow + fh - 1,
      col: building.microCol + fw - 1,
    };
  }
  if (building.rotated) {
    return {
      row: building.microRow + Math.floor(fh / 2),
      col: building.microCol + fw,
    };
  }
  return {
    row: building.microRow + fh,
    col: building.microCol + Math.floor(fw / 2),
  };
}

export function buildingWorkerCoord(building: PlacedBuilding): GridCoord {
  const fw = buildingFootprintWidth(building);
  const fh = buildingFootprintHeight(building);
  if (
    building.type === 'FARM_PLOT' ||
    isLivestockBuildingType(building.type) ||
    isWorkshopBuildingType(building.type)
  ) {
    return { row: building.microRow + 2, col: building.microCol + 2 };
  }
  if (building.type === 'LOGGING_CAMP' || building.type === 'STONE_QUARRY') {
    return { row: building.microRow + 6, col: building.microCol + 4 };
  }
  if (isStorageBuildingType(building.type)) {
    return {
      row: building.microRow + fh - 1,
      col: building.microCol + fw - 1,
    };
  }
  return {
    row: building.microRow + Math.floor(fh / 2),
    col: building.microCol + Math.floor(fw / 2),
  };
}

export function gridToIsoWorld(
  row: number,
  col: number,
  tileWidth = BASE_TILE_WIDTH,
  tileHeight = BASE_TILE_HEIGHT,
): IsoPoint {
  const halfW = tileWidth * 0.5;
  const halfH = tileHeight * 0.5;
  return {
    x: (col - row) * halfW,
    y: (col + row) * halfH,
  };
}

export function microToIsoWorld(
  microRow: number,
  microCol: number,
  tileWidth = BASE_TILE_WIDTH,
  tileHeight = BASE_TILE_HEIGHT,
): IsoPoint {
  const microW = tileWidth / SUBDIVISIONS_PER_PLOT;
  const microH = tileHeight / SUBDIVISIONS_PER_PLOT;
  const halfW = microW * 0.5;
  const halfH = microH * 0.5;
  return {
    x: (microCol - microRow) * halfW,
    y: (microCol + microRow - SUBDIVISIONS_PER_PLOT) * halfH,
  };
}

export function microToWorld3D(
  microRow: number,
  microCol: number,
  elevation = 0,
): WorldPoint3D {
  return {
    x: microCol * CELL_WORLD_SIZE,
    y: elevation,
    z: microRow * CELL_WORLD_SIZE,
  };
}

export function world3DToMicro(worldX: number, worldZ: number): GridCoord {
  return {
    row: Math.floor(worldZ / CELL_WORLD_SIZE),
    col: Math.floor(worldX / CELL_WORLD_SIZE),
  };
}

export function computeScreenFacingDegrees(dRow: number, dCol: number): number {
  const isoDirX = (dCol - dRow) * BASE_TILE_WIDTH * 0.5;
  const isoDirY = (dCol + dRow) * BASE_TILE_HEIGHT * 0.5;
  return (Math.atan2(isoDirY, isoDirX) * 180) / Math.PI;
}
