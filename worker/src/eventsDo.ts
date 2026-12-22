import { DurableObject } from 'cloudflare:workers';
import type { AccountRealtimeEvent } from '../../src/core/apiTypes';
import { generateSessionToken, sha256Hex } from './crypto';
import { sessionSocketTag } from './eventBus';
import type { Env } from './types';

const WS_TICKET_TTL_MS = 60_000;

/**
 * Per-account SQLite-backed Durable Object managing Hibernating WebSockets
 * for instant real-time friend, trade, and multi-device sync notifications.
 *
 * - One DO instance per `accountId` via `env.ACCOUNT_EVENTS.getByName(accountId)`.
 * - Short-lived single-use tickets prevent 30-day session tokens from appearing in URLs.
 * - `setWebSocketAutoResponse('ping' -> 'pong')` keeps mobile connections alive at the
 *   Cloudflare edge without waking the hibernated Durable Object.
 */
export class AccountEventsDO extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
    this.ctx.blockConcurrencyWhile(async () => {
      this.ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS ws_tickets (
          ticket_hash TEXT PRIMARY KEY,
          token_hash TEXT NOT NULL,
          expires_at INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_ws_tickets_expires ON ws_tickets(expires_at);
      `);
    });
  }

  public async issueTicket(
    tokenHash: string,
    serverNowMs: number,
  ): Promise<{ readonly ticket: string; readonly expiresAt: number }> {
    const now = Math.floor(serverNowMs);
    const expiresAt = now + WS_TICKET_TTL_MS;
    const ticket = generateSessionToken();
    const ticketHash = await sha256Hex(ticket);

    this.ctx.storage.sql.exec('DELETE FROM ws_tickets WHERE expires_at <= ?', now);
    this.ctx.storage.sql.exec(
      'INSERT INTO ws_tickets (ticket_hash, token_hash, expires_at) VALUES (?, ?, ?)',
      ticketHash,
      tokenHash,
      expiresAt,
    );

    return { ticket, expiresAt };
  }

  public async broadcastEvent(
    event: AccountRealtimeEvent,
    excludeTokenTag?: string,
  ): Promise<number> {
    const payload = JSON.stringify(event);
    let delivered = 0;

    for (const ws of this.ctx.getWebSockets()) {
      if (excludeTokenTag && this.ctx.getTags(ws).includes(excludeTokenTag)) {
        continue;
      }
      try {
        ws.send(payload);
        delivered += 1;
      } catch {
        try {
          ws.close(1011, 'Send failed');
        } catch {
          // Ignore already-closed socket
        }
      }
    }

    return delivered;
  }

  public async disconnectSession(tokenTag?: string): Promise<number> {
    let closed = 0;
    const sockets = tokenTag
      ? this.ctx.getWebSockets(tokenTag)
      : this.ctx.getWebSockets();
    const reason = tokenTag ? 'Logged out' : 'Account deleted';
    for (const ws of sockets) {
      try {
        ws.close(1000, reason);
        closed += 1;
      } catch {
        // Ignore already-closed socket
      }
    }
    return closed;
  }

  public async fetch(request: Request): Promise<Response> {
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
      return new Response('Expected WebSocket upgrade.', { status: 426 });
    }

    const url = new URL(request.url);
    const ticket = url.searchParams.get('ticket')?.trim() ?? '';
    if (ticket.length < 32 || ticket.length > 256) {
      return new Response('Invalid WebSocket ticket.', { status: 401 });
    }

    const now = Date.now();
    const ticketHash = await sha256Hex(ticket);
    const rows = this.ctx.storage.sql
      .exec<{ token_hash: string; expires_at: number }>(
        'SELECT token_hash, expires_at FROM ws_tickets WHERE ticket_hash = ? LIMIT 1',
        ticketHash,
      )
      .toArray();

    // Always consume ticket immediately (strict single-use)
    this.ctx.storage.sql.exec('DELETE FROM ws_tickets WHERE ticket_hash = ?', ticketHash);

    const row = rows[0];
    if (!row || Number(row.expires_at) <= now) {
      return new Response('WebSocket ticket is invalid or expired.', { status: 401 });
    }

    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    const tag = sessionSocketTag(row.token_hash);

    this.ctx.acceptWebSocket(server, [tag]);
    return new Response(null, { status: 101, webSocket: client });
  }

  public webSocketMessage(_ws: WebSocket, _message: string | ArrayBuffer): void {
    // Keepalive 'ping' -> 'pong' is answered at the edge via setWebSocketAutoResponse.
  }

  public webSocketClose(ws: WebSocket, code: number, reason: string): void {
    try {
      ws.close(code, reason);
    } catch {
      // Ignore already-closed socket
    }
  }

  public webSocketError(ws: WebSocket): void {
    try {
      ws.close(1011, 'WebSocket error');
    } catch {
      // Ignore
    }
  }
}
