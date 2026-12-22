import {
  TRADE_FRONTIER_VERSION,
  type EventTicketResponse,
  type HealthResponse,
} from '../../src/core/apiTypes';
import { handleGetAccountStats, touchPresence } from './accountStats';
import {
  authenticateRequest,
  handleAuthMe,
  handleCheckMayorName,
  handleDeleteAccount,
  handleLogin,
  handleLogout,
  handleRegister,
} from './auth';
import {
  broadcastAndDisconnectAllAccountSessions,
  disconnectAccountSession,
  emitAccountEvent,
  sessionSocketTag,
} from './eventBus';
import {
  handleAcceptExchangeOffer,
  handleCancelExchangeOffer,
  handleCreateExchangeOffer,
  handleListExchangeOffers,
} from './exchange';
import { handleSubmitFeedback, MAX_FEEDBACK_JSON_BYTES } from './feedback';
import {
  HttpError,
  errorResponse,
  extractClientMeta,
  getClientIp,
  isRecord,
  jsonResponse,
  preflightResponse,
  readJsonBody,
  townSyncJsonResponse,
  withTownJsonResponse,
} from './http';
import {
  handleListMayors,
  handleSendNeighborCare,
  handleSetLookingFor,
  handleSetMayorPin,
  handleVisitMayorTown,
} from './mayors';
import { handleAckSocialAlerts } from './socialAlerts';
import {
  executeDevTownMutation,
  executeTownAction,
  syncTown,
} from './townService';
import type { Env, WorkerRuntimeOptions } from './types';

function matchPath(pathname: string, pattern: RegExp): RegExpMatchArray | null {
  return pathname.match(pattern);
}

const MAX_OPTIONAL_JSON_BODY_BYTES = 65_536;

async function readOptionalJsonBody<T = Record<string, unknown>>(
  request: Request,
): Promise<T | undefined> {
  const contentLengthHeader = request.headers.get('Content-Length');
  if (contentLengthHeader !== null) {
    const declared = Number(contentLengthHeader);
    if (Number.isFinite(declared) && declared > MAX_OPTIONAL_JSON_BODY_BYTES) {
      throw new HttpError(413, 'PAYLOAD_TOO_LARGE', 'Request body is too large.');
    }
    if (declared === 0) {
      return undefined;
    }
  }

  if (!request.body) {
    return undefined;
  }

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      totalBytes += value.byteLength;
      if (totalBytes > MAX_OPTIONAL_JSON_BODY_BYTES) {
        await reader.cancel();
        throw new HttpError(413, 'PAYLOAD_TOO_LARGE', 'Request body is too large.');
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  if (totalBytes === 0) {
    return undefined;
  }

  const merged = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }

  const rawText = new TextDecoder().decode(merged).trim();
  if (!rawText) {
    return undefined;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new HttpError(400, 'INVALID_JSON', 'Request body must be valid JSON.');
  }

  if (!isRecord(parsed)) {
    throw new HttpError(400, 'INVALID_JSON', 'Request body must be a JSON object.');
  }

  return parsed as T;
}

function safeDecodePathParam(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    throw new HttpError(400, 'INVALID_PATH_PARAM', 'Malformed URL parameter.');
  }
}

const ANDROID_ASSET_LINKS = [
  {
    relation: [
      'delegate_permission/common.handle_all_urls',
      'delegate_permission/common.get_login_creds',
    ],
    target: {
      namespace: 'web',
      site: 'https://tf.senkrov.com',
    },
  },
  {
    relation: [
      'delegate_permission/common.handle_all_urls',
      'delegate_permission/common.get_login_creds',
    ],
    target: {
      namespace: 'android_app',
      package_name: 'com.senkrov.tradefrontier',
      sha256_cert_fingerprints: [
        '7E:B9:2D:31:B5:F4:17:FA:AC:9A:C6:AD:A0:71:E9:26:D1:D8:8E:ED:D8:88:63:09:5C:05:D3:4F:8F:A9:E2:E9',
      ],
    },
  },
] as const;

