import type {
  AcceptTradeOfferResponse,
  AccountSummary,
  CancelTradeOfferResponse,
  CreateTradeOfferResponse,
  TradeOfferDto,
  TradeOffersListResponse,
} from '../../src/core/apiTypes';
import {
  EXCHANGE_UNLOCK_TH_LEVEL,
  MAX_OPEN_EXCHANGE_OFFERS,
  computeAuthorizedWantQty,
  isGoodUnlockedForExchange,
  validateCreateTradeOffer,
  validatePartialAcceptTradeOffer,
} from '../../src/core/exchange';
import {
  ITEM_DEFINITIONS,
  RETIRED_ARTISAN_CRAFT_REFUNDS,
  addCoreMaterialClamped,
  addItemToBagUnclamped,
  canAddItemBagWithinCaps,
  getItemCount,
  isCoreMaterialId,
  isRetiredArtisanCraftId,
  isRpgInventoryItem,
  isValidStorableItemId,
  maxAddableToRpgInventory,
  rpgInventoryStackSizeFor,
  subtractItemBag,
  type ItemBag,
  type StorableItemId,
} from '../../src/core/items';
import { serializeTownEnvelopeFromStateJson } from '../../src/core/persistence';
import { MAYOR_ONLINE_WINDOW_MS } from '../../src/core/presence';
import {
  calculateCoreMaterialCaps,
  calculateRpgInventorySlotCap,
} from '../../src/core/simulation';
import { CURRENT_SAVE_VERSION, type TownState } from '../../src/core/types';
import {
  recordExchangeOfferPosted,
  recordExchangeTradeCompleted,
} from './accountStats';
import { newEntityId } from './crypto';
import {
  HttpError,
  attachTownStateJson,
  isRecord,
  isSettlementLockError,
  isTxAssertionError,
} from './http';
import { querySocialAlertsForAccount } from './socialAlerts';
import { loadAndStepTown } from './townService';
import type { TradeOfferJoinedRow, TradeOfferRow } from './types';

export const OFFER_EXPIRY_MS = 72 * 60 * 60 * 1000;
const MAX_OPTIMISTIC_RETRIES = 3;
const EXPIRY_SWEEP_BATCH_LIMIT = 50;

function assertExchangeUnlocked(townHallLevel: number): void {
  if (townHallLevel < EXCHANGE_UNLOCK_TH_LEVEL) {
    throw new HttpError(
      403,
      'EXCHANGE_LOCKED',
      `Barter Exchange unlocks at Town Hall Lv.${EXCHANGE_UNLOCK_TH_LEVEL}.`,
    );
  }
}

function rowToOfferDto(
  row: TradeOfferJoinedRow,
  callerId: string,
): TradeOfferDto {
  return {
    id: row.id,
    sellerId: row.seller_id,
    sellerMayorName: row.seller_mayor_name,
    sellerTownHallLevel: Number(row.seller_th_level),
    sellerIsOnline: Number(row.seller_is_online) === 1,
    sellerLastSeenAt: Number(row.seller_last_seen_at ?? row.created_at),
    offerGood: row.offer_good,
    offerQty: Number(row.offer_qty),
    wantGood: row.want_good,
    wantQty: Number(row.want_qty),
    status: row.status,
    buyerId: row.buyer_id ?? null,
    createdAt: Number(row.created_at),
    expiresAt: Number(row.expires_at),
    isOwnOffer: row.seller_id === callerId,
  };
}

function refundOfferGoodUnclamped(
  inventory: ItemBag,
  rawOfferGood: string,
  qty: number,
): ItemBag {
  const safeQty = Math.max(0, Math.floor(qty));
  if (safeQty <= 0) return inventory;
  if (isValidStorableItemId(rawOfferGood)) {
    return addItemToBagUnclamped(inventory, rawOfferGood, safeQty);
  }
  if (isRetiredArtisanCraftId(rawOfferGood)) {
    let next = inventory;
    const refund = RETIRED_ARTISAN_CRAFT_REFUNDS[rawOfferGood];
    if (refund) {
      for (const [k, v] of Object.entries(refund)) {
        if (v && v > 0 && isValidStorableItemId(k)) {
          next = addItemToBagUnclamped(next, k, v * safeQty);
        }
      }
    }
    return next;
  }
  return inventory;
}

