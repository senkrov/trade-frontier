import {
  collectNatureFind,
  executeCharterOrder,
  executeMerchantTrade,
  fishPond,
  stockPantryWithItem,
} from '../../src/core/activePlay';
import {
  DEV_MAX_GRANT_AMOUNT,
  isDevMayorName,
  type AccountSummary,
  type DevTownMutationRequest,
  type JobArrivalKind,
  type TileBatchOperation,
  type TownActionRequest,
  type TownActionRequestMeta,
  type TownSyncResponse,
} from '../../src/core/apiTypes';
import {
  BUILDING_DEFINITIONS,
  MAX_TOWN_FOOD_RATIONS,
  MAX_TOWN_HALL_LEVEL,
  PATH_DEFINITIONS,
} from '../../src/core/constants';
import {
  createDevPresetTownState,
  fillActiveProducersDev,
  isValidDevPresetName,
  refreshTravelingMerchantDev,
  setTownHallLevelDev,
} from '../../src/core/devPresets';
import {
  isValidSeedItemId,
  isValidStorableItemId,
  type ItemBag,
  type SeedItemId,
  type StorableItemId,
} from '../../src/core/items';
import {
  deserializeTownState,
  serializeTownEnvelopeFromStateJson,
} from '../../src/core/persistence';
import { isValidWorkshopRecipeId, type WorkshopRecipeId } from '../../src/core/recipes';
import {
  MAX_BATCH_TILE_OPS,
  applyDevFinishTimers,
  applyDevGrant,
  applyElapsedTrueTime,
  assignWorkers,
  batchTileItems,
  cancelWorkshopRecipe,
  collectBuildingItem,
  compostInventoryItem,
  confirmBuildPlacement,
  demolishBuilding,
  discardSeedItem,
  getTownHallLevel,
  harvestAllFarmBeds,
  markJobWorkerArrived,
  moveBuilding,
  placeTileItem,
  plantAllFarmBeds,
  plantFarmBed,
  queueWorkshopRecipe,
  removeTileItem,
  setFarmAutoReplant,
  setWorkshopStandingOrder,
  startObstacleClear,
  startPondFill,
  startTreeChop,
  upgradeBuilding,
  uprootFarmBed,
} from '../../src/core/simulation';
import {
  CURRENT_SAVE_VERSION,
  type BuildingType,
  type EngineActionResult,
  type PathType,
  type TownState,
} from '../../src/core/types';
import { advanceWorldClock } from '../../src/core/worldClock';
import {
  captureTownSnapshot,
  recordDevToolUse,
  recordSyncProgressionStats,
  recordTownActionStats,
} from './accountStats';
import { sweepExpiredOffersForSeller } from './exchange';
import { HttpError, attachTownStateJson, isRecord } from './http';
import { querySocialAlertsForAccount } from './socialAlerts';
import type { TownRow } from './types';

const MAX_OPTIMISTIC_RETRIES = 3;
const PASSIVE_CHECKPOINT_INTERVAL_SECONDS = 180;
const FAST_OFFLINE_CATCHUP_THRESHOLD_SECONDS = 180;
const MAX_OFFLINE_SIMULATED_SECONDS = 7 * 86_400;
const MAX_COORD_INT = 10_000;
const MAX_POSITIVE_INT = 1_000_000;

export interface LoadedSteppedTown {
  readonly row: TownRow;
  readonly parsedState: TownState;
  readonly steppedState: TownState;
  readonly effectiveNow: number;
  readonly offlineElapsedSeconds: number;
  readonly thLevel: number;
}

export async function loadAndStepTown(
  db: D1Database,
  accountId: string,
  serverNowMs: number,
): Promise<LoadedSteppedTown> {
  const row = await db
    .prepare(
      'SELECT account_id, save_version, state_json, th_level, world_seed, version_seq, last_server_ts, updated_at FROM towns WHERE account_id = ?',
    )
    .bind(accountId)
    .first<TownRow>();

  if (!row) {
    throw new HttpError(404, 'TOWN_NOT_FOUND', 'Town record not found.');
  }

  const parsed = deserializeTownState(row.state_json);
  if (!parsed) {
    throw new HttpError(500, 'CORRUPT_TOWN_STATE', 'Stored town state failed validation.');
  }

  const lastServerTs = Math.max(
    Number(row.last_server_ts),
    Number(parsed.lastTrueTimestampMillis),
  );
  const effectiveNow = Math.max(lastServerTs, Math.floor(serverNowMs));
  const offlineElapsedSeconds = Math.max(
    0,
    Math.floor((effectiveNow - lastServerTs) / 1000),
  );

  // Bound multi-week/multi-month dormant accounts to a 7-day active simulation window
  // (all constructions, queues, crops, caps, and regrowth saturate well before 7 days)
  // while keeping exact world-clock & dayNumber continuity up to `effectiveNow`.
  let simStartState: TownState = parsed;
  const elapsedMs = Math.max(0, effectiveNow - parsed.lastTrueTimestampMillis);
  const maxSimMs = MAX_OFFLINE_SIMULATED_SECONDS * 1000;
  if (elapsedMs > maxSimMs) {
    const skipMs = elapsedMs - maxSimMs;
    const clk = advanceWorldClock(
      parsed.worldClockSeconds,
      parsed.dayNumber,
      skipMs / 1000,
    );
    simStartState = {
      ...parsed,
      lastTrueTimestampMillis: effectiveNow - maxSimMs,
      worldClockSeconds: clk.worldClockSeconds,
      dayNumber: clk.dayNumber,
    };
  }

  const stepped = applyElapsedTrueTime(simStartState, effectiveNow, {
    clockSource: 'Server Clock',
    isNtpSynced: true,
    simulateVirtualHaulers: true,
    useFastTravelHeuristic: true,
    autoCompleteArrivedClearing: offlineElapsedSeconds >= 30,
    fastOfflineCatchup: offlineElapsedSeconds >= FAST_OFFLINE_CATCHUP_THRESHOLD_SECONDS,
  });
  const steppedState = stepped.ok ? stepped.newState : simStartState;

  return {
    row,
    parsedState: parsed,
    steppedState,
    effectiveNow,
    offlineElapsedSeconds,
    thLevel: getTownHallLevel(steppedState),
  };
}

function shallowEqualNumericRecord(
  a: Readonly<Record<string, number | undefined>> | undefined,
  b: Readonly<Record<string, number | undefined>> | undefined,
): boolean {
  const keysA = a ? Object.keys(a) : [];
  const keysB = b ? Object.keys(b) : [];
  if (keysA.length !== keysB.length) return false;
  for (const k of keysA) {
    if ((a?.[k] ?? 0) !== (b?.[k] ?? 0)) return false;
  }
  return true;
}

