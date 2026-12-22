-- Trade Frontier — Phase 5B Authoritative Cloudflare D1 Schema (`0001_init.sql`)
-- SQLite / D1 compatible schema enforcing:
--   * Case-insensitive unique usernames & unique TF-XXXX friend codes
--   * Immutable LIVE vs SANDBOX account mode isolation
--   * Per-username / IP PIN brute-force throttling
--   * Optimistic concurrency on towns (`version_seq`)
--   * Canonical undirected friendships (`user_low_id < user_high_id`)
--   * Atomic offer settlement lock (`trade_settlements.offer_id PRIMARY KEY`)
--   * Atomic multi-statement precondition assertions (`tx_assertions`)
--   * Partial-safe claimable Trade Inbox (`remaining_qty`)

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS accounts (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL COLLATE NOCASE UNIQUE,
  pin_hash TEXT NOT NULL,
  pin_salt TEXT NOT NULL,
  friend_code TEXT NOT NULL UNIQUE,
  account_mode TEXT NOT NULL DEFAULT 'LIVE' CHECK (account_mode IN ('LIVE', 'SANDBOX')),
  town_name TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS login_attempts (
  throttle_key TEXT PRIMARY KEY,
  attempt_count INTEGER NOT NULL DEFAULT 0,
  window_start_at INTEGER NOT NULL,
  locked_until INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_login_attempts_updated_at
  ON login_attempts (updated_at);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_sessions_account_id
  ON sessions (account_id);

CREATE INDEX IF NOT EXISTS idx_sessions_expires_at
  ON sessions (expires_at);

CREATE TABLE IF NOT EXISTS towns (
  account_id TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  save_version INTEGER NOT NULL DEFAULT 2,
  state_json TEXT NOT NULL,
  th_level INTEGER NOT NULL DEFAULT 1,
  world_seed INTEGER NOT NULL,
  version_seq INTEGER NOT NULL DEFAULT 1,
  last_server_ts INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS friendships (
  id TEXT PRIMARY KEY,
  user_low_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  user_high_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  requester_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK (status IN ('PENDING', 'ACCEPTED')),
  created_at INTEGER NOT NULL,
  CHECK (user_low_id < user_high_id),
  UNIQUE (user_low_id, user_high_id)
);

CREATE INDEX IF NOT EXISTS idx_friendships_low_status
  ON friendships (user_low_id, status);

CREATE INDEX IF NOT EXISTS idx_friendships_high_status
  ON friendships (user_high_id, status);

CREATE TABLE IF NOT EXISTS trade_offers (
  id TEXT PRIMARY KEY,
  seller_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  visibility TEXT NOT NULL CHECK (visibility IN ('GLOBAL', 'FRIENDS')),
  offer_good TEXT NOT NULL,
  offer_qty INTEGER NOT NULL CHECK (offer_qty > 0),
  want_good TEXT NOT NULL,
  want_qty INTEGER NOT NULL CHECK (want_qty > 0),
  status TEXT NOT NULL CHECK (status IN ('OPEN', 'ACCEPTED', 'CANCELLED', 'EXPIRED')),
  buyer_id TEXT REFERENCES accounts(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_trade_offers_status_visibility_expires
  ON trade_offers (status, visibility, expires_at);

CREATE INDEX IF NOT EXISTS idx_trade_offers_seller_id
  ON trade_offers (seller_id, status);

-- Unique lock row inserted FIRST inside every accept / cancel / expiry D1 batch
-- so concurrent races hit a PRIMARY KEY violation and roll back the entire batch.
CREATE TABLE IF NOT EXISTS trade_settlements (
  offer_id TEXT PRIMARY KEY REFERENCES trade_offers(id) ON DELETE CASCADE,
  buyer_id TEXT,
  settled_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS trade_inbox (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  good TEXT NOT NULL,
  qty INTEGER NOT NULL CHECK (qty > 0),
  remaining_qty INTEGER NOT NULL CHECK (remaining_qty >= 0 AND remaining_qty <= qty),
  source_offer_id TEXT REFERENCES trade_offers(id) ON DELETE SET NULL,
  reason TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  claimed_at INTEGER
);

CREATE INDEX IF NOT EXISTS idx_trade_inbox_account_unclaimed
  ON trade_inbox (account_id, claimed_at, created_at);

-- Zero-row assertion table used inside D1 batches: inserting `1` when a precondition
-- fails triggers `CHECK (guard = 0)` and atomically rolls back the entire batch.
CREATE TABLE IF NOT EXISTS tx_assertions (
  guard INTEGER PRIMARY KEY CHECK (guard = 0)
);
