-- Trade Frontier v1.0 — Clean-Slate Homestead Schema (`0005_v1_homestead.sql`)
-- Intentionally resets all legacy pre-v1.0 beta data and establishes the fresh v1.0 schema:
--   - `accounts` with `last_login_at` & `last_seen_at`
--   - `sessions` with `last_seen_at`, `platform`, & `app_version` for multi-device Online presence
--   - `account_stats` (background lifetime progression, homestead, & social metrics per mayor)
--   - `town_snapshots` (automatic pre-upgrade safety snapshots for future v1.1+ save bumps)
--   - `pinned_mayors` (replaces `friendships`; one-way bookmarking of any mayor + open town visiting)
--   - `trade_offers` (simplified open Global Barter market, no FRIENDS visibility split)
--   - `player_feedback` & `player_feedback_images` (clean reset with proper ON DELETE CASCADE)

-- 1. Drop all pre-v1.0 tables in strict leaf-to-root FK order
DROP TABLE IF EXISTS trade_settlements;
DROP TABLE IF EXISTS trade_offers;
DROP TABLE IF EXISTS friendships;
DROP TABLE IF EXISTS pinned_mayors;
DROP TABLE IF EXISTS town_snapshots;
DROP TABLE IF EXISTS account_stats;
DROP TABLE IF EXISTS towns;
DROP TABLE IF EXISTS sessions;
DROP TABLE IF EXISTS login_attempts;
DROP TABLE IF EXISTS player_feedback_images;
DROP TABLE IF EXISTS player_feedback;
DROP TABLE IF EXISTS accounts;
DROP TABLE IF EXISTS tx_assertions;

-- 2. Accounts & Multi-Device Sessions (with presence & client metadata)
CREATE TABLE accounts (
  id TEXT PRIMARY KEY,
  mayor_name TEXT NOT NULL COLLATE NOCASE UNIQUE,
  password_hash TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  last_login_at INTEGER NOT NULL DEFAULT 0,
  last_seen_at INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX idx_accounts_last_seen
  ON accounts (last_seen_at DESC);

CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL DEFAULT 0,
  platform TEXT NOT NULL DEFAULT 'web',
  app_version TEXT
);

CREATE INDEX idx_sessions_account_id
  ON sessions (account_id);

CREATE INDEX idx_sessions_account_last_seen
  ON sessions (account_id, last_seen_at DESC);

CREATE INDEX idx_sessions_expires_at
  ON sessions (expires_at);

CREATE TABLE login_attempts (
  throttle_key TEXT PRIMARY KEY,
  attempt_count INTEGER NOT NULL DEFAULT 0,
  window_start_at INTEGER NOT NULL,
  locked_until INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);

