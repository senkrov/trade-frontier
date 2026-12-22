import { generateInitialTownState } from '../../src/core/mapGenerator';
import { serializeTownEnvelopeFromStateJson } from '../../src/core/persistence';
import {
  MAX_PASSWORD_UTF8_BYTES,
  MAYOR_NAME_REGEX,
  MAYOR_NAME_RULE_TEXT,
  type AuthLogoutResponse,
  type AuthMeResponse,
  type AuthResponse,
  type AuthSessionResponse,
  type DeleteAccountResponse,
  type MayorNameCheckResponse,
} from '../../src/core/apiTypes';
import { CURRENT_SAVE_VERSION } from '../../src/core/types';
import {
  generateSessionToken,
  generateWorldSeed,
  hashPassword,
  newEntityId,
  sha256Hex,
  verifyPassword,
} from './crypto';
import {
  buildInitialAccountStatsStmt,
  buildLoginAccountStatsStmt,
} from './accountStats';
import {
  HttpError,
  attachTownStateJson,
  errorMessageOf,
  isRecord,
  isSqliteConstraintError,
} from './http';
import { syncTown } from './townService';
import {
  rowToAccountSummary,
  type AccountRow,
  type AuthContext,
  type ClientMeta,
  type LoginAttemptRow,
  type SessionAccountRow,
} from './types';

const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export const AUTH_THROTTLE_WINDOW_MS = 15 * 60 * 1000;
export const AUTH_THROTTLE_LOCK_MS = 15 * 60 * 1000;
export const MAX_FAILED_LOGIN_PER_USER = 5;
export const MAX_FAILED_LOGIN_PER_IP = 20;

const DUMMY_SALT_HEX = '0123456789abcdef0123456789abcdef';
const utf8Encoder = new TextEncoder();

export function validateMayorName(raw: unknown): string {
  if (typeof raw !== 'string') {
    throw new HttpError(400, 'INVALID_MAYOR_NAME', 'Mayor Name is required.');
  }
  if (!MAYOR_NAME_REGEX.test(raw)) {
    throw new HttpError(
      400,
      'INVALID_MAYOR_NAME',
      `Mayor Name must be ${MAYOR_NAME_RULE_TEXT}.`,
    );
  }
  return raw;
}

/**
 * Validates an unrestricted non-empty passphrase.
 * NEVER trims whitespace so leading/trailing spaces, single characters, symbols,
 * and arbitrary Unicode passphrases are preserved verbatim (DoS ceiling <= 1024 UTF-8 bytes).
 */
function validatePassword(raw: unknown): string {
  if (typeof raw !== 'string' || raw.length < 1) {
    throw new HttpError(400, 'INVALID_PASSWORD', 'Passphrase is required.');
  }
  if (utf8Encoder.encode(raw).byteLength > MAX_PASSWORD_UTF8_BYTES) {
    throw new HttpError(
      400,
      'PASSWORD_TOO_LONG',
      `Passphrase must be at most ${MAX_PASSWORD_UTF8_BYTES} bytes.`,
    );
  }
  return raw;
}

async function checkThrottleKey(
  db: D1Database,
  key: string,
  serverNowMs: number,
): Promise<void> {
  const row = await db
    .prepare(
      'SELECT throttle_key, attempt_count, window_start_at, locked_until, updated_at FROM login_attempts WHERE throttle_key = ?',
    )
    .bind(key)
    .first<LoginAttemptRow>();

  if (!row) return;
  const lockedUntil = Number(row.locked_until);
  if (lockedUntil > serverNowMs) {
    const retryAfterSec = Math.max(1, Math.ceil((lockedUntil - serverNowMs) / 1000));
    throw new HttpError(
      429,
      'TOO_MANY_ATTEMPTS',
      `Too many failed login attempts. Please wait ${retryAfterSec}s before retrying.`,
      { 'Retry-After': String(retryAfterSec) },
    );
  }
}

