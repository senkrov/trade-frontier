import type { ApiErrorResponse, TownSyncResponse } from '../../src/core/apiTypes';
import type { ClientMeta } from './types';

export const ALLOWED_CORS_ORIGINS: ReadonlySet<string> = new Set([
  'https://tf.senkrov.com',
  'capacitor://localhost',
  'https://localhost',
  'http://localhost',
  'http://localhost:5173',
]);

const MAX_JSON_BODY_BYTES = 65_536;

export class HttpError extends Error {
  readonly status: number;
  readonly code: string;
  readonly extraHeaders?: Readonly<Record<string, string>>;

  constructor(
    status: number,
    code: string,
    message: string,
    extraHeaders?: Readonly<Record<string, string>>,
  ) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.code = code;
    this.extraHeaders = extraHeaders;
  }
}

export function buildCorsHeaders(origin: string | null): Record<string, string> {
  const headers: Record<string, string> = {
    Vary: 'Origin',
  };
  if (origin && ALLOWED_CORS_ORIGINS.has(origin)) {
    headers['Access-Control-Allow-Origin'] = origin;
    headers['Access-Control-Allow-Methods'] = 'GET, POST, PUT, DELETE, OPTIONS';
    headers['Access-Control-Allow-Headers'] =
      'Authorization, Content-Type, X-TF-Platform, X-TF-App-Version';
    headers['Access-Control-Expose-Headers'] = 'Retry-After';
    headers['Access-Control-Max-Age'] = '86400';
  }
  return headers;
}

export function preflightResponse(origin: string | null): Response {
  const headers = buildCorsHeaders(origin);
  return new Response(null, { status: 204, headers });
}

export function rawJsonResponse(
  rawJsonBody: string,
  status: number,
  origin: string | null,
  extraHeaders?: Readonly<Record<string, string>>,
): Response {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...buildCorsHeaders(origin),
    ...(extraHeaders ?? {}),
  };
  return new Response(rawJsonBody, { status, headers });
}

export function jsonResponse(
  payload: unknown,
  status: number,
  origin: string | null,
  extraHeaders?: Readonly<Record<string, string>>,
): Response {
  return rawJsonResponse(JSON.stringify(payload), status, origin, extraHeaders);
}

export function stringifyTownSyncResponse(
  resp: TownSyncResponse,
  stateJson: string,
): string {
  const { state: _state, ...rest } = resp;
  const head = JSON.stringify(rest);
  return `${head.slice(0, -1)},"state":${stateJson}}`;
}

export function stringifyWithTownResponse(
  outer: object,
  town: TownSyncResponse,
  townStateJson: string,
): string {
  const { town: _town, ...outerRest } = outer as Record<string, unknown>;
  const townJson = stringifyTownSyncResponse(town, townStateJson);
  const head = JSON.stringify(outerRest);
  return `${head.slice(0, -1)},"town":${townJson}}`;
}

const preSerializedStateJson = new WeakMap<object, string>();

export function attachTownStateJson(stateObj: object, stateJson: string): void {
  preSerializedStateJson.set(stateObj, stateJson);
}

export function townSyncJsonResponse(
  payload: TownSyncResponse,
  status: number,
  origin: string | null,
  extraHeaders?: Readonly<Record<string, string>>,
): Response {
  const cached = preSerializedStateJson.get(payload.state);
  if (cached !== undefined) {
    return rawJsonResponse(
      stringifyTownSyncResponse(payload, cached),
      status,
      origin,
      extraHeaders,
    );
  }
  return jsonResponse(payload, status, origin, extraHeaders);
}

export function withTownJsonResponse(
  payload: { readonly town: TownSyncResponse },
  status: number,
  origin: string | null,
  extraHeaders?: Readonly<Record<string, string>>,
): Response {
  const cached = preSerializedStateJson.get(payload.town.state);
  if (cached !== undefined) {
    return rawJsonResponse(
      stringifyWithTownResponse(payload, payload.town, cached),
      status,
      origin,
      extraHeaders,
    );
  }
  return jsonResponse(payload, status, origin, extraHeaders);
}

export function errorResponse(
  error: HttpError,
  origin: string | null,
): Response {
  const body: ApiErrorResponse = {
    ok: false,
    code: error.code,
    message: error.message,
  };
  return jsonResponse(body, error.status, origin, error.extraHeaders);
}

export function getClientIp(request: Request): string {
  const cfIp = request.headers.get('CF-Connecting-IP')?.trim();
  if (cfIp) return cfIp;
  const xff = request.headers.get('X-Forwarded-For')?.split(',')[0]?.trim();
  if (xff) return xff;
  return 'unknown';
}

export function extractClientMeta(request: Request): ClientMeta {
  const rawPlatform = request.headers.get('X-TF-Platform')?.trim().toLowerCase() ?? '';
  const origin = request.headers.get('Origin')?.toLowerCase() ?? '';
  const ua = request.headers.get('User-Agent')?.toLowerCase() ?? '';
  const isAndroid =
    rawPlatform === 'android' ||
    origin === 'capacitor://localhost' ||
    (origin === 'https://localhost' && ua.includes('android'));
  const rawVer = request.headers.get('X-TF-App-Version')?.trim() ?? '';
  const appVersion = rawVer.length > 0 && rawVer.length <= 32 ? rawVer : null;
  return {
    platform: isAndroid ? 'android' : 'web',
    appVersion,
  };
}

/**
 * Streams and bounds incoming JSON request bodies to prevent memory exhaustion.
 */
export async function readJsonBody<T = Record<string, unknown>>(
  request: Request,
  maxBytes = MAX_JSON_BODY_BYTES,
): Promise<T> {
  const contentLengthHeader = request.headers.get('Content-Length');
  if (contentLengthHeader) {
    const declared = Number(contentLengthHeader);
    if (Number.isFinite(declared) && declared > maxBytes) {
      throw new HttpError(413, 'PAYLOAD_TOO_LARGE', 'Request body is too large.');
    }
  }

  if (!request.body) {
    throw new HttpError(400, 'INVALID_JSON', 'Request body is required.');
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
      if (totalBytes > maxBytes) {
        await reader.cancel();
        throw new HttpError(413, 'PAYLOAD_TOO_LARGE', 'Request body is too large.');
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const merged = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }

  const rawText = new TextDecoder().decode(merged).trim();
  if (!rawText) {
    throw new HttpError(400, 'INVALID_JSON', 'Request body must be valid JSON.');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new HttpError(400, 'INVALID_JSON', 'Request body must be valid JSON.');
  }

  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new HttpError(400, 'INVALID_JSON', 'Request body must be a JSON object.');
  }

  return parsed as T;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function errorMessageOf(err: unknown): string {
  if (err instanceof Error) {
    const causeMsg =
      err.cause instanceof Error
        ? ` | ${err.cause.message}`
        : typeof err.cause === 'string'
          ? ` | ${err.cause}`
          : '';
    return `${err.message}${causeMsg}`;
  }
  return String(err);
}

export function isSqliteConstraintError(err: unknown): boolean {
  const msg = errorMessageOf(err).toLowerCase();
  return (
    msg.includes('constraint') ||
    msg.includes('unique') ||
    msg.includes('primary key') ||
    msg.includes('check failed') ||
    msg.includes('check constraint')
  );
}

export function isSettlementLockError(err: unknown): boolean {
  const msg = errorMessageOf(err).toLowerCase();
  return msg.includes('trade_settlements');
}

export function isTxAssertionError(err: unknown): boolean {
  const msg = errorMessageOf(err).toLowerCase();
  return msg.includes('guard = 0') || msg.includes('tx_assertions') || msg.includes('check constraint');
}