-- 3. Authoritative Town Saves & Future-Proof Pre-Migration Safety Snapshots
CREATE TABLE towns (
  account_id TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  save_version INTEGER NOT NULL DEFAULT 5,
  state_json TEXT NOT NULL,
  th_level INTEGER NOT NULL DEFAULT 1,
  world_seed INTEGER NOT NULL,
  version_seq INTEGER NOT NULL DEFAULT 1,
  last_server_ts INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX idx_towns_th_level
  ON towns (th_level DESC);

CREATE TABLE town_snapshots (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  save_version INTEGER NOT NULL,
  th_level INTEGER NOT NULL,
  reason TEXT NOT NULL,
  state_json TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE INDEX idx_town_snapshots_account_created
  ON town_snapshots (account_id, created_at DESC);

-- 4. Background Personal Account Statistics (1 row per mayor)
CREATE TABLE account_stats (
  account_id TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  login_count INTEGER NOT NULL DEFAULT 1,
  active_days_count INTEGER NOT NULL DEFAULT 1,
  last_active_day TEXT NOT NULL,
  total_actions INTEGER NOT NULL DEFAULT 0,
  last_app_version TEXT,
  last_platform TEXT NOT NULL DEFAULT 'web',
  dev_tools_used_count INTEGER NOT NULL DEFAULT 0,
  th_milestones_json TEXT NOT NULL DEFAULT '{}',
  buildings_built INTEGER NOT NULL DEFAULT 0,
  buildings_upgraded INTEGER NOT NULL DEFAULT 0,
  buildings_demolished INTEGER NOT NULL DEFAULT 0,
  paths_placed INTEGER NOT NULL DEFAULT 0,
  trees_chopped INTEGER NOT NULL DEFAULT 0,
  obstacles_cleared INTEGER NOT NULL DEFAULT 0,
  ponds_filled INTEGER NOT NULL DEFAULT 0,
  crops_planted INTEGER NOT NULL DEFAULT 0,
  crops_harvested INTEGER NOT NULL DEFAULT 0,
  animals_bought INTEGER NOT NULL DEFAULT 0,
  animals_bred INTEGER NOT NULL DEFAULT 0,
  animals_harvested INTEGER NOT NULL DEFAULT 0,
  trough_refills INTEGER NOT NULL DEFAULT 0,
  recipes_queued INTEGER NOT NULL DEFAULT 0,
  items_collected INTEGER NOT NULL DEFAULT 0,
  pantry_rations_stocked INTEGER NOT NULL DEFAULT 0,
  hungry_checks INTEGER NOT NULL DEFAULT 0,
  fish_caught INTEGER NOT NULL DEFAULT 0,
  nature_finds_collected INTEGER NOT NULL DEFAULT 0,
  merchant_trades INTEGER NOT NULL DEFAULT 0,
  exchange_offers_posted INTEGER NOT NULL DEFAULT 0,
  exchange_trades_completed INTEGER NOT NULL DEFAULT 0,
  towns_visited INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);

-- 5. Pinned Mayors (replaces Friends; one-way bookmarking + open visiting)
CREATE TABLE pinned_mayors (
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  pinned_account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (account_id, pinned_account_id),
  CHECK (account_id != pinned_account_id)
);

CREATE INDEX idx_pinned_mayors_account_created
  ON pinned_mayors (account_id, created_at DESC);

CREATE INDEX idx_pinned_mayors_target
  ON pinned_mayors (pinned_account_id);

-- 6. Fixed-Rate Open Barter Exchange (direct storage settlement)
CREATE TABLE trade_offers (
  id TEXT PRIMARY KEY,
  seller_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  offer_good TEXT NOT NULL,
  offer_qty INTEGER NOT NULL CHECK (offer_qty > 0),
  want_good TEXT NOT NULL,
  want_qty INTEGER NOT NULL CHECK (want_qty > 0),
  status TEXT NOT NULL CHECK (status IN ('OPEN', 'ACCEPTED', 'CANCELLED', 'EXPIRED')),
  buyer_id TEXT REFERENCES accounts(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE INDEX idx_trade_offers_status_expires
  ON trade_offers (status, expires_at);

CREATE INDEX idx_trade_offers_seller_id
  ON trade_offers (seller_id, status);

CREATE TABLE trade_settlements (
  offer_id TEXT PRIMARY KEY REFERENCES trade_offers(id) ON DELETE CASCADE,
  buyer_id TEXT,
  settled_at INTEGER NOT NULL
);

-- 7. Atomic D1 Batch Concurrency Guard
CREATE TABLE tx_assertions (
  guard INTEGER PRIMARY KEY CHECK (guard = 0)
);

-- 8. Private Playtester Feedback & Screenshot Storage
CREATE TABLE player_feedback (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  mayor_name TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('bug', 'idea', 'confusing')),
  message TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'new'
    CHECK (status IN ('new', 'reviewed', 'in_progress', 'resolved', 'dismissed')),
  app_version TEXT NOT NULL,
  client_info_json TEXT NOT NULL,
  town_snapshot_json TEXT NOT NULL,
  has_screenshot INTEGER NOT NULL DEFAULT 0 CHECK (has_screenshot IN (0, 1)),
  dev_note TEXT,
  resolved_in_version TEXT,
  created_at_ms INTEGER NOT NULL,
  updated_at_ms INTEGER NOT NULL
);

CREATE INDEX idx_player_feedback_status_created
  ON player_feedback (status, created_at_ms DESC);

CREATE INDEX idx_player_feedback_account_created
  ON player_feedback (account_id, created_at_ms DESC);

CREATE TABLE player_feedback_images (
  id TEXT PRIMARY KEY,
  feedback_id TEXT NOT NULL REFERENCES player_feedback(id) ON DELETE CASCADE,
  mime_type TEXT NOT NULL CHECK (mime_type IN ('image/webp', 'image/jpeg', 'image/png')),
  width INTEGER NOT NULL,
  height INTEGER NOT NULL,
  size_bytes INTEGER NOT NULL,
  data_base64 TEXT NOT NULL,
  created_at_ms INTEGER NOT NULL
);

CREATE INDEX idx_player_feedback_images_feedback
  ON player_feedback_images (feedback_id);
