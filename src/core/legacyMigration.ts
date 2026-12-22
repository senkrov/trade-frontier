/**
 * Trade Frontier v1.0 — Clean Legacy v3 & v4 -> v5 Gold-Free Homestead Adapter.
 *
 * Losslessly upgrades:
 * - Legacy v0.6.2 (`saveVersion: 3`) payloads (`WHEAT_FARM -> FARM_PLOT`, `WHEAT_STORAGE -> GRANARY_BARN`,
 *   legacy resources -> sparse `inventory` + `pantryRations`, starter `seedPouch`, pond fish schools)
 * - Legacy v1.0-pre (`saveVersion: 4`) payloads (strips `gold`, `orders`, `mayorLevel` & `mayorXp`, upgrades
 *   `travelingMerchant` to the daily 3-trade Seed+Barter Traveling Cart, preserving every building, item, seed & pantry!)
 */

import { generateTravelingMerchantVisit } from './activePlay';
import {
  BUILDING_DEFINITIONS,
  DAY_DURATION_SECONDS,
  MAX_TOWN_FOOD_RATIONS,
  POND_MAX_FISH,
  STARTING_PANTRY_RATIONS,
  STARTING_SEED_POUCH,
  maxWorkersForBuildingLevel,
} from './constants';
import { createEmptyFarmBeds, farmMaxWaterForLevel } from './farming';
import {
  type MutableItemBag,
  type MutableSeedPouch,
} from './items';
import { createStarterLivestockPen } from './livestock';
import { parseV5TownStateRecord } from './persistence';
import { ensureTownWellPresent } from './simulation';
import { normalizeCycleSeconds } from './worldClock';
import type {
  BuildingType,
  GridTile,
  PlacedBuilding,
  TownState,
} from './types';

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function num(v: unknown, fallback = 0): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

function mapLegacyBuildingType(rawType: string): BuildingType | null {
  switch (rawType) {
    case 'TOWN_HALL':
      return 'TOWN_HALL';
    case 'TOWN_WELL':
      return 'TOWN_WELL';
    case 'COTTAGE':
      return 'COTTAGE';
    case 'WHEAT_FARM':
    case 'FARM_PLOT':
      return 'FARM_PLOT';
    case 'LOGGING_CAMP':
      return 'LOGGING_CAMP';
    case 'STONE_QUARRY':
      return 'STONE_QUARRY';
    case 'WOOD_STORAGE':
      return 'WOOD_STORAGE';
    case 'STONE_STORAGE':
      return 'STONE_STORAGE';
    case 'WHEAT_STORAGE':
    case 'GRANARY_BARN':
      return 'GRANARY_BARN';
    case 'SHEEP_PASTURE':
      return 'SHEEP_PASTURE';
    case 'BAKERY':
      return 'BAKERY';
    case 'SAWMILL':
      return 'SAWMILL';
    case 'STONEMASON':
      return 'STONEMASON';
    default:
      return null;
  }
}

function normalizeLegacyWildTrees(raw: unknown): unknown[] {
  if (!Array.isArray(raw)) return [];
  const normalized: unknown[] = [];
  for (const item of raw) {
    if (!isRecord(item)) continue;
    let stage = item.stage;
    if (stage === 'SPROUT' || stage === 'YOUNG') {
      stage = 'SAPLING';
    }
    normalized.push({ ...item, stage });
  }
  return normalized;
}