function hasDiscreteStateTransition(before: TownState, after: TownState): boolean {
  if (
    before.dayNumber !== after.dayNumber ||
    before.pantryRations !== after.pantryRations ||
    (before.harvestSerial ?? 0) !== (after.harvestSerial ?? 0) ||
    (before.charterSeals ?? 0) !== (after.charterSeals ?? 0) ||
    (before.charterBoard?.rotationIndex ?? -1) !== (after.charterBoard?.rotationIndex ?? -1) ||
    before.wildTrees.length !== after.wildTrees.length ||
    before.groundObstacles.length !== after.groundObstacles.length ||
    before.ponds.length !== after.ponds.length ||
    (before.natureFinds?.length ?? 0) !== (after.natureFinds?.length ?? 0) ||
    before.tiles.length !== after.tiles.length
  ) {
    return true;
  }

  const mBefore = before.travelingMerchant ?? null;
  const mAfter = after.travelingMerchant ?? null;
  if (
    Boolean(mBefore) !== Boolean(mAfter) ||
    (mBefore &&
      mAfter &&
      (mBefore.visitDayNumber !== mAfter.visitDayNumber ||
        mBefore.batchSerial !== mAfter.batchSerial))
  ) {
    return true;
  }

  if (
    !shallowEqualNumericRecord(before.inventory, after.inventory) ||
    !shallowEqualNumericRecord(before.seedPouch, after.seedPouch)
  ) {
    return true;
  }

  for (let i = 0; i < before.tiles.length; i += 1) {
    const bBefore = before.tiles[i]?.building ?? null;
    const bAfter = after.tiles[i]?.building ?? null;
    if (Boolean(bBefore) !== Boolean(bAfter)) return true;
    if (!bBefore || !bAfter) continue;
    if (
      bBefore.id !== bAfter.id ||
      bBefore.level !== bAfter.level ||
      bBefore.isUnderConstruction !== bAfter.isUnderConstruction ||
      bBefore.isUpgrading !== bAfter.isUpgrading ||
      bBefore.builderArrived !== bAfter.builderArrived ||
      bBefore.workerArrived !== bAfter.workerArrived ||
      (bBefore.waterCurrent ?? -1) !== (bAfter.waterCurrent ?? -1) ||
      (bBefore.waterTrip?.phase ?? null) !== (bAfter.waterTrip?.phase ?? null) ||
      (bBefore.haulerTrip?.phase ?? null) !== (bAfter.haulerTrip?.phase ?? null) ||
      (bBefore.craftQueue?.length ?? 0) !== (bAfter.craftQueue?.length ?? 0) ||
      (bBefore.standingRecipeId ?? null) !== (bAfter.standingRecipeId ?? null) ||
      Boolean(bBefore.autoReplant) !== Boolean(bAfter.autoReplant) ||
      (bBefore.livestock?.yieldCycleCounter ?? -1) !== (bAfter.livestock?.yieldCycleCounter ?? -1) ||
      !shallowEqualNumericRecord(bBefore.storedItems, bAfter.storedItems)
    ) {
      return true;
    }
  }

  for (let i = 0; i < before.wildTrees.length; i += 1) {
    if (
      before.wildTrees[i]?.id !== after.wildTrees[i]?.id ||
      before.wildTrees[i]?.stage !== after.wildTrees[i]?.stage
    ) {
      return true;
    }
  }

  for (let i = 0; i < before.ponds.length; i += 1) {
    if (
      before.ponds[i]?.id !== after.ponds[i]?.id ||
      before.ponds[i]?.fishAvailable !== after.ponds[i]?.fishAvailable
    ) {
      return true;
    }
  }

  return false;
}

export async function syncTown(
  db: D1Database,
  account: AccountSummary,
  serverNowMs: number,
): Promise<TownSyncResponse> {
  const swept = await sweepExpiredOffersForSeller(db, account.id, serverNowMs);
  if (swept.reusedSellerTown) {
    const socialAlerts = await querySocialAlertsForAccount(db, account.id);
    const offlineElapsedSeconds = Math.max(
      swept.reusedSellerTown.offlineElapsedSeconds,
      swept.initialOfflineElapsedSeconds,
    );
    return {
      ok: true,
      state: swept.reusedSellerTown.steppedState,
      account,
      serverNowMs: swept.reusedSellerTown.effectiveNow,
      versionSeq: swept.reusedSellerTown.versionSeq,
      offlineElapsedSeconds,
      unreadSocialCount: socialAlerts.unreadSocialCount,
      recentSocialActivity: socialAlerts.recentSocialActivity,
    };
  }

  for (let attempt = 0; attempt < MAX_OPTIMISTIC_RETRIES; attempt += 1) {
    const loaded = await loadAndStepTown(db, account.id, serverNowMs);
    const offlineElapsedSeconds = Math.max(
      loaded.offlineElapsedSeconds,
      swept.initialOfflineElapsedSeconds,
    );
    const needsSchemaMigration = Number(loaded.row.save_version) !== CURRENT_SAVE_VERSION;
    const shouldPersist =
      needsSchemaMigration ||
      loaded.thLevel !== Number(loaded.row.th_level) ||
      loaded.offlineElapsedSeconds >= PASSIVE_CHECKPOINT_INTERVAL_SECONDS ||
      hasDiscreteStateTransition(loaded.parsedState, loaded.steppedState);

    // `version_seq` is a strict mutation counter — passive sync checkpoints NEVER increment it.
    const versionSeq = Number(loaded.row.version_seq);
    if (shouldPersist) {
      if (Number(loaded.row.save_version) < CURRENT_SAVE_VERSION) {
        try {
          await captureTownSnapshot(
            db,
            account.id,
            Number(loaded.row.save_version),
            Number(loaded.row.th_level),
            `pre_upgrade_v${loaded.row.save_version}_to_v${CURRENT_SAVE_VERSION}`,
            loaded.row.state_json,
            loaded.effectiveNow,
          );
        } catch {
          // Non-blocking safety snapshot
        }
      }

      const steppedStateJson = JSON.stringify(loaded.steppedState);
      attachTownStateJson(loaded.steppedState, steppedStateJson);
      const serialized = serializeTownEnvelopeFromStateJson(
        steppedStateJson,
        loaded.effectiveNow,
      );
      const update = await db
        .prepare(
          'UPDATE towns SET save_version = ?, state_json = ?, th_level = ?, last_server_ts = ?, updated_at = ? WHERE account_id = ? AND version_seq = ? AND last_server_ts <= ?',
        )
        .bind(
          CURRENT_SAVE_VERSION,
          serialized,
          loaded.thLevel,
          loaded.effectiveNow,
          loaded.effectiveNow,
          account.id,
          versionSeq,
          loaded.effectiveNow,
        )
        .run();

      if ((update.meta?.changes ?? 0) === 0) {
        if (attempt + 1 < MAX_OPTIMISTIC_RETRIES) continue;
        throw new HttpError(
          409,
          'VERSION_CONFLICT',
          'Town was updated concurrently. Please retry.',
        );
      }

      try {
        await recordSyncProgressionStats(
          db,
          account.id,
          loaded.parsedState,
          loaded.steppedState,
          Number(loaded.row.th_level),
          loaded.thLevel,
          loaded.effectiveNow,
        );
      } catch {
        // Non-blocking background telemetry
      }
    }

    const socialAlerts = await querySocialAlertsForAccount(db, account.id);

    return {
      ok: true,
      state: loaded.steppedState,
      account,
      serverNowMs: loaded.effectiveNow,
      versionSeq,
      offlineElapsedSeconds,
      unreadSocialCount: socialAlerts.unreadSocialCount,
      recentSocialActivity: socialAlerts.recentSocialActivity,
    };
  }

  throw new HttpError(409, 'VERSION_CONFLICT', 'Town sync conflict; please retry.');
}

