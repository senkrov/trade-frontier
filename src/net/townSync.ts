import type {
  AccountRealtimeEvent,
  AccountSummary,
  AuthSessionResponse,
  TownActionRequest,
  TownState,
  TownSyncResponse,
} from '../core';
import {
  ApiClientError,
  TradeFrontierApiClient,
  clearStoredSession,
  loadStoredSession,
  saveStoredSession,
  type StoredSession,
} from './apiClient';
import { AccountEventStream } from './eventStream';

export type ConnectionStatus = 'ONLINE' | 'RECONNECTING' | 'SIGNED_OUT';

export interface TownSyncCallbacks {
  readonly onAuthoritativeState: (resp: TownSyncResponse, source: 'sync' | 'action') => void;
  readonly onRollback: (confirmedState: TownState, errorMessage: string) => void;
  readonly onConnectionChange: (status: ConnectionStatus) => void;
  readonly onSessionExpired: () => void;
  readonly onRealtimeEvent?: (event: AccountRealtimeEvent) => void;
}

interface QueuedMutation {
  readonly action: TownActionRequest;
  readonly resolve: (ok: boolean) => void;
}

const HEARTBEAT_INTERVAL_MS = 45_000;
const HEARTBEAT_INTERVAL_WS_OPEN_MS = 120_000;
const MIN_RESUME_SYNC_GAP_MS = 1_500;
const RECONNECT_BACKOFFS_MS = [3_000, 5_000, 10_000] as const;

const VERSION_GUARDED_ACTION_TYPES: ReadonlySet<TownActionRequest['type']> = new Set([
  'STOCK_PANTRY',
  'COMPOST_ITEM',
  'DISCARD_SEED',
  'CANCEL_WORKSHOP',
  'CLAIM_CHARTER_ORDER',
]);

/**
 * Always-online authoritative sync manager:
 * - Server-UTC clock calibration (never trusts raw device wall clock)
 * - Sequential FIFO optimistic action queue w/ cross-device `versionSeq` reconciliation
 * - 30s foreground heartbeat + resume syncs + exponential reconnect backoff
 */
export class TownSyncManager {
  public readonly api: TradeFrontierApiClient;
  private readonly callbacks: TownSyncCallbacks;
  private readonly eventStream: AccountEventStream;

  private signedIn = false;
  private connectionStatus: ConnectionStatus = 'SIGNED_OUT';
  private session: StoredSession | null = null;
  private lastConfirmedState: TownState | null = null;
  private versionSeq = 0;

  // Authoritative server clock calibration
  private serverOffsetMs = 0;
  private hasServerClock = false;
  private lastAuthNowMs = 0;

  // Sequential FIFO mutation queue
  private readonly queue: QueuedMutation[] = [];
  private processingQueue = false;
  private syncInFlight = false;
  private lastSyncCompletedAtMs = 0;
  /** Incremented on every enqueued mutation or session reset so stale in-flight syncNow() responses never clobber optimistic state. */
  private mutationEpoch = 0;
  /** Monotonic session epoch incremented on every login/logout so late in-flight responses from a prior account can never overwrite a new session. */
  private sessionEpoch = 0;

  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectAttempt = 0;

  constructor(callbacks: TownSyncCallbacks) {
    this.callbacks = callbacks;
    this.api = new TradeFrontierApiClient({
      onUnauthorized: () => {
        if (this.signedIn) {
          this.clearOnlineSession();
          this.callbacks.onSessionExpired();
        }
      },
    });
    this.eventStream = new AccountEventStream(this.api, {
      onEvent: (event) => {
        if (!this.signedIn) return;
        this.calibrateClock(event.serverNowMs);
        if (event.type === 'ACCOUNT_DELETED') {
          this.clearOnlineSession();
          this.callbacks.onSessionExpired();
          return;
        }
        this.callbacks.onRealtimeEvent?.(event);
      },
      onConnectionChange: () => {
        if (this.signedIn) {
          this.startHeartbeat();
        }
      },
    });
  }