async function sweepSingleOfferRow(
  db: D1Database,
  offer: TradeOfferRow,
  isExpired: boolean,
  serverNowMs: number,
  preloadedSeller?: {
    readonly steppedState: TownState;
    readonly thLevel: number;
    readonly effectiveNow: number;
    readonly versionSeq: number;
    readonly offlineElapsedSeconds: number;
  },
): Promise<{
  readonly swept: boolean;
  readonly initialOfflineElapsedSeconds: number;
  readonly updatedSeller?: {
    readonly steppedState: TownState;
    readonly thLevel: number;
    readonly effectiveNow: number;
    readonly versionSeq: number;
    readonly offlineElapsedSeconds: number;
  };
}> {
  let capturedOfflineElapsed: number | null =
    preloadedSeller ? preloadedSeller.offlineElapsedSeconds : null;
  const offerQtyToRefund = Number(offer.offer_qty);

  for (let attempt = 0; attempt < MAX_OPTIMISTIC_RETRIES; attempt += 1) {
    let sellerState: TownState;
    let sellerThLevel: number;
    let effectiveNow: number;
    let sellerVersionSeq: number;
    let sellerOfflineElapsed: number;

    if (attempt === 0 && preloadedSeller) {
      sellerState = preloadedSeller.steppedState;
      sellerThLevel = preloadedSeller.thLevel;
      effectiveNow = preloadedSeller.effectiveNow;
      sellerVersionSeq = preloadedSeller.versionSeq;
      sellerOfflineElapsed = preloadedSeller.offlineElapsedSeconds;
    } else {
      let sellerLoaded;
      try {
        sellerLoaded = await loadAndStepTown(db, offer.seller_id, serverNowMs);
      } catch (err) {
        if (err instanceof HttpError && err.code === 'TOWN_NOT_FOUND') {
          return { swept: false, initialOfflineElapsedSeconds: capturedOfflineElapsed ?? 0 };
        }
        throw err;
      }
      sellerState = sellerLoaded.steppedState;
      sellerThLevel = sellerLoaded.thLevel;
      effectiveNow = sellerLoaded.effectiveNow;
      sellerVersionSeq = Number(sellerLoaded.row.version_seq);
      sellerOfflineElapsed = sellerLoaded.offlineElapsedSeconds;
    }

    if (capturedOfflineElapsed === null) {
      capturedOfflineElapsed = sellerOfflineElapsed;
    }

    // Re-read current offer_qty on retry in case a partial fill landed right before expiry
    let currentQty = offerQtyToRefund;
    if (attempt > 0) {
      const freshOffer = await db
        .prepare("SELECT offer_qty, status FROM trade_offers WHERE id = ? AND status = 'OPEN'")
        .bind(offer.id)
        .first<{ offer_qty: number; status: string }>();
      if (!freshOffer) {
        return {
          swept: false,
          initialOfflineElapsedSeconds: capturedOfflineElapsed,
          updatedSeller: {
            steppedState: sellerState,
            thLevel: sellerThLevel,
            effectiveNow,
            versionSeq: sellerVersionSeq,
            offlineElapsedSeconds: sellerOfflineElapsed,
          },
        };
      }
      currentQty = Number(freshOffer.offer_qty);
    }

    const nextInv = refundOfferGoodUnclamped(
      sellerState.inventory,
      offer.offer_good,
      currentQty,
    );
    const nextSellerState: TownState = {
      ...sellerState,
      inventory: nextInv,
    };
    const nextSellerStateJson = JSON.stringify(nextSellerState);
    attachTownStateJson(nextSellerState, nextSellerStateJson);
    const serializedSeller = serializeTownEnvelopeFromStateJson(
      nextSellerStateJson,
      effectiveNow,
    );

    const offerGuardStmt = isExpired
      ? db
          .prepare(
            `INSERT INTO tx_assertions (guard)
             SELECT 1 WHERE NOT EXISTS (
               SELECT 1 FROM trade_offers
               WHERE id = ? AND status = 'OPEN' AND expires_at <= ? AND offer_qty = ?
             )`,
          )
          .bind(offer.id, effectiveNow, currentQty)
      : db
          .prepare(
            `INSERT INTO tx_assertions (guard)
             SELECT 1 WHERE NOT EXISTS (
               SELECT 1 FROM trade_offers
               WHERE id = ? AND status = 'OPEN' AND offer_qty = ?
             )`,
          )
          .bind(offer.id, currentQty);

    try {
      await db.batch([
        db
          .prepare(
            'INSERT INTO trade_settlements (offer_id, buyer_id, settled_at) VALUES (?, NULL, ?)',
          )
          .bind(offer.id, effectiveNow),
        offerGuardStmt,
        db
          .prepare(
            `INSERT INTO tx_assertions (guard)
             SELECT 1 WHERE NOT EXISTS (
               SELECT 1 FROM towns WHERE account_id = ? AND version_seq = ?
             )`,
          )
          .bind(offer.seller_id, sellerVersionSeq),
        db
          .prepare(
            "UPDATE trade_offers SET status = 'EXPIRED' WHERE id = ? AND status = 'OPEN' AND offer_qty = ?",
          )
          .bind(offer.id, currentQty),
        db.prepare('INSERT INTO tx_assertions (guard) SELECT 1 WHERE changes() != 1'),
        db
          .prepare(
            'UPDATE towns SET save_version = ?, state_json = ?, th_level = ?, version_seq = version_seq + 1, last_server_ts = ?, updated_at = ? WHERE account_id = ? AND version_seq = ?',
          )
          .bind(
            CURRENT_SAVE_VERSION,
            serializedSeller,
            sellerThLevel,
            effectiveNow,
            effectiveNow,
            offer.seller_id,
            sellerVersionSeq,
          ),
      ]);
      return {
        swept: true,
        initialOfflineElapsedSeconds: capturedOfflineElapsed,
        updatedSeller: {
          steppedState: nextSellerState,
          thLevel: sellerThLevel,
          effectiveNow,
          versionSeq: sellerVersionSeq + 1,
          offlineElapsedSeconds: sellerOfflineElapsed,
        },
      };
    } catch (err) {
      if (isSettlementLockError(err)) {
        return {
          swept: false,
          initialOfflineElapsedSeconds: capturedOfflineElapsed,
          updatedSeller: {
            steppedState: sellerState,
            thLevel: sellerThLevel,
            effectiveNow,
            versionSeq: sellerVersionSeq,
            offlineElapsedSeconds: sellerOfflineElapsed,
          },
        };
      }
      if (isTxAssertionError(err)) {
        if (attempt + 1 < MAX_OPTIMISTIC_RETRIES) continue;
        return { swept: false, initialOfflineElapsedSeconds: capturedOfflineElapsed };
      }
      throw err;
    }
  }

  return { swept: false, initialOfflineElapsedSeconds: capturedOfflineElapsed ?? 0 };
}

export async function sweepExpiredOffers(
  db: D1Database,
  serverNowMs: number,
): Promise<number> {
  const openRows = await db
    .prepare(
      `SELECT id, seller_id, offer_good, offer_qty, want_good, want_qty, status, buyer_id, created_at, expires_at
       FROM trade_offers
       WHERE status = 'OPEN'
       ORDER BY expires_at ASC
       LIMIT ?`,
    )
    .bind(EXPIRY_SWEEP_BATCH_LIMIT * 2)
    .all<TradeOfferRow>();

  const toSweep: { readonly row: TradeOfferRow; readonly isExpired: boolean }[] = [];
  for (const row of openRows.results ?? []) {
    const isExpired = Number(row.expires_at) <= serverNowMs;
    const validIds =
      isValidStorableItemId(row.offer_good) && isValidStorableItemId(row.want_good);
    const expectedWant = validIds
      ? computeAuthorizedWantQty(row.offer_good, row.want_good, Number(row.offer_qty))
      : null;
    const isLegacyRatio = expectedWant === null || expectedWant !== Number(row.want_qty);
    if (isExpired || isLegacyRatio) {
      toSweep.push({ row, isExpired });
      if (toSweep.length >= EXPIRY_SWEEP_BATCH_LIMIT) break;
    }
  }

  let swept = 0;
  for (const { row: offer, isExpired } of toSweep) {
    const res = await sweepSingleOfferRow(db, offer, isExpired, serverNowMs);
    if (res.swept) swept += 1;
  }

  return swept;
}