function assertInt(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) {
    throw new HttpError(400, 'INVALID_ACTION', `Field "${field}" must be a safe integer.`);
  }
  return value;
}

function assertCoordInt(value: unknown, field: string): number {
  if (
    typeof value !== 'number' ||
    !Number.isSafeInteger(value) ||
    value < 0 ||
    value > MAX_COORD_INT
  ) {
    throw new HttpError(
      400,
      'INVALID_ACTION',
      `Field "${field}" must be a non-negative integer (0–${MAX_COORD_INT}).`,
    );
  }
  return value;
}

function assertPositiveInt(
  value: unknown,
  field: string,
  max = MAX_POSITIVE_INT,
): number {
  if (
    typeof value !== 'number' ||
    !Number.isSafeInteger(value) ||
    value < 1 ||
    value > max
  ) {
    throw new HttpError(
      400,
      'INVALID_ACTION',
      `Field "${field}" must be a positive integer (1–${max}).`,
    );
  }
  return value;
}

function assertOptionalInt(value: unknown, field: string): number | undefined {
  if (value === undefined) return undefined;
  return assertInt(value, field);
}

function assertNonEmptyString(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new HttpError(
      400,
      'INVALID_ACTION',
      `Field "${field}" must be a non-empty string.`,
    );
  }
  return value.trim();
}

function assertOptionalBoundedString(
  value: unknown,
  field: string,
  maxLen: number,
): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'string') {
    throw new HttpError(
      400,
      'INVALID_ACTION',
      `Field "${field}" must be a non-empty string.`,
    );
  }
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > maxLen) {
    throw new HttpError(
      400,
      'INVALID_ACTION',
      `Field "${field}" must be 1–${maxLen} characters.`,
    );
  }
  return trimmed;
}

function assertOptionalBool(value: unknown, field: string): boolean | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'boolean') {
    throw new HttpError(400, 'INVALID_ACTION', `Field "${field}" must be a boolean.`);
  }
  return value;
}

function assertStorableItemId(value: unknown, field: string): StorableItemId {
  if (!isValidStorableItemId(value)) {
    throw new HttpError(400, 'INVALID_ACTION', `Invalid item "${field}".`);
  }
  return value;
}

function assertSeedItemId(value: unknown, field: string): SeedItemId {
  if (!isValidSeedItemId(value)) {
    throw new HttpError(400, 'INVALID_ACTION', `Invalid seed "${field}".`);
  }
  return value;
}

function parseActionMeta(raw: Record<string, unknown>): TownActionRequestMeta {
  let expectedVersionSeq: number | undefined;
  if (raw.expectedVersionSeq !== undefined) {
    if (
      typeof raw.expectedVersionSeq !== 'number' ||
      !Number.isSafeInteger(raw.expectedVersionSeq) ||
      raw.expectedVersionSeq < 0
    ) {
      throw new HttpError(
        400,
        'INVALID_ACTION',
        'Field "expectedVersionSeq" must be a non-negative safe integer.',
      );
    }
    expectedVersionSeq = raw.expectedVersionSeq;
  }
  const clientMutationId = assertOptionalBoundedString(
    raw.clientMutationId,
    'clientMutationId',
    128,
  );
  return {
    ...(expectedVersionSeq !== undefined ? { expectedVersionSeq } : {}),
    ...(clientMutationId !== undefined ? { clientMutationId } : {}),
  };
}

