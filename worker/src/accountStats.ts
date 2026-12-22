import type {
  AccountStatsDto,
  AccountStatsResponse,
  TownActionRequest,
  TownHallMilestoneRecord,
} from '../../src/core/apiTypes';
import { PRESENCE_TOUCH_THROTTLE_MS, utcDateKey } from '../../src/core/presence';
import type { TownState } from '../../src/core/types';
import { newEntityId } from './crypto';
import type { AccountStatsRow, AuthContext, ClientMeta } from './types';

function parseMilestones(raw: string | null | undefined): Record<string, TownHallMilestoneRecord> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Record<string, TownHallMilestoneRecord> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (!v || typeof v !== 'object' || Array.isArray(v)) continue;
      const rec = v as Record<string, unknown>;
      const reachedAt = Number(rec.reachedAt);
      const totalActions = Number(rec.totalActions);
      const activeDays = Number(rec.activeDays);
      if (Number.isFinite(reachedAt) && reachedAt > 0) {
        out[k] = {
          reachedAt,
          totalActions: Number.isFinite(totalActions) ? Math.max(0, Math.floor(totalActions)) : 0,
          activeDays: Number.isFinite(activeDays) ? Math.max(1, Math.floor(activeDays)) : 1,
        };
      }
    }
    return out;
  } catch {
    return {};
  }
}

function rowToAccountStatsDto(row: AccountStatsRow): AccountStatsDto {
  return {
    accountId: row.account_id,
    loginCount: Number(row.login_count),
    activeDaysCount: Number(row.active_days_count),
    lastActiveDay: row.last_active_day,
    totalActions: Number(row.total_actions),
    lastAppVersion: row.last_app_version ?? null,
    lastPlatform: row.last_platform || 'web',
    devToolsUsedCount: Number(row.dev_tools_used_count),
    thMilestones: parseMilestones(row.th_milestones_json),
    buildingsBuilt: Number(row.buildings_built),
    buildingsUpgraded: Number(row.buildings_upgraded),
    buildingsDemolished: Number(row.buildings_demolished),
    pathsPlaced: Number(row.paths_placed),
    treesChopped: Number(row.trees_chopped),
    obstaclesCleared: Number(row.obstacles_cleared),
    pondsFilled: Number(row.ponds_filled),
    cropsPlanted: Number(row.crops_planted),
    cropsHarvested: Number(row.crops_harvested),
    animalsBought: Number(row.animals_bought),
    animalsBred: Number(row.animals_bred),
    animalsHarvested: Number(row.animals_harvested),
    troughRefills: Number(row.trough_refills),
    recipesQueued: Number(row.recipes_queued),
    itemsCollected: Number(row.items_collected),
    pantryRationsStocked: Number(row.pantry_rations_stocked),
    hungryChecks: Number(row.hungry_checks),
    fishCaught: Number(row.fish_caught),
    natureFindsCollected: Number(row.nature_finds_collected),
    merchantTrades: Number(row.merchant_trades),
    exchangeOffersPosted: Number(row.exchange_offers_posted),
    exchangeTradesCompleted: Number(row.exchange_trades_completed),
    townsVisited: Number(row.towns_visited),
    neighborsHelped: Number(row.neighbors_helped ?? 0),
    carePackagesReceived: Number(row.care_packages_received ?? 0),
    updatedAt: Number(row.updated_at),
  };
}

function emptyStatsDto(accountId: string, serverNowMs: number): AccountStatsDto {
  return {
    accountId,
    loginCount: 1,
    activeDaysCount: 1,
    lastActiveDay: utcDateKey(serverNowMs),
    totalActions: 0,
    lastAppVersion: null,
    lastPlatform: 'web',
    devToolsUsedCount: 0,
    thMilestones: {},
    buildingsBuilt: 0,
    buildingsUpgraded: 0,
    buildingsDemolished: 0,
    pathsPlaced: 0,
    treesChopped: 0,
    obstaclesCleared: 0,
    pondsFilled: 0,
    cropsPlanted: 0,
    cropsHarvested: 0,
    animalsBought: 0,
    animalsBred: 0,
    animalsHarvested: 0,
    troughRefills: 0,
    recipesQueued: 0,
    itemsCollected: 0,
    pantryRationsStocked: 0,
    hungryChecks: 0,
    fishCaught: 0,
    natureFindsCollected: 0,
    merchantTrades: 0,
    exchangeOffersPosted: 0,
    exchangeTradesCompleted: 0,
    townsVisited: 0,
    neighborsHelped: 0,
    carePackagesReceived: 0,
    updatedAt: serverNowMs,
  };
}