/**
 * Fast, indexed lazy sweep executed on `GET /api/town` / login (`syncTown`):
 * Uses a single `LIMIT 1` lookup on `idx_trade_offers_seller_id` and refunds any expired
 * `OPEN` offers belonging to `sellerAccountId` immediately without requiring them to open
 * `/api/exchange/offers`.
 */
export interface SweptSellerTownState {
  readonly steppedState: TownState;
  readonly thLevel: number;
  readonly effectiveNow: number;
  readonly versionSeq: number;
  readonly offlineElapsedSeconds: number;
}

export async function sweepExpiredOffersForSeller(
  db: D1Database,
  sellerAccountId: string,
  serverNowMs: number,
): Promise<{
  readonly sweptCount: number;
  readonly initialOfflineElapsedSeconds: number;
  readonly reusedSellerTown?: SweptSellerTownState;
}> {
  const hasExpired = await db
    .prepare(
      "SELECT 1 AS ok FROM trade_offers WHERE seller_id = ? AND status = 'OPEN' AND expires_at <= ? LIMIT 1",
    )
    .bind(sellerAccountId, serverNowMs)
    .first<{ ok: number }>();

  if (!hasExpired) {
    return { sweptCount: 0, initialOfflineElapsedSeconds: 0 };
  }

  const expiredRows = await db
    .prepare(
      `SELECT id, seller_id, offer_good, offer_qty, want_good, want_qty, status, buyer_id, created_at, expires_at
       FROM trade_offers
       WHERE seller_id = ? AND status = 'OPEN' AND expires_at <= ?
       ORDER BY expires_at ASC
       LIMIT ?`,
    )
    .bind(sellerAccountId, serverNowMs, EXPIRY_SWEEP_BATCH_LIMIT)
    .all<TradeOfferRow>();

  let sweptCount = 0;
  let initialOfflineElapsedSeconds: number | null = null;
  let reusedSellerTown: SweptSellerTownState | undefined;
  for (const offer of expiredRows.results ?? []) {
    const res = await sweepSingleOfferRow(
      db,
      offer,
      true,
      serverNowMs,
      reusedSellerTown,
    );
    if (res.updatedSeller) {
      reusedSellerTown = res.updatedSeller;
    }
    if (initialOfflineElapsedSeconds === null && res.swept) {
      initialOfflineElapsedSeconds = res.initialOfflineElapsedSeconds;
    }
    if (res.swept) sweptCount += 1;
  }

  return {
    sweptCount,
    initialOfflineElapsedSeconds: initialOfflineElapsedSeconds ?? 0,
    ...(reusedSellerTown ? { reusedSellerTown } : {}),
  };
}

export async function listOpenOffersForSeller(
  db: D1Database,
  sellerAccountId: string,
  viewerAccountId: string,
  serverNowMs: number,
): Promise<TradeOfferDto[]> {
  const onlineCutoffMs = serverNowMs - MAYOR_ONLINE_WINDOW_MS;
  const res = await db
    .prepare(
      `SELECT o.*, a.mayor_name AS seller_mayor_name, a.last_seen_at AS seller_last_seen_at,
              t.th_level AS seller_th_level,
              CASE WHEN EXISTS (
                SELECT 1 FROM sessions s
                WHERE s.account_id = o.seller_id
                  AND s.expires_at > ?
                  AND s.last_seen_at >= ?
              ) THEN 1 ELSE 0 END AS seller_is_online
       FROM trade_offers o
       JOIN accounts a ON a.id = o.seller_id
       JOIN towns t ON t.account_id = o.seller_id
       WHERE o.seller_id = ?
         AND o.status = 'OPEN'
         AND o.expires_at > ?
       ORDER BY o.created_at DESC
       LIMIT 5`,
    )
    .bind(serverNowMs, onlineCutoffMs, sellerAccountId, serverNowMs)
    .all<TradeOfferJoinedRow>();

  return (res.results ?? [])
    .filter((row) => {
      if (
        !isValidStorableItemId(row.offer_good) ||
        !isValidStorableItemId(row.want_good)
      ) {
        return false;
      }
      const expectedWant = computeAuthorizedWantQty(
        row.offer_good,
        row.want_good,
        Number(row.offer_qty),
      );
      return expectedWant !== null && expectedWant === Number(row.want_qty);
    })
    .map((row) => rowToOfferDto(row, viewerAccountId));
}

export async function handleListExchangeOffers(
  db: D1Database,
  account: AccountSummary,
  serverNowMs: number,
): Promise<TradeOffersListResponse> {
  const loaded = await loadAndStepTown(db, account.id, serverNowMs);
  assertExchangeUnlocked(loaded.thLevel);

  await sweepExpiredOffers(db, loaded.effectiveNow);

  const onlineCutoffMs = loaded.effectiveNow - MAYOR_ONLINE_WINDOW_MS;

  const ownRes = await db
    .prepare(
      `SELECT o.*, a.mayor_name AS seller_mayor_name, a.last_seen_at AS seller_last_seen_at,
              t.th_level AS seller_th_level,
              CASE WHEN EXISTS (
                SELECT 1 FROM sessions s
                WHERE s.account_id = o.seller_id
                  AND s.expires_at > ?
                  AND s.last_seen_at >= ?
              ) THEN 1 ELSE 0 END AS seller_is_online
       FROM trade_offers o
       JOIN accounts a ON a.id = o.seller_id
       JOIN towns t ON t.account_id = o.seller_id
       WHERE o.seller_id = ? AND o.status = 'OPEN' AND o.expires_at > ?
       ORDER BY o.created_at DESC`,
    )
    .bind(loaded.effectiveNow, onlineCutoffMs, account.id, loaded.effectiveNow)
    .all<TradeOfferJoinedRow>();

  const boardRes = await db
    .prepare(
      `SELECT o.*, a.mayor_name AS seller_mayor_name, a.last_seen_at AS seller_last_seen_at,
              t.th_level AS seller_th_level,
              CASE WHEN EXISTS (
                SELECT 1 FROM sessions s
                WHERE s.account_id = o.seller_id
                  AND s.expires_at > ?
                  AND s.last_seen_at >= ?
              ) THEN 1 ELSE 0 END AS seller_is_online
       FROM trade_offers o
       JOIN accounts a ON a.id = o.seller_id
       JOIN towns t ON t.account_id = o.seller_id
       WHERE o.status = 'OPEN'
         AND o.expires_at > ?
         AND o.seller_id != ?
       ORDER BY o.created_at DESC
       LIMIT 100`,
    )
    .bind(loaded.effectiveNow, onlineCutoffMs, loaded.effectiveNow, account.id)
    .all<TradeOfferJoinedRow>();

  const visibleOffers = (boardRes.results ?? [])
    .filter(
      (row) =>
        isGoodUnlockedForExchange(row.offer_good, loaded.thLevel) &&
        isGoodUnlockedForExchange(row.want_good, loaded.thLevel),
    )
    .map((row) => rowToOfferDto(row, account.id));

  const ownOpenOffers = (ownRes.results ?? [])
    .filter(
      (row) =>
        isValidStorableItemId(row.offer_good) && isValidStorableItemId(row.want_good),
    )
    .map((row) => rowToOfferDto(row, account.id));

  const socialAlerts = await querySocialAlertsForAccount(db, account.id);

  return {
    ok: true,
    offers: visibleOffers,
    ownOpenOffers,
    maxOpenOffers: MAX_OPEN_EXCHANGE_OFFERS,
    serverNowMs: loaded.effectiveNow,
    unreadSocialCount: socialAlerts.unreadSocialCount,
    recentSocialActivity: socialAlerts.recentSocialActivity,
  };
}

