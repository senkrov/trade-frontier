import type {
  AckSocialAlertsResponse,
  SocialActivityItem,
  SocialActivityKind,
} from '../../src/core/apiTypes';
import {
  isRequestableItemId,
  isRequestableItemSeed,
} from '../../src/core/exchange';
import { isValidStorableItemId } from '../../src/core/items';

const MAX_RECENT_SOCIAL_EVENTS = 12;

interface RawSocialActivityRow {
  readonly id: string;
  readonly kind: SocialActivityKind;
  readonly actor_mayor_name: string | null;
  readonly item_id: string;
  readonly is_seed: number;
  readonly quantity: number;
  readonly given_item_id: string | null;
  readonly given_quantity: number | null;
  readonly created_at: number;
}

export interface SocialAlertsSnapshot {
  readonly unreadSocialCount: number;
  readonly recentSocialActivity: readonly SocialActivityItem[];
  readonly latestActivityAt: number;
}

/**
 * Loads the caller's recent incoming Neighbor Care Packages and accepted/partially-filled
 * Barter settlements (`<= 12` newest events), annotated with `isUnread` against
 * `social_alert_cursors.last_seen_at`.
 *
 * Non-fatal on pre-migration synthetic schemas: gracefully falls back to empty activity.
 */
export async function querySocialAlertsForAccount(
  db: D1Database,
  accountId: string,
): Promise<SocialAlertsSnapshot> {
  try {
    const [cursorRow, eventsRes] = await Promise.all([
      db
        .prepare('SELECT last_seen_at FROM social_alert_cursors WHERE account_id = ?')
        .bind(accountId)
        .first<{ last_seen_at: number }>(),
      db
        .prepare(
          `SELECT * FROM (
             SELECT
               'care:' || g.id AS id,
               'CARE_GIFT_RECEIVED' AS kind,
               COALESCE(a.mayor_name, 'A neighbor') AS actor_mayor_name,
               g.item_id AS item_id,
               g.is_seed AS is_seed,
               g.quantity AS quantity,
               NULL AS given_item_id,
               NULL AS given_quantity,
               g.created_at AS created_at
             FROM neighbor_care_gifts g
             LEFT JOIN accounts a ON a.id = g.sender_id
             WHERE g.recipient_id = ?

             UNION ALL

             SELECT
               'settle:' || ts.offer_id AS id,
               'BARTER_ACCEPTED' AS kind,
               COALESCE(a.mayor_name, 'A mayor') AS actor_mayor_name,
               o.want_good AS item_id,
               0 AS is_seed,
               o.want_qty AS quantity,
               o.offer_good AS given_item_id,
               o.offer_qty AS given_quantity,
               ts.settled_at AS created_at
             FROM trade_offers o
             JOIN trade_settlements ts ON ts.offer_id = o.id
             LEFT JOIN accounts a ON a.id = ts.buyer_id
             WHERE o.seller_id = ? AND ts.buyer_id IS NOT NULL

             UNION ALL

             SELECT
               'partial:' || pf.id AS id,
               'BARTER_PARTIAL_FILL' AS kind,
               COALESCE(a.mayor_name, 'A mayor') AS actor_mayor_name,
               o.want_good AS item_id,
               0 AS is_seed,
               pf.filled_want_qty AS quantity,
               o.offer_good AS given_item_id,
               pf.filled_offer_qty AS given_quantity,
               pf.settled_at AS created_at
             FROM trade_offers o
             JOIN trade_partial_fills pf ON pf.offer_id = o.id
             LEFT JOIN accounts a ON a.id = pf.buyer_id
             WHERE o.seller_id = ?
           )
           ORDER BY created_at DESC
           LIMIT ?`,
        )
        .bind(accountId, accountId, accountId, MAX_RECENT_SOCIAL_EVENTS)
        .all<RawSocialActivityRow>(),
    ]);

    const lastSeenAt = Number(cursorRow?.last_seen_at ?? 0);
    const items: SocialActivityItem[] = [];
    let unreadSocialCount = 0;
    let latestActivityAt = 0;

    for (const row of eventsRes.results ?? []) {
      if (!isRequestableItemId(row.item_id)) continue;
      const quantity = Math.max(1, Math.floor(Number(row.quantity ?? 0)));
      const createdAt = Math.max(0, Math.floor(Number(row.created_at ?? 0)));
      if (createdAt > latestActivityAt) {
        latestActivityAt = createdAt;
      }
      const isUnread = createdAt > lastSeenAt;
      if (isUnread) {
        unreadSocialCount += 1;
      }
      const hasValidGiven =
        row.given_item_id !== null &&
        isValidStorableItemId(row.given_item_id) &&
        Number(row.given_quantity ?? 0) > 0;

      items.push({
        id: row.id,
        kind: row.kind,
        actorMayorName: (row.actor_mayor_name ?? '').trim() || 'A neighbor',
        itemId: row.item_id,
        isSeed: isRequestableItemSeed(row.item_id) || Number(row.is_seed ?? 0) === 1,
        quantity,
        ...(hasValidGiven
          ? {
              givenItemId: row.given_item_id,
              givenQuantity: Math.max(1, Math.floor(Number(row.given_quantity))),
            }
          : {}),
        createdAt,
        isUnread,
      });
    }

    return {
      unreadSocialCount,
      recentSocialActivity: items,
      latestActivityAt,
    };
  } catch {
    return {
      unreadSocialCount: 0,
      recentSocialActivity: [],
      latestActivityAt: 0,
    };
  }
}

/**
 * Advances `social_alert_cursors.last_seen_at` through `MAX(serverNowMs, latestActivityAt)`
 * so all currently received Care Packages and Barter fills are marked as read across devices.
 */
export async function handleAckSocialAlerts(
  db: D1Database,
  accountId: string,
  serverNowMs: number,
): Promise<AckSocialAlertsResponse> {
  const snap = await querySocialAlertsForAccount(db, accountId);
  const seenAt = Math.max(serverNowMs, snap.latestActivityAt);

  await db
    .prepare(
      `INSERT INTO social_alert_cursors (account_id, last_seen_at, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(account_id) DO UPDATE SET
         last_seen_at = MAX(social_alert_cursors.last_seen_at, excluded.last_seen_at),
         updated_at = excluded.updated_at`,
    )
    .bind(accountId, seenAt, serverNowMs)
    .run();

  return {
    ok: true,
    unreadSocialCount: 0,
    seenAt,
    serverNowMs,
  };
}