export function parseTownActionRequest(raw: unknown): TownActionRequest {
  if (!isRecord(raw) || typeof raw.type !== 'string') {
    throw new HttpError(400, 'INVALID_ACTION', 'Action payload must include a string "type".');
  }

  const meta = parseActionMeta(raw);

  switch (raw.type) {
    case 'PLACE_BUILDING': {
      if (
        typeof raw.buildingType !== 'string' ||
        !Object.hasOwn(BUILDING_DEFINITIONS, raw.buildingType)
      ) {
        throw new HttpError(400, 'INVALID_ACTION', 'Invalid buildingType.');
      }
      return {
        ...meta,
        type: 'PLACE_BUILDING',
        buildingType: raw.buildingType as BuildingType,
        microRow: assertCoordInt(raw.microRow, 'microRow'),
        microCol: assertCoordInt(raw.microCol, 'microCol'),
        rotated: assertOptionalBool(raw.rotated, 'rotated'),
        awaitPhysicalArrival: assertOptionalBool(
          raw.awaitPhysicalArrival,
          'awaitPhysicalArrival',
        ),
      };
    }
    case 'UPGRADE_BUILDING': {
      const hasTargetRow = raw.targetMicroRow !== undefined;
      const hasTargetCol = raw.targetMicroCol !== undefined;
      if (hasTargetRow !== hasTargetCol) {
        throw new HttpError(
          400,
          'INVALID_ACTION',
          'Fields "targetMicroRow" and "targetMicroCol" must both be provided or both omitted.',
        );
      }
      const targetMicroRow = hasTargetRow
        ? assertCoordInt(raw.targetMicroRow, 'targetMicroRow')
        : undefined;
      const targetMicroCol = hasTargetCol
        ? assertCoordInt(raw.targetMicroCol, 'targetMicroCol')
        : undefined;
      const rotated = assertOptionalBool(raw.rotated, 'rotated');
      return {
        ...meta,
        type: 'UPGRADE_BUILDING',
        row: assertCoordInt(raw.row, 'row'),
        col: assertCoordInt(raw.col, 'col'),
        awaitPhysicalArrival: assertOptionalBool(
          raw.awaitPhysicalArrival,
          'awaitPhysicalArrival',
        ),
        ...(targetMicroRow !== undefined ? { targetMicroRow } : {}),
        ...(targetMicroCol !== undefined ? { targetMicroCol } : {}),
        ...(rotated !== undefined ? { rotated } : {}),
      };
    }
    case 'SET_WORKER': {
      const delta = assertInt(raw.deltaWorkers, 'deltaWorkers');
      if (delta !== 1 && delta !== -1) {
        throw new HttpError(400, 'INVALID_ACTION', 'deltaWorkers must be 1 or -1.');
      }
      return {
        ...meta,
        type: 'SET_WORKER',
        row: assertCoordInt(raw.row, 'row'),
        col: assertCoordInt(raw.col, 'col'),
        deltaWorkers: delta,
        awaitPhysicalArrival: assertOptionalBool(
          raw.awaitPhysicalArrival,
          'awaitPhysicalArrival',
        ),
      };
    }
    case 'COLLECT_BUILDING_ITEM': {
      const quantity =
        raw.quantity !== undefined ? assertPositiveInt(raw.quantity, 'quantity') : undefined;
      const allowOverfill = assertOptionalBool(raw.allowOverfill, 'allowOverfill');
      return {
        ...meta,
        type: 'COLLECT_BUILDING_ITEM',
        row: assertCoordInt(raw.row, 'row'),
        col: assertCoordInt(raw.col, 'col'),
        itemId: assertStorableItemId(raw.itemId, 'itemId'),
        feedPantry: assertOptionalBool(raw.feedPantry, 'feedPantry'),
        ...(quantity !== undefined ? { quantity } : {}),
        ...(allowOverfill !== undefined ? { allowOverfill } : {}),
      };
    }
    case 'MOVE_BUILDING': {
      const swapBuildingId = assertOptionalBoundedString(
        raw.swapBuildingId,
        'swapBuildingId',
        80,
      );
      return {
        ...meta,
        type: 'MOVE_BUILDING',
        buildingId: assertNonEmptyString(raw.buildingId, 'buildingId'),
        newMicroRow: assertCoordInt(raw.newMicroRow, 'newMicroRow'),
        newMicroCol: assertCoordInt(raw.newMicroCol, 'newMicroCol'),
        rotated: assertOptionalBool(raw.rotated, 'rotated'),
        ...(swapBuildingId !== undefined ? { swapBuildingId } : {}),
        awaitPhysicalArrival: assertOptionalBool(
          raw.awaitPhysicalArrival,
          'awaitPhysicalArrival',
        ),
      };
    }
    case 'DEMOLISH_BUILDING':
      return {
        ...meta,
        type: 'DEMOLISH_BUILDING',
        row: assertCoordInt(raw.row, 'row'),
        col: assertCoordInt(raw.col, 'col'),
      };
    case 'PLANT_FARM_BED':
      return {
        ...meta,
        type: 'PLANT_FARM_BED',
        row: assertCoordInt(raw.row, 'row'),
        col: assertCoordInt(raw.col, 'col'),
        bedIndex: assertCoordInt(raw.bedIndex, 'bedIndex'),
        seedId: assertSeedItemId(raw.seedId, 'seedId'),
      };
    case 'PLANT_ALL_FARM_BEDS':
      return {
        ...meta,
        type: 'PLANT_ALL_FARM_BEDS',
        row: assertCoordInt(raw.row, 'row'),
        col: assertCoordInt(raw.col, 'col'),
        seedId: assertSeedItemId(raw.seedId, 'seedId'),
      };
    case 'HARVEST_ALL_FARM_BEDS':
      return {
        ...meta,
        type: 'HARVEST_ALL_FARM_BEDS',
        row: assertCoordInt(raw.row, 'row'),
        col: assertCoordInt(raw.col, 'col'),
      };
    case 'SET_FARM_AUTO_REPLANT': {
      if (typeof raw.enabled !== 'boolean') {
        throw new HttpError(400, 'INVALID_ACTION', 'Field "enabled" must be a boolean.');
      }
      return {
        ...meta,
        type: 'SET_FARM_AUTO_REPLANT',
        row: assertCoordInt(raw.row, 'row'),
        col: assertCoordInt(raw.col, 'col'),
        enabled: raw.enabled,
      };
    }
    case 'UPROOT_FARM_BED':
      return {
        ...meta,
        type: 'UPROOT_FARM_BED',
        row: assertCoordInt(raw.row, 'row'),
        col: assertCoordInt(raw.col, 'col'),
        bedIndex: assertCoordInt(raw.bedIndex, 'bedIndex'),
      };
    case 'COMPOST_ITEM':
      return {
        ...meta,
        type: 'COMPOST_ITEM',
        itemId: assertStorableItemId(raw.itemId, 'itemId'),
        quantity: assertPositiveInt(raw.quantity, 'quantity'),
      };
    case 'DISCARD_SEED':
      return {
        ...meta,
        type: 'DISCARD_SEED',
        seedId: assertSeedItemId(raw.seedId, 'seedId'),
        quantity: assertPositiveInt(raw.quantity, 'quantity'),
      };
    case 'SET_WORKSHOP_STANDING_ORDER': {
      if (raw.recipeId !== null && !isValidWorkshopRecipeId(raw.recipeId)) {
        throw new HttpError(400, 'INVALID_ACTION', 'Invalid workshop recipeId.');
      }
      return {
        ...meta,
        type: 'SET_WORKSHOP_STANDING_ORDER',
        row: assertCoordInt(raw.row, 'row'),
        col: assertCoordInt(raw.col, 'col'),
        recipeId: raw.recipeId === null ? null : (raw.recipeId as WorkshopRecipeId),
      };
    }
    case 'CLAIM_CHARTER_ORDER':
      return {
        ...meta,
        type: 'CLAIM_CHARTER_ORDER',
        orderId: assertNonEmptyString(raw.orderId, 'orderId'),
      };
    case 'QUEUE_WORKSHOP': {
      if (!isValidWorkshopRecipeId(raw.recipeId)) {
        throw new HttpError(400, 'INVALID_ACTION', 'Invalid workshop recipeId.');
      }
      return {
        ...meta,
        type: 'QUEUE_WORKSHOP',
        row: assertCoordInt(raw.row, 'row'),
        col: assertCoordInt(raw.col, 'col'),
        recipeId: raw.recipeId as WorkshopRecipeId,
      };
    }
    case 'CANCEL_WORKSHOP':
      return {
        ...meta,
        type: 'CANCEL_WORKSHOP',
        row: assertCoordInt(raw.row, 'row'),
        col: assertCoordInt(raw.col, 'col'),
        queueIndex: assertCoordInt(raw.queueIndex, 'queueIndex'),
        slotId: assertOptionalBoundedString(raw.slotId, 'slotId', 80),
      };
    case 'STOCK_PANTRY': {
      const allowOverfill = assertOptionalBool(raw.allowOverfill, 'allowOverfill');
      return {
        ...meta,
        type: 'STOCK_PANTRY',
        itemId: assertStorableItemId(raw.itemId, 'itemId'),
        quantity: assertPositiveInt(raw.quantity, 'quantity'),
        ...(allowOverfill !== undefined ? { allowOverfill } : {}),
      };
    }
    case 'FISH_POND':
      return {
        ...meta,
        type: 'FISH_POND',
        pondId: assertNonEmptyString(raw.pondId, 'pondId'),
      };
    case 'CHOP_TREE':
      return {
        ...meta,
        type: 'CHOP_TREE',
        treeId: assertNonEmptyString(raw.treeId, 'treeId'),
      };
    case 'CLEAR_OBSTACLE':
      return {
        ...meta,
        type: 'CLEAR_OBSTACLE',
        obstacleId: assertNonEmptyString(raw.obstacleId, 'obstacleId'),
      };
    case 'FILL_POND':
      return {
        ...meta,
        type: 'FILL_POND',
        pondId: assertNonEmptyString(raw.pondId, 'pondId'),
      };
    case 'PLACE_TILE_ITEM': {
      if (
        typeof raw.pathType !== 'string' ||
        !Object.hasOwn(PATH_DEFINITIONS, raw.pathType)
      ) {
        throw new HttpError(400, 'INVALID_ACTION', 'Invalid pathType.');
      }
      return {
        ...meta,
        type: 'PLACE_TILE_ITEM',
        microRow: assertCoordInt(raw.microRow, 'microRow'),
        microCol: assertCoordInt(raw.microCol, 'microCol'),
        pathType: raw.pathType as PathType,
        rotated: assertOptionalBool(raw.rotated, 'rotated'),
      };
    }
    case 'REMOVE_TILE_ITEM':
      return {
        ...meta,
        type: 'REMOVE_TILE_ITEM',
        microRow: assertCoordInt(raw.microRow, 'microRow'),
        microCol: assertCoordInt(raw.microCol, 'microCol'),
      };
    case 'BATCH_TILE_ITEMS': {
      if (
        !Array.isArray(raw.operations) ||
        raw.operations.length < 1 ||
        raw.operations.length > MAX_BATCH_TILE_OPS
      ) {
        throw new HttpError(
          400,
          'INVALID_ACTION',
          `Field "operations" must be an array of 1–${MAX_BATCH_TILE_OPS} tile operations.`,
        );
      }
      const operations: TileBatchOperation[] = raw.operations.map((entry, idx) => {
        if (!isRecord(entry) || (entry.op !== 'PLACE' && entry.op !== 'REMOVE')) {
          throw new HttpError(
            400,
            'INVALID_ACTION',
            `operations[${idx}].op must be "PLACE" or "REMOVE".`,
          );
        }
        const microRow = assertCoordInt(entry.microRow, `operations[${idx}].microRow`);
        const microCol = assertCoordInt(entry.microCol, `operations[${idx}].microCol`);
        if (entry.op === 'PLACE') {
          if (
            typeof entry.pathType !== 'string' ||
            !Object.hasOwn(PATH_DEFINITIONS, entry.pathType)
          ) {
            throw new HttpError(
              400,
              'INVALID_ACTION',
              `operations[${idx}].pathType is invalid.`,
            );
          }
          const rotated = assertOptionalBool(entry.rotated, `operations[${idx}].rotated`);
          return {
            op: 'PLACE',
            microRow,
            microCol,
            pathType: entry.pathType as PathType,
            ...(rotated !== undefined ? { rotated } : {}),
          };
        }
        return {
          op: 'REMOVE',
          microRow,
          microCol,
        };
      });
      return {
        ...meta,
        type: 'BATCH_TILE_ITEMS',
        operations,
      };
    }
    case 'TRADE_WITH_MERCHANT':
      return {
        ...meta,
        type: 'TRADE_WITH_MERCHANT',
        offerId: assertNonEmptyString(raw.offerId, 'offerId'),
      };
    case 'COLLECT_NATURE_FIND':
      return {
        ...meta,
        type: 'COLLECT_NATURE_FIND',
        findId: assertNonEmptyString(raw.findId, 'findId'),
      };
    case 'MARK_JOB_ARRIVED': {
      const kind = raw.kind;
      if (kind !== 'CLEARING' && kind !== 'BUILDER' && kind !== 'WORKER') {
        throw new HttpError(
          400,
          'INVALID_ACTION',
          'kind must be CLEARING, BUILDER, or WORKER.',
        );
      }
      return {
        ...meta,
        type: 'MARK_JOB_ARRIVED',
        kind: kind as JobArrivalKind,
        targetId: assertOptionalBoundedString(raw.targetId, 'targetId', 80) ??
          assertNonEmptyString(raw.targetId, 'targetId'),
      };
    }
    case 'DEV_GRANT_RESOURCES': {
      const mode = raw.mode;
      if (mode !== 'FILL_PACK' && mode !== 'ADD') {
        throw new HttpError(400, 'INVALID_ACTION', 'mode must be FILL_PACK or ADD.');
      }
      if (mode === 'FILL_PACK') {
        return { ...meta, type: 'DEV_GRANT_RESOURCES', mode: 'FILL_PACK' };
      }
      const clampAmt = (v: number | undefined) =>
        v === undefined ? undefined : Math.max(0, Math.min(DEV_MAX_GRANT_AMOUNT, v));
      return {
        ...meta,
        type: 'DEV_GRANT_RESOURCES',
        mode: 'ADD',
        pantryRations: clampAmt(assertOptionalInt(raw.pantryRations, 'pantryRations')),
        itemId: raw.itemId !== undefined ? assertStorableItemId(raw.itemId, 'itemId') : undefined,
        seedId: raw.seedId !== undefined ? assertSeedItemId(raw.seedId, 'seedId') : undefined,
        amount: clampAmt(assertOptionalInt(raw.amount, 'amount')),
      };
    }
    case 'DEV_FINISH_TIMERS': {
      const scope = raw.scope;
      if (scope !== 'BUILDS' && scope !== 'HARVESTS' && scope !== 'ALL') {
        throw new HttpError(400, 'INVALID_ACTION', 'scope must be BUILDS, HARVESTS, or ALL.');
      }
      return { ...meta, type: 'DEV_FINISH_TIMERS', scope };
    }
    case 'DEV_LOAD_PRESET': {
      if (!isValidDevPresetName(raw.preset)) {
        throw new HttpError(
          400,
          'INVALID_ACTION',
          'preset must be "fresh_th1", "homestead_th3", or "artisan_th5".',
        );
      }
      const worldSeed =
        raw.worldSeed !== undefined
          ? assertPositiveInt(raw.worldSeed, 'worldSeed', 2_147_483_647)
          : undefined;
      return {
        ...meta,
        type: 'DEV_LOAD_PRESET',
        preset: raw.preset,
        ...(worldSeed !== undefined ? { worldSeed } : {}),
      };
    }
    case 'DEV_SET_TOWN_HALL_LEVEL':
      return {
        ...meta,
        type: 'DEV_SET_TOWN_HALL_LEVEL',
        townHallLevel: assertPositiveInt(
          raw.townHallLevel,
          'townHallLevel',
          MAX_TOWN_HALL_LEVEL,
        ),
      };
    case 'DEV_FILL_PRODUCERS': {
      if (
        typeof raw.ratio !== 'number' ||
        !Number.isFinite(raw.ratio) ||
        raw.ratio < 0 ||
        raw.ratio > 1
      ) {
        throw new HttpError(400, 'INVALID_ACTION', 'ratio must be a number in 0..1.');
      }
      return {
        ...meta,
        type: 'DEV_FILL_PRODUCERS',
        ratio: raw.ratio,
      };
    }
    case 'DEV_REFRESH_MERCHANT':
      return {
        ...meta,
        type: 'DEV_REFRESH_MERCHANT',
      };
    default:
      throw new HttpError(400, 'UNKNOWN_ACTION', `Unsupported town action "${raw.type}".`);
  }
}

