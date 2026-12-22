/**
 * Pure deterministic Mayor presence & relative-time helpers (zero DOM/Three imports).
 * Shared between the Cloudflare Worker (`worker/src/`) and client UI (`src/ui/`).
 */

/** A mayor with a fresh foreground session within the last 2 minutes is shown as Online. */
export const MAYOR_ONLINE_WINDOW_MS = 120_000;

/** Minimum interval between passive `last_seen_at` D1 writes per active mayor/session. */
export const PRESENCE_TOUCH_THROTTLE_MS = 45_000;

/** Returns UTC calendar day key (`YYYY-MM-DD`) for `active_days_count` rollover. */
export function utcDateKey(timestampMs: number): string {
  const safeMs = Number.isFinite(timestampMs) && timestampMs > 0 ? Math.floor(timestampMs) : 0;
  return new Date(safeMs).toISOString().slice(0, 10);
}

/**
 * Formats a compact relative presence string (`"Online"`, `"Just now"`, `"5m ago"`,
 * `"3h ago"`, `"2d ago"`, `"2mo ago"`, `"1y ago"`).
 */
export function formatPresenceShort(
  isOnline: boolean,
  lastSeenAt: number,
  serverNowMs: number,
): string {
  if (isOnline) return 'Online';
  if (!Number.isFinite(lastSeenAt) || lastSeenAt <= 0) return 'Offline';
  const elapsedSec = Math.max(0, Math.floor((serverNowMs - lastSeenAt) / 1000));
  if (elapsedSec < 60) return 'Just now';
  if (elapsedSec < 3600) return `${Math.floor(elapsedSec / 60)}m ago`;
  if (elapsedSec < 86400) return `${Math.floor(elapsedSec / 3600)}h ago`;
  if (elapsedSec < 86400 * 30) return `${Math.floor(elapsedSec / 86400)}d ago`;
  if (elapsedSec < 86400 * 365) return `${Math.floor(elapsedSec / (86400 * 30))}mo ago`;
  return `${Math.floor(elapsedSec / (86400 * 365))}y ago`;
}

/**
 * Formats a descriptive presence label for Mayor cards (`"Online"`, `"Last seen just now"`,
 * `"Last seen 14m ago"`, `"Last seen 3h ago"`, `"Last seen 2d ago"`).
 */
export function formatPresenceLabel(
  isOnline: boolean,
  lastSeenAt: number,
  serverNowMs: number,
): string {
  if (isOnline) return 'Online';
  if (!Number.isFinite(lastSeenAt) || lastSeenAt <= 0) return 'Offline';
  const short = formatPresenceShort(false, lastSeenAt, serverNowMs);
  if (short === 'Just now') return 'Last seen just now';
  return `Last seen ${short}`;
}