  public get isOnlineMode(): boolean {
    return this.signedIn;
  }

  public get account(): AccountSummary | null {
    return this.session?.account ?? null;
  }

  public get currentVersionSeq(): number {
    return this.versionSeq;
  }

  public get status(): ConnectionStatus {
    return this.connectionStatus;
  }

  public get hasPendingMutations(): boolean {
    return this.processingQueue || this.queue.length > 0;
  }

  public calibrateClock(serverNowMs: number): void {
    const localNow = Date.now();
    this.serverOffsetMs = Math.floor(serverNowMs) - localNow;
    this.hasServerClock = true;
    this.lastAuthNowMs = Math.max(this.lastAuthNowMs, Math.floor(serverNowMs));
  }

  public getAuthoritativeNowMs(): number {
    if (!this.hasServerClock) {
      return Date.now();
    }
    const est = Date.now() + this.serverOffsetMs;
    if (est > this.lastAuthNowMs) {
      this.lastAuthNowMs = est;
    }
    return this.lastAuthNowMs;
  }

  public getStoredSessionSummary(): StoredSession | null {
    return loadStoredSession();
  }

  /**
   * Attempts to restore an existing stored Bearer session from the authoritative server.
   * Returns the `TownSyncResponse` on success, or `null` if no stored token / invalid token.
   * Throws `ApiClientError` with `isNetworkError === true` if offline so caller can display retry state.
   */
  public async tryRestoreStoredSession(): Promise<TownSyncResponse | null> {
    const stored = loadStoredSession();
    if (!stored) return null;

    const epoch = this.sessionEpoch;
    this.api.setToken(stored.token);
    try {
      const town = await this.api.syncTown({ timeoutMs: 8_000, maxRetries: 0 });
      if (epoch !== this.sessionEpoch) {
        return null;
      }
      this.activateOnlineSession(
        { token: stored.token, expiresAt: stored.expiresAt, account: town.account },
        town,
      );
      return town;
    } catch (err) {
      if (epoch !== this.sessionEpoch) {
        return null;
      }
      if (err instanceof ApiClientError && err.status === 401) {
        clearStoredSession();
        this.api.setToken(null);
        return null;
      }
      throw err;
    }
  }

  public applyAuthResponse(
    auth: AuthSessionResponse,
    townOverride?: TownSyncResponse,
  ): void {
    const town = townOverride ?? auth.town;
    if (!town) {
      throw new Error('Missing town payload for auth session activation.');
    }
    const sess: StoredSession = {
      token: auth.token,
      expiresAt: auth.expiresAt,
      account: auth.account,
    };
    this.activateOnlineSession(sess, town);
  }

  /**
   * Completes a two-step login (`includeTown: false`): persists the Bearer token
   * immediately, fetches `GET /api/town` in its own Worker CPU budget, and then
   * activates the online session. Also handles legacy responses that already carry `town`.
   */
  public async completeAuthSession(auth: AuthSessionResponse): Promise<TownSyncResponse> {
    const sess: StoredSession = {
      token: auth.token,
      expiresAt: auth.expiresAt,
      account: auth.account,
    };
    if (auth.town) {
      this.activateOnlineSession(sess, auth.town);
      return auth.town;
    }

    const epoch = this.sessionEpoch;
    saveStoredSession(sess);
    this.api.setToken(sess.token);
    const town = await this.api.syncTown({ timeoutMs: 8_000, maxRetries: 0 });
    if (epoch !== this.sessionEpoch) {
      return town;
    }
    this.activateOnlineSession(
      { token: sess.token, expiresAt: sess.expiresAt, account: town.account },
      town,
    );
    return town;
  }

  private rejectQueuedMutations(): void {
    while (this.queue.length > 0) {
      this.queue.shift()!.resolve(false);
    }
  }

