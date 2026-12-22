import {
  TRADE_FRONTIER_VERSION,
  type AcceptTradeOfferRequest,
  type AcceptTradeOfferResponse,
  type AccountStatsResponse,
  type AccountSummary,
  type AckSocialAlertsResponse,
  type ApiErrorResponse,
  type AuthLoginRequest,
  type AuthLogoutResponse,
  type AuthMeResponse,
  type AuthRegisterRequest,
  type AuthResponse,
  type AuthSessionResponse,
  type CancelTradeOfferResponse,
  type CreateTradeOfferRequest,
  type CreateTradeOfferResponse,
  type DeleteAccountRequest,
  type DeleteAccountResponse,
  type EventTicketResponse,
  type HealthResponse,
  type MayorNameCheckResponse,
  type MayorsListResponse,
  type PinMayorRequest,
  type PinMayorResponse,
  type RequestableItemId,
  type SendNeighborCareRequest,
  type SendNeighborCareResponse,
  type SetLookingForRequest,
  type SetLookingForResponse,
  type SubmitFeedbackRequest,
  type SubmitFeedbackResponse,
  type TownActionRequest,
  type TownSyncResponse,
  type TradeOffersListResponse,
  type VisitedTownSnapshot,
} from '../core';

function detectClientPlatform(): 'android' | 'web' {
  if (typeof window === 'undefined') return 'web';
  const cap = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
  if (cap && typeof cap.isNativePlatform === 'function' && cap.isNativePlatform()) {
    return 'android';
  }
  const proto = window.location?.protocol?.toLowerCase() ?? '';
  if (proto === 'capacitor:') return 'android';
  return 'web';
}

export const PROD_API_BASE_URL = 'https://tf.senkrov.com/api';
const SESSION_STORAGE_KEY = 'trade_frontier_session_v3';
const DEFAULT_REQUEST_TIMEOUT_MS = 8_000;

export interface StoredSession {
  readonly token: string;
  readonly expiresAt: number;
  readonly account: AccountSummary;
}

const TRANSIENT_GATEWAY_STATUSES = new Set([502, 503, 504]);
const GET_RETRY_DELAYS_MS = [250, 700] as const;

export function isTransientHttpStatus(status: number): boolean {
  return status === 0 || TRANSIENT_GATEWAY_STATUSES.has(status);
}

export class ApiClientError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly isNetworkError: boolean;
  public readonly isTransientError: boolean;
  public readonly retryAfterSec?: number;

  constructor(
    status: number,
    code: string,
    message: string,
    opts?: {
      readonly isNetworkError?: boolean;
      readonly isTransientError?: boolean;
      readonly retryAfterSec?: number;
    },
  ) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
    this.isNetworkError = opts?.isNetworkError ?? status === 0;
    this.isTransientError =
      opts?.isTransientError ?? (this.isNetworkError || isTransientHttpStatus(status));
    this.retryAfterSec = opts?.retryAfterSec;
  }
}

/**
 * Resolves the authoritative API base URL:
 * - Explicit `VITE_API_BASE_URL` env override wins when present.
 * - Same-origin `/api` when hosted on `tf.senkrov.com`.
 * - `https://tf.senkrov.com/api` on `localhost:5173`, Capacitor WebView, or any other origin.
 */
export function resolveApiBaseUrl(): string {
  const envUrl = (import.meta as unknown as { env?: Record<string, string | undefined> }).env
    ?.VITE_API_BASE_URL;
  if (typeof envUrl === 'string' && envUrl.trim().length > 0) {
    return envUrl.trim().replace(/\/+$/, '');
  }
  if (detectClientPlatform() === 'android') {
    return PROD_API_BASE_URL;
  }
  if (typeof window !== 'undefined' && window.location) {
    const host = window.location.hostname.toLowerCase();
    const proto = window.location.protocol.toLowerCase();
    if (host === 'tf.senkrov.com' && (proto === 'https:' || proto === 'http:')) {
      return '/api';
    }
  }
  return PROD_API_BASE_URL;
}

