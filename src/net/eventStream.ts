import type { AccountRealtimeEvent } from '../core';
import { ApiClientError, type TradeFrontierApiClient } from './apiClient';

const PING_INTERVAL_MS = 45_000;
const RECONNECT_BACKOFFS_MS = [1_500, 3_000, 6_000, 12_000, 20_000] as const;

export interface AccountEventStreamCallbacks {
  readonly onEvent: (event: AccountRealtimeEvent) => void;
  readonly onConnectionChange?: (connected: boolean) => void;
}

/**
 * Persistent Hibernating-WebSocket client for instant server push notifications
 * (friend requests, acceptances, removals, trade settlements, and cross-device sync).
 *
 * - Authenticates via short-lived single-use tickets (`POST /api/events/ticket`).
 * - Sends `'ping'` every 45s (answered at the Cloudflare edge without waking the DO).
 * - Automatically reconnects with exponential backoff and wakes immediately on
 *   foreground/network recovery; fails quietly if WebSockets are unavailable.
 */
export class AccountEventStream {
  private readonly api: TradeFrontierApiClient;
  private readonly callbacks: AccountEventStreamCallbacks;

  private active = false;
  private connecting = false;
  private ws: WebSocket | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectAttempt = 0;
  private connectSeq = 0;

  constructor(api: TradeFrontierApiClient, callbacks: AccountEventStreamCallbacks) {
    this.api = api;
    this.callbacks = callbacks;
  }

  public get isConnected(): boolean {
    return this.ws !== null && this.ws.readyState === WebSocket.OPEN;
  }

  public start(): void {
    if (this.active) return;
    if (typeof WebSocket === 'undefined') return;
    this.active = true;
    this.reconnectAttempt = 0;
    void this.connect();
  }

  public ensureConnected(): void {
    if (!this.active || typeof WebSocket === 'undefined') return;
    if (this.ws && this.ws.readyState === WebSocket.OPEN) return;
    if (this.connecting) return;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.reconnectAttempt = 0;
    void this.connect();
  }

  public stop(): void {
    this.active = false;
    this.connecting = false;
    this.connectSeq += 1;
    this.clearTimers();
    if (this.ws) {
      const sock = this.ws;
      this.ws = null;
      this.callbacks.onConnectionChange?.(false);
      try {
        sock.onopen = null;
        sock.onmessage = null;
        sock.onerror = null;
        sock.onclose = null;
        sock.close(1000, 'Signed out');
      } catch {
        // Ignore close errors
      }
    }
  }

  private async connect(): Promise<void> {
    if (!this.active || this.connecting || typeof WebSocket === 'undefined') return;
    if (!this.api.getToken()) return;

    const seq = ++this.connectSeq;
    this.connecting = true;
    try {
      const issued = await this.api.requestEventTicket();
      if (!this.active || seq !== this.connectSeq) return;
      if (!issued.ticket || !issued.accountId) {
        this.connecting = false;
        return;
      }

      const wsUrl = this.api.resolveEventsWsUrl(issued.accountId, issued.ticket);
      const sock = new WebSocket(wsUrl);
      this.ws = sock;

      sock.onopen = () => {
        if (!this.active || sock !== this.ws) {
          try {
            sock.close(1000);
          } catch {
            // Ignore
          }
          return;
        }
        this.connecting = false;
        this.reconnectAttempt = 0;
        this.startPingLoop();
        this.callbacks.onConnectionChange?.(true);
      };

      sock.onmessage = (ev) => {
        if (!this.active || sock !== this.ws) return;
        const raw = typeof ev.data === 'string' ? ev.data : '';
        if (!raw || raw === 'pong') return;
        try {
          const parsed = JSON.parse(raw) as AccountRealtimeEvent;
          if (parsed && typeof parsed === 'object' && typeof parsed.type === 'string') {
            this.callbacks.onEvent(parsed);
          }
        } catch {
          // Ignore malformed frames cleanly
        }
      };

      sock.onerror = () => {
        // Let onclose drive reconnect backoff cleanly without noisy logs
      };

      sock.onclose = (ev) => {
        if (sock !== this.ws) return;
        this.ws = null;
        this.connecting = false;
        this.clearPingTimer();
        this.callbacks.onConnectionChange?.(false);
        if (
          this.active &&
          ev.reason !== 'Logged out' &&
          ev.reason !== 'Account deleted'
        ) {
          this.scheduleReconnect();
        }
      };
    } catch (err) {
      if (seq !== this.connectSeq) return;
      this.connecting = false;
      if (!this.active) return;
      // Stop quietly if unauthorized or if endpoint isn't enabled (e.g. offline test fixture)
      if (
        err instanceof ApiClientError &&
        (err.status === 401 || err.status === 404 || err.status === 503)
      ) {
        return;
      }
      this.scheduleReconnect();
    }
  }

  private startPingLoop(): void {
    this.clearPingTimer();
    this.pingTimer = setInterval(() => {
      if (!this.active || !this.ws || this.ws.readyState !== WebSocket.OPEN) return;
      try {
        this.ws.send('ping');
      } catch {
        // onclose will schedule reconnect
      }
    }, PING_INTERVAL_MS);
  }

  private scheduleReconnect(): void {
    if (!this.active || this.reconnectTimer) return;
    const delay =
      RECONNECT_BACKOFFS_MS[Math.min(this.reconnectAttempt, RECONNECT_BACKOFFS_MS.length - 1)]!;
    this.reconnectAttempt += 1;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (this.active) {
        void this.connect();
      }
    }, delay);
  }

  private clearPingTimer(): void {
    if (this.pingTimer) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  private clearTimers(): void {
    this.clearPingTimer();
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }
}