  private withGuardVersionIfNeeded(
    action: TownActionRequest,
    versionBefore: number,
  ): TownActionRequest {
    if (
      action.expectedVersionSeq !== undefined ||
      versionBefore <= 0 ||
      !VERSION_GUARDED_ACTION_TYPES.has(action.type)
    ) {
      return action;
    }
    return {
      ...action,
      expectedVersionSeq: versionBefore,
    };
  }

  private activateOnlineSession(sess: StoredSession, town: TownSyncResponse): void {
    this.sessionEpoch += 1;
    this.stopTimers();
    this.rejectQueuedMutations();
    this.processingQueue = false;
    this.syncInFlight = false;
    this.mutationEpoch += 1;
    this.lastConfirmedState = null;
    this.versionSeq = 0;
    this.lastAuthNowMs = 0;
    this.session = sess;
    this.signedIn = true;
    saveStoredSession(sess);
    this.api.setToken(sess.token);
    this.acceptTownSyncPayload(town);
    this.setConnectionStatus('ONLINE');
    this.startHeartbeat();
    try {
      this.eventStream.start();
    } catch {
      // Realtime WebSocket failures must never block session activation
    }
  }

  public ensureRealtimeConnected(): void {
    if (this.signedIn) {
      this.eventStream.ensureConnected();
    }
  }

  public async logout(): Promise<void> {
    const epoch = this.sessionEpoch;
    if (this.signedIn && this.api.getToken()) {
      try {
        await this.api.logout();
      } catch {
        // Proceed with local token cleanup even if server is unreachable
      }
    }
    if (epoch === this.sessionEpoch) {
      this.clearOnlineSession();
    }
  }

  public async deleteAccount(confirmName: string): Promise<void> {
    const epoch = this.sessionEpoch;
    await this.api.deleteAccount(confirmName);
    if (epoch === this.sessionEpoch) {
      this.clearOnlineSession();
    }
  }

  public clearOnlineSession(): void {
    this.sessionEpoch += 1;
    this.eventStream.stop();
    this.stopTimers();
    this.rejectQueuedMutations();
    this.processingQueue = false;
    this.syncInFlight = false;
    this.mutationEpoch += 1;
    clearStoredSession();
    this.session = null;
    this.signedIn = false;
    this.lastConfirmedState = null;
    this.versionSeq = 0;
    this.hasServerClock = false;
    this.lastAuthNowMs = 0;
    this.api.setToken(null);
    this.setConnectionStatus('SIGNED_OUT');
  }

  public reconcileExternalTownSync(resp: TownSyncResponse): void {
    if (!this.acceptTownSyncPayload(resp)) return;
    this.setConnectionStatus('ONLINE');
    this.callbacks.onAuthoritativeState(resp, 'sync');
  }

  public async waitForIdleQueue(maxWaitMs = 2_000): Promise<void> {
    if (!this.hasPendingMutations) return;
    const deadline = Date.now() + Math.max(0, maxWaitMs);
    while (this.hasPendingMutations && Date.now() < deadline) {
      await new Promise<void>((r) => setTimeout(r, 40));
    }
  }

  /**
   * Queues one of the 15 authoritative `TownActionRequest` mutations sequentially to
   * `POST /api/town/action`. Resolves `true` if committed, `false` if rejected/rolled back.
   */
  public enqueueAction(action: TownActionRequest): Promise<boolean> {
    if (!this.signedIn) {
      return Promise.resolve(false);
    }
    this.mutationEpoch += 1;
    return new Promise<boolean>((resolve) => {
      this.queue.push({ action, resolve });
      if (!this.processingQueue) {
        void this.drainQueue();
      }
    });
  }