export function buildInitialAccountStatsStmt(
  db: D1Database,
  accountId: string,
  clientMeta: ClientMeta,
  serverNowMs: number,
): D1PreparedStatement {
  const dayKey = utcDateKey(serverNowMs);
  return db
    .prepare(
      `INSERT INTO account_stats (
         account_id, login_count, active_days_count, last_active_day,
         last_app_version, last_platform, updated_at
       ) VALUES (?, 1, 1, ?, ?, ?, ?)`,
    )
    .bind(accountId, dayKey, clientMeta.appVersion, clientMeta.platform, serverNowMs);
}

export function buildLoginAccountStatsStmt(
  db: D1Database,
  accountId: string,
  clientMeta: ClientMeta,
  serverNowMs: number,
): D1PreparedStatement {
  const dayKey = utcDateKey(serverNowMs);
  return db
    .prepare(
      `INSERT INTO account_stats (
         account_id, login_count, active_days_count, last_active_day,
         last_app_version, last_platform, updated_at
       ) VALUES (?, 1, 1, ?, ?, ?, ?)
       ON CONFLICT(account_id) DO UPDATE SET
         login_count = account_stats.login_count + 1,
         active_days_count = CASE
           WHEN account_stats.last_active_day != excluded.last_active_day
             THEN account_stats.active_days_count + 1
           ELSE account_stats.active_days_count
         END,
         last_active_day = excluded.last_active_day,
         last_app_version = COALESCE(excluded.last_app_version, account_stats.last_app_version),
         last_platform = excluded.last_platform,
         updated_at = excluded.updated_at`,
    )
    .bind(accountId, dayKey, clientMeta.appVersion, clientMeta.platform, serverNowMs);
}

/**
 * Throttled presence touch (`PRESENCE_TOUCH_THROTTLE_MS = 45s`) so active players
 * appear Online across multi-device sessions with at most ~1 D1 write/minute.
 */
export async function touchPresence(
  db: D1Database,
  auth: AuthContext,
  clientMeta: ClientMeta,
  serverNowMs: number,
  force = false,
): Promise<void> {
  const sessionStale = serverNowMs - auth.sessionLastSeenAt >= PRESENCE_TOUCH_THROTTLE_MS;
  const accountStale = serverNowMs - auth.accountLastSeenAt >= PRESENCE_TOUCH_THROTTLE_MS;
  if (!force && !sessionStale && !accountStale) return;

  const dayKey = utcDateKey(serverNowMs);
  await db.batch([
    db
      .prepare('UPDATE accounts SET last_seen_at = ? WHERE id = ? AND last_seen_at < ?')
      .bind(serverNowMs, auth.account.id, serverNowMs),
    db
      .prepare(
        `UPDATE sessions
         SET last_seen_at = ?,
             platform = ?,
             app_version = COALESCE(?, app_version)
         WHERE token_hash = ? AND last_seen_at < ?`,
      )
      .bind(
        serverNowMs,
        clientMeta.platform,
        clientMeta.appVersion,
        auth.tokenHash,
        serverNowMs,
      ),
    db
      .prepare(
        `INSERT INTO account_stats (
           account_id, login_count, active_days_count, last_active_day,
           last_app_version, last_platform, updated_at
         ) VALUES (?, 1, 1, ?, ?, ?, ?)
         ON CONFLICT(account_id) DO UPDATE SET
           active_days_count = CASE
             WHEN account_stats.last_active_day != excluded.last_active_day
               THEN account_stats.active_days_count + 1
             ELSE account_stats.active_days_count
           END,
           last_active_day = excluded.last_active_day,
           last_app_version = COALESCE(excluded.last_app_version, account_stats.last_app_version),
           last_platform = excluded.last_platform,
           updated_at = excluded.updated_at`,
      )
      .bind(auth.account.id, dayKey, clientMeta.appVersion, clientMeta.platform, serverNowMs),
  ]);
}

async function recordTownHallMilestonesIfReached(
  db: D1Database,
  accountId: string,
  prevThLevel: number,
  nextThLevel: number,
  serverNowMs: number,
): Promise<void> {
  if (nextThLevel <= prevThLevel || nextThLevel < 2) return;
  const row = await db
    .prepare(
      'SELECT th_milestones_json, total_actions, active_days_count FROM account_stats WHERE account_id = ?',
    )
    .bind(accountId)
    .first<{ th_milestones_json: string; total_actions: number; active_days_count: number }>();
  if (!row) return;

  const milestones = parseMilestones(row.th_milestones_json);
  let changed = false;
  for (let lv = Math.max(2, prevThLevel + 1); lv <= nextThLevel; lv += 1) {
    const key = String(lv);
    if (!milestones[key]) {
      milestones[key] = {
        reachedAt: serverNowMs,
        totalActions: Math.max(0, Math.floor(Number(row.total_actions ?? 0))),
        activeDays: Math.max(1, Math.floor(Number(row.active_days_count ?? 1))),
      };
      changed = true;
    }
  }
  if (!changed) return;

  await db
    .prepare('UPDATE account_stats SET th_milestones_json = ?, updated_at = ? WHERE account_id = ?')
    .bind(JSON.stringify(milestones), serverNowMs, accountId)
    .run();
}