export async function handleCreateExchangeOffer(
  db: D1Database,
  account: AccountSummary,
  body: unknown,
  serverNowMs: number,
): Promise<CreateTradeOfferResponse> {
  if (!isRecord(body)) {
    throw new HttpError(400, 'INVALID_OFFER', 'Offer payload must be a JSON object.');
  }
  if (!isValidStorableItemId(body.offerGood) || !isValidStorableItemId(body.wantGood)) {
    throw new HttpError(400, 'INVALID_GOOD', 'offerGood and wantGood must be valid storable goods.');
  }
  if (
    typeof body.offerQty !== 'number' ||
    !Number.isSafeInteger(body.offerQty) ||
    body.offerQty < 1 ||
    body.offerQty > 1_000_000
  ) {
    throw new HttpError(400, 'INVALID_QUANTITY', 'offerQty must be a positive safe integer.');
  }
  if (
    body.wantQty !== undefined &&
    (typeof body.wantQty !== 'number' ||
      !Number.isSafeInteger(body.wantQty) ||
      body.wantQty < 1 ||
      body.wantQty > 1_000_000)
  ) {
    throw new HttpError(
      400,
      'INVALID_QUANTITY',
      'wantQty must be a positive safe integer when supplied.',
    );
  }

  const offerGood: StorableItemId = body.offerGood;
  const wantGood: StorableItemId = body.wantGood;
  const offerQty = body.offerQty;
  const wantQty = body.wantQty;

  await sweepExpiredOffers(db, serverNowMs);

  for (let attempt = 0; attempt < MAX_OPTIMISTIC_RETRIES; attempt += 1) {
    const loaded = await loadAndStepTown(db, account.id, serverNowMs);
    assertExchangeUnlocked(loaded.thLevel);

    const openCountRow = await db
      .prepare(
        "SELECT COUNT(*) AS cnt FROM trade_offers WHERE seller_id = ? AND status = 'OPEN' AND expires_at > ?",
      )
      .bind(account.id, loaded.effectiveNow)
      .first<{ cnt: number }>();
    const currentOpenOffers = Number(openCountRow?.cnt ?? 0);

    const validation = validateCreateTradeOffer({
      sellerTownHallLevel: loaded.thLevel,
      currentOpenOffers,
      offerGood,
      wantGood,
      offerQty,
      wantQty,
    });
    if (!validation.ok) {
      const status =
        validation.code === 'EXCHANGE_LOCKED' || validation.code === 'GOOD_TIER_LOCKED'
          ? 403
          : 400;
      throw new HttpError(status, validation.code, validation.message);
    }

    const available = getItemCount(loaded.steppedState.inventory, validation.offerGood);
    if (available < validation.offerQty) {
      throw new HttpError(
        400,
        'INSUFFICIENT_RESOURCES',
        `Insufficient ${ITEM_DEFINITIONS[validation.offerGood].displayName} to escrow ${validation.offerQty} units.`,
      );
    }

    // Exploit #3(a): prevent posting offers whose requested payout exceeds seller's own storage cap
    const sellerCaps = calculateCoreMaterialCaps(loaded.steppedState);
    const sellerSlotCap = calculateRpgInventorySlotCap(loaded.steppedState);
    const wantDef = ITEM_DEFINITIONS[validation.wantGood];
    if (isCoreMaterialId(validation.wantGood)) {
      const cap = sellerCaps[validation.wantGood];
      if (validation.wantQty > cap) {
        throw new HttpError(
          400,
          'WANT_EXCEEDS_STORAGE_CAP',
          `Cannot request ${validation.wantQty} ${wantDef.displayName} (exceeds your storage cap of ${cap}).`,
        );
      }
      if (getItemCount(loaded.steppedState.inventory, validation.wantGood) > cap) {
        throw new HttpError(
          409,
          'SELLER_STORAGE_OVERFLOW',
          `Your ${wantDef.displayName} is currently over storage cap — spend excess before requesting more.`,
        );
      }
    } else if (isRpgInventoryItem(validation.wantGood)) {
      const maxBagUnits =
        sellerSlotCap *
        rpgInventoryStackSizeFor({ kind: 'item', itemId: validation.wantGood });
      if (validation.wantQty > maxBagUnits) {
        throw new HttpError(
          400,
          'WANT_EXCEEDS_STORAGE_CAP',
          `Cannot request ${validation.wantQty} ${wantDef.displayName} (exceeds your Inventory capacity of ${maxBagUnits}).`,
        );
      }
    }

    const nextState: TownState = {
      ...loaded.steppedState,
      inventory: subtractItemBag(loaded.steppedState.inventory, {
        [validation.offerGood]: validation.offerQty,
      }),
    };
    const nextStateJson = JSON.stringify(nextState);
    attachTownStateJson(nextState, nextStateJson);
    const serialized = serializeTownEnvelopeFromStateJson(nextStateJson, loaded.effectiveNow);
    const currentVersionSeq = Number(loaded.row.version_seq);
    const offerId = newEntityId('off');
    const expiresAt = loaded.effectiveNow + OFFER_EXPIRY_MS;

    try {
      await db.batch([
        db
          .prepare(
            'INSERT INTO tx_assertions (guard) SELECT 1 WHERE NOT EXISTS (SELECT 1 FROM towns WHERE account_id = ? AND version_seq = ?)',
          )
          .bind(account.id, currentVersionSeq),
        db
          .prepare(
            `INSERT INTO tx_assertions (guard)
             SELECT 1 WHERE (
               SELECT COUNT(*) FROM trade_offers WHERE seller_id = ? AND status = 'OPEN' AND expires_at > ?
             ) >= ?`,
          )
          .bind(account.id, loaded.effectiveNow, MAX_OPEN_EXCHANGE_OFFERS),
        db
          .prepare(
            'UPDATE towns SET save_version = ?, state_json = ?, th_level = ?, version_seq = version_seq + 1, last_server_ts = ?, updated_at = ? WHERE account_id = ? AND version_seq = ?',
          )
          .bind(
            CURRENT_SAVE_VERSION,
            serialized,
            loaded.thLevel,
            loaded.effectiveNow,
            loaded.effectiveNow,
            account.id,
            currentVersionSeq,
          ),
        db
          .prepare(
            `INSERT INTO trade_offers (id, seller_id, offer_good, offer_qty, want_good, want_qty, status, buyer_id, created_at, expires_at)
             VALUES (?, ?, ?, ?, ?, ?, 'OPEN', NULL, ?, ?)`,
          )
          .bind(
            offerId,
            account.id,
            validation.offerGood,
            validation.offerQty,
            validation.wantGood,
            validation.wantQty,
            loaded.effectiveNow,
            expiresAt,
          ),
      ]);
    } catch (err) {
      if (isTxAssertionError(err) && attempt + 1 < MAX_OPTIMISTIC_RETRIES) continue;
      if (isTxAssertionError(err)) {
        throw new HttpError(
          409,
          'VERSION_CONFLICT',
          'Town state or open offer slots changed concurrently; please retry.',
        );
      }
      throw err;
    }

    try {
      await recordExchangeOfferPosted(db, account.id, loaded.effectiveNow);
    } catch {
      // Non-blocking background telemetry
    }

    const offerDto: TradeOfferDto = {
      id: offerId,
      sellerId: account.id,
      sellerMayorName: account.mayorName,
      sellerTownHallLevel: loaded.thLevel,
      sellerIsOnline: true,
      sellerLastSeenAt: loaded.effectiveNow,
      offerGood: validation.offerGood,
      offerQty: validation.offerQty,
      wantGood: validation.wantGood,
      wantQty: validation.wantQty,
      status: 'OPEN',
      buyerId: null,
      createdAt: loaded.effectiveNow,
      expiresAt,
      isOwnOffer: true,
    };

    return {
      ok: true,
      offer: offerDto,
      town: {
        ok: true,
        state: nextState,
        account,
        serverNowMs: loaded.effectiveNow,
        versionSeq: currentVersionSeq + 1,
        offlineElapsedSeconds: loaded.offlineElapsedSeconds,
        message: `Posted barter: ${validation.offerQty} ${ITEM_DEFINITIONS[validation.offerGood].displayName} for ${validation.wantQty} ${ITEM_DEFINITIONS[validation.wantGood].displayName}.`,
      },
    };
  }

  throw new HttpError(409, 'VERSION_CONFLICT', 'Concurrent update detected; please retry.');
}