function migrateLegacyV3RecordToV5(raw: Record<string, unknown>): TownState | null {
  if (!Array.isArray(raw.tiles) || raw.tiles.length === 0) return null;

  const worldSeed = Math.floor(num(raw.worldSeed, 2026_0501)) >>> 0;
  let thLevel = 1;

  const tiles: GridTile[] = [];
  for (const rawTile of raw.tiles) {
    if (!isRecord(rawTile)) continue;
    const row = Math.floor(num(rawTile.row));
    const col = Math.floor(num(rawTile.col));
    if (row < 0 || col < 0) continue;
    const terrain =
      rawTile.terrain === 'FOREST' || rawTile.terrain === 'ROCK'
        ? rawTile.terrain
        : 'GRASS';
    const sector =
      rawTile.sector === 'NORTHWEST_FOREST' ||
      rawTile.sector === 'NORTHEAST_FOREST' ||
      rawTile.sector === 'OUTSKIRTS'
        ? rawTile.sector
        : 'CENTER_TOWN';

    let building: PlacedBuilding | null = null;
    if (isRecord(rawTile.building) && typeof rawTile.building.type === 'string') {
      const mappedType = mapLegacyBuildingType(rawTile.building.type);
      if (mappedType) {
        const level = Math.max(1, Math.min(10, Math.floor(num(rawTile.building.level, 1))));
        if (mappedType === 'TOWN_HALL') thLevel = level;
        const safeLevel =
          mappedType === 'FARM_PLOT'
            ? Math.min(level, 2)
            : mappedType === 'SHEEP_PASTURE'
              ? Math.min(level, 3)
              : level;
        const maxWorkers = maxWorkersForBuildingLevel(mappedType, safeLevel);
        const livestock =
          mappedType === 'SHEEP_PASTURE'
            ? {
                ...createStarterLivestockPen('SHEEP'),
                troughFeed: 8,
              }
            : undefined;
        const isUnderConstruction = Boolean(rawTile.building.isUnderConstruction);
        const isUpgrading =
          isUnderConstruction && safeLevel < BUILDING_DEFINITIONS[mappedType].maxLevel
            ? Boolean(rawTile.building.isUpgrading)
            : false;

        building = {
          id:
            typeof rawTile.building.id === 'string' && rawTile.building.id
              ? rawTile.building.id
              : `b_${mappedType.toLowerCase()}_${row}_${col}`,
          type: mappedType,
          row,
          col,
          level: safeLevel,
          assignedWorkers: Math.max(
            0,
            Math.min(maxWorkers, Math.floor(num(rawTile.building.assignedWorkers, 0))),
          ),
          customName:
            typeof rawTile.building.customName === 'string'
              ? rawTile.building.customName
              : '',
          productionProgress: 0,
          storedItems: {},
          cycleSecondsElapsed: 0,
          microRow: Math.max(0, Math.floor(num(rawTile.building.microRow, row * 10))),
          microCol: Math.max(0, Math.floor(num(rawTile.building.microCol, col * 10))),
          rotated: Boolean(rawTile.building.rotated),
          isUnderConstruction,
          constructionSecondsRemaining: isUnderConstruction
            ? Math.max(0, num(rawTile.building.constructionSecondsRemaining, 0))
            : 0,
          constructionSecondsTotal: isUnderConstruction
            ? Math.max(0, num(rawTile.building.constructionSecondsTotal, 0))
            : 0,
          isUpgrading,
          ...(mappedType === 'FARM_PLOT'
            ? {
                cropBeds: createEmptyFarmBeds(safeLevel),
                waterCurrent: farmMaxWaterForLevel(safeLevel),
                waterTrip: null,
              }
            : {}),
          ...(livestock ? { livestock } : {}),
          craftQueue: [],
          haulerTrip: null,
        };
      }
    }

    tiles.push({ row, col, terrain, sector, building });
  }

  if (tiles.length === 0) return null;

  const oldRes = isRecord(raw.resources) ? raw.resources : {};
  const inventory: MutableItemBag = {};
  const add = (k: keyof MutableItemBag, v: number) => {
    const n = Math.floor(v);
    if (n > 0) inventory[k] = n;
  };
  add('WOOD', num(oldRes.wood, 200));
  add('STONE', num(oldRes.stone, 150));
  add('WHEAT', Math.min(400, num(oldRes.wheat, 20)));
  add('WOOL', num(oldRes.wool, 0));
  add('MILLED_LUMBER', num(oldRes.milledLumber, 0));
  add('CUT_STONE', num(oldRes.cutStone, 0));
  add('FLOUR', 6);
  add('BREAD', 2);

  const seedPouch: MutableSeedPouch = { ...STARTING_SEED_POUCH };
  const rawPonds: unknown[] = [];
  if (Array.isArray(raw.ponds)) {
    for (const p of raw.ponds) {
      if (!isRecord(p)) continue;
      rawPonds.push({
        ...p,
        fishAvailable: POND_MAX_FISH,
        fishRegenElapsedSeconds: 0,
        fishingCooldownRemainingSeconds: 0,
      });
    }
  }

  const worldClockSeconds = normalizeCycleSeconds(num(raw.worldClockSeconds, 300));
  const dayNumber = Math.max(1, Math.floor(num(raw.dayNumber, 1)));
  const travelingMerchant =
    worldClockSeconds < DAY_DURATION_SECONDS
      ? generateTravelingMerchantVisit(worldSeed, dayNumber, thLevel, 0)
      : null;

  const candidate: Record<string, unknown> = {
    worldSeed,
    tiles,
    pantryRations: Math.max(
      0,
      Math.min(
        MAX_TOWN_FOOD_RATIONS,
        Math.floor(num(oldRes.food, STARTING_PANTRY_RATIONS)),
      ),
    ),
    inventory,
    seedPouch,
    lastTrueTimestampMillis: Math.max(0, Math.floor(num(raw.lastTrueTimestampMillis, 0))),
    lastClockSource: typeof raw.lastClockSource === 'string' ? raw.lastClockSource : 'Migrated v5',
    isNtpSynced: Boolean(raw.isNtpSynced),
    totalTicks: Math.max(0, Math.floor(num(raw.totalTicks, 0))),
    paths: isRecord(raw.paths) ? raw.paths : {},
    ...(isRecord(raw.pathRotations) ? { pathRotations: raw.pathRotations } : {}),
    foodConsumptionRemainderSeconds: 0,
    regrowthRemainderSeconds: Math.max(0, num(raw.regrowthRemainderSeconds, 0)),
    regrowthRollCount: Math.max(0, Math.floor(num(raw.regrowthRollCount, 0))),
    worldClockSeconds,
    dayNumber,
    wildTrees: normalizeLegacyWildTrees(raw.wildTrees),
    groundObstacles: Array.isArray(raw.groundObstacles) ? raw.groundObstacles : [],
    ponds: rawPonds,
    travelingMerchant,
    merchantLastRolledDay: dayNumber,
    natureFinds: [],
    natureFindRemainderSeconds: 0,
    natureFindRollCount: 0,
    nextBuildingSerial: Math.max(1, Math.floor(num(raw.nextBuildingSerial, 100))),
    harvestSerial: 0,
  };

  return parseV5TownStateRecord(candidate, { isLegacyV4: false });
}

/**
 * Losslessly upgrades a raw `saveVersion: 3` or `saveVersion: 4` state object into a valid
 * gold-free `saveVersion: 5` `TownState`.
 */
export function migrateLegacyStateToV5(
  raw: Record<string, unknown>,
  fromVersion: 3 | 4 = 3,
): TownState | null {
  const migrated =
    fromVersion === 4
      ? parseV5TownStateRecord(raw, { isLegacyV4: true })
      : migrateLegacyV3RecordToV5(raw);
  return migrated ? ensureTownWellPresent(migrated) : null;
}

/** Backward-compatible alias for legacy `saveVersion: 3` migration callers. */
export function migrateLegacyV3StateToV4(
  raw: Record<string, unknown>,
): TownState | null {
  return migrateLegacyStateToV5(raw, 3);
}