export async function recordTownActionStats(
  db: D1Database,
  accountId: string,
  action: TownActionRequest,
  prevState: TownState,
  nextState: TownState,
  prevThLevel: number,
  nextThLevel: number,
  serverNowMs: number,
): Promise<void> {
  const dayKey = utcDateKey(serverNowMs);
  const isDevAction = action.type.startsWith('DEV_');
  const passiveHarvestDelta = Math.max(
    0,
    (nextState.harvestSerial ?? 0) - (prevState.harvestSerial ?? 0),
  );
  const rationsGained =
    action.type === 'STOCK_PANTRY' ||
    (action.type === 'COLLECT_BUILDING_ITEM' && action.feedPantry === true)
      ? Math.max(0, nextState.pantryRations - prevState.pantryRations)
      : 0;

  let batchPathsPlaced = 0;
  if (action.type === 'BATCH_TILE_ITEMS') {
    for (const [k, v] of Object.entries(nextState.paths)) {
      if (prevState.paths[k] !== v) {
        batchPathsPlaced += 1;
      }
    }
  }

  const inc = {
    totalActions: isDevAction || action.type === 'MARK_JOB_ARRIVED' ? 0 : 1,
    devToolsUsed: isDevAction ? 1 : 0,
    buildingsBuilt: action.type === 'PLACE_BUILDING' ? 1 : 0,
    buildingsUpgraded: action.type === 'UPGRADE_BUILDING' ? 1 : 0,
    buildingsDemolished: action.type === 'DEMOLISH_BUILDING' ? 1 : 0,
    pathsPlaced: action.type === 'PLACE_TILE_ITEM' ? 1 : batchPathsPlaced,
    treesChopped: action.type === 'CHOP_TREE' ? 1 : 0,
    obstaclesCleared: action.type === 'CLEAR_OBSTACLE' ? 1 : 0,
    pondsFilled: action.type === 'FILL_POND' ? 1 : 0,
    cropsPlanted: action.type === 'PLANT_FARM_BED' ? 1 : 0,
    cropsHarvested: passiveHarvestDelta,
    animalsBought: action.type === 'BUY_LIVESTOCK' ? 1 : 0,
    animalsBred: action.type === 'BREED_LIVESTOCK' ? 1 : 0,
    animalsHarvested: action.type === 'HARVEST_ANIMAL' ? 1 : 0,
    troughRefills: action.type === 'REFILL_TROUGH' ? 1 : 0,
    recipesQueued: action.type === 'QUEUE_WORKSHOP' ? 1 : 0,
    itemsCollected: action.type === 'COLLECT_BUILDING_ITEM' ? 1 : 0,
    pantryRationsStocked: rationsGained,
    fishCaught: action.type === 'FISH_POND' ? 1 : 0,
    natureFindsCollected: action.type === 'COLLECT_NATURE_FIND' ? 1 : 0,
    merchantTrades:
      action.type === 'TRADE_WITH_MERCHANT' &&
      action.offerId !== 'skip_page' &&
      action.offerId !== 'refresh_batch'
        ? 1
        : 0,
  };

  await db
    .prepare(
      `INSERT INTO account_stats (
         account_id, login_count, active_days_count, last_active_day,
         total_actions, dev_tools_used_count,
         buildings_built, buildings_upgraded, buildings_demolished,
         paths_placed, trees_chopped, obstacles_cleared, ponds_filled,
         crops_planted, crops_harvested,
         animals_bought, animals_bred, animals_harvested, trough_refills,
         recipes_queued, items_collected, pantry_rations_stocked,
         fish_caught, nature_finds_collected, merchant_trades,
         updated_at
       ) VALUES (?, 1, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(account_id) DO UPDATE SET
         active_days_count = CASE
           WHEN account_stats.last_active_day != excluded.last_active_day
             THEN account_stats.active_days_count + 1
           ELSE account_stats.active_days_count
         END,
         last_active_day = excluded.last_active_day,
         total_actions = account_stats.total_actions + excluded.total_actions,
         dev_tools_used_count = account_stats.dev_tools_used_count + excluded.dev_tools_used_count,
         buildings_built = account_stats.buildings_built + excluded.buildings_built,
         buildings_upgraded = account_stats.buildings_upgraded + excluded.buildings_upgraded,
         buildings_demolished = account_stats.buildings_demolished + excluded.buildings_demolished,
         paths_placed = account_stats.paths_placed + excluded.paths_placed,
         trees_chopped = account_stats.trees_chopped + excluded.trees_chopped,
         obstacles_cleared = account_stats.obstacles_cleared + excluded.obstacles_cleared,
         ponds_filled = account_stats.ponds_filled + excluded.ponds_filled,
         crops_planted = account_stats.crops_planted + excluded.crops_planted,
         crops_harvested = account_stats.crops_harvested + excluded.crops_harvested,
         animals_bought = account_stats.animals_bought + excluded.animals_bought,
         animals_bred = account_stats.animals_bred + excluded.animals_bred,
         animals_harvested = account_stats.animals_harvested + excluded.animals_harvested,
         trough_refills = account_stats.trough_refills + excluded.trough_refills,
         recipes_queued = account_stats.recipes_queued + excluded.recipes_queued,
         items_collected = account_stats.items_collected + excluded.items_collected,
         pantry_rations_stocked = account_stats.pantry_rations_stocked + excluded.pantry_rations_stocked,
         fish_caught = account_stats.fish_caught + excluded.fish_caught,
         nature_finds_collected = account_stats.nature_finds_collected + excluded.nature_finds_collected,
         merchant_trades = account_stats.merchant_trades + excluded.merchant_trades,
         updated_at = excluded.updated_at`,
    )
    .bind(
      accountId,
      dayKey,
      inc.totalActions,
      inc.devToolsUsed,
      inc.buildingsBuilt,
      inc.buildingsUpgraded,
      inc.buildingsDemolished,
      inc.pathsPlaced,
      inc.treesChopped,
      inc.obstaclesCleared,
      inc.pondsFilled,
      inc.cropsPlanted,
      inc.cropsHarvested,
      inc.animalsBought,
      inc.animalsBred,
      inc.animalsHarvested,
      inc.troughRefills,
      inc.recipesQueued,
      inc.itemsCollected,
      inc.pantryRationsStocked,
      inc.fishCaught,
      inc.natureFindsCollected,
      inc.merchantTrades,
      serverNowMs,
    )
    .run();

  await recordTownHallMilestonesIfReached(db, accountId, prevThLevel, nextThLevel, serverNowMs);
}