export interface AcceptOfferResult {
  readonly payload: AcceptTradeOfferResponse;
  readonly sellerVersionSeq: number;
  readonly activityId: string;
}

export async function handleAcceptExchangeOffer(
  db: D1Database,
  account: AccountSummary,
  offerId: string,
  serverNowMs: number,
  body?: unknown,
): Promise<AcceptOfferResult> {
  let requestedOfferQty: number | undefined;
  if (body !== undefined && body !== null) {
    if (!isRecord(body)) {
      throw new HttpError(
        400,
        'INVALID_ACCEPT_PAYLOAD',
        'Accept payload must be a JSON object.',
      );
    }
    if (body.offerQty !== undefined) {
      if (
        typeof body.offerQty !== 'number' ||
        !Number.isSafeInteger(body.offerQty) ||
        body.offerQty <= 0 ||
        body.offerQty > 1_000_000
      ) {
        throw new HttpError(
          400,
          'INVALID_QUANTITY',
          'offerQty must be a positive safe integer when supplied.',
        );
      }
      requestedOfferQty = body.offerQty;
    }
  }

  for (let attempt = 0; attempt < MAX_OPTIMISTIC_RETRIES; attempt += 1) {
    const onlineCutoffMs = serverNowMs - MAYOR_ONLINE_WINDOW_MS;
    const offer = await db
      .prepare(
        `SELECT o.*, a.mayor_name AS seller_mayor_name, a.last_seen_at AS seller_last_seen_at,
                t.th_level AS seller_th_level,
                CASE WHEN EXISTS (
                  SELECT 1 FROM sessions s
                  WHERE s.account_id = o.seller_id
                    AND s.expires_at > ?
                    AND s.last_seen_at >= ?
                ) THEN 1 ELSE 0 END AS seller_is_online
         FROM trade_offers o
         JOIN accounts a ON a.id = o.seller_id
         JOIN towns t ON t.account_id = o.seller_id
         WHERE o.id = ?`,
      )
      .bind(serverNowMs, onlineCutoffMs, offerId)
      .first<TradeOfferJoinedRow>();

    if (!offer) throw new HttpError(404, 'OFFER_NOT_FOUND', 'Trade offer not found.');
    if (offer.seller_id === account.id) {
      throw new HttpError(
        400,
        'CANNOT_ACCEPT_OWN_OFFER',
        'You cannot accept your own trade offer — cancel it instead.',
      );
    }
    if (offer.status !== 'OPEN') {
      throw new HttpError(409, 'OFFER_ALREADY_SETTLED', 'This trade offer is no longer open.');
    }

    const loadedBuyer = await loadAndStepTown(db, account.id, serverNowMs);
    const loadedSeller = await loadAndStepTown(db, offer.seller_id, serverNowMs);
    const effectiveNow = Math.max(loadedBuyer.effectiveNow, loadedSeller.effectiveNow);

    if (Number(offer.expires_at) <= effectiveNow) {
      await sweepExpiredOffers(db, effectiveNow);
      throw new HttpError(
        409,
        'OFFER_EXPIRED',
        'This trade offer has expired and been returned to the seller.',
      );
    }

    const currentOfferQty = Number(offer.offer_qty);
    const currentWantQty = Number(offer.want_qty);

    const validation = validatePartialAcceptTradeOffer({
      buyerTownHallLevel: loadedBuyer.thLevel,
      offerGood: offer.offer_good,
      wantGood: offer.want_good,
      offerQty: currentOfferQty,
      wantQty: currentWantQty,
      requestedOfferQty,
    });
    if (!validation.ok) {
      const status =
        validation.code === 'EXCHANGE_LOCKED' || validation.code === 'GOOD_TIER_LOCKED'
          ? 403
          : 400;
      throw new HttpError(status, validation.code, validation.message);
    }

    const buyerHaveWant = getItemCount(
      loadedBuyer.steppedState.inventory,
      validation.wantGood,
    );
    if (buyerHaveWant < validation.fillWantQty) {
      throw new HttpError(
        400,
        'INSUFFICIENT_RESOURCES',
        `You need ${validation.fillWantQty} ${ITEM_DEFINITIONS[validation.wantGood].displayName} to accept this offer.`,
      );
    }

    const buyerAfterDeduct = subtractItemBag(loadedBuyer.steppedState.inventory, {
      [validation.wantGood]: validation.fillWantQty,
    });
    const buyerCaps = calculateCoreMaterialCaps(loadedBuyer.steppedState);
    const buyerSlotCap = calculateRpgInventorySlotCap(loadedBuyer.steppedState);
    const offerDef = ITEM_DEFINITIONS[validation.offerGood];

    let buyerCredited: ItemBag;
    if (isCoreMaterialId(validation.offerGood)) {
      const curHave = getItemCount(buyerAfterDeduct, validation.offerGood);
      const cap = buyerCaps[validation.offerGood];
      if (curHave + validation.fillOfferQty > cap) {
        throw new HttpError(
          409,
          'BUYER_STORAGE_FULL',
          `Not enough ${offerDef.displayName} storage space (need ${validation.fillOfferQty}, ${Math.max(0, cap - curHave)} free).`,
        );
      }
      buyerCredited = addCoreMaterialClamped(
        buyerAfterDeduct,
        buyerCaps,
        validation.offerGood,
        validation.fillOfferQty,
      ).inventory;
    } else {
      const rpgRoom = maxAddableToRpgInventory(
        loadedBuyer.steppedState.seedPouch,
        buyerAfterDeduct,
        loadedBuyer.thLevel,
        { kind: 'item', itemId: validation.offerGood },
        { explicitSlotCap: buyerSlotCap },
      );
      if (rpgRoom < validation.fillOfferQty) {
        throw new HttpError(
          409,
          'BUYER_STORAGE_FULL',
          `Your Inventory does not have enough free slots for ${validation.fillOfferQty} ${offerDef.displayName}.`,
        );
      }
      buyerCredited = addItemToBagUnclamped(
        buyerAfterDeduct,
        validation.offerGood,
        validation.fillOfferQty,
      );
    }
    const nextBuyerState: TownState = {
      ...loadedBuyer.steppedState,
      inventory: buyerCredited,
    };
    const nextBuyerStateJson = JSON.stringify(nextBuyerState);
    attachTownStateJson(nextBuyerState, nextBuyerStateJson);
    const serializedBuyer = serializeTownEnvelopeFromStateJson(
      nextBuyerStateJson,
      loadedBuyer.effectiveNow,
    );
    const buyerVersionSeq = Number(loadedBuyer.row.version_seq);

    const sellerCredited = addItemToBagUnclamped(
      loadedSeller.steppedState.inventory,
      validation.wantGood,
      validation.fillWantQty,
    );
    const nextSellerState: TownState = {
      ...loadedSeller.steppedState,
      inventory: sellerCredited,
    };
    const serializedSeller = serializeTownEnvelopeFromStateJson(
      JSON.stringify(nextSellerState),
      loadedSeller.effectiveNow,
    );
    const sellerVersionSeq = Number(loadedSeller.row.version_seq);

    const isFullFill = validation.isFullFill;
    const partialFillId = isFullFill ? null : newEntityId('tpf');
    const activityId = isFullFill ? `settle:${offer.id}` : `partial:${partialFillId}`;

    try {
      if (isFullFill) {
        await db.batch([
          db
            .prepare(
              'INSERT INTO trade_settlements (offer_id, buyer_id, settled_at) VALUES (?, ?, ?)',
            )
            .bind(offer.id, account.id, effectiveNow),
          db
            .prepare(
              `INSERT INTO tx_assertions (guard)
               SELECT 1 WHERE NOT EXISTS (
                 SELECT 1 FROM trade_offers
                 WHERE id = ? AND status = 'OPEN' AND expires_at > ? AND offer_qty = ? AND want_qty = ?
               )`,
            )
            .bind(offer.id, effectiveNow, currentOfferQty, currentWantQty),
          db
            .prepare(
              `INSERT INTO tx_assertions (guard)
               SELECT 1 WHERE NOT EXISTS (
                 SELECT 1 FROM towns WHERE account_id = ? AND version_seq = ?
               )`,
            )
            .bind(account.id, buyerVersionSeq),
          db
            .prepare(
              `INSERT INTO tx_assertions (guard)
               SELECT 1 WHERE NOT EXISTS (
                 SELECT 1 FROM towns WHERE account_id = ? AND version_seq = ?
               )`,
            )
            .bind(offer.seller_id, sellerVersionSeq),
          db
            .prepare(
              "UPDATE trade_offers SET status = 'ACCEPTED', buyer_id = ? WHERE id = ? AND status = 'OPEN' AND offer_qty = ?",
            )
            .bind(account.id, offer.id, currentOfferQty),
          db.prepare('INSERT INTO tx_assertions (guard) SELECT 1 WHERE changes() != 1'),
          db
            .prepare(
              'UPDATE towns SET save_version = ?, state_json = ?, th_level = ?, version_seq = version_seq + 1, last_server_ts = ?, updated_at = ? WHERE account_id = ? AND version_seq = ?',
            )
            .bind(
              CURRENT_SAVE_VERSION,
              serializedBuyer,
              loadedBuyer.thLevel,
              loadedBuyer.effectiveNow,
              loadedBuyer.effectiveNow,
              account.id,
              buyerVersionSeq,
            ),
          db
            .prepare(
              'UPDATE towns SET save_version = ?, state_json = ?, th_level = ?, version_seq = version_seq + 1, last_server_ts = ?, updated_at = ? WHERE account_id = ? AND version_seq = ?',
            )
            .bind(
              CURRENT_SAVE_VERSION,
              serializedSeller,
              loadedSeller.thLevel,
              loadedSeller.effectiveNow,
              loadedSeller.effectiveNow,
              offer.seller_id,
              sellerVersionSeq,
            ),
        ]);
      } else {
        await db.batch([
          db
            .prepare(
              `INSERT INTO tx_assertions (guard)
               SELECT 1 WHERE NOT EXISTS (
                 SELECT 1 FROM trade_offers
                 WHERE id = ? AND status = 'OPEN' AND expires_at > ? AND offer_qty = ? AND want_qty = ?
               )`,
            )
            .bind(offer.id, effectiveNow, currentOfferQty, currentWantQty),
          db
            .prepare(
              `INSERT INTO tx_assertions (guard)
               SELECT 1 WHERE NOT EXISTS (
                 SELECT 1 FROM towns WHERE account_id = ? AND version_seq = ?
               )`,
            )
            .bind(account.id, buyerVersionSeq),
          db
            .prepare(
              `INSERT INTO tx_assertions (guard)
               SELECT 1 WHERE NOT EXISTS (
                 SELECT 1 FROM towns WHERE account_id = ? AND version_seq = ?
               )`,
            )
            .bind(offer.seller_id, sellerVersionSeq),
          db
            .prepare(
              `INSERT INTO trade_partial_fills (
                 id, offer_id, buyer_id, filled_offer_qty, filled_want_qty, settled_at
               ) VALUES (?, ?, ?, ?, ?, ?)`,
            )
            .bind(
              partialFillId,
              offer.id,
              account.id,
              validation.fillOfferQty,
              validation.fillWantQty,
              effectiveNow,
            ),
          db
            .prepare(
              "UPDATE trade_offers SET offer_qty = ?, want_qty = ? WHERE id = ? AND status = 'OPEN' AND offer_qty = ?",
            )
            .bind(
              validation.remainingOfferQty,
              validation.remainingWantQty,
              offer.id,
              currentOfferQty,
            ),
          db.prepare('INSERT INTO tx_assertions (guard) SELECT 1 WHERE changes() != 1'),
          db
            .prepare(
              'UPDATE towns SET save_version = ?, state_json = ?, th_level = ?, version_seq = version_seq + 1, last_server_ts = ?, updated_at = ? WHERE account_id = ? AND version_seq = ?',
            )
            .bind(
              CURRENT_SAVE_VERSION,
              serializedBuyer,
              loadedBuyer.thLevel,
              loadedBuyer.effectiveNow,
              loadedBuyer.effectiveNow,
              account.id,
              buyerVersionSeq,
            ),
          db
            .prepare(
              'UPDATE towns SET save_version = ?, state_json = ?, th_level = ?, version_seq = version_seq + 1, last_server_ts = ?, updated_at = ? WHERE account_id = ? AND version_seq = ?',
            )
            .bind(
              CURRENT_SAVE_VERSION,
              serializedSeller,
              loadedSeller.thLevel,
              loadedSeller.effectiveNow,
              loadedSeller.effectiveNow,
              offer.seller_id,
              sellerVersionSeq,
            ),
        ]);
      }
    } catch (err) {
      if (isSettlementLockError(err)) {
        throw new HttpError(
          409,
          'OFFER_ALREADY_SETTLED',
          'This trade offer was already accepted, cancelled, or expired.',
        );
      }
      if (isTxAssertionError(err)) {
        if (attempt + 1 < MAX_OPTIMISTIC_RETRIES) continue;
        throw new HttpError(
          409,
          'VERSION_CONFLICT',
          'Offer or town state changed concurrently; please refresh.',
        );
      }
      throw err;
    }

    try {
      await recordExchangeTradeCompleted(db, account.id, offer.seller_id, effectiveNow);
    } catch {
      // Non-blocking background telemetry
    }

    const updatedOffer: TradeOfferDto = isFullFill
      ? {
          ...rowToOfferDto(offer, account.id),
          status: 'ACCEPTED',
          buyerId: account.id,
        }
      : {
          ...rowToOfferDto(offer, account.id),
          offerQty: validation.remainingOfferQty,
          wantQty: validation.remainingWantQty,
          status: 'OPEN',
          buyerId: null,
        };

    return {
      payload: {
        ok: true,
        offer: updatedOffer,
        filledOfferQty: validation.fillOfferQty,
        filledWantQty: validation.fillWantQty,
        wasPartialFill: !isFullFill,
        town: {
          ok: true,
          state: nextBuyerState,
          account,
          serverNowMs: loadedBuyer.effectiveNow,
          versionSeq: buyerVersionSeq + 1,
          offlineElapsedSeconds: loadedBuyer.offlineElapsedSeconds,
          message: isFullFill
            ? `Barter completed! Received +${validation.fillOfferQty} ${offerDef.displayName}.`
            : `Filled ${validation.fillOfferQty} ${offerDef.displayName} for ${validation.fillWantQty} ${ITEM_DEFINITIONS[validation.wantGood].displayName}!`,
        },
      },
      sellerVersionSeq: sellerVersionSeq + 1,
      activityId,
    };
  }

  throw new HttpError(409, 'VERSION_CONFLICT', 'Unable to settle offer; please refresh.');
}