  private async drainQueue(): Promise<void> {
    if (this.processingQueue) return;
    this.processingQueue = true;
    const epoch = this.sessionEpoch;

    try {
      while (this.queue.length > 0 && this.signedIn && epoch === this.sessionEpoch) {
        const item = this.queue.shift()!;
        const versionBefore = this.versionSeq;
        const actionToSend = this.withGuardVersionIfNeeded(item.action, versionBefore);
        try {
          const resp = await this.api.executeTownAction(actionToSend);
          if (epoch !== this.sessionEpoch || !this.signedIn) {
            item.resolve(false);
            return;
          }
          const accepted = this.acceptTownSyncPayload(resp);
          this.setConnectionStatus('ONLINE');
          if (accepted && this.queue.length === 0) {
            this.callbacks.onAuthoritativeState(resp, 'action');
          }
          item.resolve(true);
        } catch (err) {
          if (epoch !== this.sessionEpoch || !this.signedIn) {
            item.resolve(false);
            return;
          }
          let apiErr =
            err instanceof ApiClientError
              ? err
              : new ApiClientError(
                  0,
                  'UNKNOWN_ERROR',
                  err instanceof Error && err.message ? err.message : 'Action failed.',
                  { isNetworkError: false, isTransientError: false },
                );

          // Safe transient recovery (e.g., Cloudflare edge 502/503/504 or brief timeout):
          // Reconcile versionSeq first so we NEVER double-apply an action that already committed,
          // and retry once cleanly if the server never received it.
          if (apiErr.isTransientError && apiErr.status !== 401 && this.signedIn) {
            await new Promise<void>((r) => setTimeout(r, 350));
            if (epoch !== this.sessionEpoch || !this.signedIn) {
              item.resolve(false);
              return;
            }
            try {
              const fresh = await this.api.syncTown();
              if (epoch !== this.sessionEpoch || !this.signedIn) {
                item.resolve(false);
                return;
              }
              this.lastSyncCompletedAtMs = Date.now();
              if (fresh.versionSeq > versionBefore) {
                const acceptedFresh = this.acceptTownSyncPayload(fresh);
                this.setConnectionStatus('ONLINE');
                if (acceptedFresh && this.queue.length === 0) {
                  this.callbacks.onAuthoritativeState(fresh, 'sync');
                }
                item.resolve(true);
                continue;
              }
              const retryResp = await this.api.executeTownAction(actionToSend);
              if (epoch !== this.sessionEpoch || !this.signedIn) {
                item.resolve(false);
                return;
              }
              const acceptedRetry = this.acceptTownSyncPayload(retryResp);
              this.setConnectionStatus('ONLINE');
              if (acceptedRetry && this.queue.length === 0) {
                this.callbacks.onAuthoritativeState(retryResp, 'action');
              }
              item.resolve(true);
              continue;
            } catch (retryErr) {
              if (epoch !== this.sessionEpoch || !this.signedIn) {
                item.resolve(false);
                return;
              }
              if (retryErr instanceof ApiClientError) {
                apiErr = retryErr;
              }
            }
          }

          if (apiErr.isNetworkError || apiErr.isTransientError) {
            this.markReconnecting();
          }

          this.rejectQueuedMutations();

          let reconciledConflict = false;
          if (!apiErr.isNetworkError && !apiErr.isTransientError && apiErr.status !== 401) {
            try {
              const fresh = await this.api.syncTown();
              if (epoch !== this.sessionEpoch || !this.signedIn) {
                item.resolve(false);
                return;
              }
              this.lastSyncCompletedAtMs = Date.now();
              const acceptedFresh = this.acceptTownSyncPayload(fresh);
              this.setConnectionStatus('ONLINE');
              // Only silent-reconcile genuine 409 VERSION_CONFLICT; on 400/403 rejections
              // ALWAYS invoke onRollback with apiErr.message so the player sees why it failed.
              if (acceptedFresh && apiErr.status === 409) {
                reconciledConflict = true;
                this.callbacks.onAuthoritativeState(fresh, 'sync');
              }
            } catch (syncErr) {
              if (epoch !== this.sessionEpoch || !this.signedIn) {
                item.resolve(false);
                return;
              }
              if (
                syncErr instanceof ApiClientError &&
                (syncErr.isNetworkError || syncErr.isTransientError)
              ) {
                this.markReconnecting();
              }
            }
          }

          if (epoch !== this.sessionEpoch || !this.signedIn) {
            item.resolve(false);
            return;
          }

          if (!reconciledConflict && this.lastConfirmedState) {
            this.callbacks.onRollback(this.lastConfirmedState, apiErr.message);
          }
          item.resolve(false);
        }
      }
    } finally {
      if (epoch === this.sessionEpoch) {
        this.processingQueue = false;
      }
    }
  }