const DEV_FILL_PACK_GRANT = {
  pantryRations: MAX_TOWN_FOOD_RATIONS,
  items: {
    WOOD: 400,
    STONE: 400,
    WHEAT: 60,
    FLOUR: 30,
    BREAD: 10,
    MILLED_LUMBER: 100,
    CUT_STONE: 100,
    WOVEN_CLOTH: 30,
  } satisfies ItemBag,
  seeds: {
    SEED_WHEAT: 15,
    SEED_CARROT: 15,
    SEED_POTATO: 10,
    SEED_CORN: 10,
  } satisfies Partial<Record<SeedItemId, number>>,
} as const;

function applyCoreTownAction(
  state: TownState,
  action: TownActionRequest,
  effectiveNowMs: number,
): EngineActionResult {
  switch (action.type) {
    case 'PLACE_BUILDING':
      return confirmBuildPlacement(
        state,
        action.buildingType,
        action.microRow,
        action.microCol,
        action.rotated,
        { awaitPhysicalArrival: action.awaitPhysicalArrival },
      );
    case 'UPGRADE_BUILDING':
      return upgradeBuilding(state, action.row, action.col, {
        awaitPhysicalArrival: action.awaitPhysicalArrival,
        targetMicroRow: action.targetMicroRow,
        targetMicroCol: action.targetMicroCol,
        rotated: action.rotated,
      });
    case 'SET_WORKER':
      return assignWorkers(state, action.row, action.col, action.deltaWorkers, {
        awaitPhysicalArrival: action.awaitPhysicalArrival,
      });
    case 'COLLECT_BUILDING_ITEM': {
      const collectOpts = {
        feedPantry: Boolean(action.feedPantry),
        ...(action.quantity !== undefined ? { quantity: action.quantity } : {}),
        ...(action.allowOverfill !== undefined
          ? { allowOverfill: action.allowOverfill }
          : {}),
      };
      return collectBuildingItem(
        state,
        action.row,
        action.col,
        action.itemId,
        collectOpts,
      );
    }
    case 'MOVE_BUILDING':
      return moveBuilding(
        state,
        action.buildingId,
        action.newMicroRow,
        action.newMicroCol,
        action.rotated,
        {
          awaitPhysicalArrival: action.awaitPhysicalArrival,
          swapBuildingId: action.swapBuildingId,
        },
      );
    case 'DEMOLISH_BUILDING':
      return demolishBuilding(state, action.row, action.col);
    case 'PLANT_FARM_BED':
      return plantFarmBed(state, action.row, action.col, action.bedIndex, action.seedId);
    case 'PLANT_ALL_FARM_BEDS':
      return plantAllFarmBeds(state, action.row, action.col, action.seedId);
    case 'HARVEST_ALL_FARM_BEDS':
      return harvestAllFarmBeds(state, action.row, action.col);
    case 'SET_FARM_AUTO_REPLANT':
      return setFarmAutoReplant(state, action.row, action.col, action.enabled);
    case 'UPROOT_FARM_BED':
      return uprootFarmBed(state, action.row, action.col, action.bedIndex);
    case 'COMPOST_ITEM':
      return compostInventoryItem(state, action.itemId, action.quantity);
    case 'DISCARD_SEED':
      return discardSeedItem(state, action.seedId, action.quantity);
    case 'SET_WORKSHOP_STANDING_ORDER':
      return setWorkshopStandingOrder(state, action.row, action.col, action.recipeId);
    case 'CLAIM_CHARTER_ORDER':
      return executeCharterOrder(state, action.orderId);
    case 'QUEUE_WORKSHOP':
      return queueWorkshopRecipe(state, action.row, action.col, action.recipeId);
    case 'CANCEL_WORKSHOP':
      return cancelWorkshopRecipe(
        state,
        action.row,
        action.col,
        action.queueIndex,
        action.slotId,
      );
    case 'STOCK_PANTRY': {
      const stockPantryFn: (
        s: TownState,
        id: StorableItemId,
        qty: number,
        opts?: { readonly allowOverfill?: boolean },
      ) => EngineActionResult = stockPantryWithItem;
      return stockPantryFn(
        state,
        action.itemId,
        action.quantity,
        action.allowOverfill !== undefined
          ? { allowOverfill: action.allowOverfill }
          : undefined,
      );
    }
    case 'FISH_POND':
      return fishPond(state, action.pondId);
    case 'CHOP_TREE':
      return startTreeChop(state, action.treeId);
    case 'CLEAR_OBSTACLE':
      return startObstacleClear(state, action.obstacleId);
    case 'FILL_POND':
      return startPondFill(state, action.pondId);
    case 'PLACE_TILE_ITEM':
      return placeTileItem(
        state,
        action.microRow,
        action.microCol,
        action.pathType,
        action.rotated,
      );
    case 'REMOVE_TILE_ITEM':
      return removeTileItem(state, action.microRow, action.microCol);
    case 'BATCH_TILE_ITEMS':
      return batchTileItems(state, action.operations);
    case 'TRADE_WITH_MERCHANT':
      return executeMerchantTrade(state, action.offerId);
    case 'COLLECT_NATURE_FIND':
      return collectNatureFind(state, action.findId);
    case 'MARK_JOB_ARRIVED':
      return markJobWorkerArrived(state, action.kind, action.targetId);
    case 'DEV_GRANT_RESOURCES':
      if (action.mode === 'FILL_PACK') {
        return applyDevGrant(state, DEV_FILL_PACK_GRANT);
      }
      return applyDevGrant(state, {
        pantryRations: action.pantryRations,
        ...(action.itemId && action.amount
          ? { items: { [action.itemId]: action.amount } }
          : {}),
        ...(action.seedId && action.amount
          ? { seeds: { [action.seedId]: action.amount } }
          : {}),
      });
    case 'DEV_FINISH_TIMERS':
      return applyDevFinishTimers(state, action.scope);
    case 'DEV_LOAD_PRESET':
      return {
        ok: true,
        newState: createDevPresetTownState(
          action.preset,
          effectiveNowMs,
          action.worldSeed ?? state.worldSeed,
        ),
        message: `Loaded preset "${action.preset}".`,
      };
    case 'DEV_SET_TOWN_HALL_LEVEL':
      return {
        ok: true,
        newState: setTownHallLevelDev(state, action.townHallLevel),
        message: `Set Town Hall to Lv.${action.townHallLevel}.`,
      };
    case 'DEV_FILL_PRODUCERS':
      return {
        ok: true,
        newState: fillActiveProducersDev(state, action.ratio),
        message: `Filled active producer crates to ${Math.round(action.ratio * 100)}%.`,
      };
    case 'DEV_REFRESH_MERCHANT':
      return {
        ok: true,
        newState: refreshTravelingMerchantDev(state),
        message: 'Refreshed Seed Wagon offers.',
      };
  }
}