export function createWorkerApp(
  options: WorkerRuntimeOptions = {},
): ExportedHandler<Env> {
  const nowFn = options.now ?? (() => Date.now());

  return {
    async fetch(
      request: Request,
      env: Env,
      ctx: ExecutionContext,
    ): Promise<Response> {
      const url = new URL(request.url);
      const pathname = url.pathname;
      const origin = request.headers.get('Origin');

      // Android Digital Asset Links for seamless password manager & credential autofill
      if (
        (request.method === 'GET' || request.method === 'HEAD') &&
        pathname === '/.well-known/assetlinks.json'
      ) {
        return new Response(
          request.method === 'HEAD' ? null : JSON.stringify(ANDROID_ASSET_LINKS, null, 2),
          {
            status: 200,
            headers: {
              'Content-Type': 'application/json; charset=utf-8',
              'Cache-Control': 'public, max-age=3600',
              'Access-Control-Allow-Origin': '*',
            },
          },
        );
      }

      // Non-API routes serve Vite SPA static assets
      if (!pathname.startsWith('/api/') && pathname !== '/api') {
        if (env.ASSETS) {
          return env.ASSETS.fetch(request);
        }
        return jsonResponse(
          { ok: false, code: 'NOT_FOUND', message: 'Not found.' },
          404,
          origin,
        );
      }

      if (request.method === 'OPTIONS') {
        const res = preflightResponse(origin);
        if (res.headers.has('Access-Control-Allow-Origin')) {
          res.headers.set('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
        }
        return res;
      }

      const serverNowMs = Math.floor(nowFn());
      const clientMeta = extractClientMeta(request);

      try {
        // Health check
        if (request.method === 'GET' && pathname === '/api/health') {
          const probe = await env.DB.prepare('SELECT 1 AS ok').first<{ ok: number }>();
          const health: HealthResponse = {
            ok: true,
            service: 'trade-frontier',
            appVersion: TRADE_FRONTIER_VERSION,
            serverNowMs,
            dbReady: Number(probe?.ok ?? 0) === 1,
          };
          return jsonResponse(health, 200, origin);
        }

        // Public Auth routes
        if (request.method === 'GET' && pathname === '/api/auth/check-mayor-name') {
          const payload = await handleCheckMayorName(
            env.DB,
            url.searchParams.get('mayorName') ?? '',
          );
          return jsonResponse(payload, 200, origin);
        }

        if (request.method === 'POST' && pathname === '/api/auth/register') {
          const body = await readJsonBody(request);
          const payload = await handleRegister(env.DB, body, serverNowMs, clientMeta);
          return withTownJsonResponse(payload, 201, origin);
        }

        if (request.method === 'POST' && pathname === '/api/auth/login') {
          const body = await readJsonBody(request);
          const payload = await handleLogin(
            env.DB,
            body,
            getClientIp(request),
            serverNowMs,
            clientMeta,
          );
          if (payload.town) {
            return withTownJsonResponse(
              { ...payload, town: payload.town },
              200,
              origin,
            );
          }
          return jsonResponse(payload, 200, origin);
        }

        // Real-time WebSocket upgrade authenticated via single-use ticket issued by POST /api/events/ticket
        if (request.method === 'GET' && pathname === '/api/events/ws') {
          if (!env.ACCOUNT_EVENTS) {
            throw new HttpError(
              503,
              'REALTIME_UNAVAILABLE',
              'Real-time event stream is not configured.',
            );
          }
          const accountId = url.searchParams.get('accountId')?.trim() ?? '';
          const ticket = url.searchParams.get('ticket')?.trim() ?? '';
          if (!accountId || accountId.length > 80 || ticket.length < 32) {
            throw new HttpError(401, 'UNAUTHORIZED', 'Valid accountId and ticket are required.');
          }
          return env.ACCOUNT_EVENTS.getByName(accountId).fetch(request);
        }

        // All remaining /api/* endpoints require Bearer authentication
        const auth = await authenticateRequest(request, env.DB, serverNowMs);
        const callerSocketTag = sessionSocketTag(auth.tokenHash);

        if (request.method === 'POST' && pathname === '/api/auth/logout') {
          const payload = await handleLogout(env.DB, auth, serverNowMs);
          disconnectAccountSession(env, ctx, auth.account.id, auth.tokenHash);
          return jsonResponse(payload, 200, origin);
        }

        if (request.method === 'POST' && pathname === '/api/account/delete') {
          const body = await readJsonBody(request);
          const { response } = await handleDeleteAccount(env.DB, auth, body);
          broadcastAndDisconnectAllAccountSessions(env, ctx, auth.account.id, {
            type: 'ACCOUNT_DELETED',
            serverNowMs,
          });
          return jsonResponse(response, 200, origin);
        }

        // Throttled presence touch (`>= 45s`) for active multi-device Online/Last Seen tracking
        try {
          await touchPresence(env.DB, auth, clientMeta, serverNowMs);
        } catch {
          // Non-blocking presence update
        }

        // Short-lived single-use ticket for establishing WebSocket event stream
        if (request.method === 'POST' && pathname === '/api/events/ticket') {
          if (!env.ACCOUNT_EVENTS) {
            throw new HttpError(
              503,
              'REALTIME_UNAVAILABLE',
              'Real-time event stream is not configured.',
            );
          }
          const issued = await env.ACCOUNT_EVENTS.getByName(auth.account.id).issueTicket(
            auth.tokenHash,
            serverNowMs,
          );
          const payload: EventTicketResponse = {
            ok: true,
            ticket: issued.ticket,
            accountId: auth.account.id,
            expiresAt: issued.expiresAt,
          };
          return jsonResponse(payload, 200, origin);
        }

        if (request.method === 'GET' && pathname === '/api/auth/me') {
          const payload = await handleAuthMe(env.DB, auth, serverNowMs);
          return jsonResponse(payload, 200, origin);
        }

        if (request.method === 'GET' && pathname === '/api/account/stats') {
          const payload = await handleGetAccountStats(env.DB, auth.account.id, serverNowMs);
          return jsonResponse(payload, 200, origin);
        }

        // Authoritative Town sync & mutations
        if (request.method === 'GET' && pathname === '/api/town') {
          const payload = await syncTown(env.DB, auth.account, serverNowMs);
          return townSyncJsonResponse(payload, 200, origin);
        }

        if (request.method === 'POST' && pathname === '/api/town/action') {
          const body = await readJsonBody(request);
          const payload = await executeTownAction(
            env.DB,
            auth.account,
            body,
            serverNowMs,
          );
          emitAccountEvent(
            env,
            ctx,
            auth.account.id,
            {
              type: 'TOWN_UPDATED',
              versionSeq: payload.versionSeq,
              serverNowMs: payload.serverNowMs,
            },
            callerSocketTag,
          );
          return townSyncJsonResponse(payload, 200, origin);
        }

        if (request.method === 'POST' && pathname === '/api/town/dev') {
          const body = await readJsonBody(request);
          const payload = await executeDevTownMutation(
            env.DB,
            auth.account,
            body,
            serverNowMs,
          );
          emitAccountEvent(
            env,
            ctx,
            auth.account.id,
            {
              type: 'TOWN_UPDATED',
              versionSeq: payload.versionSeq,
              serverNowMs: payload.serverNowMs,
            },
            callerSocketTag,
          );
          return townSyncJsonResponse(payload, 200, origin);
        }

        // Mayors Directory, Pinning & Open Read-Only Town Visiting (TH1+)
        if (request.method === 'GET' && pathname === '/api/mayors') {
          const payload = await handleListMayors(
            env.DB,
            auth.account,
            url.searchParams.get('q'),
            serverNowMs,
          );
          return jsonResponse(payload, 200, origin);
        }

        if (
          (request.method === 'PUT' || request.method === 'POST') &&
          pathname === '/api/mayors/looking-for'
        ) {
          const body = await readJsonBody(request);
          const payload = await handleSetLookingFor(
            env.DB,
            auth.account,
            body,
            serverNowMs,
          );
          return jsonResponse(payload, 200, origin);
        }

        if (request.method === 'POST' && pathname === '/api/mayors/alerts/ack') {
          const payload = await handleAckSocialAlerts(env.DB, auth.account.id, serverNowMs);
          return jsonResponse(payload, 200, origin);
        }

        if (request.method === 'POST' && pathname === '/api/mayors/pin') {
          const body = await readJsonBody(request);
          const payload = await handleSetMayorPin(
            env.DB,
            auth.account,
            body,
            serverNowMs,
          );
          return jsonResponse(payload, 200, origin);
        }

        const careMatch =
          request.method === 'POST'
            ? matchPath(pathname, /^\/api\/mayors\/([^/]+)\/care$/)
            : null;
        if (careMatch) {
          const targetId = safeDecodePathParam(careMatch[1]!);
          const body = await readJsonBody(request);
          const { payload, recipientVersionSeq } = await handleSendNeighborCare(
            env.DB,
            auth.account,
            targetId,
            body,
            serverNowMs,
          );
          emitAccountEvent(env, ctx, payload.recipientAccountId, {
            type: 'NEIGHBOR_CARE_RECEIVED',
            giftId: payload.giftId,
            activityId: `care:${payload.giftId}`,
            senderMayorName: auth.account.mayorName,
            itemId: payload.itemId,
            isSeed: payload.isSeed,
            quantity: payload.quantity,
            versionSeq: recipientVersionSeq,
            serverNowMs: payload.town.serverNowMs,
          });
          emitAccountEvent(
            env,
            ctx,
            auth.account.id,
            {
              type: 'TOWN_UPDATED',
              versionSeq: payload.town.versionSeq,
              serverNowMs: payload.town.serverNowMs,
            },
            callerSocketTag,
          );
          return withTownJsonResponse(payload, 200, origin);
        }

        const visitMatch =
          request.method === 'GET'
            ? matchPath(pathname, /^\/api\/mayors\/([^/]+)\/town$/)
            : null;
        if (visitMatch) {
          const targetId = safeDecodePathParam(visitMatch[1]!);
          const payload = await handleVisitMayorTown(
            env.DB,
            auth.account,
            targetId,
            serverNowMs,
          );
          return jsonResponse(payload, 200, origin);
        }

        // Fixed-Rate Open Barter Exchange (TH2+, direct storage settlement)
        if (request.method === 'GET' && pathname === '/api/exchange/offers') {
          const payload = await handleListExchangeOffers(
            env.DB,
            auth.account,
            serverNowMs,
          );
          return jsonResponse(payload, 200, origin);
        }

        if (request.method === 'POST' && pathname === '/api/exchange/offers') {
          const body = await readJsonBody(request);
          const payload = await handleCreateExchangeOffer(
            env.DB,
            auth.account,
            body,
            serverNowMs,
          );
          emitAccountEvent(
            env,
            ctx,
            auth.account.id,
            {
              type: 'TOWN_UPDATED',
              versionSeq: payload.town.versionSeq,
              serverNowMs: payload.town.serverNowMs,
            },
            callerSocketTag,
          );
          return withTownJsonResponse(payload, 201, origin);
        }

        const acceptMatch =
          request.method === 'POST'
            ? matchPath(pathname, /^\/api\/exchange\/offers\/([^/]+)\/accept$/)
            : null;
        if (acceptMatch) {
          const offerId = safeDecodePathParam(acceptMatch[1]!);
          const body = await readOptionalJsonBody(request);
          const { payload, sellerVersionSeq, activityId } = await handleAcceptExchangeOffer(
            env.DB,
            auth.account,
            offerId,
            serverNowMs,
            body,
          );
          emitAccountEvent(env, ctx, payload.offer.sellerId, {
            type: 'TRADE_ACCEPTED',
            offerId: payload.offer.id,
            activityId,
            buyerMayorName: auth.account.mayorName,
            receivedGood: payload.offer.wantGood,
            receivedQty: payload.filledWantQty ?? payload.offer.wantQty,
            givenGood: payload.offer.offerGood,
            givenQty: payload.filledOfferQty ?? payload.offer.offerQty,
            wasPartialFill: Boolean(payload.wasPartialFill),
            versionSeq: sellerVersionSeq,
            serverNowMs: payload.town.serverNowMs,
          });
          emitAccountEvent(
            env,
            ctx,
            auth.account.id,
            {
              type: 'TOWN_UPDATED',
              versionSeq: payload.town.versionSeq,
              serverNowMs: payload.town.serverNowMs,
            },
            callerSocketTag,
          );
          return withTownJsonResponse(payload, 200, origin);
        }

        const cancelMatch =
          request.method === 'POST'
            ? matchPath(pathname, /^\/api\/exchange\/offers\/([^/]+)\/cancel$/)
            : null;
        if (cancelMatch) {
          const offerId = safeDecodePathParam(cancelMatch[1]!);
          const payload = await handleCancelExchangeOffer(
            env.DB,
            auth.account,
            offerId,
            serverNowMs,
          );
          emitAccountEvent(
            env,
            ctx,
            auth.account.id,
            {
              type: 'TOWN_UPDATED',
              versionSeq: payload.town.versionSeq,
              serverNowMs: payload.town.serverNowMs,
            },
            callerSocketTag,
          );
          return withTownJsonResponse(payload, 200, origin);
        }

        // Playtester Feedback submission (authenticated; private D1 storage for dev triage)
        if (request.method === 'POST' && pathname === '/api/feedback') {
          const body = await readJsonBody(request, MAX_FEEDBACK_JSON_BYTES);
          const payload = await handleSubmitFeedback(
            env.DB,
            auth.account,
            body,
            serverNowMs,
          );
          return jsonResponse(payload, 201, origin);
        }

        throw new HttpError(
          404,
          'NOT_FOUND',
          `Unknown API endpoint: ${request.method} ${pathname}`,
        );
      } catch (err) {
        if (err instanceof HttpError) {
          return errorResponse(err, origin);
        }
        console.error(
          JSON.stringify({
            message: 'unhandled worker error',
            method: request.method,
            path: pathname,
            error: err instanceof Error ? err.message : String(err),
          }),
        );
        return errorResponse(
          new HttpError(500, 'INTERNAL_ERROR', 'Internal server error.'),
          origin,
        );
      }
    },
  } satisfies ExportedHandler<Env>;
}