export async function handleCancelExchangeOffer(
  db: D1Database,
  account: AccountSummary,
  offerId: string,
  serverNowMs: number,
): Promise<CancelTradeOfferResponse> {
  for (let attempt = 0; attempt < MAX_OPTIMISTIC_RETRIES; attempt += 1) {
    const loaded = await loadAndStepTown(db, account.id, serverNowMs);
    assertExchangeUnlocked(loaded.thLevel);

    const onlineCutoffMs = loaded.effectiveNow - MAYOR_ONLINE_WINDOW_MS;
    const offer = await db
      .prepare(
        `SELECT o.*, a.mayor_name AS seller_mayor_name, a.last_seen_at AS seller_last_seen_at,
                t.th_level AS seller_th_level,
                CASE WHEN EXISTS (
                  SELECT 1 FROM sessions s
                  WHERE s.account_id = o.seller_id
                    AND s.expires_at > ?
                    AND s.last_seen_at >= ?
                ) THEN 1 ELSE 0 END AS seller_is_online
         FROM trade_offers o
         JOIN accounts a ON a.id = o.seller_id
         JOIN towns t ON t.account_id = o.seller_id
         WHERE o.id = ?`,
      )
      .bind(loaded.effectiveNow, onlineCutoffMs, offerId)
      .first<TradeOfferJoinedRow>();

    if (!offer) throw new HttpError(404, 'OFFER_NOT_FOUND', 'Trade offer not found.');
    if (offer.seller_id !== account.id) {
      throw new HttpError(403, 'NOT_OFFER_OWNER', 'Only the seller can cancel this offer.');
    }
    if (offer.status !== 'OPEN') {
      throw new HttpError(409, 'OFFER_ALREADY_SETTLED', 'This offer is already settled.');
    }

    const effectiveNow = loaded.effectiveNow;
    const validOfferGood = isValidStorableItemId(offer.offer_good);
    const retiredOfferGood = isRetiredArtisanCraftId(offer.offer_good);
    const refundedQty =
      validOfferGood || retiredOfferGood
        ? Math.max(0, Math.floor(Number(offer.offer_qty)))
        : 0;

    let nextInventory = loaded.steppedState.inventory;
    if (validOfferGood && refundedQty > 0) {
      // Exploit #3(b): block escrow-cancel storage laundering when material cap or Bag is full
      const sellerCaps = calculateCoreMaterialCaps(loaded.steppedState);
      const sellerSlotCap = calculateRpgInventorySlotCap(loaded.steppedState);
      const fits = canAddItemBagWithinCaps(
        loaded.steppedState.inventory,
        loaded.steppedState.seedPouch,
        sellerCaps,
        sellerSlotCap,
        { [offer.offer_good]: refundedQty },
      );
      if (!fits) {
        const label = ITEM_DEFINITIONS[offer.offer_good].displayName;
        throw new HttpError(
          409,
          'SELLER_STORAGE_FULL',
          isCoreMaterialId(offer.offer_good)
            ? `Not enough ${label} storage space to return ${refundedQty} units. Spend or make room first.`
            : `Your Inventory does not have enough free slots to return ${refundedQty} ${label}.`,
        );
      }
      nextInventory = addItemToBagUnclamped(
        loaded.steppedState.inventory,
        offer.offer_good,
        refundedQty,
      );
    } else if (retiredOfferGood && refundedQty > 0) {
      nextInventory = refundOfferGoodUnclamped(
        loaded.steppedState.inventory,
        offer.offer_good,
        refundedQty,
      );
    }

    const nextState: TownState = {
      ...loaded.steppedState,
      inventory: nextInventory,
    };
    const nextStateJson = JSON.stringify(nextState);
    attachTownStateJson(nextState, nextStateJson);
    const serialized = serializeTownEnvelopeFromStateJson(nextStateJson, effectiveNow);
    const currentVersionSeq = Number(loaded.row.version_seq);

    try {
      await db.batch([
        db
          .prepare(
            'INSERT INTO trade_settlements (offer_id, buyer_id, settled_at) VALUES (?, NULL, ?)',
          )
          .bind(offer.id, effectiveNow),
        db
          .prepare(
            `INSERT INTO tx_assertions (guard)
             SELECT 1 WHERE NOT EXISTS (
               SELECT 1 FROM trade_offers
               WHERE id = ? AND seller_id = ? AND status = 'OPEN' AND offer_qty = ?
             )`,
          )
          .bind(offer.id, account.id, Number(offer.offer_qty)),
        db
          .prepare(
            `INSERT INTO tx_assertions (guard)
             SELECT 1 WHERE NOT EXISTS (
               SELECT 1 FROM towns WHERE account_id = ? AND version_seq = ?
             )`,
          )
          .bind(account.id, currentVersionSeq),
        db
          .prepare(
            "UPDATE trade_offers SET status = 'CANCELLED' WHERE id = ? AND seller_id = ? AND status = 'OPEN' AND offer_qty = ?",
          )
          .bind(offer.id, account.id, Number(offer.offer_qty)),
        db.prepare('INSERT INTO tx_assertions (guard) SELECT 1 WHERE changes() != 1'),
        db
          .prepare(
            'UPDATE towns SET save_version = ?, state_json = ?, th_level = ?, version_seq = version_seq + 1, last_server_ts = ?, updated_at = ? WHERE account_id = ? AND version_seq = ?',
          )
          .bind(
            CURRENT_SAVE_VERSION,
            serialized,
            loaded.thLevel,
            effectiveNow,
            effectiveNow,
            account.id,
            currentVersionSeq,
          ),
      ]);
    } catch (err) {
      if (isSettlementLockError(err)) {
        throw new HttpError(409, 'OFFER_ALREADY_SETTLED', 'This offer was already settled.');
      }
      if (isTxAssertionError(err)) {
        if (attempt + 1 < MAX_OPTIMISTIC_RETRIES) continue;
        throw new HttpError(409, 'VERSION_CONFLICT', 'Town state or offer changed concurrently.');
      }
      throw err;
    }

    const cancelledOffer: TradeOfferDto = {
      ...rowToOfferDto(offer, account.id),
      status: 'CANCELLED',
    };
    const label = isValidStorableItemId(offer.offer_good)
      ? ITEM_DEFINITIONS[offer.offer_good].displayName
      : offer.offer_good;

    return {
      ok: true,
      offer: cancelledOffer,
      refundedQty,
      town: {
        ok: true,
        state: nextState,
        account,
        serverNowMs: effectiveNow,
        versionSeq: currentVersionSeq + 1,
        offlineElapsedSeconds: loaded.offlineElapsedSeconds,
        message:
          refundedQty > 0
            ? `Offer cancelled (+${refundedQty} ${label} returned).`
            : `Offer cancelled.`,
      },
    };
  }

  throw new HttpError(409, 'VERSION_CONFLICT', 'Unable to cancel offer; please retry.');
}
