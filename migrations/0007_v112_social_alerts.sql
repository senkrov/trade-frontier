-- Trade Frontier v1.1.2 — Persistent Social Alerts & Unread Read-Cursor (`0007_v112_social_alerts.sql`)
-- 100% non-destructive idempotent migration preserving all live accounts, towns, gifts, offers, and feedback.

-- 1. Per-account read cursor tracking the last server timestamp when incoming Care Packages & Barter settlements were viewed
CREATE TABLE IF NOT EXISTS social_alert_cursors (
  account_id TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  last_seen_at INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL DEFAULT 0
);

-- 2. Supporting indexes for fast recent barter settlement & partial-fill lookups
CREATE INDEX IF NOT EXISTS idx_trade_settlements_settled_at
  ON trade_settlements (settled_at DESC);

CREATE INDEX IF NOT EXISTS idx_trade_partial_fills_settled_at
  ON trade_partial_fills (settled_at DESC);