export async function recordSyncProgressionStats(
  db: D1Database,
  accountId: string,
  prevState: TownState,
  nextState: TownState,
  prevThLevel: number,
  nextThLevel: number,
  serverNowMs: number,
): Promise<void> {
  const harvestDelta = Math.max(
    0,
    (nextState.harvestSerial ?? 0) - (prevState.harvestSerial ?? 0),
  );
  const hasEmployedWorkers = nextState.tiles.some(
    (t) => t.building !== null && t.building.assignedWorkers > 0,
  );
  const hungryCheck = nextState.pantryRations <= 0 && hasEmployedWorkers ? 1 : 0;

  if (harvestDelta > 0 || hungryCheck > 0) {
    const dayKey = utcDateKey(serverNowMs);
    await db
      .prepare(
        `INSERT INTO account_stats (
           account_id, login_count, active_days_count, last_active_day,
           crops_harvested, hungry_checks, updated_at
         ) VALUES (?, 1, 1, ?, ?, ?, ?)
         ON CONFLICT(account_id) DO UPDATE SET
           crops_harvested = account_stats.crops_harvested + excluded.crops_harvested,
           hungry_checks = account_stats.hungry_checks + excluded.hungry_checks,
           updated_at = excluded.updated_at`,
      )
      .bind(accountId, dayKey, harvestDelta, hungryCheck, serverNowMs)
      .run();
  }

  await recordTownHallMilestonesIfReached(db, accountId, prevThLevel, nextThLevel, serverNowMs);
}

export async function recordDevToolUse(
  db: D1Database,
  accountId: string,
  prevThLevel: number,
  nextThLevel: number,
  serverNowMs: number,
): Promise<void> {
  const dayKey = utcDateKey(serverNowMs);
  await db
    .prepare(
      `INSERT INTO account_stats (
         account_id, login_count, active_days_count, last_active_day,
         dev_tools_used_count, updated_at
       ) VALUES (?, 1, 1, ?, 1, ?)
       ON CONFLICT(account_id) DO UPDATE SET
         dev_tools_used_count = account_stats.dev_tools_used_count + 1,
         updated_at = excluded.updated_at`,
    )
    .bind(accountId, dayKey, serverNowMs)
    .run();
  await recordTownHallMilestonesIfReached(db, accountId, prevThLevel, nextThLevel, serverNowMs);
}