  public async syncNow(force = false): Promise<TownSyncResponse | null> {
    if (!this.signedIn) return null;
    if (this.syncInFlight || this.processingQueue || this.queue.length > 0) return null;
    const now = Date.now();
    if (!force && now - this.lastSyncCompletedAtMs < MIN_RESUME_SYNC_GAP_MS) {
      return null;
    }

    const epoch = this.sessionEpoch;
    const startEpoch = this.mutationEpoch;
    this.syncInFlight = true;
    try {
      const resp = await this.api.syncTown();
      if (epoch !== this.sessionEpoch) {
        return null;
      }
      this.lastSyncCompletedAtMs = Date.now();
      // If any local mutation was enqueued or is in-flight while GET /api/town was in transit,
      // discard this stale snapshot so it can NEVER overwrite optimistic placements or moves.
      if (
        !this.signedIn ||
        this.mutationEpoch !== startEpoch ||
        this.processingQueue ||
        this.queue.length > 0
      ) {
        return null;
      }
      const accepted = this.acceptTownSyncPayload(resp);
      this.setConnectionStatus('ONLINE');
      if (accepted) {
        this.callbacks.onAuthoritativeState(resp, 'sync');
      }
      return resp;
    } catch (err) {
      if (epoch !== this.sessionEpoch) {
        return null;
      }
      if (
        err instanceof ApiClientError &&
        (err.isNetworkError || err.isTransientError)
      ) {
        this.markReconnecting();
      }
      return null;
    } finally {
      if (epoch === this.sessionEpoch) {
        this.syncInFlight = false;
      }
    }
  }

  private acceptTownSyncPayload(resp: TownSyncResponse): boolean {
    if (this.lastConfirmedState !== null && resp.versionSeq < this.versionSeq) {
      return false;
    }
    this.calibrateClock(resp.serverNowMs);
    this.lastConfirmedState = resp.state;
    this.versionSeq = resp.versionSeq;
    if (this.session) {
      this.session = { ...this.session, account: resp.account };
      saveStoredSession(this.session);
    }
    return true;
  }

  private setConnectionStatus(next: ConnectionStatus): void {
    if (next === 'ONLINE') {
      this.reconnectAttempt = 0;
      if (this.reconnectTimer) {
        clearTimeout(this.reconnectTimer);
        this.reconnectTimer = null;
      }
    }
    if (this.connectionStatus !== next) {
      this.connectionStatus = next;
      this.callbacks.onConnectionChange(next);
    }
  }

  private markReconnecting(): void {
    if (!this.signedIn) return;
    this.setConnectionStatus('RECONNECTING');
    if (this.reconnectTimer) return;
    const delay =
      RECONNECT_BACKOFFS_MS[Math.min(this.reconnectAttempt, RECONNECT_BACKOFFS_MS.length - 1)]!;
    this.reconnectAttempt += 1;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (this.signedIn) {
        void this.syncNow(true);
      }
    }, delay);
  }

  private startHeartbeat(): void {
    if (this.heartbeatTimer) clearInterval(this.heartbeatTimer);
    const intervalMs = this.eventStream.isConnected
      ? HEARTBEAT_INTERVAL_WS_OPEN_MS
      : HEARTBEAT_INTERVAL_MS;
    this.heartbeatTimer = setInterval(() => {
      if (
        this.signedIn &&
        typeof document !== 'undefined' &&
        document.visibilityState === 'visible'
      ) {
        void this.syncNow(false);
      }
    }, intervalMs);
  }

  private stopTimers(): void {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.reconnectAttempt = 0;
  }

  public dispose(): void {
    this.eventStream.stop();
    this.stopTimers();
  }
}