async function recordFailedAttempt(
  db: D1Database,
  key: string,
  maxAttempts: number,
  serverNowMs: number,
): Promise<void> {
  const lockUntil = serverNowMs + AUTH_THROTTLE_LOCK_MS;
  const initialLockedUntil = 1 >= maxAttempts ? lockUntil : 0;

  await db
    .prepare(
      `INSERT INTO login_attempts (throttle_key, attempt_count, window_start_at, locked_until, updated_at)
       VALUES (?, 1, ?, ?, ?)
       ON CONFLICT(throttle_key) DO UPDATE SET
         attempt_count = CASE
           WHEN (? - login_attempts.window_start_at) < ? THEN login_attempts.attempt_count + 1
           ELSE 1
         END,
         window_start_at = CASE
           WHEN (? - login_attempts.window_start_at) < ? THEN login_attempts.window_start_at
           ELSE ?
         END,
         locked_until = CASE
           WHEN (CASE WHEN (? - login_attempts.window_start_at) < ? THEN login_attempts.attempt_count + 1 ELSE 1 END) >= ?
             THEN ?
           ELSE 0
         END,
         updated_at = ?`,
    )
    .bind(
      key,
      serverNowMs,
      initialLockedUntil,
      serverNowMs,
      serverNowMs,
      AUTH_THROTTLE_WINDOW_MS,
      serverNowMs,
      AUTH_THROTTLE_WINDOW_MS,
      serverNowMs,
      serverNowMs,
      AUTH_THROTTLE_WINDOW_MS,
      maxAttempts,
      lockUntil,
      serverNowMs,
    )
    .run();
}

export async function handleCheckMayorName(
  db: D1Database,
  rawName: string,
): Promise<MayorNameCheckResponse> {
  if (!MAYOR_NAME_REGEX.test(rawName)) {
    return {
      ok: true,
      valid: false,
      available: false,
      reason: MAYOR_NAME_RULE_TEXT,
    };
  }

  const existing = await db
    .prepare('SELECT id FROM accounts WHERE mayor_name = ? COLLATE NOCASE LIMIT 1')
    .bind(rawName)
    .first<{ id: string }>();

  if (existing) {
    return {
      ok: true,
      valid: true,
      available: false,
      reason: `"${rawName}" is already taken`,
    };
  }

  return {
    ok: true,
    valid: true,
    available: true,
  };
}

export async function handleRegister(
  db: D1Database,
  body: unknown,
  serverNowMs: number,
  clientMeta: ClientMeta = { platform: 'web', appVersion: null },
): Promise<AuthResponse> {
  if (!isRecord(body)) {
    throw new HttpError(400, 'INVALID_JSON', 'Registration body must be a JSON object.');
  }

  const mayorName = validateMayorName(body.mayorName);
  const password = validatePassword(body.password);

  const existing = await db
    .prepare('SELECT id FROM accounts WHERE mayor_name = ? COLLATE NOCASE LIMIT 1')
    .bind(mayorName)
    .first<{ id: string }>();
  if (existing) {
    throw new HttpError(409, 'MAYOR_NAME_TAKEN', `"${mayorName}" is already taken.`);
  }

  const { hashHex, saltHex } = await hashPassword(password);
  const accountId = newEntityId('acc');
  const worldSeed = generateWorldSeed();
  const initialTown = generateInitialTownState({
    worldSeed,
    initialTrueTimestampMillis: serverNowMs,
    clockSource: 'Server Clock',
    isNtpSynced: true,
  });
  const initialTownJson = JSON.stringify(initialTown);
  attachTownStateJson(initialTown, initialTownJson);
  const serializedTown = serializeTownEnvelopeFromStateJson(initialTownJson, serverNowMs);
  const token = generateSessionToken();
  const tokenHash = await sha256Hex(token);
  const expiresAt = serverNowMs + SESSION_TTL_MS;

  try {
    await db.batch([
      db
        .prepare(
          `INSERT INTO accounts (id, mayor_name, password_hash, password_salt, created_at, last_login_at, last_seen_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(accountId, mayorName, hashHex, saltHex, serverNowMs, serverNowMs, serverNowMs),
      db
        .prepare(
          `INSERT INTO towns (account_id, save_version, state_json, th_level, world_seed, version_seq, last_server_ts, updated_at)
           VALUES (?, ?, ?, 1, ?, 1, ?, ?)`,
        )
        .bind(
          accountId,
          CURRENT_SAVE_VERSION,
          serializedTown,
          worldSeed,
          serverNowMs,
          serverNowMs,
        ),
      db
        .prepare(
          `INSERT INTO sessions (token_hash, account_id, expires_at, created_at, last_seen_at, platform, app_version)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          tokenHash,
          accountId,
          expiresAt,
          serverNowMs,
          serverNowMs,
          clientMeta.platform,
          clientMeta.appVersion,
        ),
      buildInitialAccountStatsStmt(db, accountId, clientMeta, serverNowMs),
    ]);
  } catch (err) {
    if (isSqliteConstraintError(err)) {
      const msg = errorMessageOf(err).toLowerCase();
      if (msg.includes('mayor_name')) {
        throw new HttpError(409, 'MAYOR_NAME_TAKEN', `"${mayorName}" is already taken.`);
      }
    }
    throw err;
  }

  const account = {
    id: accountId,
    mayorName,
    createdAt: serverNowMs,
    lastLoginAt: serverNowMs,
    lastSeenAt: serverNowMs,
  };

  return {
    ok: true,
    token,
    expiresAt,
    account,
    town: {
      ok: true,
      state: initialTown,
      account,
      serverNowMs,
      versionSeq: 1,
      offlineElapsedSeconds: 0,
    },
  };
}

