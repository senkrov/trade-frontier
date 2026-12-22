import type {
  AccountSummary,
  LookingForPin,
  MayorEntry,
  MayorsListResponse,
  PinMayorResponse,
  SendNeighborCareResponse,
  SetLookingForResponse,
  VisitedTownSnapshot,
} from '../../src/core/apiTypes';
import { MAX_TOWN_FOOD_RATIONS } from '../../src/core/constants';
import {
  NEIGHBOR_CARE_DAILY_SEND_LIMIT,
  NEIGHBOR_CARE_HELPER_APPETITE_BONUS,
  NEIGHBOR_CARE_HELPER_BONUS_SEEDS,
  isRequestableItemId,
  isRequestableItemSeed,
  isRequestableItemUnlockedForTownHall,
  requestableItemDisplayName,
  validateNeighborCarePackage,
} from '../../src/core/exchange';
import {
  addCoreMaterialClamped,
  addItemToBagUnclamped,
  addSeedToPouch,
  getItemCount,
  getSeedCount,
  isCoreMaterialId,
  maxAddableToRpgInventory,
  subtractItemBag,
  subtractSeedFromPouch,
  type SeedItemId,
} from '../../src/core/items';
import { serializeTownEnvelopeFromStateJson } from '../../src/core/persistence';
import { MAYOR_ONLINE_WINDOW_MS } from '../../src/core/presence';
import {
  calculateCoreMaterialCaps,
  calculateRpgInventorySlotCap,
} from '../../src/core/simulation';
import { CURRENT_SAVE_VERSION, type TownState } from '../../src/core/types';
import { recordNeighborCareCompleted, recordTownVisited } from './accountStats';
import { newEntityId } from './crypto';
import { listOpenOffersForSeller } from './exchange';
import {
  HttpError,
  attachTownStateJson,
  errorMessageOf,
  isRecord,
  isTxAssertionError,
} from './http';
import { querySocialAlertsForAccount } from './socialAlerts';
import { loadAndStepTown } from './townService';
import type { MayorJoinedRow } from './types';

const MAX_MAYORS_LIST_LIMIT = 150;
const MAX_OPTIMISTIC_RETRIES = 3;

function escapeLikeQuery(raw: string): string {
  return raw.replace(/[\\%_]/g, '\\$&');
}

