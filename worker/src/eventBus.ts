import type { AccountRealtimeEvent } from '../../src/core/apiTypes';
import type { Env } from './types';

export function sessionSocketTag(tokenHash: string): string {
  return `s:${tokenHash.slice(0, 32)}`;
}

/**
 * Schedules a non-blocking real-time event broadcast to a single account's
 * Durable Object via `ctx.waitUntil(...)`. Safe no-op when `ACCOUNT_EVENTS` is
 * unbound (e.g. legacy unit tests without a DO mock).
 */
export function emitAccountEvent(
  env: Env,
  ctx: ExecutionContext,
  accountId: string,
  event: AccountRealtimeEvent,
  excludeTokenTag?: string,
): void {
  const ns = env.ACCOUNT_EVENTS;
  if (!ns || !accountId) return;
  const task = ns
    .getByName(accountId)
    .broadcastEvent(event, excludeTokenTag)
    .catch((err) => {
      console.error(
        JSON.stringify({
          message: 'realtime event broadcast failed',
          accountId,
          eventType: event.type,
          error: err instanceof Error ? err.message : String(err),
        }),
      );
    });
  ctx.waitUntil(task);
}

/**
 * Disconnects any active WebSockets tied to a revoked session token on logout.
 */
export function disconnectAccountSession(
  env: Env,
  ctx: ExecutionContext,
  accountId: string,
  tokenHash: string,
): void {
  const ns = env.ACCOUNT_EVENTS;
  if (!ns || !accountId) return;
  const task = ns
    .getByName(accountId)
    .disconnectSession(sessionSocketTag(tokenHash))
    .catch(() => {
      // Best-effort socket cleanup on logout
    });
  ctx.waitUntil(task);
}

/**
 * Broadcasts a terminal event (e.g. `ACCOUNT_DELETED`) to every active WebSocket
 * on an account's Durable Object and then closes ALL sockets across all devices.
 */
export function broadcastAndDisconnectAllAccountSessions(
  env: Env,
  ctx: ExecutionContext,
  accountId: string,
  event: AccountRealtimeEvent,
): void {
  const ns = env.ACCOUNT_EVENTS;
  if (!ns || !accountId) return;
  const stub = ns.getByName(accountId);
  const task = stub
    .broadcastEvent(event)
    .catch(() => 0)
    .then(() => stub.disconnectSession(undefined))
    .catch(() => 0);
  ctx.waitUntil(task);
}