export function loadStoredSession(): StoredSession | null {
  try {
    const raw = globalThis.localStorage?.getItem(SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredSession>;
    if (
      typeof parsed.token !== 'string' ||
      parsed.token.length < 16 ||
      typeof parsed.expiresAt !== 'number' ||
      !parsed.account ||
      typeof parsed.account.id !== 'string' ||
      typeof parsed.account.mayorName !== 'string'
    ) {
      return null;
    }
    return {
      token: parsed.token,
      expiresAt: parsed.expiresAt,
      account: parsed.account,
    };
  } catch {
    return null;
  }
}

export function saveStoredSession(session: StoredSession): void {
  try {
    globalThis.localStorage?.setItem(SESSION_STORAGE_KEY, JSON.stringify(session));
  } catch {
    // Ignore storage privacy restrictions gracefully
  }
}

export function clearStoredSession(): void {
  try {
    globalThis.localStorage?.removeItem(SESSION_STORAGE_KEY);
  } catch {
    // Ignore
  }
}

export interface ApiClientOptions {
  readonly baseUrl?: string;
  readonly onUnauthorized?: () => void;
}

export class TradeFrontierApiClient {
  public readonly baseUrl: string;
  private token: string | null = null;
  private readonly onUnauthorized?: () => void;

  constructor(options: ApiClientOptions = {}) {
    this.baseUrl = (options.baseUrl ?? resolveApiBaseUrl()).replace(/\/+$/, '');
    this.onUnauthorized = options.onUnauthorized;
  }

  public setToken(token: string | null): void {
    this.token = token;
  }

  public getToken(): string | null {
    return this.token;
  }

  private async requestJson<T>(
    method: 'GET' | 'POST' | 'PUT',
    path: string,
    opts: {
      readonly body?: unknown;
      readonly auth?: boolean;
      readonly timeoutMs?: number;
      readonly maxRetries?: number;
    } = {},
  ): Promise<T> {
    const useAuth = opts.auth ?? true;
    const requestToken = useAuth ? this.token : null;
    const headers: Record<string, string> = {
      Accept: 'application/json',
      'X-TF-Platform': detectClientPlatform(),
      'X-TF-App-Version': TRADE_FRONTIER_VERSION,
    };
    if (useAuth && requestToken) {
      headers.Authorization = `Bearer ${requestToken}`;
    }
    let bodyStr: string | undefined;
    if (opts.body !== undefined) {
      headers['Content-Type'] = 'application/json';
      bodyStr = JSON.stringify(opts.body);
    }

    const maxRetries =
      opts.maxRetries !== undefined
        ? Math.max(0, Math.min(GET_RETRY_DELAYS_MS.length, Math.floor(opts.maxRetries)))
        : method === 'GET'
          ? GET_RETRY_DELAYS_MS.length
          : 0;

    for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
      const controller = new AbortController();
      const timer = setTimeout(
        () => controller.abort(),
        opts.timeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS,
      );

      let res: Response;
      try {
        res = await fetch(`${this.baseUrl}${path}`, {
          method,
          headers,
          body: bodyStr,
          signal: controller.signal,
          cache: 'no-store',
        });
      } catch (err) {
        clearTimeout(timer);
        const aborted = err instanceof Error && err.name === 'AbortError';
        const netErr = new ApiClientError(
          0,
          aborted ? 'REQUEST_TIMEOUT' : 'NETWORK_ERROR',
          aborted
            ? 'Server request timed out. Please try again.'
            : 'Unable to reach Trade Frontier server.',
          { isNetworkError: true, isTransientError: true },
        );
        if (attempt < maxRetries) {
          await new Promise<void>((r) => setTimeout(r, GET_RETRY_DELAYS_MS[attempt]!));
          continue;
        }
        throw netErr;
      } finally {
        clearTimeout(timer);
      }

      let parsed: unknown = null;
      try {
        parsed = await res.json();
      } catch {
        parsed = null;
      }

      if (!res.ok) {
        const errBody = parsed as Partial<ApiErrorResponse> | null;
        const code = typeof errBody?.code === 'string' ? errBody.code : `HTTP_${res.status}`;
        const transient = isTransientHttpStatus(res.status);
        const message =
          typeof errBody?.message === 'string'
            ? errBody.message
            : transient || res.status >= 500
              ? 'Temporary server hiccup — please try again.'
              : `Server returned HTTP ${res.status}.`;
        const retryHeader = res.headers.get('Retry-After');
        const retryAfterSec = retryHeader ? Number(retryHeader) : undefined;

        if (
          res.status === 401 &&
          useAuth &&
          requestToken === this.token &&
          this.onUnauthorized
        ) {
          this.onUnauthorized();
        }

        if (transient && attempt < maxRetries) {
          await new Promise<void>((r) => setTimeout(r, GET_RETRY_DELAYS_MS[attempt]!));
          continue;
        }

        throw new ApiClientError(res.status, code, message, {
          isNetworkError: false,
          isTransientError: transient,
          retryAfterSec: Number.isFinite(retryAfterSec) ? retryAfterSec : undefined,
        });
      }

      return parsed as T;
    }

    throw new ApiClientError(0, 'NETWORK_ERROR', 'Unable to reach Trade Frontier server.', {
      isNetworkError: true,
      isTransientError: true,
    });
  }

  // Health & Auth
  public health(): Promise<HealthResponse> {
    return this.requestJson<HealthResponse>('GET', '/health', { auth: false, timeoutMs: 8_000 });
  }

  public checkMayorName(mayorName: string): Promise<MayorNameCheckResponse> {
    return this.requestJson<MayorNameCheckResponse>(
      'GET',
      `/auth/check-mayor-name?mayorName=${encodeURIComponent(mayorName)}`,
      { auth: false, timeoutMs: 8_000 },
    );
  }

  public register(payload: AuthRegisterRequest): Promise<AuthResponse> {
    return this.requestJson<AuthResponse>('POST', '/auth/register', {
      body: payload,
      auth: false,
      timeoutMs: 8_000,
    });
  }

  public login(payload: AuthLoginRequest): Promise<AuthSessionResponse> {
    return this.requestJson<AuthSessionResponse>('POST', '/auth/login', {
      body: payload,
      auth: false,
      timeoutMs: 8_000,
    });
  }

  public logout(): Promise<AuthLogoutResponse> {
    return this.requestJson<AuthLogoutResponse>('POST', '/auth/logout', {
      auth: true,
      timeoutMs: 8_000,
    });
  }

  public me(): Promise<AuthMeResponse> {
    return this.requestJson<AuthMeResponse>('GET', '/auth/me', {
      auth: true,
      timeoutMs: 8_000,
      maxRetries: 0,
    });
  }

  public deleteAccount(confirmName: string): Promise<DeleteAccountResponse> {
    const payload: DeleteAccountRequest = { confirmName };
    return this.requestJson<DeleteAccountResponse>('POST', '/account/delete', {
      body: payload,
      auth: true,
    });
  }

  // Authoritative Town Sync & Actions
  public syncTown(opts?: {
    readonly timeoutMs?: number;
    readonly maxRetries?: number;
  }): Promise<TownSyncResponse> {
    return this.requestJson<TownSyncResponse>('GET', '/town', {
      auth: true,
      timeoutMs: opts?.timeoutMs,
      maxRetries: opts?.maxRetries,
    });
  }

  public executeTownAction(action: TownActionRequest): Promise<TownSyncResponse> {
    return this.requestJson<TownSyncResponse>('POST', '/town/action', {
      body: action,
      auth: true,
    });
  }

  // Mayors Directory, Pinning & Open Read-Only Visiting (TH1+)
  public listMayors(query?: string): Promise<MayorsListResponse> {
    const trimmed = query?.trim() ?? '';
    const qs = trimmed ? `?q=${encodeURIComponent(trimmed)}` : '';
    return this.requestJson<MayorsListResponse>('GET', `/mayors${qs}`, { auth: true });
  }

  public setMayorPin(payload: PinMayorRequest): Promise<PinMayorResponse> {
    return this.requestJson<PinMayorResponse>('POST', '/mayors/pin', {
      body: payload,
      auth: true,
    });
  }

  public visitMayorTown(accountId: string): Promise<VisitedTownSnapshot> {
    return this.requestJson<VisitedTownSnapshot>(
      'GET',
      `/mayors/${encodeURIComponent(accountId)}/town`,
      { auth: true },
    );
  }

  public setLookingFor(itemId: RequestableItemId | null): Promise<SetLookingForResponse> {
    const payload: SetLookingForRequest = { itemId };
    return this.requestJson<SetLookingForResponse>('PUT', '/mayors/looking-for', {
      body: payload,
      auth: true,
    });
  }

  public sendNeighborCare(
    accountId: string,
    payload: SendNeighborCareRequest,
  ): Promise<SendNeighborCareResponse> {
    return this.requestJson<SendNeighborCareResponse>(
      'POST',
      `/mayors/${encodeURIComponent(accountId)}/care`,
      {
        body: payload,
        auth: true,
      },
    );
  }

  public ackSocialAlerts(): Promise<AckSocialAlertsResponse> {
    return this.requestJson<AckSocialAlertsResponse>('POST', '/mayors/alerts/ack', {
      body: {},
      auth: true,
    });
  }

  // Background Personal Account Statistics
  public getAccountStats(): Promise<AccountStatsResponse> {
    return this.requestJson<AccountStatsResponse>('GET', '/account/stats', { auth: true });
  }

  // Fixed-Rate Open Barter Exchange (TH2+, direct storage settlement)
  public listExchangeOffers(): Promise<TradeOffersListResponse> {
    return this.requestJson<TradeOffersListResponse>('GET', '/exchange/offers', { auth: true });
  }

  public createExchangeOffer(
    payload: CreateTradeOfferRequest,
  ): Promise<CreateTradeOfferResponse> {
    return this.requestJson<CreateTradeOfferResponse>('POST', '/exchange/offers', {
      body: payload,
      auth: true,
    });
  }

  public acceptExchangeOffer(
    offerId: string,
    offerQty?: number,
  ): Promise<AcceptTradeOfferResponse> {
    const body: AcceptTradeOfferRequest | undefined =
      offerQty !== undefined ? { offerQty } : undefined;
    return this.requestJson<AcceptTradeOfferResponse>(
      'POST',
      `/exchange/offers/${encodeURIComponent(offerId)}/accept`,
      { ...(body ? { body } : {}), auth: true },
    );
  }

  public cancelExchangeOffer(offerId: string): Promise<CancelTradeOfferResponse> {
    return this.requestJson<CancelTradeOfferResponse>(
      'POST',
      `/exchange/offers/${encodeURIComponent(offerId)}/cancel`,
      { auth: true },
    );
  }

  // Playtester Feedback submission (private D1 storage for dev triage)
  public submitFeedback(payload: SubmitFeedbackRequest): Promise<SubmitFeedbackResponse> {
    return this.requestJson<SubmitFeedbackResponse>('POST', '/feedback', {
      body: payload,
      auth: true,
      timeoutMs: 25_000,
    });
  }

  // Real-time WebSocket event stream ticket & URL helper
  public requestEventTicket(): Promise<EventTicketResponse> {
    return this.requestJson<EventTicketResponse>('POST', '/events/ticket', {
      auth: true,
      timeoutMs: 8_000,
    });
  }

  public resolveEventsWsUrl(accountId: string, ticket: string): string {
    const qs = `accountId=${encodeURIComponent(accountId)}&ticket=${encodeURIComponent(ticket)}`;
    if (this.baseUrl.startsWith('https://')) {
      return `wss://${this.baseUrl.slice('https://'.length)}/events/ws?${qs}`;
    }
    if (this.baseUrl.startsWith('http://')) {
      return `ws://${this.baseUrl.slice('http://'.length)}/events/ws?${qs}`;
    }
    if (detectClientPlatform() === 'android') {
      return `wss://tf.senkrov.com/api/events/ws?${qs}`;
    }
    if (typeof window !== 'undefined' && window.location) {
      const wsProto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      return `${wsProto}//${window.location.host}${this.baseUrl}/events/ws?${qs}`;
    }
    return `wss://tf.senkrov.com/api/events/ws?${qs}`;
  }
}
