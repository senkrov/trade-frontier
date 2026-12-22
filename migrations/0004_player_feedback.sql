-- Migration 0004: Private Playtester Feedback & Screenshot Storage (v0.4.9)
-- Stores in-game bug reports, feature suggestions, and confusing-UX notes with
-- automatic town/client/error context and optional compressed screenshots for
-- Antigravity triage via Cloudflare D1.

CREATE TABLE IF NOT EXISTS player_feedback (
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

CREATE INDEX IF NOT EXISTS idx_player_feedback_status_created
  ON player_feedback (status, created_at_ms DESC);

CREATE INDEX IF NOT EXISTS idx_player_feedback_account_created
  ON player_feedback (account_id, created_at_ms DESC);

CREATE TABLE IF NOT EXISTS player_feedback_images (
  id TEXT PRIMARY KEY,
  feedback_id TEXT NOT NULL,
  mime_type TEXT NOT NULL CHECK (mime_type IN ('image/webp', 'image/jpeg', 'image/png')),
  width INTEGER NOT NULL,
  height INTEGER NOT NULL,
  size_bytes INTEGER NOT NULL,
  data_base64 TEXT NOT NULL,
  created_at_ms INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_player_feedback_images_feedback
  ON player_feedback_images (feedback_id);