export async function executeTownAction(
  db: D1Database,
  account: AccountSummary,
  rawAction: unknown,
  serverNowMs: number,
): Promise<TownSyncResponse> {
  // Enforce DEV_* authorization BEFORE schema validation so unauthorized callers
  // always receive 403 DEV_FORBIDDEN even with malformed DEV_* payloads.
  if (
    isRecord(rawAction) &&
    typeof rawAction.type === 'string' &&
    rawAction.type.startsWith('DEV_') &&
    !isDevMayorName(account.mayorName)
  ) {
    throw new HttpError(403, 'DEV_FORBIDDEN', 'Dev fast-track tools are restricted.');
  }

  const action = parseTownActionRequest(rawAction);
  const expectedVersionSeq = action.expectedVersionSeq;
  const maxAttempts = expectedVersionSeq !== undefined ? 1 : MAX_OPTIMISTIC_RETRIES;

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const loaded = await loadAndStepTown(db, account.id, serverNowMs);
    const currentVersionSeq = Number(loaded.row.version_seq);

    if (expectedVersionSeq !== undefined && currentVersionSeq !== expectedVersionSeq) {
      throw new HttpError(
        409,
        'VERSION_CONFLICT',
        'Town state changed on another device — syncing latest state.',
      );
    }

    const result = applyCoreTownAction(loaded.steppedState, action, loaded.effectiveNow);
    if (!result.ok) {
      throw new HttpError(400, result.code, result.message);
    }

    const nextState = result.newState;
    const nextThLevel = getTownHallLevel(nextState);
    const nextStateJson = JSON.stringify(nextState);
    attachTownStateJson(nextState, nextStateJson);
    const serialized = serializeTownEnvelopeFromStateJson(
      nextStateJson,
      loaded.effectiveNow,
    );

    if (Number(loaded.row.save_version) < CURRENT_SAVE_VERSION) {
      try {
        await captureTownSnapshot(
          db,
          account.id,
          Number(loaded.row.save_version),
          Number(loaded.row.th_level),
          `pre_upgrade_v${loaded.row.save_version}_to_v${CURRENT_SAVE_VERSION}`,
          loaded.row.state_json,
          loaded.effectiveNow,
        );
      } catch {
        // Non-blocking safety snapshot
      }
    }

    const update = await db
      .prepare(
        'UPDATE towns SET save_version = ?, state_json = ?, th_level = ?, world_seed = ?, version_seq = version_seq + 1, last_server_ts = ?, updated_at = ? WHERE account_id = ? AND version_seq = ?',
      )
      .bind(
        CURRENT_SAVE_VERSION,
        serialized,
        nextThLevel,
        nextState.worldSeed,
        loaded.effectiveNow,
        loaded.effectiveNow,
        account.id,
        currentVersionSeq,
      )
      .run();

    if ((update.meta?.changes ?? 0) === 0) {
      if (expectedVersionSeq !== undefined) {
        throw new HttpError(
          409,
          'VERSION_CONFLICT',
          'Town state changed on another device — syncing latest state.',
        );
      }
      if (attempt + 1 < maxAttempts) continue;
      throw new HttpError(
        409,
        'VERSION_CONFLICT',
        'Concurrent town update detected; please retry.',
      );
    }

    try {
      await recordTownActionStats(
        db,
        account.id,
        action,
        loaded.parsedState,
        nextState,
        Number(loaded.row.th_level),
        nextThLevel,
        loaded.effectiveNow,
      );
    } catch {
      // Non-blocking background telemetry
    }

    return {
      ok: true,
      state: nextState,
      account,
      serverNowMs: loaded.effectiveNow,
      versionSeq: currentVersionSeq + 1,
      offlineElapsedSeconds: loaded.offlineElapsedSeconds,
      message: result.message,
    };
  }

  throw new HttpError(409, 'VERSION_CONFLICT', 'Concurrent town update detected; please retry.');
}