function utcDayFromMs(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

function toLookingForPin(
  rawItemId: string | null | undefined,
  rawUpdatedAt: number | null | undefined,
): LookingForPin | null {
  if (!rawItemId || !isRequestableItemId(rawItemId)) return null;
  return {
    itemId: rawItemId,
    isSeed: isRequestableItemSeed(rawItemId),
    updatedAt: Number(rawUpdatedAt ?? 0),
  };
}

function rowToMayorEntry(row: MayorJoinedRow, viewerAccountId: string): MayorEntry {
  const pinnedAt =
    row.pinned_at !== null && row.pinned_at !== undefined ? Number(row.pinned_at) : null;
  return {
    accountId: row.id,
    mayorName: row.mayor_name,
    townHallLevel: Number(row.th_level),
    createdAt: Number(row.created_at),
    lastLoginAt: Number(row.last_login_at ?? row.created_at),
    lastSeenAt: Number(row.last_seen_at ?? row.created_at),
    isOnline: Number(row.is_online) === 1,
    isPinned: pinnedAt !== null,
    pinnedAt,
    lookingFor: toLookingForPin(row.req_item_id, row.req_updated_at),
    helpedToday: row.id === viewerAccountId ? false : Number(row.helped_today ?? 0) === 1,
  };
}

/**
 * Lists all registered Mayors (excluding self) with live Online / Last Seen status,
 * personal pin state, active "Looking For" item/seed pin, and daily Care Package state,
 * sorted Pinned -> Online -> Most Recently Seen -> Town Hall Lv.
 */
export async function handleListMayors(
  db: D1Database,
  account: AccountSummary,
  rawQuery: string | null,
  serverNowMs: number,
): Promise<MayorsListResponse> {
  const query = (rawQuery ?? '').trim().slice(0, 32);
  const onlineCutoffMs = serverNowMs - MAYOR_ONLINE_WINDOW_MS;
  const utcDay = utcDayFromMs(serverNowMs);

  let rows: readonly MayorJoinedRow[];
  if (query.length > 0) {
    const likePattern = `%${escapeLikeQuery(query)}%`;
    const res = await db
      .prepare(
        `SELECT
           a.id, a.mayor_name, a.created_at, a.last_login_at, a.last_seen_at,
           t.th_level,
           p.created_at AS pinned_at,
           mr.item_id AS req_item_id,
           mr.is_seed AS req_is_seed,
           mr.updated_at AS req_updated_at,
           CASE WHEN ncg.id IS NOT NULL THEN 1 ELSE 0 END AS helped_today,
           CASE WHEN EXISTS (
             SELECT 1 FROM sessions s
             WHERE s.account_id = a.id
               AND s.expires_at > ?
               AND s.last_seen_at >= ?
           ) THEN 1 ELSE 0 END AS is_online
         FROM accounts a
         JOIN towns t ON t.account_id = a.id
         LEFT JOIN pinned_mayors p
           ON p.account_id = ? AND p.pinned_account_id = a.id
         LEFT JOIN mayor_requests mr
           ON mr.account_id = a.id
         LEFT JOIN neighbor_care_gifts ncg
           ON ncg.sender_id = ? AND ncg.recipient_id = a.id AND ncg.utc_day = ?
         WHERE a.id != ?
           AND a.mayor_name LIKE ? ESCAPE '\\' COLLATE NOCASE
         ORDER BY
           (p.created_at IS NOT NULL) DESC,
           is_online DESC,
           a.last_seen_at DESC,
           t.th_level DESC,
           a.mayor_name COLLATE NOCASE ASC
         LIMIT ?`,
      )
      .bind(
        serverNowMs,
        onlineCutoffMs,
        account.id,
        account.id,
        utcDay,
        account.id,
        likePattern,
        MAX_MAYORS_LIST_LIMIT,
      )
      .all<MayorJoinedRow>();
    rows = res.results ?? [];
  } else {
    const res = await db
      .prepare(
        `SELECT
           a.id, a.mayor_name, a.created_at, a.last_login_at, a.last_seen_at,
           t.th_level,
           p.created_at AS pinned_at,
           mr.item_id AS req_item_id,
           mr.is_seed AS req_is_seed,
           mr.updated_at AS req_updated_at,
           CASE WHEN ncg.id IS NOT NULL THEN 1 ELSE 0 END AS helped_today,
           CASE WHEN EXISTS (
             SELECT 1 FROM sessions s
             WHERE s.account_id = a.id
               AND s.expires_at > ?
               AND s.last_seen_at >= ?
           ) THEN 1 ELSE 0 END AS is_online
         FROM accounts a
         JOIN towns t ON t.account_id = a.id
         LEFT JOIN pinned_mayors p
           ON p.account_id = ? AND p.pinned_account_id = a.id
         LEFT JOIN mayor_requests mr
           ON mr.account_id = a.id
         LEFT JOIN neighbor_care_gifts ncg
           ON ncg.sender_id = ? AND ncg.recipient_id = a.id AND ncg.utc_day = ?
         WHERE a.id != ?
         ORDER BY
           (p.created_at IS NOT NULL) DESC,
           is_online DESC,
           a.last_seen_at DESC,
           t.th_level DESC,
           a.mayor_name COLLATE NOCASE ASC
         LIMIT ?`,
      )
      .bind(
        serverNowMs,
        onlineCutoffMs,
        account.id,
        account.id,
        utcDay,
        account.id,
        MAX_MAYORS_LIST_LIMIT,
      )
      .all<MayorJoinedRow>();
    rows = res.results ?? [];
  }

  const [ownReqRow, careCountRow, socialAlerts] = await Promise.all([
    db
      .prepare('SELECT item_id, updated_at FROM mayor_requests WHERE account_id = ?')
      .bind(account.id)
      .first<{ item_id: string; updated_at: number }>(),
    db
      .prepare(
        'SELECT COUNT(*) AS cnt FROM neighbor_care_gifts WHERE sender_id = ? AND utc_day = ?',
      )
      .bind(account.id, utcDay)
      .first<{ cnt: number }>(),
    querySocialAlertsForAccount(db, account.id),
  ]);

  const mayors = rows.map((row) => rowToMayorEntry(row, account.id));
  const onlineCount = mayors.reduce((acc, m) => acc + (m.isOnline ? 1 : 0), 0);
  const ownLookingFor = toLookingForPin(ownReqRow?.item_id, ownReqRow?.updated_at);
  const dailyCareSentCount = Number(careCountRow?.cnt ?? 0);

  return {
    ok: true,
    mayors,
    onlineCount,
    totalCount: mayors.length,
    serverNowMs,
    ownLookingFor,
    dailyCareSentCount,
    dailyCareSendLimit: NEIGHBOR_CARE_DAILY_SEND_LIMIT,
    unreadSocialCount: socialAlerts.unreadSocialCount,
    recentSocialActivity: socialAlerts.recentSocialActivity,
  };
}

/**
 * Sets or clears the caller's active "Looking For" item/seed pin (`TH1+`, zero escrow).
 */
export async function handleSetLookingFor(
  db: D1Database,
  account: AccountSummary,
  body: unknown,
  serverNowMs: number,
): Promise<SetLookingForResponse> {
  if (!isRecord(body) || !Object.hasOwn(body, 'itemId')) {
    throw new HttpError(
      400,
      'INVALID_LOOKING_FOR',
      'Provide itemId (storable item ID, seed ID, or null to clear).',
    );
  }

  const rawItemId = body.itemId;
  if (rawItemId === null || rawItemId === '') {
    await db
      .prepare('DELETE FROM mayor_requests WHERE account_id = ?')
      .bind(account.id)
      .run();
    return {
      ok: true,
      lookingFor: null,
      message: 'Cleared your Looking For request.',
      serverNowMs,
    };
  }

  if (typeof rawItemId !== 'string' || !isRequestableItemId(rawItemId)) {
    throw new HttpError(
      400,
      'INVALID_ITEM',
      'Select a valid homestead resource, dish, or seed pouch.',
    );
  }

  const loaded = await loadAndStepTown(db, account.id, serverNowMs);
  if (!isRequestableItemUnlockedForTownHall(rawItemId, loaded.thLevel)) {
    throw new HttpError(
      400,
      'ITEM_TIER_LOCKED',
      `${requestableItemDisplayName(rawItemId)} unlocks at a higher Town Hall level.`,
    );
  }

  const isSeed = isRequestableItemSeed(rawItemId);
  await db
    .prepare(
      `INSERT INTO mayor_requests (account_id, item_id, is_seed, updated_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(account_id) DO UPDATE SET
         item_id = excluded.item_id,
         is_seed = excluded.is_seed,
         updated_at = excluded.updated_at`,
    )
    .bind(account.id, rawItemId, isSeed ? 1 : 0, serverNowMs)
    .run();

  const lookingFor: LookingForPin = {
    itemId: rawItemId,
    isSeed,
    updatedAt: serverNowMs,
  };

  return {
    ok: true,
    lookingFor,
    message: `Looking For set to ${requestableItemDisplayName(rawItemId)}.`,
    serverNowMs,
  };
}

export interface SendNeighborCareResult {
  readonly payload: SendNeighborCareResponse;
  readonly recipientVersionSeq: number;
}

/**
 * Sends a daily Neighbor Care Package (`TH1+`) of an unlocked item or seed pouch to `:accountId`,
 * granting the sender mutual Neighbor's Thanks warmth (`+18` Town Food up to `100` + up to `+2 SEED_WHEAT`).
 */
export async function handleSendNeighborCare(
  db: D1Database,
  account: AccountSummary,
  recipientAccountId: string,
  body: unknown,
  serverNowMs: number,
): Promise<SendNeighborCareResult> {
  if (!isRecord(body)) {
    throw new HttpError(
      400,
      'INVALID_CARE_PACKAGE',
      'Care package payload must be a JSON object.',
    );
  }
  if (!recipientAccountId || recipientAccountId.trim().length === 0) {
    throw new HttpError(400, 'INVALID_RECIPIENT', 'Recipient accountId is required.');
  }
  if (recipientAccountId === account.id) {
    throw new HttpError(
      400,
      'SELF_CARE_FORBIDDEN',
      'You cannot send a care package to your own town.',
    );
  }

  const recipientAccount = await db
    .prepare('SELECT id, mayor_name FROM accounts WHERE id = ?')
    .bind(recipientAccountId)
    .first<{ id: string; mayor_name: string }>();

  if (!recipientAccount) {
    throw new HttpError(404, 'ACCOUNT_NOT_FOUND', 'Neighbor account not found.');
  }

  const utcDay = utcDayFromMs(serverNowMs);

  for (let attempt = 0; attempt < MAX_OPTIMISTIC_RETRIES; attempt += 1) {
    const [senderLoaded, recipientLoaded] = await Promise.all([
      loadAndStepTown(db, account.id, serverNowMs),
      loadAndStepTown(db, recipientAccount.id, serverNowMs),
    ]);

    const validation = validateNeighborCarePackage({
      senderAccountId: account.id,
      recipientAccountId: recipientAccount.id,
      senderTownHallLevel: senderLoaded.thLevel,
      recipientTownHallLevel: recipientLoaded.thLevel,
      itemId: body.itemId,
      quantity: typeof body.quantity === 'number' ? body.quantity : Number.NaN,
    });
    if (!validation.ok) {
      throw new HttpError(400, validation.code, validation.message);
    }

    const [alreadyRow, sentCountRow] = await Promise.all([
      db
        .prepare(
          `SELECT 1 AS ok FROM neighbor_care_gifts
           WHERE sender_id = ? AND recipient_id = ? AND utc_day = ?
           LIMIT 1`,
        )
        .bind(account.id, recipientAccount.id, utcDay)
        .first<{ ok: number }>(),
      db
        .prepare(
          'SELECT COUNT(*) AS cnt FROM neighbor_care_gifts WHERE sender_id = ? AND utc_day = ?',
        )
        .bind(account.id, utcDay)
        .first<{ cnt: number }>(),
    ]);

    if (alreadyRow) {
      throw new HttpError(
        409,
        'ALREADY_HELPED_TODAY',
        'You already sent a care package to this neighbor today.',
      );
    }

    const sentBefore = Number(sentCountRow?.cnt ?? 0);
    if (sentBefore >= NEIGHBOR_CARE_DAILY_SEND_LIMIT) {
      throw new HttpError(
        429,
        'DAILY_CARE_LIMIT_REACHED',
        `You have reached today's limit of ${NEIGHBOR_CARE_DAILY_SEND_LIMIT} Neighbor Care packages.`,
      );
    }

    const { itemId, isSeed, quantity } = validation;
    const displayName = requestableItemDisplayName(itemId);
    const senderState = senderLoaded.steppedState;
    const recState = recipientLoaded.steppedState;

    if (isRequestableItemSeed(itemId)) {
      const senderHave = getSeedCount(senderState.seedPouch, itemId);
      if (senderHave < quantity) {
        throw new HttpError(
          400,
          'INSUFFICIENT_RESOURCES',
          `You need ${quantity} ${displayName} to send this care package.`,
        );
      }
    } else {
      const senderHave = getItemCount(senderState.inventory, itemId);
      if (senderHave < quantity) {
        throw new HttpError(
          400,
          'INSUFFICIENT_RESOURCES',
          `You need ${quantity} ${displayName} to send this care package.`,
        );
      }
    }

    const recSlotCap = calculateRpgInventorySlotCap(recState);
    if (isRequestableItemSeed(itemId)) {
      const recRoom = maxAddableToRpgInventory(
        recState.seedPouch,
        recState.inventory,
        recipientLoaded.thLevel,
        { kind: 'seed', seedId: itemId },
        { explicitSlotCap: recSlotCap },
      );
      if (recRoom < quantity) {
        throw new HttpError(
          409,
          'RECIPIENT_STORAGE_FULL',
          `${recipientAccount.mayor_name}'s Inventory Bag does not have enough free slots for ${quantity} ${displayName}.`,
        );
      }
    } else if (isCoreMaterialId(itemId)) {
      const recCaps = calculateCoreMaterialCaps(recState);
      const recHave = getItemCount(recState.inventory, itemId);
      const recCap = recCaps[itemId];
      if (recHave + quantity > recCap) {
        throw new HttpError(
          409,
          'RECIPIENT_STORAGE_FULL',
          `${recipientAccount.mayor_name}'s ${displayName} storage is full right now.`,
        );
      }
    } else {
      const recRoom = maxAddableToRpgInventory(
        recState.seedPouch,
        recState.inventory,
        recipientLoaded.thLevel,
        { kind: 'item', itemId },
        { explicitSlotCap: recSlotCap },
      );
      if (recRoom < quantity) {
        throw new HttpError(
          409,
          'RECIPIENT_STORAGE_FULL',
          `${recipientAccount.mayor_name}'s Inventory Bag does not have enough free slots for ${quantity} ${displayName}.`,
        );
      }
    }

    // 1. Deduct from sender + grant Neighbor's Thanks warmth (+18 appetite clamped to 100, +2 SEED_WHEAT if Bag fits)
    let nextSenderSeeds = senderState.seedPouch;
    let nextSenderInv = senderState.inventory;
    if (isRequestableItemSeed(itemId)) {
      nextSenderSeeds = subtractSeedFromPouch(nextSenderSeeds, itemId, quantity);
    } else {
      nextSenderInv = subtractItemBag(nextSenderInv, { [itemId]: quantity });
    }

    const prevPantry = Math.max(0, Math.floor(senderState.pantryRations));
    const nextSenderPantry = Math.min(
      MAX_TOWN_FOOD_RATIONS,
      prevPantry + NEIGHBOR_CARE_HELPER_APPETITE_BONUS,
    );
    const helperAppetiteGain = Math.max(0, nextSenderPantry - prevPantry);

    const senderSlotCap = calculateRpgInventorySlotCap(senderState);
    const bonusSeedRoom = maxAddableToRpgInventory(
      nextSenderSeeds,
      nextSenderInv,
      senderLoaded.thLevel,
      { kind: 'seed', seedId: 'SEED_WHEAT' },
      { explicitSlotCap: senderSlotCap },
    );
    const helperBonusSeedQty = Math.max(
      0,
      Math.min(NEIGHBOR_CARE_HELPER_BONUS_SEEDS, bonusSeedRoom),
    );
    const helperBonusSeedId: SeedItemId | null =
      helperBonusSeedQty > 0 ? 'SEED_WHEAT' : null;
    if (helperBonusSeedQty > 0) {
      nextSenderSeeds = addSeedToPouch(
        nextSenderSeeds,
        'SEED_WHEAT',
        helperBonusSeedQty,
      );
    }

    const nextSenderState: TownState = {
      ...senderState,
      pantryRations: nextSenderPantry,
      inventory: nextSenderInv,
      seedPouch: nextSenderSeeds,
    };

    // 2. Credit recipient's Seed Pouch or Inventory directly
    let nextRecSeeds = recState.seedPouch;
    let nextRecInv = recState.inventory;
    if (isRequestableItemSeed(itemId)) {
      nextRecSeeds = addSeedToPouch(nextRecSeeds, itemId, quantity);
    } else if (isCoreMaterialId(itemId)) {
      const recCaps = calculateCoreMaterialCaps(recState);
      nextRecInv = addCoreMaterialClamped(nextRecInv, recCaps, itemId, quantity).inventory;
    } else {
      nextRecInv = addItemToBagUnclamped(nextRecInv, itemId, quantity);
    }

    const nextRecState: TownState = {
      ...recState,
      inventory: nextRecInv,
      seedPouch: nextRecSeeds,
    };

    const nextSenderStateJson = JSON.stringify(nextSenderState);
    attachTownStateJson(nextSenderState, nextSenderStateJson);
    const serializedSender = serializeTownEnvelopeFromStateJson(
      nextSenderStateJson,
      senderLoaded.effectiveNow,
    );
    const serializedRecipient = serializeTownEnvelopeFromStateJson(
      JSON.stringify(nextRecState),
      recipientLoaded.effectiveNow,
    );
    const senderVersionSeq = Number(senderLoaded.row.version_seq);
    const recipientVersionSeq = Number(recipientLoaded.row.version_seq);
    const giftId = newEntityId('care');
    const createdAt = Math.max(
      serverNowMs,
      senderLoaded.effectiveNow,
      recipientLoaded.effectiveNow,
    );

    try {
      await db.batch([
        db
          .prepare(
            `INSERT INTO tx_assertions (guard)
             SELECT 1 WHERE (
               SELECT COUNT(*) FROM neighbor_care_gifts WHERE sender_id = ? AND utc_day = ?
             ) >= ?`,
          )
          .bind(account.id, utcDay, NEIGHBOR_CARE_DAILY_SEND_LIMIT),
        db
          .prepare(
            `INSERT INTO tx_assertions (guard)
             SELECT 1 WHERE NOT EXISTS (
               SELECT 1 FROM towns WHERE account_id = ? AND version_seq = ?
             )`,
          )
          .bind(account.id, senderVersionSeq),
        db
          .prepare(
            `INSERT INTO tx_assertions (guard)
             SELECT 1 WHERE NOT EXISTS (
               SELECT 1 FROM towns WHERE account_id = ? AND version_seq = ?
             )`,
          )
          .bind(recipientAccount.id, recipientVersionSeq),
        db
          .prepare(
            `INSERT INTO neighbor_care_gifts (
               id, sender_id, recipient_id, utc_day, item_id, is_seed, quantity, created_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .bind(
            giftId,
            account.id,
            recipientAccount.id,
            utcDay,
            itemId,
            isSeed ? 1 : 0,
            quantity,
            createdAt,
          ),
        db
          .prepare(
            'UPDATE towns SET save_version = ?, state_json = ?, th_level = ?, version_seq = version_seq + 1, last_server_ts = ?, updated_at = ? WHERE account_id = ? AND version_seq = ?',
          )
          .bind(
            CURRENT_SAVE_VERSION,
            serializedSender,
            senderLoaded.thLevel,
            senderLoaded.effectiveNow,
            senderLoaded.effectiveNow,
            account.id,
            senderVersionSeq,
          ),
        db
          .prepare(
            'UPDATE towns SET save_version = ?, state_json = ?, th_level = ?, version_seq = version_seq + 1, last_server_ts = ?, updated_at = ? WHERE account_id = ? AND version_seq = ?',
          )
          .bind(
            CURRENT_SAVE_VERSION,
            serializedRecipient,
            recipientLoaded.thLevel,
            recipientLoaded.effectiveNow,
            recipientLoaded.effectiveNow,
            recipientAccount.id,
            recipientVersionSeq,
          ),
      ]);
    } catch (err) {
      const msg = errorMessageOf(err).toLowerCase();
      if (msg.includes('neighbor_care_gifts')) {
        throw new HttpError(
          409,
          'ALREADY_HELPED_TODAY',
          'You already sent a care package to this neighbor today.',
        );
      }
      if (isTxAssertionError(err)) {
        if (attempt + 1 < MAX_OPTIMISTIC_RETRIES) continue;
        throw new HttpError(
          409,
          'VERSION_CONFLICT',
          'Town state changed concurrently; please retry.',
        );
      }
      throw err;
    }

    try {
      await recordNeighborCareCompleted(
        db,
        account.id,
        recipientAccount.id,
        createdAt,
      );
    } catch {
      // Non-blocking background telemetry
    }

    const rewardParts: string[] = [];
    if (helperAppetiteGain > 0) rewardParts.push(`+${helperAppetiteGain} Town Food`);
    if (helperBonusSeedQty > 0) rewardParts.push(`+${helperBonusSeedQty} Wheat Seeds`);
    const thanksNote =
      rewardParts.length > 0 ? ` (Neighbor's Thanks: ${rewardParts.join(' & ')})` : '';
    const message = `Sent ${quantity} ${displayName} to ${recipientAccount.mayor_name}!${thanksNote}`;

    return {
      payload: {
        ok: true,
        giftId,
        recipientAccountId: recipientAccount.id,
        recipientMayorName: recipientAccount.mayor_name,
        itemId,
        isSeed,
        quantity,
        helperAppetiteGain,
        helperBonusSeedId,
        helperBonusSeedQty,
        dailyCareSentCount: sentBefore + 1,
        dailyCareSendLimit: NEIGHBOR_CARE_DAILY_SEND_LIMIT,
        message,
        town: {
          ok: true,
          state: nextSenderState,
          account,
          serverNowMs: senderLoaded.effectiveNow,
          versionSeq: senderVersionSeq + 1,
          offlineElapsedSeconds: senderLoaded.offlineElapsedSeconds,
          message,
        },
      },
      recipientVersionSeq: recipientVersionSeq + 1,
    };
  }

  throw new HttpError(
    409,
    'VERSION_CONFLICT',
    'Unable to send care package due to concurrent updates; please retry.',
  );
}

/**
 * One-way bookmarking: pin or unpin any existing Mayor to keep them at the top
 * of your Mayors directory (idempotent, zero approval ceremony).
 */
export async function handleSetMayorPin(
  db: D1Database,
  account: AccountSummary,
  body: unknown,
  serverNowMs: number,
): Promise<PinMayorResponse> {
  if (
    !isRecord(body) ||
    typeof body.accountId !== 'string' ||
    body.accountId.trim().length === 0 ||
    typeof body.pinned !== 'boolean'
  ) {
    throw new HttpError(
      400,
      'INVALID_PIN_REQUEST',
      'Provide accountId (string) and pinned (boolean).',
    );
  }

  const targetId = body.accountId.trim();
  const pinned = body.pinned;

  if (targetId === account.id) {
    throw new HttpError(400, 'CANNOT_PIN_SELF', 'You cannot pin your own town.');
  }

  const target = await db
    .prepare('SELECT id, mayor_name FROM accounts WHERE id = ?')
    .bind(targetId)
    .first<{ id: string; mayor_name: string }>();

  if (!target) {
    throw new HttpError(404, 'ACCOUNT_NOT_FOUND', 'Mayor account not found.');
  }

  if (pinned) {
    await db
      .prepare(
        `INSERT INTO pinned_mayors (account_id, pinned_account_id, created_at)
         VALUES (?, ?, ?)
         ON CONFLICT(account_id, pinned_account_id) DO NOTHING`,
      )
      .bind(account.id, target.id, serverNowMs)
      .run();
    const pinRow = await db
      .prepare(
        'SELECT created_at FROM pinned_mayors WHERE account_id = ? AND pinned_account_id = ?',
      )
      .bind(account.id, target.id)
      .first<{ created_at: number }>();
    const pinnedAt = Number(pinRow?.created_at ?? serverNowMs);
    return {
      ok: true,
      accountId: target.id,
      mayorName: target.mayor_name,
      isPinned: true,
      pinnedAt,
      message: `Pinned ${target.mayor_name}.`,
      serverNowMs,
    };
  }

  await db
    .prepare('DELETE FROM pinned_mayors WHERE account_id = ? AND pinned_account_id = ?')
    .bind(account.id, target.id)
    .run();

  return {
    ok: true,
    accountId: target.id,
    mayorName: target.mayor_name,
    isPinned: false,
    pinnedAt: null,
    message: `Unpinned ${target.mayor_name}.`,
    serverNowMs,
  };
}

/**
 * Open Read-Only Town Visiting: any signed-in mayor can visit any other mayor's town
 * directly from the Mayors directory. Never leaks credentials, sessions, or private state.
 */
export async function handleVisitMayorTown(
  db: D1Database,
  account: AccountSummary,
  targetAccountId: string,
  serverNowMs: number,
): Promise<VisitedTownSnapshot> {
  if (!targetAccountId || targetAccountId === account.id) {
    throw new HttpError(400, 'CANNOT_VISIT_SELF', 'You are already viewing your own town.');
  }

  const onlineCutoffMs = serverNowMs - MAYOR_ONLINE_WINDOW_MS;
  const utcDay = utcDayFromMs(serverNowMs);
  const targetRow = await db
    .prepare(
      `SELECT
         a.id, a.mayor_name, a.last_seen_at,
         p.created_at AS pinned_at,
         mr.item_id AS req_item_id,
         mr.updated_at AS req_updated_at,
         CASE WHEN ncg.id IS NOT NULL THEN 1 ELSE 0 END AS helped_today,
         (
           SELECT COUNT(*) FROM neighbor_care_gifts g
           WHERE g.sender_id = ? AND g.utc_day = ?
         ) AS daily_care_sent,
         CASE WHEN EXISTS (
           SELECT 1 FROM sessions s
           WHERE s.account_id = a.id
             AND s.expires_at > ?
             AND s.last_seen_at >= ?
         ) THEN 1 ELSE 0 END AS is_online
       FROM accounts a
       LEFT JOIN pinned_mayors p
         ON p.account_id = ? AND p.pinned_account_id = a.id
       LEFT JOIN mayor_requests mr
         ON mr.account_id = a.id
       LEFT JOIN neighbor_care_gifts ncg
         ON ncg.sender_id = ? AND ncg.recipient_id = a.id AND ncg.utc_day = ?
       WHERE a.id = ?`,
    )
    .bind(
      account.id,
      utcDay,
      serverNowMs,
      onlineCutoffMs,
      account.id,
      account.id,
      utcDay,
      targetAccountId,
    )
    .first<{
      id: string;
      mayor_name: string;
      last_seen_at: number;
      pinned_at: number | null;
      req_item_id: string | null;
      req_updated_at: number | null;
      helped_today: number;
      daily_care_sent: number;
      is_online: number;
    }>();

  if (!targetRow) {
    throw new HttpError(404, 'ACCOUNT_NOT_FOUND', 'Mayor account not found.');
  }

  const loaded = await loadAndStepTown(db, targetAccountId, serverNowMs);
  const activeOffers = await listOpenOffersForSeller(
    db,
    targetAccountId,
    account.id,
    loaded.effectiveNow,
  );
  try {
    await recordTownVisited(db, account.id, serverNowMs);
  } catch {
    // Non-blocking telemetry
  }

  const lookingFor = toLookingForPin(targetRow.req_item_id, targetRow.req_updated_at);
  const helpedToday =
    targetAccountId === account.id ? false : Number(targetRow.helped_today ?? 0) === 1;
  const dailyCareSentCount = Number(targetRow.daily_care_sent ?? 0);
  const canSendCareToday =
    !helpedToday &&
    dailyCareSentCount < NEIGHBOR_CARE_DAILY_SEND_LIMIT &&
    targetAccountId !== account.id;

  return {
    ok: true,
    owner: {
      id: targetRow.id,
      mayorName: targetRow.mayor_name,
      townHallLevel: loaded.thLevel,
      isOnline: Number(targetRow.is_online) === 1,
      lastSeenAt: Number(targetRow.last_seen_at ?? serverNowMs),
      isPinned: targetRow.pinned_at !== null && targetRow.pinned_at !== undefined,
      lookingFor,
      helpedToday,
    },
    state: loaded.steppedState,
    serverNowMs: loaded.effectiveNow,
    readOnly: true,
    activeOffers,
    canSendCareToday,
  };
}