export async function recordExchangeOfferPosted(
  db: D1Database,
  accountId: string,
  serverNowMs: number,
): Promise<void> {
  const dayKey = utcDateKey(serverNowMs);
  await db
    .prepare(
      `INSERT INTO account_stats (
         account_id, login_count, active_days_count, last_active_day,
         exchange_offers_posted, updated_at
       ) VALUES (?, 1, 1, ?, 1, ?)
       ON CONFLICT(account_id) DO UPDATE SET
         exchange_offers_posted = account_stats.exchange_offers_posted + 1,
         updated_at = excluded.updated_at`,
    )
    .bind(accountId, dayKey, serverNowMs)
    .run();
}

export async function recordExchangeTradeCompleted(
  db: D1Database,
  buyerId: string,
  sellerId: string,
  serverNowMs: number,
): Promise<void> {
  const dayKey = utcDateKey(serverNowMs);
  const sql = `INSERT INTO account_stats (
      account_id, login_count, active_days_count, last_active_day,
      exchange_trades_completed, updated_at
    ) VALUES (?, 1, 1, ?, 1, ?)
    ON CONFLICT(account_id) DO UPDATE SET
      exchange_trades_completed = account_stats.exchange_trades_completed + 1,
      updated_at = excluded.updated_at`;
  await db.batch([
    db.prepare(sql).bind(buyerId, dayKey, serverNowMs),
    db.prepare(sql).bind(sellerId, dayKey, serverNowMs),
  ]);
}

export async function recordTownVisited(
  db: D1Database,
  accountId: string,
  serverNowMs: number,
): Promise<void> {
  const dayKey = utcDateKey(serverNowMs);
  await db
    .prepare(
      `INSERT INTO account_stats (
         account_id, login_count, active_days_count, last_active_day,
         towns_visited, updated_at
       ) VALUES (?, 1, 1, ?, 1, ?)
       ON CONFLICT(account_id) DO UPDATE SET
         towns_visited = account_stats.towns_visited + 1,
         updated_at = excluded.updated_at`,
    )
    .bind(accountId, dayKey, serverNowMs)
    .run();
}

export async function recordNeighborCareCompleted(
  db: D1Database,
  senderId: string,
  recipientId: string,
  serverNowMs: number,
): Promise<void> {
  const dayKey = utcDateKey(serverNowMs);
  await db.batch([
    db
      .prepare(
        `INSERT INTO account_stats (
           account_id, login_count, active_days_count, last_active_day,
           neighbors_helped, updated_at
         ) VALUES (?, 1, 1, ?, 1, ?)
         ON CONFLICT(account_id) DO UPDATE SET
           neighbors_helped = account_stats.neighbors_helped + 1,
           updated_at = excluded.updated_at`,
      )
      .bind(senderId, dayKey, serverNowMs),
    db
      .prepare(
        `INSERT INTO account_stats (
           account_id, login_count, active_days_count, last_active_day,
           care_packages_received, updated_at
         ) VALUES (?, 1, 1, ?, 1, ?)
         ON CONFLICT(account_id) DO UPDATE SET
           care_packages_received = account_stats.care_packages_received + 1,
           updated_at = excluded.updated_at`,
      )
      .bind(recipientId, dayKey, serverNowMs),
  ]);
}

/**
 * Automatically archives the previous `state_json` into `town_snapshots` before a future
 * `save_version` schema bump overwrites `towns.state_json` (zero rows during normal v1.0 play).
 */
export async function captureTownSnapshot(
  db: D1Database,
  accountId: string,
  saveVersion: number,
  thLevel: number,
  reason: string,
  stateJson: string,
  serverNowMs: number,
): Promise<void> {
  const snapId = newEntityId('snap');
  await db
    .prepare(
      `INSERT INTO town_snapshots (id, account_id, save_version, th_level, reason, state_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(snapId, accountId, saveVersion, thLevel, reason, stateJson, serverNowMs)
    .run();
}

export async function handleGetAccountStats(
  db: D1Database,
  accountId: string,
  serverNowMs: number,
): Promise<AccountStatsResponse> {
  const row = await db
    .prepare('SELECT * FROM account_stats WHERE account_id = ?')
    .bind(accountId)
    .first<AccountStatsRow>();
  return {
    ok: true,
    stats: row ? rowToAccountStatsDto(row) : emptyStatsDto(accountId, serverNowMs),
    serverNowMs,
  };
}