export function parseDevTownMutationRequest(raw: unknown): DevTownMutationRequest {
  if (!isRecord(raw)) {
    throw new HttpError(400, 'INVALID_DEV_MUTATION', 'Dev mutation payload must be a JSON object.');
  }
  const meta = parseActionMeta(raw);
  const clampAmt = (v: number | undefined) =>
    v === undefined ? undefined : Math.max(0, Math.min(DEV_MAX_GRANT_AMOUNT, v));

  let preset: DevTownMutationRequest['preset'];
  if (raw.preset !== undefined) {
    if (!isValidDevPresetName(raw.preset)) {
      throw new HttpError(
        400,
        'INVALID_DEV_MUTATION',
        'preset must be "fresh_th1", "homestead_th3", or "artisan_th5".',
      );
    }
    preset = raw.preset;
  }

  const worldSeed =
    raw.worldSeed !== undefined
      ? assertPositiveInt(raw.worldSeed, 'worldSeed', 2_147_483_647)
      : undefined;

  const setTownHallLevel =
    raw.setTownHallLevel !== undefined
      ? assertPositiveInt(raw.setTownHallLevel, 'setTownHallLevel', MAX_TOWN_HALL_LEVEL)
      : undefined;

  let fillProducersRatio: number | undefined;
  if (raw.fillProducersRatio !== undefined) {
    if (
      typeof raw.fillProducersRatio !== 'number' ||
      !Number.isFinite(raw.fillProducersRatio) ||
      raw.fillProducersRatio < 0 ||
      raw.fillProducersRatio > 1
    ) {
      throw new HttpError(
        400,
        'INVALID_DEV_MUTATION',
        'fillProducersRatio must be a number in 0..1.',
      );
    }
    fillProducersRatio = raw.fillProducersRatio;
  }

  const refreshMerchant = assertOptionalBool(raw.refreshMerchant, 'refreshMerchant');

  let finishTimers: 'BUILDS' | 'HARVESTS' | 'ALL' | undefined;
  if (raw.finishTimers !== undefined) {
    if (
      raw.finishTimers !== 'BUILDS' &&
      raw.finishTimers !== 'HARVESTS' &&
      raw.finishTimers !== 'ALL'
    ) {
      throw new HttpError(
        400,
        'INVALID_DEV_MUTATION',
        'finishTimers must be "BUILDS", "HARVESTS", or "ALL".',
      );
    }
    finishTimers = raw.finishTimers;
  }

  let grantMode: 'FILL_PACK' | 'ADD' | undefined;
  if (raw.grantMode !== undefined) {
    if (raw.grantMode !== 'FILL_PACK' && raw.grantMode !== 'ADD') {
      throw new HttpError(
        400,
        'INVALID_DEV_MUTATION',
        'grantMode must be "FILL_PACK" or "ADD".',
      );
    }
    grantMode = raw.grantMode;
  }

  const pantryRations = clampAmt(assertOptionalInt(raw.pantryRations, 'pantryRations'));
  const itemId = raw.itemId !== undefined ? assertStorableItemId(raw.itemId, 'itemId') : undefined;
  const seedId = raw.seedId !== undefined ? assertSeedItemId(raw.seedId, 'seedId') : undefined;
  const amount = clampAmt(assertOptionalInt(raw.amount, 'amount'));

  let items: Partial<Record<StorableItemId, number>> | undefined;
  if (raw.items !== undefined) {
    if (!isRecord(raw.items)) {
      throw new HttpError(400, 'INVALID_DEV_MUTATION', 'items must be a JSON object.');
    }
    const bag: Partial<Record<StorableItemId, number>> = {};
    for (const [k, v] of Object.entries(raw.items)) {
      if (v === undefined) continue;
      const validItem = assertStorableItemId(k, `items.${k}`);
      bag[validItem] = clampAmt(assertInt(v, `items.${k}`));
    }
    items = bag;
  }

  let seeds: Partial<Record<SeedItemId, number>> | undefined;
  if (raw.seeds !== undefined) {
    if (!isRecord(raw.seeds)) {
      throw new HttpError(400, 'INVALID_DEV_MUTATION', 'seeds must be a JSON object.');
    }
    const pouch: Partial<Record<SeedItemId, number>> = {};
    for (const [k, v] of Object.entries(raw.seeds)) {
      if (v === undefined) continue;
      const validSeed = assertSeedItemId(k, `seeds.${k}`);
      pouch[validSeed] = clampAmt(assertInt(v, `seeds.${k}`));
    }
    seeds = pouch;
  }

  const hasAnyMutation =
    preset !== undefined ||
    setTownHallLevel !== undefined ||
    fillProducersRatio !== undefined ||
    refreshMerchant === true ||
    finishTimers !== undefined ||
    grantMode !== undefined ||
    pantryRations !== undefined ||
    (itemId !== undefined && amount !== undefined) ||
    (seedId !== undefined && amount !== undefined) ||
    items !== undefined ||
    seeds !== undefined;

  if (!hasAnyMutation) {
    throw new HttpError(
      400,
      'INVALID_DEV_MUTATION',
      'Provide at least one dev mutation field.',
    );
  }

  return {
    ...meta,
    ...(preset !== undefined ? { preset } : {}),
    ...(worldSeed !== undefined ? { worldSeed } : {}),
    ...(setTownHallLevel !== undefined ? { setTownHallLevel } : {}),
    ...(fillProducersRatio !== undefined ? { fillProducersRatio } : {}),
    ...(refreshMerchant !== undefined ? { refreshMerchant } : {}),
    ...(finishTimers !== undefined ? { finishTimers } : {}),
    ...(grantMode !== undefined ? { grantMode } : {}),
    ...(pantryRations !== undefined ? { pantryRations } : {}),
    ...(itemId !== undefined ? { itemId } : {}),
    ...(seedId !== undefined ? { seedId } : {}),
    ...(amount !== undefined ? { amount } : {}),
    ...(items !== undefined ? { items } : {}),
    ...(seeds !== undefined ? { seeds } : {}),
  };
}

