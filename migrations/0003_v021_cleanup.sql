-- Trade Frontier — v0.2.1 Bloat Cleanup Migration (`0003_v021_cleanup.sql`)
-- D1-safe & SQLite foreign-key-safe migration (never relies on PRAGMA foreign_keys = OFF):
--   1. Drops legacy `trade_inbox` table & index cleanly (direct storage settlement replaces inbox).
--   2. Removes legacy non-LIVE / invalid-name rows before tightening `accounts` to `mayor_name` (3–12 ASCII letters).
--   3. Preserves all valid live `accounts`, `towns`, `sessions`, `friendships`, `trade_offers`,
--      and `trade_settlements` rows by backing up child tables before rebuilding `accounts` cleanly
--      without `friend_code`, `account_mode`, or `town_name`.

-- 1. Remove Trade Inbox completely
DELETE FROM trade_inbox;
DROP INDEX IF EXISTS idx_trade_inbox_account_unclaimed;
DROP TABLE IF EXISTS trade_inbox;

-- 2. Purge any legacy SANDBOX or non-alpha (not 3–12 ASCII letters) test accounts
DELETE FROM accounts
WHERE account_mode != 'LIVE'
   OR length(username) < 3
   OR length(username) > 12
   OR username GLOB '*[^A-Za-z]*';

-- 3. Snapshot all valid parent & child rows before rebuilding `accounts`
--    (Works identically under Cloudflare D1's enforced foreign_keys = ON transaction mode)
CREATE TABLE _v021_bak_accounts AS
  SELECT id, username AS mayor_name, password_hash, password_salt, created_at
  FROM accounts;

CREATE TABLE _v021_bak_sessions AS
  SELECT token_hash, account_id, expires_at, created_at
  FROM sessions;

CREATE TABLE _v021_bak_towns AS
  SELECT account_id, save_version, state_json, th_level, world_seed, version_seq, last_server_ts, updated_at
  FROM towns;

CREATE TABLE _v021_bak_friendships AS
  SELECT id, user_low_id, user_high_id, requester_id, status, created_at
  FROM friendships;

CREATE TABLE _v021_bak_trade_offers AS
  SELECT id, seller_id, visibility, offer_good, offer_qty, want_good, want_qty, status, buyer_id, created_at, expires_at
  FROM trade_offers;

CREATE TABLE _v021_bak_trade_settlements AS
  SELECT offer_id, buyer_id, settled_at
  FROM trade_settlements;

-- 4. Drop child tables in strict leaf-to-root order, then rebuild `accounts` cleanly
DROP TABLE trade_settlements;
DROP TABLE trade_offers;
DROP TABLE friendships;
DROP TABLE towns;
DROP TABLE sessions;
DROP TABLE accounts;

CREATE TABLE accounts (
  id TEXT PRIMARY KEY,
  mayor_name TEXT NOT NULL COLLATE NOCASE UNIQUE,
  password_hash TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE INDEX idx_sessions_account_id
  ON sessions (account_id);

CREATE INDEX idx_sessions_expires_at
  ON sessions (expires_at);

CREATE TABLE towns (
  account_id TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  save_version INTEGER NOT NULL DEFAULT 2,
  state_json TEXT NOT NULL,
  th_level INTEGER NOT NULL DEFAULT 1,
  world_seed INTEGER NOT NULL,
  version_seq INTEGER NOT NULL DEFAULT 1,
  last_server_ts INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE friendships (
  id TEXT PRIMARY KEY,
  user_low_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  user_high_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  requester_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK (status IN ('PENDING', 'ACCEPTED')),
  created_at INTEGER NOT NULL,
  CHECK (user_low_id < user_high_id),
  UNIQUE (user_low_id, user_high_id)
);

CREATE INDEX idx_friendships_low_status
  ON friendships (user_low_id, status);

CREATE INDEX idx_friendships_high_status
  ON friendships (user_high_id, status);

CREATE TABLE trade_offers (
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

CREATE INDEX idx_trade_offers_status_visibility_expires
  ON trade_offers (status, visibility, expires_at);

CREATE INDEX idx_trade_offers_seller_id
  ON trade_offers (seller_id, status);

CREATE TABLE trade_settlements (
  offer_id TEXT PRIMARY KEY REFERENCES trade_offers(id) ON DELETE CASCADE,
  buyer_id TEXT,
  settled_at INTEGER NOT NULL
);

-- 5. Restore all preserved live rows in strict root-to-leaf order
INSERT INTO accounts (id, mayor_name, password_hash, password_salt, created_at)
  SELECT id, mayor_name, password_hash, password_salt, created_at FROM _v021_bak_accounts;

INSERT INTO sessions (token_hash, account_id, expires_at, created_at)
  SELECT token_hash, account_id, expires_at, created_at FROM _v021_bak_sessions;

INSERT INTO towns (account_id, save_version, state_json, th_level, world_seed, version_seq, last_server_ts, updated_at)
  SELECT account_id, save_version, state_json, th_level, world_seed, version_seq, last_server_ts, updated_at FROM _v021_bak_towns;

INSERT INTO friendships (id, user_low_id, user_high_id, requester_id, status, created_at)
  SELECT id, user_low_id, user_high_id, requester_id, status, created_at FROM _v021_bak_friendships;

INSERT INTO trade_offers (id, seller_id, visibility, offer_good, offer_qty, want_good, want_qty, status, buyer_id, created_at, expires_at)
  SELECT id, seller_id, visibility, offer_good, offer_qty, want_good, want_qty, status, buyer_id, created_at, expires_at FROM _v021_bak_trade_offers;

INSERT INTO trade_settlements (offer_id, buyer_id, settled_at)
  SELECT offer_id, buyer_id, settled_at FROM _v021_bak_trade_settlements;

-- 6. Drop temporary backup tables
DROP TABLE _v021_bak_trade_settlements;
DROP TABLE _v021_bak_trade_offers;
DROP TABLE _v021_bak_friendships;
DROP TABLE _v021_bak_towns;
DROP TABLE _v021_bak_sessions;
DROP TABLE _v021_bak_accounts;