export async function handleLogin(
  db: D1Database,
  body: unknown,
  clientIp: string,
  serverNowMs: number,
  clientMeta: ClientMeta = { platform: 'web', appVersion: null },
): Promise<AuthSessionResponse> {
  if (!isRecord(body)) {
    throw new HttpError(400, 'INVALID_JSON', 'Login body must be a JSON object.');
  }

  const mayorName = validateMayorName(body.mayorName);
  const password = validatePassword(body.password);
  if (body.includeTown !== undefined && typeof body.includeTown !== 'boolean') {
    throw new HttpError(400, 'INVALID_JSON', 'Field "includeTown" must be a boolean.');
  }
  const includeTown = body.includeTown !== false;

  const userThrottleKey = `mayor:${mayorName.toLowerCase()}`;
  const ipThrottleKey = `ip:${clientIp}`;

  await checkThrottleKey(db, userThrottleKey, serverNowMs);
  await checkThrottleKey(db, ipThrottleKey, serverNowMs);

  const row = await db
    .prepare(
      'SELECT id, mayor_name, password_hash, password_salt, created_at, last_login_at, last_seen_at FROM accounts WHERE mayor_name = ? COLLATE NOCASE LIMIT 1',
    )
    .bind(mayorName)
    .first<AccountRow>();

  let valid = false;
  if (row) {
    valid = await verifyPassword(password, row.password_salt, row.password_hash);
  } else {
    // Perform equal-cost PBKDF2 derivation to prevent Mayor Name enumeration via timing
    await hashPassword(password, DUMMY_SALT_HEX);
  }

  if (!row || !valid) {
    await recordFailedAttempt(db, userThrottleKey, MAX_FAILED_LOGIN_PER_USER, serverNowMs);
    await recordFailedAttempt(db, ipThrottleKey, MAX_FAILED_LOGIN_PER_IP, serverNowMs);
    throw new HttpError(401, 'INVALID_CREDENTIALS', 'Invalid Mayor Name or passphrase.');
  }

  const token = generateSessionToken();
  const tokenHash = await sha256Hex(token);
  const expiresAt = serverNowMs + SESSION_TTL_MS;

  // Multi-device safe: prune only expired sessions and insert a new session row
  // without revoking active web or mobile sessions on other devices.
  await db.batch([
    db.prepare('DELETE FROM login_attempts WHERE throttle_key = ?').bind(userThrottleKey),
    db
      .prepare('DELETE FROM sessions WHERE account_id = ? AND expires_at <= ?')
      .bind(row.id, serverNowMs),
    db
      .prepare('UPDATE accounts SET last_login_at = ?, last_seen_at = ? WHERE id = ?')
      .bind(serverNowMs, serverNowMs, row.id),
    db
      .prepare(
        `INSERT INTO sessions (token_hash, account_id, expires_at, created_at, last_seen_at, platform, app_version)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        tokenHash,
        row.id,
        expiresAt,
        serverNowMs,
        serverNowMs,
        clientMeta.platform,
        clientMeta.appVersion,
      ),
    buildLoginAccountStatsStmt(db, row.id, clientMeta, serverNowMs),
  ]);

  const account = rowToAccountSummary({
    ...row,
    last_login_at: serverNowMs,
    last_seen_at: serverNowMs,
  });
  if (!includeTown) {
    return {
      ok: true,
      token,
      expiresAt,
      account,
    };
  }
  const town = await syncTown(db, account, serverNowMs);

  return {
    ok: true,
    token,
    expiresAt,
    account,
    town,
  };
}

export async function authenticateRequest(
  request: Request,
  db: D1Database,
  serverNowMs: number,
): Promise<AuthContext> {
  const authHeader = request.headers.get('Authorization');
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    throw new HttpError(401, 'UNAUTHORIZED', 'Authorization Bearer token is required.');
  }
  const rawToken = authHeader.slice('Bearer '.length).trim();
  if (rawToken.length < 32 || rawToken.length > 256) {
    throw new HttpError(401, 'UNAUTHORIZED', 'Invalid Bearer token.');
  }

  const tokenHash = await sha256Hex(rawToken);
  const row = await db
    .prepare(
      `SELECT s.token_hash, s.expires_at, s.last_seen_at AS session_last_seen_at,
              a.id, a.mayor_name, a.created_at, a.last_login_at, a.last_seen_at
       FROM sessions s
       JOIN accounts a ON a.id = s.account_id
       WHERE s.token_hash = ? AND s.expires_at > ?`,
    )
    .bind(tokenHash, serverNowMs)
    .first<SessionAccountRow>();

  if (!row) {
    throw new HttpError(401, 'UNAUTHORIZED', 'Session is invalid or expired.');
  }

  return {
    account: rowToAccountSummary(row),
    tokenHash,
    sessionLastSeenAt: Number(row.session_last_seen_at ?? 0),
    accountLastSeenAt: Number(row.last_seen_at ?? 0),
  };
}

export async function handleLogout(
  db: D1Database,
  auth: AuthContext,
  serverNowMs: number,
): Promise<AuthLogoutResponse> {
  // Revoke ONLY the caller's current Bearer token so other devices stay signed in
  await db
    .prepare('DELETE FROM sessions WHERE token_hash = ?')
    .bind(auth.tokenHash)
    .run();
  return { ok: true, serverNowMs };
}

export async function handleAuthMe(
  db: D1Database,
  auth: AuthContext,
  serverNowMs: number,
): Promise<AuthMeResponse> {
  const row = await db
    .prepare('SELECT th_level FROM towns WHERE account_id = ?')
    .bind(auth.account.id)
    .first<{ th_level: number }>();
  if (!row) {
    throw new HttpError(404, 'TOWN_NOT_FOUND', 'Town record not found.');
  }
  return {
    ok: true,
    account: auth.account,
    townHallLevel: Number(row.th_level),
    serverNowMs: Math.floor(serverNowMs),
  };
}

/**
 * Permanently deletes an authenticated account and all associated rows
 * (`trade_settlements`, `trade_offers`, `pinned_mayors`, `town_snapshots`,
 * `account_stats`, `towns`, `sessions`, `accounts`) atomically in a single D1 batch,
 * freeing the Mayor Name immediately for reuse.
 */
export async function handleDeleteAccount(
  db: D1Database,
  auth: AuthContext,
  body: unknown,
): Promise<{ readonly response: DeleteAccountResponse }> {
  if (!isRecord(body)) {
    throw new HttpError(400, 'INVALID_JSON', 'Delete request body must be a JSON object.');
  }

  const confirmName = typeof body.confirmName === 'string' ? body.confirmName.trim() : '';
  if (!confirmName || confirmName.toLowerCase() !== auth.account.mayorName.toLowerCase()) {
    throw new HttpError(
      400,
      'CONFIRM_NAME_MISMATCH',
      `Please type your Mayor Name (${auth.account.mayorName}) to confirm deletion.`,
    );
  }

  const accountId = auth.account.id;

  await db.batch([
    db
      .prepare(
        'DELETE FROM trade_settlements WHERE offer_id IN (SELECT id FROM trade_offers WHERE seller_id = ?)',
      )
      .bind(accountId),
    db.prepare('UPDATE trade_offers SET buyer_id = NULL WHERE buyer_id = ?').bind(accountId),
    db.prepare('DELETE FROM trade_offers WHERE seller_id = ?').bind(accountId),
    db
      .prepare('DELETE FROM pinned_mayors WHERE account_id = ? OR pinned_account_id = ?')
      .bind(accountId, accountId),
    db.prepare('DELETE FROM town_snapshots WHERE account_id = ?').bind(accountId),
    db.prepare('DELETE FROM account_stats WHERE account_id = ?').bind(accountId),
    db.prepare('DELETE FROM towns WHERE account_id = ?').bind(accountId),
    db.prepare('DELETE FROM sessions WHERE account_id = ?').bind(accountId),
    db.prepare('DELETE FROM accounts WHERE id = ?').bind(accountId),
  ]);

  // Best-effort cleanup of login throttle key so a freshly re-registered Mayor Name starts clean
  try {
    await db
      .prepare('DELETE FROM login_attempts WHERE throttle_key = ?')
      .bind(`mayor:${auth.account.mayorName.toLowerCase()}`)
      .run();
  } catch {
    // Ignore if login_attempts table is absent in a minimal schema
  }

  return {
    response: { ok: true },
  };
}