export async function executeDevTownMutation(
  db: D1Database,
  account: AccountSummary,
  rawBody: unknown,
  serverNowMs: number,
): Promise<TownSyncResponse> {
  // Enforce Mayor Nev authorization BEFORE schema validation so non-dev callers
  // always receive 403 DEV_FORBIDDEN even with arbitrary payloads.
  if (!isDevMayorName(account.mayorName)) {
    throw new HttpError(403, 'DEV_FORBIDDEN', 'Dev fast-track tools are restricted.');
  }

  const req = parseDevTownMutationRequest(rawBody);
  const expectedVersionSeq = req.expectedVersionSeq;
  const maxAttempts = expectedVersionSeq !== undefined ? 1 : MAX_OPTIMISTIC_RETRIES;

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const loaded = await loadAndStepTown(db, account.id, serverNowMs);
    const currentVersionSeq = Number(loaded.row.version_seq);

    if (expectedVersionSeq !== undefined && currentVersionSeq !== expectedVersionSeq) {
      throw new HttpError(
        409,
        'VERSION_CONFLICT',
        'Town state changed on another device — syncing latest state.',
      );
    }

    let nextState = loaded.steppedState;
    const summaries: string[] = [];

    if (req.preset !== undefined) {
      nextState = createDevPresetTownState(
        req.preset,
        loaded.effectiveNow,
        req.worldSeed ?? nextState.worldSeed,
      );
      summaries.push(`Loaded preset "${req.preset}"`);
    }

    if (req.setTownHallLevel !== undefined) {
      nextState = setTownHallLevelDev(nextState, req.setTownHallLevel);
      summaries.push(`Town Hall Lv.${req.setTownHallLevel}`);
    }

    if (req.finishTimers !== undefined) {
      const fin = applyDevFinishTimers(nextState, req.finishTimers);
      if (fin.ok) nextState = fin.newState;
      summaries.push(
        req.finishTimers === 'ALL'
          ? 'Finished all timers'
          : req.finishTimers === 'HARVESTS'
            ? 'Finished harvests and water'
            : 'Finished constructions',
      );
    }

    if (req.grantMode === 'FILL_PACK') {
      const gr = applyDevGrant(nextState, DEV_FILL_PACK_GRANT);
      if (gr.ok) nextState = gr.newState;
      summaries.push('Granted dev supply pack');
    } else if (
      req.grantMode === 'ADD' ||
      req.pantryRations !== undefined ||
      req.items !== undefined ||
      req.seeds !== undefined ||
      (req.itemId !== undefined && req.amount !== undefined) ||
      (req.seedId !== undefined && req.amount !== undefined)
    ) {
      const mergedItems: Partial<Record<StorableItemId, number>> = {
        ...(req.items ?? {}),
      };
      if (req.itemId !== undefined && req.amount !== undefined && req.amount > 0) {
        mergedItems[req.itemId] = (mergedItems[req.itemId] ?? 0) + req.amount;
      }
      const mergedSeeds: Partial<Record<SeedItemId, number>> = {
        ...(req.seeds ?? {}),
      };
      if (req.seedId !== undefined && req.amount !== undefined && req.amount > 0) {
        mergedSeeds[req.seedId] = (mergedSeeds[req.seedId] ?? 0) + req.amount;
      }
      const gr = applyDevGrant(nextState, {
        pantryRations: req.pantryRations,
        items: mergedItems,
        seeds: mergedSeeds,
      });
      if (gr.ok) nextState = gr.newState;
      summaries.push('Granted dev resources');
    }

    if (req.fillProducersRatio !== undefined) {
      nextState = fillActiveProducersDev(nextState, req.fillProducersRatio);
      summaries.push(
        `Filled producers (${Math.round(req.fillProducersRatio * 100)}%)`,
      );
    }

    if (req.refreshMerchant === true) {
      nextState = refreshTravelingMerchantDev(nextState);
      summaries.push('Refreshed Seed Wagon');
    }

    const nextThLevel = getTownHallLevel(nextState);
    const nextStateJson = JSON.stringify(nextState);
    attachTownStateJson(nextState, nextStateJson);
    const serialized = serializeTownEnvelopeFromStateJson(
      nextStateJson,
      loaded.effectiveNow,
    );

    const update = await db
      .prepare(
        'UPDATE towns SET save_version = ?, state_json = ?, th_level = ?, world_seed = ?, version_seq = version_seq + 1, last_server_ts = ?, updated_at = ? WHERE account_id = ? AND version_seq = ?',
      )
      .bind(
        CURRENT_SAVE_VERSION,
        serialized,
        nextThLevel,
        nextState.worldSeed,
        loaded.effectiveNow,
        loaded.effectiveNow,
        account.id,
        currentVersionSeq,
      )
      .run();

    if ((update.meta?.changes ?? 0) === 0) {
      if (expectedVersionSeq !== undefined) {
        throw new HttpError(
          409,
          'VERSION_CONFLICT',
          'Town state changed on another device — syncing latest state.',
        );
      }
      if (attempt + 1 < maxAttempts) continue;
      throw new HttpError(
        409,
        'VERSION_CONFLICT',
        'Concurrent town update detected; please retry.',
      );
    }

    try {
      await recordDevToolUse(
        db,
        account.id,
        Number(loaded.row.th_level),
        nextThLevel,
        loaded.effectiveNow,
      );
    } catch {
      // Non-blocking background telemetry
    }

    return {
      ok: true,
      state: nextState,
      account,
      serverNowMs: loaded.effectiveNow,
      versionSeq: currentVersionSeq + 1,
      offlineElapsedSeconds: loaded.offlineElapsedSeconds,
      message: summaries.length > 0 ? `${summaries.join(' · ')}.` : 'Dev mutation applied.',
    };
  }

  throw new HttpError(409, 'VERSION_CONFLICT', 'Concurrent town update detected; please retry.');
}
