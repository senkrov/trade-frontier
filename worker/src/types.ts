import type {
  AccountRealtimeEvent,
  AccountSummary,
  TradeOfferStatus,
} from '../../src/core/apiTypes';
import type { TradableItemId } from '../../src/core/items';

export interface AccountEventsStub {
  issueTicket(
    tokenHash: string,
    serverNowMs: number,
  ): Promise<{ readonly ticket: string; readonly expiresAt: number }>;
  broadcastEvent(
    event: AccountRealtimeEvent,
    excludeTokenTag?: string,
  ): Promise<number>;
  disconnectSession(tokenTag?: string): Promise<number>;
  fetch(request: Request): Promise<Response>;
}

export interface AccountEventsNamespace {
  getByName(name: string): AccountEventsStub;
}

export interface Env {
  readonly DB: D1Database;
  readonly ASSETS?: Fetcher;
  readonly ACCOUNT_EVENTS?: AccountEventsNamespace;
}

export interface WorkerRuntimeOptions {
  readonly now?: () => number;
}

export interface ClientMeta {
  readonly platform: 'web' | 'android';
  readonly appVersion: string | null;
}

export interface AuthContext {
  readonly account: AccountSummary;
  readonly tokenHash: string;
  readonly sessionLastSeenAt: number;
  readonly accountLastSeenAt: number;
}

export interface PublicAccountRow {
  readonly id: string;
  readonly mayor_name: string;
  readonly created_at: number;
  readonly last_login_at: number;
  readonly last_seen_at: number;
}

export interface AccountRow extends PublicAccountRow {
  readonly password_hash: string;
  readonly password_salt: string;
}

export interface SessionAccountRow {
  readonly token_hash: string;
  readonly expires_at: number;
  readonly session_last_seen_at: number;
  readonly id: string;
  readonly mayor_name: string;
  readonly created_at: number;
  readonly last_login_at: number;
  readonly last_seen_at: number;
}

export interface TownRow {
  readonly account_id: string;
  readonly save_version: number;
  readonly state_json: string;
  readonly th_level: number;
  readonly world_seed: number;
  readonly version_seq: number;
  readonly last_server_ts: number;
  readonly updated_at: number;
}

export interface LoginAttemptRow {
  readonly throttle_key: string;
  readonly attempt_count: number;
  readonly window_start_at: number;
  readonly locked_until: number;
  readonly updated_at: number;
}

export interface MayorJoinedRow {
  readonly id: string;
  readonly mayor_name: string;
  readonly created_at: number;
  readonly last_login_at: number;
  readonly last_seen_at: number;
  readonly th_level: number;
  readonly is_online: number;
  readonly pinned_at: number | null;
  readonly req_item_id?: string | null;
  readonly req_is_seed?: number | null;
  readonly req_updated_at?: number | null;
  readonly helped_today?: number | null;
}

export interface TradeOfferRow {
  readonly id: string;
  readonly seller_id: string;
  readonly offer_good: TradableItemId;
  readonly offer_qty: number;
  readonly want_good: TradableItemId;
  readonly want_qty: number;
  readonly status: TradeOfferStatus;
  readonly buyer_id: string | null;
  readonly created_at: number;
  readonly expires_at: number;
}

export interface TradeOfferJoinedRow extends TradeOfferRow {
  readonly seller_mayor_name: string;
  readonly seller_th_level: number;
  readonly seller_last_seen_at: number;
  readonly seller_is_online: number;
}

export interface AccountStatsRow {
  readonly account_id: string;
  readonly login_count: number;
  readonly active_days_count: number;
  readonly last_active_day: string;
  readonly total_actions: number;
  readonly last_app_version: string | null;
  readonly last_platform: string;
  readonly dev_tools_used_count: number;
  readonly th_milestones_json: string;
  readonly buildings_built: number;
  readonly buildings_upgraded: number;
  readonly buildings_demolished: number;
  readonly paths_placed: number;
  readonly trees_chopped: number;
  readonly obstacles_cleared: number;
  readonly ponds_filled: number;
  readonly crops_planted: number;
  readonly crops_harvested: number;
  readonly animals_bought: number;
  readonly animals_bred: number;
  readonly animals_harvested: number;
  readonly trough_refills: number;
  readonly recipes_queued: number;
  readonly items_collected: number;
  readonly pantry_rations_stocked: number;
  readonly hungry_checks: number;
  readonly fish_caught: number;
  readonly nature_finds_collected: number;
  readonly merchant_trades: number;
  readonly exchange_offers_posted: number;
  readonly exchange_trades_completed: number;
  readonly towns_visited: number;
  readonly neighbors_helped?: number;
  readonly care_packages_received?: number;
  readonly updated_at: number;
}

export function rowToAccountSummary(row: {
  readonly id: string;
  readonly mayor_name: string;
  readonly created_at: number;
  readonly last_login_at?: number;
  readonly last_seen_at?: number;
}): AccountSummary {
  const summary: AccountSummary = {
    id: row.id,
    mayorName: row.mayor_name,
    createdAt: Number(row.created_at),
    ...(row.last_login_at !== undefined ? { lastLoginAt: Number(row.last_login_at) } : {}),
    ...(row.last_seen_at !== undefined ? { lastSeenAt: Number(row.last_seen_at) } : {}),
  };
  return summary;
}
