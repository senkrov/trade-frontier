-- Trade Frontier v1.1.0 — Additive Neighbor "Looking For", Care Packages & Partial Barter Fills (`0006_v110_neighbor_care.sql`)
-- 100% non-destructive additive migration preserving all live accounts, towns, snapshots, stats, offers, and feedback.

-- 1. Active "Looking For" Pin (at most 1 scarce item or seed pinned per Mayor, zero escrow)
CREATE TABLE IF NOT EXISTS mayor_requests (
  account_id TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  item_id TEXT NOT NULL,
  is_seed INTEGER NOT NULL DEFAULT 0 CHECK (is_seed IN (0, 1)),
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_mayor_requests_updated
  ON mayor_requests (updated_at DESC);

-- 2. Daily Neighbor Care Packages (1 gift per sender -> recipient per UTC day, mutual warmth reward)
CREATE TABLE IF NOT EXISTS neighbor_care_gifts (
  id TEXT PRIMARY KEY,
  sender_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  recipient_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  utc_day TEXT NOT NULL,
  item_id TEXT NOT NULL,
  is_seed INTEGER NOT NULL DEFAULT 0 CHECK (is_seed IN (0, 1)),
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  created_at INTEGER NOT NULL,
  UNIQUE (sender_id, recipient_id, utc_day),
  CHECK (sender_id != recipient_id)
);

CREATE INDEX IF NOT EXISTS idx_neighbor_care_sender_day
  ON neighbor_care_gifts (sender_id, utc_day);

CREATE INDEX IF NOT EXISTS idx_neighbor_care_recipient_created
  ON neighbor_care_gifts (recipient_id, created_at DESC);

-- 3. Partial Barter Fill Audit Log (allows multiple partial fills on a single trade_offers row before final settlement)
CREATE TABLE IF NOT EXISTS trade_partial_fills (
  id TEXT PRIMARY KEY,
  offer_id TEXT NOT NULL REFERENCES trade_offers(id) ON DELETE CASCADE,
  buyer_id TEXT REFERENCES accounts(id) ON DELETE SET NULL,
  filled_offer_qty INTEGER NOT NULL CHECK (filled_offer_qty > 0),
  filled_want_qty INTEGER NOT NULL CHECK (filled_want_qty > 0),
  settled_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_trade_partial_fills_offer
  ON trade_partial_fills (offer_id, settled_at DESC);

-- 4. Additive Social Counters on account_stats
ALTER TABLE account_stats ADD COLUMN neighbors_helped INTEGER NOT NULL DEFAULT 0;
ALTER TABLE account_stats ADD COLUMN care_packages_received INTEGER NOT NULL DEFAULT 0;
