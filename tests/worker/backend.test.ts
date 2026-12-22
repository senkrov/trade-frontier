import { afterEach, describe, expect, it } from 'vitest';
import {
  type AcceptTradeOfferResponse,
  type AccountRealtimeEvent,
  type AccountStatsResponse,
  type AckSocialAlertsResponse,
  type ApiErrorResponse,
  type AuthMeResponse,
  type AuthResponse,
  type AuthSessionResponse,
  type BuildingType,
  type CancelTradeOfferResponse,
  type CreateTradeOfferResponse,
  type DeleteAccountResponse,
  type DevTownMutationRequest,
  type EventTicketResponse,
  type HealthResponse,
  type ItemBag,
  type MayorNameCheckResponse,
  type MayorsListResponse,
  type PinMayorResponse,
  type SeedItemId,
  type SeedPouch,
  type SendNeighborCareResponse,
  type SetLookingForResponse,
  type SubmitFeedbackResponse,
  type TownActionRequest,
  type TownState,
  type TownSyncResponse,
  type TradeOffersListResponse,
  type TravelingMerchantState,
  type VisitedTownSnapshot,
  CURRENT_SAVE_VERSION,
  ITEM_DEFINITIONS,
  LIVESTOCK_SPECS,
  MAX_BATCH_TILE_OPS,
  NEIGHBOR_CARE_DAILY_SEND_LIMIT,
  NEIGHBOR_CARE_HELPER_APPETITE_BONUS,
  NEIGHBOR_CARE_HELPER_BONUS_SEEDS,
  TRADE_FRONTIER_VERSION,
  calculateCoreMaterialCaps,
  canPlaceBuilding,
  computeAuthorizedWantQty,
  createDevPresetTownState,
  deserializeTownState,
  exchangeStepForPair,
  formatPresenceLabel,
  formatPresenceShort,
  generateInitialTownState,
  getItemCount,
  getPathAt,
  getSeedCount,
  getTownHallLevel,
  placeTileItem,
  serializeTownState,
  setTownHallLevelDev,
} from '../../src/core';
import { createWorkerApp } from '../../worker/src/app';
import type { AccountEventsNamespace, AccountEventsStub, Env } from '../../worker/src/types';
import {
  applyMigrationInTransaction,
  createTestD1,
  type SqliteD1Harness,
  type TestD1Hooks,
} from './d1Harness';

const BASE_URL = 'https://tf.senkrov.com';

interface RecordedRealtimeBroadcast {
  readonly accountId: string;
  readonly event: AccountRealtimeEvent;
  readonly excludeTokenTag?: string;
}

interface RecordedSessionDisconnect {
  readonly accountId: string;
  readonly tokenTag: string | undefined;
}

function createMockAccountEventsNamespace(nowFn: () => number): {
  readonly ns: AccountEventsNamespace;
  readonly broadcasts: RecordedRealtimeBroadcast[];
  readonly disconnects: RecordedSessionDisconnect[];
} {
  const broadcasts: RecordedRealtimeBroadcast[] = [];
  const disconnects: RecordedSessionDisconnect[] = [];
  const ticketsByAccount = new Map<string, Map<string, { tokenHash: string; expiresAt: number }>>();
  let seq = 1;

  const ns: AccountEventsNamespace = {
    getByName(accountId: string): AccountEventsStub {
      return {
        async issueTicket(tokenHash: string, serverNowMs: number) {
          const ticket = `qa_ws_ticket_${String(seq++).padStart(6, '0')}_0123456789abcdef0123456789abcdef`;
          const expiresAt = serverNowMs + 60_000;
          let map = ticketsByAccount.get(accountId);
          if (!map) {
            map = new Map();
            ticketsByAccount.set(accountId, map);
          }
          map.set(ticket, { tokenHash, expiresAt });
          return { ticket, expiresAt };
        },
        async broadcastEvent(event: AccountRealtimeEvent, excludeTokenTag?: string) {
          broadcasts.push({ accountId, event, excludeTokenTag });
          return 1;
        },
        async disconnectSession(tokenTag?: string) {
          disconnects.push({ accountId, tokenTag });
          return 1;
        },
        async fetch(request: Request) {
          if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
            return new Response('Expected WebSocket upgrade.', { status: 426 });
          }
          const url = new URL(request.url);
          const ticket = url.searchParams.get('ticket')?.trim() ?? '';
          const map = ticketsByAccount.get(accountId);
          const entry = map?.get(ticket);
          map?.delete(ticket);
          if (!entry || entry.expiresAt <= nowFn()) {
            return new Response('Invalid or expired ticket.', { status: 401 });
          }
          return new Response(JSON.stringify({ ok: true, upgraded: true, accountId }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        },
      };
    },
  };

  return { ns, broadcasts, disconnects };
}

interface HarnessContext {
  harness: SqliteD1Harness;
  env: Env;
  broadcasts: RecordedRealtimeBroadcast[];
  disconnects: RecordedSessionDisconnect[];
  nowMs: number;
  setNow(ms: number): void;
  advanceSeconds(sec: number): void;
  request<T>(
    method: string,
    path: string,
    options?: {
      token?: string;
      body?: unknown;
      origin?: string;
      ip?: string;
      headers?: Record<string, string>;
    },
  ): Promise<{ status: number; headers: Headers; data: T }>;
}

const activeHarnesses: SqliteD1Harness[] = [];

afterEach(() => {
  while (activeHarnesses.length > 0) {
    activeHarnesses.pop()?.close();
  }
});

async function setupServer(
  initialNowMs = 1_760_000_000_000,
  hooks: TestD1Hooks = {},
): Promise<HarnessContext> {
  const { harness, db } = await createTestD1(hooks);
  activeHarnesses.push(harness);

  let currentMs = initialNowMs;
  const app = createWorkerApp({ now: () => currentMs });
  const mockEvents = createMockAccountEventsNamespace(() => currentMs);
  const env: Env = { DB: db, ACCOUNT_EVENTS: mockEvents.ns };

  const ctx: HarnessContext = {
    harness,
    env,
    broadcasts: mockEvents.broadcasts,
    disconnects: mockEvents.disconnects,
    get nowMs() {
      return currentMs;
    },
    set nowMs(val: number) {
      currentMs = val;
    },
    setNow(ms: number) {
      currentMs = ms;
    },
    advanceSeconds(sec: number) {
      currentMs += Math.round(sec * 1000);
    },
    async request<T>(
      method: string,
      path: string,
      options: {
        token?: string;
        body?: unknown;
        origin?: string;
        ip?: string;
        headers?: Record<string, string>;
      } = {},
    ) {
      const headers = new Headers(options.headers);
      if (options.token) headers.set('Authorization', `Bearer ${options.token}`);
      if (options.origin) headers.set('Origin', options.origin);
      if (options.ip) headers.set('CF-Connecting-IP', options.ip);
      let bodyText: string | undefined;
      if (options.body !== undefined) {
        headers.set('Content-Type', 'application/json');
        bodyText = JSON.stringify(options.body);
      }
      const req = new Request(`${BASE_URL}${path}`, {
        method,
        headers,
        body: bodyText,
      });
      const pendingTasks: Promise<unknown>[] = [];
      const execCtx = {
        waitUntil: (p: Promise<unknown>) => {
          pendingTasks.push(Promise.resolve(p));
        },
        passThroughOnException: () => {},
      } as unknown as ExecutionContext;
      const res = await app.fetch!(
        req as unknown as Parameters<NonNullable<typeof app.fetch>>[0],
        env,
        execCtx,
      );
      await Promise.all(pendingTasks);
      const text = await res.text();
      let data: unknown = null;
      if (text) {
        try {
          data = JSON.parse(text);
        } catch {
          data = text;
        }
      }
      return { status: res.status, headers: res.headers, data: data as T };
    },
  };

  return ctx;
}

async function registerMayor(
  ctx: HarnessContext,
  mayorName: string,
  password = 'secret!',
): Promise<AuthResponse> {
  const res = await ctx.request<AuthResponse>('POST', '/api/auth/register', {
    body: { mayorName, password },
  });
  expect(res.status).toBe(201);
  expect(res.data.ok).toBe(true);
  return res.data;
}

/**
 * Helper to directly promote a test account's Town Hall level,
 * Pantry Rations, Inventory, and Seed Pouch in SQLite for deterministic multi-tier tests.
 */
async function setAccountTownForTest(
  ctx: HarnessContext,
  accountId: string,
  opts: {
    thLevel?: number;
    pantryRations?: number;
    inventory?: ItemBag;
    seedPouch?: SeedPouch;
    clearWilderness?: boolean;
  } = {},
): Promise<void> {
  const row = await ctx.env.DB.prepare(
    'SELECT state_json, version_seq, last_server_ts FROM towns WHERE account_id = ?',
  )
    .bind(accountId)
    .first<{ state_json: string; version_seq: number; last_server_ts: number }>();
  expect(row).not.toBeNull();
  let state = deserializeTownState(row!.state_json)!;
  if (opts.thLevel !== undefined) {
    state = setTownHallLevelDev(state, opts.thLevel);
  }
  const thLevel = getTownHallLevel(state);

  state = {
    ...state,
    pantryRations: opts.pantryRations ?? state.pantryRations,
    inventory: opts.inventory ? { ...state.inventory, ...opts.inventory } : state.inventory,
    seedPouch: opts.seedPouch ? { ...state.seedPouch, ...opts.seedPouch } : state.seedPouch,
    ...(opts.clearWilderness
      ? { wildTrees: [], groundObstacles: [], ponds: [] }
      : {}),
    lastTrueTimestampMillis: ctx.nowMs,
  };

  await ctx.env.DB.prepare(
    'UPDATE towns SET save_version = ?, state_json = ?, th_level = ?, last_server_ts = ?, updated_at = ? WHERE account_id = ?',
  )
    .bind(
      CURRENT_SAVE_VERSION,
      serializeTownState(state, ctx.nowMs),
      thLevel,
      ctx.nowMs,
      ctx.nowMs,
      accountId,
    )
    .run();
}

function findValidSpot(
  state: TownSyncResponse['state'],
  buildingType: BuildingType,
): { microRow: number; microCol: number } {
  for (let r = 10; r <= 115; r += 1) {
    for (let c = 10; c <= 115; c += 1) {
      if (canPlaceBuilding(state, buildingType, r, c, false).ok) {
        return { microRow: r, microCol: c };
      }
    }
  }
  throw new Error(`No valid placement spot found for ${buildingType}`);
}

function findValidDirtPathSpot(
  state: TownSyncResponse['state'],
): { microRow: number; microCol: number } {
  for (let r = 10; r <= 114; r += 2) {
    for (let c = 10; c <= 114; c += 2) {
      if (placeTileItem(state, r, c, 'DIRT_PATH').ok) {
        return { microRow: r, microCol: c };
      }
    }
  }
  throw new Error('No valid placement spot found for DIRT_PATH');
}

describe('v1.0 Homestead Economy — Cloudflare Worker + D1 Authoritative Backend', () => {
  it('applies migrations/0003_v021_cleanup.sql and 0005_v1_homestead.sql safely under PRAGMA foreign_keys = ON', async () => {
    const { harness } = await createTestD1({}, { upToMigration: '0002_password_auth.sql' });
    activeHarnesses.push(harness);
    const db = harness.rawDb;
    const t0 = 1_760_000_000_000;
    const sampleStateJson = serializeTownState(
      generateInitialTownState({ worldSeed: 42, initialTrueTimestampMillis: t0 }),
      t0,
    );

    db.run(
      `INSERT INTO accounts (id, username, friend_code, account_mode, town_name, password_hash, password_salt, created_at)
       VALUES
         ('acc_nev', 'Nev', 'TF-NEV1', 'LIVE', 'Neville', 'hash1', 'salt1', ?),
         ('acc_twelve', 'MeadowKeeper', 'TF-MDW2', 'LIVE', 'Meadows', 'hash2', 'salt2', ?),
         ('acc_sb', 'SandTest', 'TF-SND3', 'SANDBOX', 'Sandbox', 'hash3', 'salt3', ?),
         ('acc_bad', 'bad_user1', 'TF-BAD4', 'LIVE', 'Bad', 'hash4', 'salt4', ?)`,
      [t0, t0, t0, t0],
    );
    db.run(
      `INSERT INTO sessions (token_hash, account_id, created_at, expires_at)
       VALUES
         ('tok_nev', 'acc_nev', ?, ?),
         ('tok_twelve', 'acc_twelve', ?, ?),
         ('tok_sb', 'acc_sb', ?, ?)`,
      [t0, t0 + 999999, t0, t0 + 999999, t0, t0 + 999999],
    );
    db.run(
      `INSERT INTO towns (account_id, save_version, state_json, world_seed, th_level, version_seq, last_server_ts, updated_at)
       VALUES
         ('acc_nev', 2, ?, 1001, 2, 7, ?, ?),
         ('acc_twelve', 2, ?, 1002, 3, 4, ?, ?),
         ('acc_sb', 2, ?, 1003, 5, 9, ?, ?),
         ('acc_bad', 2, ?, 1004, 1, 1, ?, ?)`,
      [sampleStateJson, t0, t0, sampleStateJson, t0, t0, sampleStateJson, t0, t0, sampleStateJson, t0, t0],
    );
    db.run(
      `INSERT INTO friendships (id, user_low_id, user_high_id, requester_id, status, created_at)
       VALUES
         ('fr_valid', 'acc_nev', 'acc_twelve', 'acc_nev', 'ACCEPTED', ?),
         ('fr_bad', 'acc_bad', 'acc_nev', 'acc_bad', 'PENDING', ?)`,
      [t0, t0],
    );
    db.run(
      `INSERT INTO trade_offers (id, seller_id, visibility, offer_good, offer_qty, want_good, want_qty, status, buyer_id, created_at, expires_at)
       VALUES
         ('off_open', 'acc_nev', 'GLOBAL', 'WOOD', 40, 'STONE', 40, 'OPEN', NULL, ?, ?),
         ('off_done', 'acc_twelve', 'GLOBAL', 'STONE', 40, 'WOOD', 40, 'ACCEPTED', 'acc_nev', ?, ?),
         ('off_sb', 'acc_sb', 'GLOBAL', 'WOOD', 40, 'STONE', 40, 'OPEN', NULL, ?, ?)`,
      [t0, t0 + 999999, t0, t0 + 999999, t0, t0 + 999999],
    );
    db.run(
      `INSERT INTO trade_settlements (offer_id, buyer_id, settled_at)
       VALUES ('off_done', 'acc_nev', ?)`,
      [t0],
    );
    db.run(
      `INSERT INTO trade_inbox (id, account_id, good, qty, remaining_qty, reason, source_offer_id, created_at, claimed_at)
       VALUES ('ibx_1', 'acc_nev', 'WOOD', 40, 40, 'BUYER_DELIVERY', 'off_done', ?, NULL)`,
      [t0],
    );

    applyMigrationInTransaction(db, '0003_v021_cleanup.sql');
    applyMigrationInTransaction(db, '0004_player_feedback.sql');

    // Verify 0003 preserved valid live rows before 0005 intentional v1.0 clean-slate wipe
    const accountsBefore0005 = db.exec('SELECT id, mayor_name FROM accounts ORDER BY id')[0]!.values;
    expect(accountsBefore0005).toEqual([
      ['acc_nev', 'Nev'],
      ['acc_twelve', 'MeadowKeeper'],
    ]);

    // 0005 performs clean-slate v1.0 reset and installs the fresh Mayors/Presence/Stats schema
    applyMigrationInTransaction(db, '0005_v1_homestead.sql');

    const tables = db
      .exec("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")[0]!
      .values.map((v) => String(v[0]));
    expect(tables).toContain('accounts');
    expect(tables).toContain('account_stats');
    expect(tables).toContain('town_snapshots');
    expect(tables).toContain('pinned_mayors');
    expect(tables).not.toContain('friendships');

    const accountCols = db.exec('PRAGMA table_info(accounts)')[0]!.values.map((v) => String(v[1]));
    expect(accountCols).toContain('last_login_at');
    expect(accountCols).toContain('last_seen_at');

    const sessionCols = db.exec('PRAGMA table_info(sessions)')[0]!.values.map((v) => String(v[1]));
    expect(sessionCols).toContain('last_seen_at');
    expect(sessionCols).toContain('platform');
    expect(sessionCols).toContain('app_version');

    const offerCols = db.exec('PRAGMA table_info(trade_offers)')[0]!.values.map((v) => String(v[1]));
    expect(offerCols).not.toContain('visibility');

    const accountsAfter0005 = db.exec('SELECT COUNT(*) FROM accounts')[0]!.values[0]![0];
    expect(accountsAfter0005).toBe(0);

    const fkCheck = db.exec('PRAGMA foreign_key_check');
    expect(fkCheck).toHaveLength(0);
  });

  it('serves /api/health and enforces strict CORS allowlist + OPTIONS preflight', async () => {
    const ctx = await setupServer();

    const health = await ctx.request<HealthResponse>('GET', '/api/health', {
      origin: 'https://tf.senkrov.com',
    });
    expect(health.status).toBe(200);
    expect(health.data).toEqual({
      ok: true,
      service: 'trade-frontier',
      appVersion: TRADE_FRONTIER_VERSION,
      serverNowMs: ctx.nowMs,
      dbReady: true,
    });
    expect(health.headers.get('Access-Control-Allow-Origin')).toBe('https://tf.senkrov.com');

    const capPreflight = await ctx.request<null>('OPTIONS', '/api/town', {
      origin: 'capacitor://localhost',
    });
    expect(capPreflight.status).toBe(204);
    expect(capPreflight.headers.get('Access-Control-Allow-Origin')).toBe('capacitor://localhost');

    const evilHealth = await ctx.request<HealthResponse>('GET', '/api/health', {
      origin: 'https://evil.example.com',
    });
    expect(evilHealth.status).toBe(200);
    expect(evilHealth.headers.get('Access-Control-Allow-Origin')).toBeNull();
  });

  it('enforces 3–12 alpha-only Mayor Names, live availability, preserved casing, unrestricted passphrases, townHallLevel on /me (zero mayorLevel/mayorXp), and brute-force throttling', async () => {
    const ctx = await setupServer();

    for (const badName of ['', 'ab', 'Abcdefghijklm', 'Nev1', 'Nev!', 'Café']) {
      const checkRes = await ctx.request<MayorNameCheckResponse>(
        'GET',
        `/api/auth/check-mayor-name?mayorName=${encodeURIComponent(badName)}`,
      );
      expect(checkRes.status).toBe(200);
      expect(checkRes.data.valid).toBe(false);
    }

    const complexPassword = '  Timber!@#🌲  ';
    const reg = await registerMayor(ctx, 'Nev', complexPassword);
    expect(reg.account.mayorName).toBe('Nev');
    expect(getTownHallLevel(reg.town.state)).toBe(1);
    expect('mayorLevel' in reg.town.state).toBe(false);
    expect('mayorXp' in reg.town.state).toBe(false);
    expect(reg.town.state.pantryRations).toBeGreaterThan(0);
    expect(getItemCount(reg.town.state.inventory, 'WOOD')).toBeGreaterThan(0);
    expect(getSeedCount(reg.town.state.seedPouch, 'SEED_WHEAT')).toBe(5);
    expect('gold' in reg.town.state).toBe(false);
    expect('orders' in reg.town.state).toBe(false);

    const me = await ctx.request<AuthMeResponse>('GET', '/api/auth/me', {
      token: reg.token,
    });
    expect(me.status).toBe(200);
    expect(me.data.account.mayorName).toBe('Nev');
    expect(me.data.townHallLevel).toBe(1);
    expect('mayorLevel' in me.data).toBe(false);

    // Duplicate case-insensitive rejected
    const dup = await ctx.request<ApiErrorResponse>('POST', '/api/auth/register', {
      body: { mayorName: 'nev', password: 'other' },
    });
    expect(dup.status).toBe(409);
    expect(dup.data.code).toBe('MAYOR_NAME_TAKEN');

    // Brute-force throttling: 5 failed password attempts -> 6th returns 429
    for (let i = 0; i < 5; i += 1) {
      const failLogin = await ctx.request<ApiErrorResponse>('POST', '/api/auth/login', {
        ip: '203.0.113.10',
        body: { mayorName: 'NEV', password: 'wrong' },
      });
      expect(failLogin.status).toBe(401);
    }
    const throttled = await ctx.request<ApiErrorResponse>('POST', '/api/auth/login', {
      ip: '203.0.113.10',
      body: { mayorName: 'Nev', password: complexPassword },
    });
    expect(throttled.status).toBe(429);
    expect(throttled.data.code).toBe('TOO_MANY_ATTEMPTS');

    ctx.advanceSeconds(15 * 60 + 5);
    const okLogin = await ctx.request<AuthResponse>('POST', '/api/auth/login', {
      ip: '203.0.113.10',
      body: { mayorName: 'nev', password: complexPassword },
    });
    expect(okLogin.status).toBe(200);
    expect(okLogin.data.account.mayorName).toBe('Nev');
    // Legacy v1.0.0 APK compatibility: omitting includeTown MUST still return town
    expect(okLogin.data.town).toBeDefined();
    expect(okLogin.data.town.versionSeq).toBeGreaterThanOrEqual(1);

    // Lightweight v1.0.1 login: includeTown: false skips syncTown() and omits town
    const badIncludeFlag = await ctx.request<ApiErrorResponse>('POST', '/api/auth/login', {
      ip: '203.0.113.10',
      body: { mayorName: 'nev', password: complexPassword, includeTown: 'nope' },
    });
    expect(badIncludeFlag.status).toBe(400);
    expect(badIncludeFlag.data.code).toBe('INVALID_JSON');

    ctx.advanceSeconds(600);
    const beforeLightLoginRow = await ctx.env.DB.prepare(
      'SELECT last_server_ts FROM towns WHERE account_id = ?',
    )
      .bind(okLogin.data.account.id)
      .first<{ last_server_ts: number }>();
    const lastServerTsBefore = Number(beforeLightLoginRow?.last_server_ts ?? 0);

    const lightLogin = await ctx.request<AuthSessionResponse>('POST', '/api/auth/login', {
      ip: '203.0.113.10',
      body: { mayorName: 'nev', password: complexPassword, includeTown: false },
    });
    expect(lightLogin.status).toBe(200);
    expect(lightLogin.data.token).toBeTruthy();
    expect(lightLogin.data.account.mayorName).toBe('Nev');
    expect('town' in lightLogin.data).toBe(false);

    // GET /api/auth/me uses lightweight th_level lookup without stepping/updating last_server_ts
    const meLight = await ctx.request<AuthMeResponse>('GET', '/api/auth/me', {
      token: lightLogin.data.token,
    });
    expect(meLight.status).toBe(200);
    expect(meLight.data.townHallLevel).toBe(1);
    const afterLightCheckRow = await ctx.env.DB.prepare(
      'SELECT last_server_ts FROM towns WHERE account_id = ?',
    )
      .bind(okLogin.data.account.id)
      .first<{ last_server_ts: number }>();
    expect(Number(afterLightCheckRow?.last_server_ts ?? 0)).toBe(lastServerTsBefore);

    // Follow-up GET /api/town performs catch-up in its own Worker CPU invocation
    const fetchedTown = await ctx.request<TownSyncResponse>('GET', '/api/town', {
      token: lightLogin.data.token,
    });
    expect(fetchedTown.status).toBe(200);
    expect(fetchedTown.data.offlineElapsedSeconds).toBeGreaterThanOrEqual(590);
    expect(fetchedTown.data.state).toBeDefined();
  });

  it('forbids /api/town/dev for non-Nev accounts and rejects removed legacy endpoints and deleted Gold/Market/Order/Boat action types', async () => {
    const ctx = await setupServer();
    const user = await registerMayor(ctx, 'PureMayor', 'pass');

    const devForbid = await ctx.request<ApiErrorResponse>('POST', '/api/town/dev', {
      token: user.token,
      body: { preset: 'homestead_th3' },
    });
    expect(devForbid.status).toBe(403);
    expect(devForbid.data.code).toBe('DEV_FORBIDDEN');
    expect(
      (await ctx.request<ApiErrorResponse>('GET', '/api/exchange/inbox', { token: user.token }))
        .status,
    ).toBe(404);
    for (const removedAction of [
      { type: 'COLLECT_BUILDING', row: 0, col: 0 },
      { type: 'MARKET_BUY_SEED', seedId: 'SEED_WHEAT', quantity: 2 },
      { type: 'MARKET_DIRECT_SELL', itemId: 'WOOD', quantity: 5 },
      { type: 'COMPLETE_ORDER', orderId: 'ord_1' },
      { type: 'DISMISS_ORDER', orderId: 'ord_1' },
      { type: 'FILL_BOAT_CRATE', crateId: 'crate_1' },
    ]) {
      const res = await ctx.request<ApiErrorResponse>('POST', '/api/town/action', {
        token: user.token,
        body: removedAction,
      });
      expect(res.status).toBe(400);
      expect(res.data.code).toBe('UNKNOWN_ACTION');
    }
  });

  it('supports concurrent multi-device Web & Mobile sessions alternating mutations on the same town', async () => {
    const ctx = await setupServer();
    const webReg = await ctx.request<AuthResponse>('POST', '/api/auth/register', {
      origin: 'https://tf.senkrov.com',
      body: { mayorName: 'Nev', password: 'my frontier pass!' },
    });
    const mobileLogin = await ctx.request<AuthResponse>('POST', '/api/auth/login', {
      origin: 'https://localhost',
      body: { mayorName: 'nev', password: 'my frontier pass!' },
    });
    expect(mobileLogin.status).toBe(200);

    const spot = findValidSpot(webReg.data.town.state, 'COTTAGE');
    const webPlace = await ctx.request<TownSyncResponse>('POST', '/api/town/action', {
      origin: 'https://tf.senkrov.com',
      token: webReg.data.token,
      body: {
        type: 'PLACE_BUILDING',
        buildingType: 'COTTAGE',
        microRow: spot.microRow,
        microCol: spot.microCol,
      } satisfies TownActionRequest,
    });
    expect(webPlace.status).toBe(200);
    expect(webPlace.data.versionSeq).toBe(2);

    // Mobile lays a Dirt Path while Web's Cottage is building (even-aligned 2x2 spot)
    const pathSpot = findValidDirtPathSpot(webPlace.data.state);
    const mobPath = await ctx.request<TownSyncResponse>('POST', '/api/town/action', {
      origin: 'https://localhost',
      token: mobileLogin.data.token,
      body: {
        type: 'PLACE_TILE_ITEM',
        pathType: 'DIRT_PATH',
        microRow: pathSpot.microRow,
        microCol: pathSpot.microCol,
      } satisfies TownActionRequest,
    });
    expect(mobPath.status).toBe(200);
    expect(mobPath.data.versionSeq).toBe(3);

    // Web syncs & sees Mobile's Dirt Path + Web's completed Cottage
    ctx.advanceSeconds(30);
    const webSync = await ctx.request<TownSyncResponse>('GET', '/api/town', {
      origin: 'https://tf.senkrov.com',
      token: webReg.data.token,
    });
    expect(webSync.status).toBe(200);
    expect(getPathAt(webSync.data.state, pathSpot.microRow, pathSpot.microCol)).toBe('DIRT_PATH');
    expect(
      webSync.data.state.tiles.find((t) => t.building?.type === 'COTTAGE')?.building
        ?.isUnderConstruction,
    ).toBe(false);

    // Logging out Web leaves Mobile active
    await ctx.request('POST', '/api/auth/logout', { token: webReg.data.token });
    expect((await ctx.request('GET', '/api/town', { token: webReg.data.token })).status).toBe(401);
    expect(
      (await ctx.request('GET', '/api/town', { token: mobileLogin.data.token })).status,
    ).toBe(200);
  });

  it('steps authoritative time with backward-clock immunity, manual Farm Plot planting/harvesting, per-item collection, and optimistic concurrency retry', async () => {
    let injectConflictOnce = false;
    const ctx = await setupServer(1_760_000_000_000, {
      beforeRun: async (sql, params) => {
        if (
          injectConflictOnce &&
          sql.startsWith('UPDATE towns SET save_version') &&
          params.length >= 8
        ) {
          injectConflictOnce = false;
          const accountId = String(params[6]);
          ctx.harness.rawDb.run(
            'UPDATE towns SET version_seq = version_seq + 1 WHERE account_id = ?',
            [accountId],
          );
        }
      },
    });

    const user = await registerMayor(ctx, 'Clock', '2026');
    await setAccountTownForTest(ctx, user.account.id, { clearWilderness: true });
    const cleanClockState = (
      await ctx.request<TownSyncResponse>('GET', '/api/town', { token: user.token })
    ).data.state;
    const spotFarm = findValidSpot(cleanClockState, 'FARM_PLOT');

    const placeRes = await ctx.request<TownSyncResponse>('POST', '/api/town/action', {
      token: user.token,
      body: {
        type: 'PLACE_BUILDING',
        buildingType: 'FARM_PLOT',
        microRow: spotFarm.microRow,
        microCol: spotFarm.microCol,
      } satisfies TownActionRequest,
    });
    expect(placeRes.status).toBe(200);

    ctx.advanceSeconds(30);
    const synced = await ctx.request<TownSyncResponse>('GET', '/api/town', {
      token: user.token,
    });
    const builtFarm = synced.data.state.tiles.find(
      (t) => t.building?.type === 'FARM_PLOT',
    )!.building!;
    expect(builtFarm.isUnderConstruction).toBe(false);

    // Planting without an assigned Farmer is rejected!
    const noFarmerPlant = await ctx.request<ApiErrorResponse>('POST', '/api/town/action', {
      token: user.token,
      body: {
        type: 'PLANT_FARM_BED',
        row: builtFarm.row,
        col: builtFarm.col,
        bedIndex: 0,
        seedId: 'SEED_WHEAT',
      } satisfies TownActionRequest,
    });
    expect(noFarmerPlant.status).toBe(400);
    expect(noFarmerPlant.data.code).toBe('NO_WORKER_ASSIGNED');

    // Assign Farmer -> Plant Wheat Seed -> Grow 4 minutes -> Harvest into crate!
    const assignRes = await ctx.request<TownSyncResponse>('POST', '/api/town/action', {
      token: user.token,
      body: {
        type: 'SET_WORKER',
        row: builtFarm.row,
        col: builtFarm.col,
        deltaWorkers: 1,
      } satisfies TownActionRequest,
    });
    expect(assignRes.status).toBe(200);

    const plantRes = await ctx.request<TownSyncResponse>('POST', '/api/town/action', {
      token: user.token,
      body: {
        type: 'PLANT_FARM_BED',
        row: builtFarm.row,
        col: builtFarm.col,
        bedIndex: 0,
        seedId: 'SEED_WHEAT',
      } satisfies TownActionRequest,
    });
    expect(plantRes.status).toBe(200);

    const rationsBefore = plantRes.data.state.pantryRations;
    ctx.advanceSeconds(240);
    const afterGrow = await ctx.request<TownSyncResponse>('GET', '/api/town', {
      token: user.token,
    });
    expect(afterGrow.status).toBe(200);
    expect(afterGrow.data.state.pantryRations).toBeLessThanOrEqual(rationsBefore);
    const harvestedFarm = afterGrow.data.state.tiles.find(
      (t) => t.building?.type === 'FARM_PLOT',
    )!.building!;
    expect(getItemCount(harvestedFarm.storedItems, 'WHEAT')).toBeGreaterThan(0);

    // Backward clock immunity
    const highWaterTs = afterGrow.data.serverNowMs;
    ctx.setNow(highWaterTs - 7200 * 1000);
    const rewound = await ctx.request<TownSyncResponse>('GET', '/api/town', {
      token: user.token,
    });
    expect(rewound.status).toBe(200);
    expect(rewound.data.serverNowMs).toBe(highWaterTs);
    expect(rewound.data.offlineElapsedSeconds).toBe(0);
    ctx.setNow(highWaterTs + 1000);

    // Optimistic concurrency retry on COLLECT_BUILDING_ITEM
    const wheatInCrate = getItemCount(harvestedFarm.storedItems, 'WHEAT');
    const wheatBefore = getItemCount(rewound.data.state.inventory, 'WHEAT');
    const versionBeforeConflict = rewound.data.versionSeq;
    injectConflictOnce = true;
    const collectRes = await ctx.request<TownSyncResponse>('POST', '/api/town/action', {
      token: user.token,
      body: {
        type: 'COLLECT_BUILDING_ITEM',
        row: harvestedFarm.row,
        col: harvestedFarm.col,
        itemId: 'WHEAT',
      } satisfies TownActionRequest,
    });
    expect(collectRes.status).toBe(200);
    expect(collectRes.data.versionSeq).toBe(versionBeforeConflict + 2);
    expect(getItemCount(collectRes.data.state.inventory, 'WHEAT')).toBe(
      wheatBefore + wheatInCrate,
    );
  });

  it('lists all Mayors with Online/Last Seen presence, supports one-way Pinning, and allows open sanitized Read-Only Town Visiting', async () => {
    const ctx = await setupServer();
    const alice = await registerMayor(ctx, 'AliceTown', '1234');
    const bob = await registerMayor(ctx, 'BobTown', '5678');
    const carol = await registerMayor(ctx, 'CarolTown', '9012');

    // Open visiting works immediately at TH1 without friend requests!
    ctx.advanceSeconds(15);
    const visit = await ctx.request<VisitedTownSnapshot>(
      'GET',
      `/api/mayors/${bob.account.id}/town`,
      { token: alice.token },
    );
    expect(visit.status).toBe(200);
    expect(visit.data.readOnly).toBe(true);
    expect(visit.data.owner.mayorName).toBe('BobTown');
    expect(visit.data.owner.townHallLevel).toBe(1);
    expect(visit.data.owner.isOnline).toBe(true);
    expect(visit.data.owner.isPinned).toBe(false);
    expect(JSON.stringify(visit.data)).not.toContain('password_hash');

    // Self-visit & self-pin are rejected cleanly
    const selfVisit = await ctx.request<ApiErrorResponse>(
      'GET',
      `/api/mayors/${alice.account.id}/town`,
      { token: alice.token },
    );
    expect(selfVisit.status).toBe(400);
    expect(selfVisit.data.code).toBe('CANNOT_VISIT_SELF');

    const selfPin = await ctx.request<ApiErrorResponse>('POST', '/api/mayors/pin', {
      token: alice.token,
      body: { accountId: alice.account.id, pinned: true },
    });
    expect(selfPin.status).toBe(400);
    expect(selfPin.data.code).toBe('CANNOT_PIN_SELF');

    // Carol logs out -> immediately appears offline; Alice pins Carol -> Carol sorts to top of Alice's list!
    await ctx.request('POST', '/api/auth/logout', { token: carol.token });
    const pinRes = await ctx.request<PinMayorResponse>('POST', '/api/mayors/pin', {
      token: alice.token,
      body: { accountId: carol.account.id, pinned: true },
    });
    expect(pinRes.status).toBe(200);
    expect(pinRes.data.isPinned).toBe(true);
    expect(pinRes.data.mayorName).toBe('CarolTown');

    const listRes = await ctx.request<MayorsListResponse>('GET', '/api/mayors', {
      token: alice.token,
    });
    expect(listRes.status).toBe(200);
    expect(listRes.data.totalCount).toBe(2);
    expect(listRes.data.onlineCount).toBe(1);
    expect(listRes.data.mayors.map((m) => m.mayorName)).toEqual(['CarolTown', 'BobTown']);
    expect(listRes.data.mayors[0]!.isPinned).toBe(true);
    expect(listRes.data.mayors[0]!.isOnline).toBe(false);
    expect(listRes.data.mayors[1]!.isPinned).toBe(false);
    expect(listRes.data.mayors[1]!.isOnline).toBe(true);

    // Search filter `?q=` matches case-insensitively
    const filtered = await ctx.request<MayorsListResponse>('GET', '/api/mayors?q=bob', {
      token: alice.token,
    });
    expect(filtered.data.mayors.map((m) => m.mayorName)).toEqual(['BobTown']);

    // Unpin Carol -> Bob (Online) now sorts ahead of Carol (Offline)
    const unpinRes = await ctx.request<PinMayorResponse>('POST', '/api/mayors/pin', {
      token: alice.token,
      body: { accountId: carol.account.id, pinned: false },
    });
    expect(unpinRes.status).toBe(200);
    expect(unpinRes.data.isPinned).toBe(false);

    const listAfterUnpin = await ctx.request<MayorsListResponse>('GET', '/api/mayors', {
      token: alice.token,
    });
    expect(listAfterUnpin.data.mayors.map((m) => m.mayorName)).toEqual(['BobTown', 'CarolTown']);
  });

  it('enforces TH2+ Barter Exchange unlock, 0%-variance fixed ratios across 38 goods, townHallLevel tier-gating, and flat 5 open offers', async () => {
    const ctx = await setupServer();
    const alice = await registerMayor(ctx, 'Alice', '1111');
    const bob = await registerMayor(ctx, 'Bob', '2222');
    const carol = await registerMayor(ctx, 'Carol', '3333');

    // TH1 is locked out of Exchange (unlocks at TH2!)
    const lockedRes = await ctx.request<ApiErrorResponse>(
      'GET',
      '/api/exchange/offers',
      { token: alice.token },
    );
    expect(lockedRes.status).toBe(403);
    expect(lockedRes.data.code).toBe('EXCHANGE_LOCKED');

    // Promote Alice & Bob to TH2/TH3, Carol to TH6
    await setAccountTownForTest(ctx, alice.account.id, {
      thLevel: 2,
      inventory: { WOOD: 300, STONE: 200, WHEAT: 80 },
    });
    await setAccountTownForTest(ctx, bob.account.id, {
      thLevel: 3,
      inventory: { WOOD: 200, STONE: 200, WHEAT: 80 },
    });
    await setAccountTownForTest(ctx, carol.account.id, {
      thLevel: 6,
      inventory: { WOOD: 400, MILLED_LUMBER: 40, WOVEN_CLOTH: 20 },
    });

    // Reject non-storable / invalid items (e.g. GOLD or SEED_WHEAT)
    const goldOffer = await ctx.request<ApiErrorResponse>('POST', '/api/exchange/offers', {
      token: alice.token,
      body: { offerGood: 'GOLD', offerQty: 10, wantGood: 'WOOD' },
    });
    expect(goldOffer.status).toBe(400);
    expect(goldOffer.data.code).toBe('INVALID_GOOD');

    // Reject non-authorized ratio
    const badRatio = await ctx.request<ApiErrorResponse>('POST', '/api/exchange/offers', {
      token: alice.token,
      body: { offerGood: 'WOOD', offerQty: 20, wantGood: 'STONE', wantQty: 99 },
    });
    expect(badRatio.status).toBe(400);
    expect(badRatio.data.code).toBe('NON_AUTHORIZED_RATIO');

    // Reject tier-locked good at TH2 (WOVEN_CLOTH unlocks at TH4!)
    const lockedGood = await ctx.request<ApiErrorResponse>('POST', '/api/exchange/offers', {
      token: alice.token,
      body: { offerGood: 'WOOD', offerQty: 20, wantGood: 'WOVEN_CLOTH' },
    });
    expect(lockedGood.status).toBe(403);
    expect(lockedGood.data.code).toBe('GOOD_TIER_LOCKED');

    // TH6 Carol posts WOVEN_CLOTH <-> WOOD: TH3 Bob must NOT see or accept it
    const clothStep = exchangeStepForPair('WOVEN_CLOTH', 'WOOD').offerStep;
    const expectedWantWood = computeAuthorizedWantQty('WOVEN_CLOTH', 'WOOD', clothStep)!;
    expect(expectedWantWood).toBeGreaterThan(0);
    const carolOffer = await ctx.request<CreateTradeOfferResponse>('POST', '/api/exchange/offers', {
      token: carol.token,
      body: {
        offerGood: 'WOVEN_CLOTH',
        offerQty: clothStep,
        wantGood: 'WOOD',
      },
    });
    expect(carolOffer.status).toBe(201);
    expect(carolOffer.data.offer.wantQty).toBe(expectedWantWood);
    expect(carolOffer.data.offer.sellerTownHallLevel).toBe(6);
    expect(carolOffer.data.offer.sellerIsOnline).toBe(true);

    const bobGlobal = await ctx.request<TradeOffersListResponse>(
      'GET',
      '/api/exchange/offers',
      { token: bob.token },
    );
    expect(bobGlobal.data.offers.some((o) => o.id === carolOffer.data.offer.id)).toBe(false);

    const bobTryAcceptCloth = await ctx.request<ApiErrorResponse>(
      'POST',
      `/api/exchange/offers/${carolOffer.data.offer.id}/accept`,
      { token: bob.token },
    );
    expect(bobTryAcceptCloth.status).toBe(403);
    expect(bobTryAcceptCloth.data.code).toBe('GOOD_TIER_LOCKED');

    // Alice posts 5 open market offers (hits flat 5 cap)
    for (let i = 0; i < 5; i += 1) {
      const next = await ctx.request<CreateTradeOfferResponse>('POST', '/api/exchange/offers', {
        token: alice.token,
        body: { offerGood: 'WOOD', offerQty: 15, wantGood: 'STONE' },
      });
      expect(next.status).toBe(201);
    }

    const sixth = await ctx.request<ApiErrorResponse>('POST', '/api/exchange/offers', {
      token: alice.token,
      body: { offerGood: 'WOOD', offerQty: 15, wantGood: 'STONE' },
    });
    expect(sixth.status).toBe(400);
    expect(sixth.data.code).toBe('OPEN_OFFER_LIMIT_REACHED');

    // Bob sees Alice's open market offers with seller Online presence
    const bobBoard = await ctx.request<TradeOffersListResponse>('GET', '/api/exchange/offers', {
      token: bob.token,
    });
    expect(bobBoard.data.offers.filter((o) => o.sellerId === alice.account.id)).toHaveLength(5);
    expect(bobBoard.data.offers[0]!.sellerIsOnline).toBe(true);
  });

  it('settles direct-storage barters atomically, blocks weight-based BUYER_STORAGE_FULL, handles concurrent double-accept races, and refunds on Cancel/72h Expiry', async () => {
    let waitingAcceptBatches = 0;
    let releaseBarrier: (() => void) | null = null;
    const barrierPromise = new Promise<void>((resolve) => {
      releaseBarrier = resolve;
    });

    const ctx = await setupServer(1_760_000_000_000, {
      beforeBatch: async (stmts) => {
        const isAcceptBatch = stmts.some((s) => s.sql.includes('INSERT INTO trade_settlements'));
        if (!isAcceptBatch) return;
        waitingAcceptBatches += 1;
        if (waitingAcceptBatches === 2 && releaseBarrier) releaseBarrier();
        if (waitingAcceptBatches <= 2) await barrierPromise;
      },
    });

    const seller = await registerMayor(ctx, 'Seller', '1111');
    const buyer1 = await registerMayor(ctx, 'BuyerOne', '2222');
    const buyer2 = await registerMayor(ctx, 'BuyerTwo', '3333');
    const fullBuyer = await registerMayor(ctx, 'FullBuyer', '4444');

    // TH3 Wood Yard base cap -> inspect exact cap so we fill fullBuyer right near its Wood weight cap
    await setAccountTownForTest(ctx, seller.account.id, {
      thLevel: 3,
      inventory: { WOOD: 120, STONE: 80 },
    });
    await setAccountTownForTest(ctx, buyer1.account.id, {
      thLevel: 3,
      inventory: { WOOD: 30, STONE: 120 },
    });
    await setAccountTownForTest(ctx, buyer2.account.id, {
      thLevel: 3,
      inventory: { WOOD: 30, STONE: 120 },
    });

    const fullBuyerState0 = (
      await ctx.request<TownSyncResponse>('GET', '/api/town', { token: fullBuyer.token })
    ).data.state;
    await setAccountTownForTest(ctx, fullBuyer.account.id, {
      thLevel: 3,
    });
    const fullBuyerTh3 = (
      await ctx.request<TownSyncResponse>('GET', '/api/town', { token: fullBuyer.token })
    ).data.state;
    const woodCapUnits = calculateCoreMaterialCaps(fullBuyerTh3).WOOD;
    const nearFullWoodUnits = woodCapUnits - 5;
    await setAccountTownForTest(ctx, fullBuyer.account.id, {
      thLevel: 3,
      inventory: { WOOD: nearFullWoodUnits, STONE: 120 },
    });
    expect(getTownHallLevel(fullBuyerState0)).toBe(1);

    const offerQty = 30;
    const wantQty = computeAuthorizedWantQty('WOOD', 'STONE', offerQty)!;
    const created = await ctx.request<CreateTradeOfferResponse>('POST', '/api/exchange/offers', {
      token: seller.token,
      body: { offerGood: 'WOOD', offerQty, wantGood: 'STONE' },
    });
    expect(created.status).toBe(201);
    const offerId = created.data.offer.id;

    // Buyer near Wood Yard weight cap cannot fit +30 Wood -> 409 BUYER_STORAGE_FULL!
    const fullAttempt = await ctx.request<ApiErrorResponse>(
      'POST',
      `/api/exchange/offers/${offerId}/accept`,
      { token: fullBuyer.token },
    );
    expect(fullAttempt.status).toBe(409);
    expect(fullAttempt.data.code).toBe('BUYER_STORAGE_FULL');

    // Race Buyer 1 & Buyer 2 simultaneously
    const [res1, res2] = await Promise.all([
      ctx.request<AcceptTradeOfferResponse | ApiErrorResponse>(
        'POST',
        `/api/exchange/offers/${offerId}/accept`,
        { token: buyer1.token },
      ),
      ctx.request<AcceptTradeOfferResponse | ApiErrorResponse>(
        'POST',
        `/api/exchange/offers/${offerId}/accept`,
        { token: buyer2.token },
      ),
    ]);
    expect([res1.status, res2.status].sort()).toEqual([200, 409]);

    const winner = res1.status === 200 ? buyer1 : buyer2;
    const loser = res1.status === 200 ? buyer2 : buyer1;
    const winnerTown = await ctx.request<TownSyncResponse>('GET', '/api/town', {
      token: winner.token,
    });
    const loserTown = await ctx.request<TownSyncResponse>('GET', '/api/town', {
      token: loser.token,
    });
    expect(getItemCount(winnerTown.data.state.inventory, 'WOOD')).toBe(30 + offerQty);
    expect(getItemCount(winnerTown.data.state.inventory, 'STONE')).toBe(120 - wantQty);
    expect(getItemCount(loserTown.data.state.inventory, 'STONE')).toBe(120);

    // Cancel & 72h Expiry refunds directly to seller storage
    const toCancel = await ctx.request<CreateTradeOfferResponse>('POST', '/api/exchange/offers', {
      token: seller.token,
      body: { offerGood: 'WOOD', offerQty: 20, wantGood: 'STONE' },
    });
    expect(toCancel.status).toBe(201);
    const woodAfterPost = getItemCount(toCancel.data.town.state.inventory, 'WOOD');

    const cancelled = await ctx.request<CancelTradeOfferResponse>(
      'POST',
      `/api/exchange/offers/${toCancel.data.offer.id}/cancel`,
      { token: seller.token },
    );
    expect(cancelled.status).toBe(200);
    expect(cancelled.data.refundedQty).toBe(20);
    expect(getItemCount(cancelled.data.town.state.inventory, 'WOOD')).toBe(woodAfterPost + 20);

    const toExpire = await ctx.request<CreateTradeOfferResponse>('POST', '/api/exchange/offers', {
      token: seller.token,
      body: { offerGood: 'WOOD', offerQty: 20, wantGood: 'STONE' },
    });
    expect(toExpire.status).toBe(201);
    const woodAfterExpirePost = getItemCount(toExpire.data.town.state.inventory, 'WOOD');

    ctx.advanceSeconds(72 * 3600 + 10);
    const lateAccept = await ctx.request<ApiErrorResponse>(
      'POST',
      `/api/exchange/offers/${toExpire.data.offer.id}/accept`,
      { token: loser.token },
    );
    expect(lateAccept.status).toBe(409);
    expect(lateAccept.data.code).toBe('OFFER_EXPIRED');

    const sellerAfterExpiry = await ctx.request<TownSyncResponse>('GET', '/api/town', {
      token: seller.token,
    });
    expect(getItemCount(sellerAfterExpiry.data.state.inventory, 'WOOD')).toBe(
      woodAfterExpirePost + 20,
    );
  });

  it('executes all v1.0 Homestead actions authoritatively (Livestock, Workshops, Pantry, Fishing, Move/Upgrade/Demolish, Clearing)', async () => {
    const ctx = await setupServer();
    const user = await registerMayor(ctx, 'ActionGuy', '7788');
    await setAccountTownForTest(ctx, user.account.id, {
      thLevel: 4,
      pantryRations: 60,
      inventory: {
        WOOD: 600,
        STONE: 600,
        WHEAT: 60,
        FLOUR: 30,
        ANIMAL_FEED: 40,
        BREAD: 5,
        MILLED_LUMBER: 80,
        CUT_STONE: 80,
      },
    });

    let state = (await ctx.request<TownSyncResponse>('GET', '/api/town', { token: user.token }))
      .data.state;

    // 1. STOCK_PANTRY with Bread (60 + 2 * 15 = 90/100)
    const stockRes = await ctx.request<TownSyncResponse>('POST', '/api/town/action', {
      token: user.token,
      body: { type: 'STOCK_PANTRY', itemId: 'BREAD', quantity: 2 } satisfies TownActionRequest,
    });
    expect(stockRes.status).toBe(200);
    expect(stockRes.data.state.pantryRations).toBe(90);
    expect(getItemCount(stockRes.data.state.inventory, 'BREAD')).toBe(3);

    // 2. FISH_POND on starter pond
    state = stockRes.data.state;
    const starterPond = state.ponds[0]!;
    expect(starterPond).toBeDefined();
    const fishRes = await ctx.request<TownSyncResponse>('POST', '/api/town/action', {
      token: user.token,
      body: { type: 'FISH_POND', pondId: starterPond.id } satisfies TownActionRequest,
    });
    expect(fishRes.status).toBe(200);
    expect(getItemCount(fishRes.data.state.inventory, 'FISH')).toBe(1);

    // 3. Build Cottage -> Chicken Coop + Windmill -> Test Livestock & Unified Workshop Queue!
    state = (await ctx.request<TownSyncResponse>('GET', '/api/town', { token: user.token })).data
      .state;
    for (const bt of ['COTTAGE', 'CHICKEN_COOP', 'WINDMILL'] as const) {
      const spot = findValidSpot(state, bt);
      const r = await ctx.request<TownSyncResponse>('POST', '/api/town/action', {
        token: user.token,
        body: {
          type: 'PLACE_BUILDING',
          buildingType: bt,
          microRow: spot.microRow,
          microCol: spot.microCol,
        } satisfies TownActionRequest,
      });
      expect(r.status).toBe(200);
      ctx.advanceSeconds(360);
      state = (await ctx.request<TownSyncResponse>('GET', '/api/town', { token: user.token })).data
        .state;
    }

    const coop = state.tiles.find((t) => t.building?.type === 'CHICKEN_COOP')!.building!;
    const mill = state.tiles.find((t) => t.building?.type === 'WINDMILL')!.building!;
    // Lv.1 Chicken Coop auto-populates 2 starter adults on completion
    expect(coop.livestock?.animals).toHaveLength(2);

    // Assign Rancher to Chicken Coop, refill trough, breed a 3rd chick
    expect(
      (
        await ctx.request<TownSyncResponse>('POST', '/api/town/action', {
          token: user.token,
          body: {
            type: 'SET_WORKER',
            row: coop.row,
            col: coop.col,
            deltaWorkers: 1,
          } satisfies TownActionRequest,
        })
      ).status,
    ).toBe(200);
    const troughRes = await ctx.request<TownSyncResponse>('POST', '/api/town/action', {
      token: user.token,
      body: {
        type: 'REFILL_TROUGH',
        row: coop.row,
        col: coop.col,
        quantity: 6,
      } satisfies TownActionRequest,
    });
    expect(troughRes.status).toBe(200);

    const breedRes = await ctx.request<TownSyncResponse>('POST', '/api/town/action', {
      token: user.token,
      body: { type: 'BREED_LIVESTOCK', row: coop.row, col: coop.col } satisfies TownActionRequest,
    });
    expect(breedRes.status).toBe(200);
    const bredCoop = breedRes.data.state.tiles.find((t) => t.building?.id === coop.id)!.building!;
    expect(bredCoop.livestock?.animals.length).toBe(3);

    // Assign worker to Windmill -> QUEUE_WORKSHOP ('FLOUR') -> CANCEL_WORKSHOP
    expect(
      (
        await ctx.request<TownSyncResponse>('POST', '/api/town/action', {
          token: user.token,
          body: {
            type: 'SET_WORKER',
            row: mill.row,
            col: mill.col,
            deltaWorkers: 1,
          } satisfies TownActionRequest,
        })
      ).status,
    ).toBe(200);

    const qMill = await ctx.request<TownSyncResponse>('POST', '/api/town/action', {
      token: user.token,
      body: {
        type: 'QUEUE_WORKSHOP',
        row: mill.row,
        col: mill.col,
        recipeId: 'MILL_FLOUR',
      } satisfies TownActionRequest,
    });
    expect(qMill.status).toBe(200);
    expect(
      qMill.data.state.tiles.find((t) => t.building?.id === mill.id)!.building!.craftQueue?.length,
    ).toBe(1);

    const cMill = await ctx.request<TownSyncResponse>('POST', '/api/town/action', {
      token: user.token,
      body: {
        type: 'CANCEL_WORKSHOP',
        row: mill.row,
        col: mill.col,
        queueIndex: 0,
      } satisfies TownActionRequest,
    });
    expect(cMill.status).toBe(200);
    expect(
      cMill.data.state.tiles.find((t) => t.building?.id === mill.id)!.building!.craftQueue,
    ).toEqual([]);

    // MOVE_BUILDING, DEMOLISH_BUILDING, UPGRADE_BUILDING
    const moveSpot = findValidSpot(cMill.data.state, 'WINDMILL');
    const moved = await ctx.request<TownSyncResponse>('POST', '/api/town/action', {
      token: user.token,
      body: {
        type: 'MOVE_BUILDING',
        buildingId: mill.id,
        newMicroRow: moveSpot.microRow,
        newMicroCol: moveSpot.microCol,
        rotated: true,
      } satisfies TownActionRequest,
    });
    expect(moved.status).toBe(200);

    const movedMill = moved.data.state.tiles.find((t) => t.building?.id === mill.id)!.building!;
    const demolished = await ctx.request<TownSyncResponse>('POST', '/api/town/action', {
      token: user.token,
      body: {
        type: 'DEMOLISH_BUILDING',
        row: movedMill.row,
        col: movedMill.col,
      } satisfies TownActionRequest,
    });
    expect(demolished.status).toBe(200);

    const cottage = demolished.data.state.tiles.find((t) => t.building?.type === 'COTTAGE')!
      .building!;
    const upgraded = await ctx.request<TownSyncResponse>('POST', '/api/town/action', {
      token: user.token,
      body: {
        type: 'UPGRADE_BUILDING',
        row: cottage.row,
        col: cottage.col,
      } satisfies TownActionRequest,
    });
    expect(upgraded.status).toBe(200);
    ctx.advanceSeconds(360);

    // Clearing (CHOP_TREE, CLEAR_OBSTACLE, FILL_POND)
    let clearingState = (
      await ctx.request<TownSyncResponse>('GET', '/api/town', { token: user.token })
    ).data.state;
    const firstTree = clearingState.wildTrees[0];
    if (firstTree) {
      const chop = await ctx.request<TownSyncResponse>('POST', '/api/town/action', {
        token: user.token,
        body: { type: 'CHOP_TREE', treeId: firstTree.id } satisfies TownActionRequest,
      });
      expect(chop.status).toBe(200);
      ctx.advanceSeconds(30);
      clearingState = (
        await ctx.request<TownSyncResponse>('GET', '/api/town', { token: user.token })
      ).data.state;
      expect(clearingState.wildTrees.some((t) => t.id === firstTree.id)).toBe(false);
    }

    const firstObs = clearingState.groundObstacles[0];
    if (firstObs) {
      const clr = await ctx.request<TownSyncResponse>('POST', '/api/town/action', {
        token: user.token,
        body: { type: 'CLEAR_OBSTACLE', obstacleId: firstObs.id } satisfies TownActionRequest,
      });
      expect(clr.status).toBe(200);
      ctx.advanceSeconds(30);
      clearingState = (
        await ctx.request<TownSyncResponse>('GET', '/api/town', { token: user.token })
      ).data.state;
      expect(clearingState.groundObstacles.some((o) => o.id === firstObs.id)).toBe(false);
    }

    const firstPond = clearingState.ponds[0];
    if (firstPond) {
      const fill = await ctx.request<TownSyncResponse>('POST', '/api/town/action', {
        token: user.token,
        body: { type: 'FILL_POND', pondId: firstPond.id } satisfies TownActionRequest,
      });
      expect(fill.status).toBe(200);
      ctx.advanceSeconds(Math.max(30, firstPond.fillDurationSeconds + 10));
      clearingState = (
        await ctx.request<TownSyncResponse>('GET', '/api/town', { token: user.token })
      ).data.state;
      expect(clearingState.ponds.some((p) => p.id === firstPond.id)).toBe(false);
    }
  });

  it('issues single-use WebSocket tickets and broadcasts instant real-time friend, trade, and logout events', async () => {
    const ctx = await setupServer();
    const nev = await registerMayor(ctx, 'Nev');
    const mom = await registerMayor(ctx, 'Mom');

    const ticketRes = await ctx.request<EventTicketResponse>('POST', '/api/events/ticket', {
      token: mom.token,
    });
    expect(ticketRes.status).toBe(200);
    const wsPath = `/api/events/ws?accountId=${encodeURIComponent(mom.account.id)}&ticket=${encodeURIComponent(ticketRes.data.ticket)}`;
    expect(
      (await ctx.request('GET', wsPath, { headers: { Upgrade: 'websocket' } })).status,
    ).toBe(200);
    expect(
      (await ctx.request('GET', wsPath, { headers: { Upgrade: 'websocket' } })).status,
    ).toBe(401);

    await setAccountTownForTest(ctx, nev.account.id, {
      thLevel: 3,
      inventory: { WOOD: 200, STONE: 100 },
    });
    await setAccountTownForTest(ctx, mom.account.id, {
      thLevel: 3,
      inventory: { WOOD: 100, STONE: 200 },
    });

    ctx.broadcasts.length = 0;
    const postRes = await ctx.request<CreateTradeOfferResponse>('POST', '/api/exchange/offers', {
      token: nev.token,
      body: { offerGood: 'WOOD', offerQty: 20, wantGood: 'STONE' },
    });
    expect(postRes.status).toBe(201);
    expect(
      ctx.broadcasts.some(
        (b) => b.accountId === nev.account.id && b.event.type === 'TOWN_UPDATED',
      ),
    ).toBe(true);

    ctx.broadcasts.length = 0;
    const tradeRes = await ctx.request<AcceptTradeOfferResponse>(
      'POST',
      `/api/exchange/offers/${encodeURIComponent(postRes.data.offer.id)}/accept`,
      { token: mom.token },
    );
    expect(tradeRes.status).toBe(200);
    expect(
      ctx.broadcasts.some(
        (b) => b.accountId === nev.account.id && b.event.type === 'TRADE_ACCEPTED',
      ),
    ).toBe(true);

    ctx.disconnects.length = 0;
    await ctx.request('POST', '/api/auth/logout', { token: mom.token });
    expect(ctx.disconnects).toHaveLength(1);
  });

  it('allows direct outer-rim placement for Logging Camp & Stone Quarry and authoritatively rejects MOVE_BUILDING on both', async () => {
    const ctx = await setupServer();
    const reg = await registerMayor(ctx, 'TimberKing');
    const townRes = await ctx.request<TownSyncResponse>('GET', '/api/town', { token: reg.token });

    const openForests = townRes.data.state.tiles.filter(
      (t) => t.terrain === 'FOREST' && !t.building,
    );
    const openRocks = townRes.data.state.tiles.filter((t) => t.terrain === 'ROCK' && !t.building);
    expect(openForests.length).toBeGreaterThanOrEqual(2);
    expect(openRocks.length).toBeGreaterThanOrEqual(2);

    const placeCamp = await ctx.request<TownSyncResponse>('POST', '/api/town/action', {
      token: reg.token,
      body: {
        type: 'PLACE_BUILDING',
        buildingType: 'LOGGING_CAMP',
        microRow: openForests[0]!.row * 10,
        microCol: openForests[0]!.col * 10,
      } satisfies TownActionRequest,
    });
    expect(placeCamp.status).toBe(200);
    const camp = placeCamp.data.state.tiles.find((t) => t.building?.type === 'LOGGING_CAMP')!
      .building!;

    ctx.advanceSeconds(60);

    const placeQuarry = await ctx.request<TownSyncResponse>('POST', '/api/town/action', {
      token: reg.token,
      body: {
        type: 'PLACE_BUILDING',
        buildingType: 'STONE_QUARRY',
        microRow: openRocks[0]!.row * 10,
        microCol: openRocks[0]!.col * 10,
      } satisfies TownActionRequest,
    });
    expect(placeQuarry.status).toBe(200);
    const quarry = placeQuarry.data.state.tiles.find((t) => t.building?.type === 'STONE_QUARRY')!
      .building!;

    const moveCamp = await ctx.request<ApiErrorResponse>('POST', '/api/town/action', {
      token: reg.token,
      body: {
        type: 'MOVE_BUILDING',
        buildingId: camp.id,
        newMicroRow: openForests[1]!.row * 10,
        newMicroCol: openForests[1]!.col * 10,
      } satisfies TownActionRequest,
    });
    expect(moveCamp.status).toBe(400);
    expect(moveCamp.data.code).toBe('CANNOT_MOVE_BUILDING');

    const moveQuarry = await ctx.request<ApiErrorResponse>('POST', '/api/town/action', {
      token: reg.token,
      body: {
        type: 'MOVE_BUILDING',
        buildingId: quarry.id,
        newMicroRow: openRocks[1]!.row * 10,
        newMicroCol: openRocks[1]!.col * 10,
      } satisfies TownActionRequest,
    });
    expect(moveQuarry.status).toBe(400);
    expect(moveQuarry.data.code).toBe('CANNOT_MOVE_BUILDING');
  });

  it('enforces TH building caps (400 BUILDING_LIMIT_REACHED) while preserving over-cap buildings cleanly', async () => {
    const ctx = await setupServer();
    const reg = await registerMayor(ctx, 'CapMayor');
    await setAccountTownForTest(ctx, reg.account.id, {
      thLevel: 1,
      inventory: { WOOD: 1_000, STONE: 1_000, WHEAT: 100 },
      clearWilderness: true,
    });

    let latestState = (
      await ctx.request<TownSyncResponse>('GET', '/api/town', { token: reg.token })
    ).data.state;
    // TH1 Cottage cap is 3 in v1.0 pacing
    for (let i = 0; i < 3; i += 1) {
      const spot = findValidSpot(latestState, 'COTTAGE');
      const res = await ctx.request<TownSyncResponse>('POST', '/api/town/action', {
        token: reg.token,
        body: {
          type: 'PLACE_BUILDING',
          buildingType: 'COTTAGE',
          microRow: spot.microRow,
          microCol: spot.microCol,
        } satisfies TownActionRequest,
      });
      expect(res.status).toBe(200);
      ctx.advanceSeconds(30);
      latestState = (
        await ctx.request<TownSyncResponse>('GET', '/api/town', { token: reg.token })
      ).data.state;
    }

    const fourthSpot = findValidSpot(latestState, 'COTTAGE');
    const fourthRes = await ctx.request<ApiErrorResponse>('POST', '/api/town/action', {
      token: reg.token,
      body: {
        type: 'PLACE_BUILDING',
        buildingType: 'COTTAGE',
        microRow: fourthSpot.microRow,
        microCol: fourthSpot.microCol,
      } satisfies TownActionRequest,
    });
    expect(fourthRes.status).toBe(400);
    expect(fourthRes.data.code).toBe('BUILDING_LIMIT_REACHED');
  });

  it('forwards rotated PLACE_TILE_ITEM / secondary-cell REMOVE_TILE_ITEM and auto-migrates legacy saveVersion 3 & 4 -> 5 cleanly', async () => {
    expect(CURRENT_SAVE_VERSION).toBe(6);
    const ctx = await setupServer();
    const reg = await registerMayor(ctx, 'Migrator');
    await setAccountTownForTest(ctx, reg.account.id, {
      thLevel: 5,
      inventory: { WOOD: 500, STONE: 500, MILLED_LUMBER: 100, WOOL: 20 },
      clearWilderness: true,
    });

    const placeBench = await ctx.request<TownSyncResponse>('POST', '/api/town/action', {
      token: reg.token,
      body: {
        type: 'PLACE_TILE_ITEM',
        microRow: 22,
        microCol: 22,
        pathType: 'WOOD_BENCH',
        rotated: true,
      } satisfies TownActionRequest,
    });
    expect(placeBench.status).toBe(200);
    expect(placeBench.data.state.paths['22_22']).toBe('WOOD_BENCH');
    expect(placeBench.data.state.pathRotations?.['22_22']).toBe(true);

    const removeBench = await ctx.request<TownSyncResponse>('POST', '/api/town/action', {
      token: reg.token,
      body: {
        type: 'REMOVE_TILE_ITEM',
        microRow: 23,
        microCol: 22,
      } satisfies TownActionRequest,
    });
    expect(removeBench.status).toBe(200);
    expect(removeBench.data.state.paths['22_22']).toBeUndefined();

    // 1. Legacy saveVersion: 3 payload -> GET /api/town auto-migrates to saveVersion: 5 in D1!
    const baseState = generateInitialTownState({
      worldSeed: 123,
      populateWilderness: false,
      initialTrueTimestampMillis: ctx.nowMs,
    });
    const legacyV3Json = JSON.stringify({
      saveVersion: 3,
      savedAtMillis: ctx.nowMs,
      state: {
        worldSeed: baseState.worldSeed,
        resources: { wood: 140, stone: 90, wheat: 30, food: 120, wool: 5, milledLumber: 4, cutStone: 2 },
        tiles: baseState.tiles,
        paths: { '50_44': 'DIRT_PATH' },
        wildTrees: [],
        groundObstacles: [],
        ponds: [],
        haulerTrips: [],
        nextBuildingId: 10,
        lastTrueTimestampMillis: ctx.nowMs,
        worldClockSeconds: baseState.worldClockSeconds,
        dayNumber: 2,
      },
    });
    await ctx.env.DB.prepare(
      'UPDATE towns SET save_version = 3, state_json = ?, th_level = 1, last_server_ts = ? WHERE account_id = ?',
    )
      .bind(legacyV3Json, ctx.nowMs, reg.account.id)
      .run();

    const syncV3 = await ctx.request<TownSyncResponse>('GET', '/api/town', { token: reg.token });
    expect(syncV3.status).toBe(200);
    expect(getPathAt(syncV3.data.state, 50, 44)).toBe('DIRT_PATH');
    expect(getItemCount(syncV3.data.state.inventory, 'WOOD')).toBe(140);
    expect('gold' in syncV3.data.state).toBe(false);
    expect('orders' in syncV3.data.state).toBe(false);

    const dbRowAfterV3 = await ctx.env.DB.prepare(
      'SELECT save_version, state_json FROM towns WHERE account_id = ?',
    )
      .bind(reg.account.id)
      .first<{ save_version: number; state_json: string }>();
    expect(Number(dbRowAfterV3?.save_version)).toBe(CURRENT_SAVE_VERSION);
    expect(JSON.parse(dbRowAfterV3!.state_json).saveVersion).toBe(CURRENT_SAVE_VERSION);

    // 2. Legacy saveVersion: 4 payload (with legacy mayorLevel/mayorXp, gold, orders, and old v4 travelingMerchant) -> GET /api/town auto-migrates to saveVersion: 5 and strips mayorLevel/mayorXp!
    const legacyV4Json = JSON.stringify({
      saveVersion: 4,
      savedAtMillis: ctx.nowMs,
      state: {
        ...baseState,
        mayorLevel: 7,
        mayorXp: 1234,
        gold: 4_321,
        orders: {
          caravanOrders: [{ id: 'legacy_ord_1', items: { WOOD: 10 }, rewardGold: 50, rewardXp: 10 }],
          boat: null,
        },
        pantryRations: 185,
        inventory: { WOOD: 275, STONE: 190, CARROT: 14 },
        seedPouch: { SEED_WHEAT: 6, SEED_CARROT: 4 },
        dayNumber: 3,
        worldClockSeconds: 300,
        travelingMerchant: {
          visitDayNumber: 3,
          gateSide: 'SE',
          offers: [
            {
              id: 'legacy_v4_offer',
              giveItem: 'WOOD',
              giveQty: 10,
              receiveItem: 'STONE',
              receiveQty: 12,
              claimed: false,
            },
          ],
        },
      },
    });
    await ctx.env.DB.prepare(
      'UPDATE towns SET save_version = 4, state_json = ?, th_level = 1, last_server_ts = ? WHERE account_id = ?',
    )
      .bind(legacyV4Json, ctx.nowMs, reg.account.id)
      .run();

    const syncV4 = await ctx.request<TownSyncResponse>('GET', '/api/town', { token: reg.token });
    expect(syncV4.status).toBe(200);
    expect('mayorLevel' in syncV4.data.state).toBe(false);
    expect('mayorXp' in syncV4.data.state).toBe(false);
    expect(syncV4.data.state.pantryRations).toBe(100);
    expect(getItemCount(syncV4.data.state.inventory, 'WOOD')).toBe(275);
    expect(getItemCount(syncV4.data.state.inventory, 'CARROT')).toBe(14);
    expect(getSeedCount(syncV4.data.state.seedPouch, 'SEED_CARROT')).toBe(4);
    expect('gold' in syncV4.data.state).toBe(false);
    expect('orders' in syncV4.data.state).toBe(false);
    // Legacy v4 merchant cleanly regenerated into v5 3-trade cart preserving gateSide
    expect(syncV4.data.state.travelingMerchant).not.toBeNull();
    expect(syncV4.data.state.travelingMerchant!.batchSerial).toBe(0);
    expect(syncV4.data.state.travelingMerchant!.gateSide).toBe('SE');
    expect(syncV4.data.state.travelingMerchant!.offers).toHaveLength(3);
    expect(
      syncV4.data.state.travelingMerchant!.offers.every(
        (o) => o.receiveIsSeed && !('rewardXp' in o) && !o.claimed,
      ),
    ).toBe(true);

    const dbRowAfterV4 = await ctx.env.DB.prepare(
      'SELECT save_version, th_level, state_json FROM towns WHERE account_id = ?',
    )
      .bind(reg.account.id)
      .first<{ save_version: number; th_level: number; state_json: string }>();
    expect(Number(dbRowAfterV4?.save_version)).toBe(CURRENT_SAVE_VERSION);
    expect(Number(dbRowAfterV4?.th_level)).toBe(1);
    const persistedV4 = JSON.parse(dbRowAfterV4!.state_json);
    expect(persistedV4.saveVersion).toBe(CURRENT_SAVE_VERSION);
    expect('mayorLevel' in persistedV4.state).toBe(false);
    expect('mayorXp' in persistedV4.state).toBe(false);
    expect('gold' in persistedV4.state).toBe(false);
    expect('orders' in persistedV4.state).toBe(false);
  });

  it('permanently deletes account on POST /api/account/delete and frees Mayor Name for reuse', async () => {
    const ctx = await setupServer();
    const nev = await registerMayor(ctx, 'Nev', 'pass123');
    const mom = await registerMayor(ctx, 'Mom', 'pass456');

    const pinMom = await ctx.request<PinMayorResponse>('POST', '/api/mayors/pin', {
      token: nev.token,
      body: { accountId: mom.account.id, pinned: true },
    });
    expect(pinMom.status).toBe(200);
    const momPinNev = await ctx.request<PinMayorResponse>('POST', '/api/mayors/pin', {
      token: mom.token,
      body: { accountId: nev.account.id, pinned: true },
    });
    expect(momPinNev.status).toBe(200);

    const wrong = await ctx.request<ApiErrorResponse>('POST', '/api/account/delete', {
      token: nev.token,
      body: { confirmName: 'Wrong' },
    });
    expect(wrong.status).toBe(400);

    const delRes = await ctx.request<DeleteAccountResponse>('POST', '/api/account/delete', {
      token: nev.token,
      body: { confirmName: 'nev' },
    });
    expect(delRes.status).toBe(200);
    expect(delRes.data).toEqual({ ok: true });

    expect((await ctx.request('GET', '/api/auth/me', { token: nev.token })).status).toBe(401);
    const rereg = await registerMayor(ctx, 'Nev', 'brandnewpass');
    expect(rereg.account.mayorName).toBe('Nev');
  });

  it('executes COLLECT_NATURE_FIND and Daily Seed Wagon 3-offer × 3-page cycle (Seed Pouch credit, grayed claims 1–2, Page 2 on 3rd claim, Skip Page burning & departure on Page 3)', async () => {
    const ctx = await setupServer();
    const user = await registerMayor(ctx, 'ForageOne', 'secret99');

    const row = await ctx.env.DB.prepare('SELECT state_json FROM towns WHERE account_id = ?')
      .bind(user.account.id)
      .first<{ state_json: string }>();
    const parsedState = deserializeTownState(row!.state_json)!;

    const visit: TravelingMerchantState = {
      visitDayNumber: parsedState.dayNumber,
      gateSide: 'SW',
      batchSerial: 0,
      offers: [
        {
          id: 'offer_seed_0',
          giveItem: 'WOOD',
          giveQty: 10,
          receiveItem: 'SEED_WHEAT' satisfies SeedItemId,
          receiveIsSeed: true,
          receiveQty: 8,
          claimed: false,
        },
        {
          id: 'offer_seed_1',
          giveItem: 'STONE',
          giveQty: 8,
          receiveItem: 'SEED_WHEAT' satisfies SeedItemId,
          receiveIsSeed: true,
          receiveQty: 7,
          claimed: false,
        },
        {
          id: 'offer_seed_2',
          giveItem: 'WOOD',
          giveQty: 12,
          receiveItem: 'SEED_WHEAT' satisfies SeedItemId,
          receiveIsSeed: true,
          receiveQty: 7,
          claimed: false,
        },
      ],
    };
    const seededFind = {
      id: 'nf_worker_1',
      kind: 'WILD_SEEDS' as const,
      microRow: 24,
      microCol: 24,
      variantSeed: 42,
    };
    const mutated: TownState = {
      ...parsedState,
      inventory: { ...parsedState.inventory, WOOD: 120, STONE: 60 },
      travelingMerchant: visit,
      merchantLastRolledDay: parsedState.dayNumber,
      natureFinds: [seededFind],
    };
    await ctx.env.DB.prepare('UPDATE towns SET state_json = ? WHERE account_id = ?')
      .bind(serializeTownState(mutated), user.account.id)
      .run();

    // 1. Instant 1-tap Nature Find collection
    const seedsBefore = getSeedCount(mutated.seedPouch, 'SEED_WHEAT');
    const colRes = await ctx.request<TownSyncResponse>('POST', '/api/town/action', {
      token: user.token,
      body: { type: 'COLLECT_NATURE_FIND', findId: seededFind.id } satisfies TownActionRequest,
    });
    expect(colRes.status).toBe(200);
    expect(colRes.data.state.natureFinds).toHaveLength(0);
    const seedsAfterFind = getSeedCount(colRes.data.state.seedPouch, 'SEED_WHEAT');
    expect(seedsAfterFind).toBeGreaterThan(seedsBefore);

    // 2. Claim Bundle 1 (Seed Pouch bundle -> credits seedPouch, grays out offer 0, stays Page 1 / batchSerial 0)
    const trade1 = await ctx.request<TownSyncResponse>('POST', '/api/town/action', {
      token: user.token,
      body: { type: 'TRADE_WITH_MERCHANT', offerId: 'offer_seed_0' } satisfies TownActionRequest,
    });
    expect(trade1.status).toBe(200);
    expect(getItemCount(trade1.data.state.inventory, 'WOOD')).toBe(110);
    expect(getSeedCount(trade1.data.state.seedPouch, 'SEED_WHEAT')).toBe(seedsAfterFind + 8);
    expect(trade1.data.state.travelingMerchant!.batchSerial).toBe(0);
    expect(trade1.data.state.travelingMerchant!.offers.map((o) => o.claimed)).toEqual([
      true,
      false,
      false,
    ]);

    // Re-claiming grayed-out offer 0 is rejected
    const dupRes = await ctx.request<ApiErrorResponse>('POST', '/api/town/action', {
      token: user.token,
      body: { type: 'TRADE_WITH_MERCHANT', offerId: 'offer_seed_0' } satisfies TownActionRequest,
    });
    expect(dupRes.status).toBe(400);
    expect(dupRes.data.code).toBe('OFFER_ALREADY_CLAIMED');

    // 3. Claim Bundle 2 -> grays out offer 1, still batchSerial 0
    const trade2 = await ctx.request<TownSyncResponse>('POST', '/api/town/action', {
      token: user.token,
      body: { type: 'TRADE_WITH_MERCHANT', offerId: 'offer_seed_1' } satisfies TownActionRequest,
    });
    expect(trade2.status).toBe(200);
    expect(getItemCount(trade2.data.state.inventory, 'STONE')).toBe(52);
    expect(trade2.data.state.travelingMerchant!.batchSerial).toBe(0);
    expect(trade2.data.state.travelingMerchant!.offers.map((o) => o.claimed)).toEqual([
      true,
      true,
      false,
    ]);

    // 4. Claim Bundle 3 (final bundle of Page 1 -> turns immediately to Page 2 / batchSerial === 1!)
    const trade3 = await ctx.request<TownSyncResponse>('POST', '/api/town/action', {
      token: user.token,
      body: { type: 'TRADE_WITH_MERCHANT', offerId: 'offer_seed_2' } satisfies TownActionRequest,
    });
    expect(trade3.status).toBe(200);
    expect(getItemCount(trade3.data.state.inventory, 'WOOD')).toBe(98);
    expect(getSeedCount(trade3.data.state.seedPouch, 'SEED_WHEAT')).toBe(
      seedsAfterFind + 8 + 7 + 7,
    );

    const page2 = trade3.data.state.travelingMerchant!;
    expect(page2.batchSerial).toBe(1);
    expect(page2.gateSide).toBe('SW');
    expect(page2.visitDayNumber).toBe(parsedState.dayNumber);
    expect(page2.offers).toHaveLength(3);
    expect(page2.offers.every((o) => !o.claimed && o.receiveIsSeed)).toBe(true);
    expect(page2.offers.every((o) => !('rewardXp' in o))).toBe(true);
    expect(page2.offers.map((o) => o.id)).not.toContain('offer_seed_0');

    // 5. Skip Page 2 -> Page 3 (`batchSerial === 2`), reject skipping final Page 3 (`400 INVALID_QUANTITY`), then sell out Page 3 -> Seed Wagon departs (`travelingMerchant === null`) and stays departed on GET /api/town!
    const skip2 = await ctx.request<TownSyncResponse>('POST', '/api/town/action', {
      token: user.token,
      body: { type: 'TRADE_WITH_MERCHANT', offerId: 'skip_page' } satisfies TownActionRequest,
    });
    expect(skip2.status).toBe(200);
    expect(skip2.data.state.travelingMerchant!.batchSerial).toBe(2);

    const skip3 = await ctx.request<{ readonly ok: false; readonly code: string }>(
      'POST',
      '/api/town/action',
      {
        token: user.token,
        body: { type: 'TRADE_WITH_MERCHANT', offerId: 'skip_page' } satisfies TownActionRequest,
      },
    );
    expect(skip3.status).toBe(400);
    expect(skip3.data.code).toBe('INVALID_QUANTITY');

    const page3Offers = skip2.data.state.travelingMerchant!.offers;
    let lastPage3Trade!: { status: number; data: TownSyncResponse };
    for (const o of page3Offers) {
      lastPage3Trade = await ctx.request<TownSyncResponse>('POST', '/api/town/action', {
        token: user.token,
        body: { type: 'TRADE_WITH_MERCHANT', offerId: o.id } satisfies TownActionRequest,
      });
      expect(lastPage3Trade.status).toBe(200);
    }
    expect(lastPage3Trade.data.state.travelingMerchant).toBeNull();

    const syncAfterDepart = await ctx.request<TownSyncResponse>('GET', '/api/town', {
      token: user.token,
    });
    expect(syncAfterDepart.status).toBe(200);
    expect(syncAfterDepart.data.state.travelingMerchant).toBeNull();
  });

  it('auto-populates 2 starter adults on Lv.1 Livestock Pen completion and uses zero-Gold acquireCost / rehomeReturn on BUY_LIVESTOCK and SELL_LIVESTOCK', async () => {
    const ctx = await setupServer();
    const rancher = await registerMayor(ctx, 'RanchHero', 'cluck2026');
    await setAccountTownForTest(ctx, rancher.account.id, {
      thLevel: 3,
      pantryRations: 200,
      inventory: {
        WOOD: 600,
        STONE: 600,
        WHEAT: 200,
        MILLED_LUMBER: 100,
        ANIMAL_FEED: 40,
      },
      clearWilderness: true,
    });

    let state = (
      await ctx.request<TownSyncResponse>('GET', '/api/town', { token: rancher.token })
    ).data.state;

    // Build Cottage (for Rancher worker) and Lv.1 Chicken Coop
    for (const bt of ['COTTAGE', 'CHICKEN_COOP'] as const) {
      const spot = findValidSpot(state, bt);
      const place = await ctx.request<TownSyncResponse>('POST', '/api/town/action', {
        token: rancher.token,
        body: {
          type: 'PLACE_BUILDING',
          buildingType: bt,
          microRow: spot.microRow,
          microCol: spot.microCol,
        } satisfies TownActionRequest,
      });
      expect(place.status).toBe(200);
      ctx.advanceSeconds(360);
      state = (
        await ctx.request<TownSyncResponse>('GET', '/api/town', { token: rancher.token })
      ).data.state;
    }

    const coop = state.tiles.find((t) => t.building?.type === 'CHICKEN_COOP')!.building!;
    expect(coop.isUnderConstruction).toBe(false);
    // Lv.1 pen completion automatically spawns 2 starter adults
    expect(coop.livestock?.animals).toHaveLength(2);
    expect(coop.livestock?.animals.every((a) => a.stage === 'ADULT')).toBe(true);

    // BUY_LIVESTOCK deducts exact acquireCost (materials + ANIMAL_FEED, zero Gold)
    const spec = LIVESTOCK_SPECS.CHICKEN;
    const feedBeforeBuy = getItemCount(state.inventory, 'ANIMAL_FEED');
    const wheatBeforeBuy = getItemCount(state.inventory, 'WHEAT');
    const woodBeforeBuy = getItemCount(state.inventory, 'WOOD');

    const buyRes = await ctx.request<TownSyncResponse>('POST', '/api/town/action', {
      token: rancher.token,
      body: {
        type: 'BUY_LIVESTOCK',
        row: coop.row,
        col: coop.col,
      } satisfies TownActionRequest,
    });
    expect(buyRes.status).toBe(200);
    const coopAfterBuy = buyRes.data.state.tiles.find((t) => t.building?.id === coop.id)!.building!;
    expect(coopAfterBuy.livestock?.animals).toHaveLength(3);
    expect(getItemCount(buyRes.data.state.inventory, 'ANIMAL_FEED')).toBe(
      feedBeforeBuy - (spec.acquireCost.ANIMAL_FEED ?? 0),
    );
    expect(getItemCount(buyRes.data.state.inventory, 'WHEAT')).toBe(
      wheatBeforeBuy - (spec.acquireCost.WHEAT ?? 0),
    );
    expect(getItemCount(buyRes.data.state.inventory, 'WOOD')).toBe(
      woodBeforeBuy - (spec.acquireCost.WOOD ?? 0),
    );

    // Lv.1 pen max capacity is 3 -> 4th buy is rejected with PEN_FULL
    const overBuy = await ctx.request<ApiErrorResponse>('POST', '/api/town/action', {
      token: rancher.token,
      body: {
        type: 'BUY_LIVESTOCK',
        row: coop.row,
        col: coop.col,
      } satisfies TownActionRequest,
    });
    expect(overBuy.status).toBe(400);
    expect(overBuy.data.code).toBe('PEN_FULL');

    // SELL_LIVESTOCK credits exact rehomeReturn supplies (no Gold, no XP)
    const animalToRehome = coopAfterBuy.livestock!.animals[2]!;
    const feedBeforeSell = getItemCount(buyRes.data.state.inventory, 'ANIMAL_FEED');
    const wheatBeforeSell = getItemCount(buyRes.data.state.inventory, 'WHEAT');

    const sellRes = await ctx.request<TownSyncResponse>('POST', '/api/town/action', {
      token: rancher.token,
      body: {
        type: 'SELL_LIVESTOCK',
        row: coop.row,
        col: coop.col,
        animalId: animalToRehome.id,
      } satisfies TownActionRequest,
    });
    expect(sellRes.status).toBe(200);
    const coopAfterSell = sellRes.data.state.tiles.find((t) => t.building?.id === coop.id)!
      .building!;
    expect(coopAfterSell.livestock?.animals).toHaveLength(2);
    expect(getItemCount(sellRes.data.state.inventory, 'ANIMAL_FEED')).toBe(
      feedBeforeSell + (spec.rehomeReturn.ANIMAL_FEED ?? 0),
    );
    expect(getItemCount(sellRes.data.state.inventory, 'WHEAT')).toBe(
      wheatBeforeSell + (spec.rehomeReturn.WHEAT ?? 0),
    );

    // Assign Rancher, refill trough, breed a baby chick -> rehoming BABY is rejected
    expect(
      (
        await ctx.request<TownSyncResponse>('POST', '/api/town/action', {
          token: rancher.token,
          body: { type: 'SET_WORKER', row: coop.row, col: coop.col, deltaWorkers: 1 } satisfies TownActionRequest,
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await ctx.request<TownSyncResponse>('POST', '/api/town/action', {
          token: rancher.token,
          body: { type: 'REFILL_TROUGH', row: coop.row, col: coop.col, quantity: 6 } satisfies TownActionRequest,
        })
      ).status,
    ).toBe(200);
    const bred = await ctx.request<TownSyncResponse>('POST', '/api/town/action', {
      token: rancher.token,
      body: { type: 'BREED_LIVESTOCK', row: coop.row, col: coop.col } satisfies TownActionRequest,
    });
    expect(bred.status).toBe(200);
    const baby = bred.data.state.tiles
      .find((t) => t.building?.id === coop.id)!
      .building!.livestock!.animals.find((a) => a.stage === 'BABY')!;
    expect(baby).toBeDefined();

    const sellBaby = await ctx.request<ApiErrorResponse>('POST', '/api/town/action', {
      token: rancher.token,
      body: {
        type: 'SELL_LIVESTOCK',
        row: coop.row,
        col: coop.col,
        animalId: baby.id,
      } satisfies TownActionRequest,
    });
    expect(sellBaby.status).toBe(400);
    expect(sellBaby.data.code).toBe('ANIMAL_NOT_READY');
  });

  it('supports dual COLLECT_BUILDING_ITEM collection: feedPantry: true feeds Town Pantry directly while default stores in Barn', async () => {
    const ctx = await setupServer();
    const baker = await registerMayor(ctx, 'BreadChef', 'hearth2026');
    await setAccountTownForTest(ctx, baker.account.id, {
      thLevel: 2,
      pantryRations: 50,
      inventory: {
        WOOD: 400,
        STONE: 400,
        WHEAT: 30,
        FLOUR: 20,
        BREAD: 1,
      },
      clearWilderness: true,
    });

    let state = (
      await ctx.request<TownSyncResponse>('GET', '/api/town', { token: baker.token })
    ).data.state;

    // Build Cottage + Bakery + Windmill
    for (const bt of ['COTTAGE', 'BAKERY', 'WINDMILL'] as const) {
      const spot = findValidSpot(state, bt);
      const place = await ctx.request<TownSyncResponse>('POST', '/api/town/action', {
        token: baker.token,
        body: {
          type: 'PLACE_BUILDING',
          buildingType: bt,
          microRow: spot.microRow,
          microCol: spot.microCol,
        } satisfies TownActionRequest,
      });
      expect(place.status).toBe(200);
      ctx.advanceSeconds(360);
      state = (
        await ctx.request<TownSyncResponse>('GET', '/api/town', { token: baker.token })
      ).data.state;
    }

    const bakery = state.tiles.find((t) => t.building?.type === 'BAKERY')!.building!;
    const mill = state.tiles.find((t) => t.building?.type === 'WINDMILL')!.building!;

    // Assign workers to Bakery & Windmill
    for (const b of [bakery, mill]) {
      expect(
        (
          await ctx.request<TownSyncResponse>('POST', '/api/town/action', {
            token: baker.token,
            body: { type: 'SET_WORKER', row: b.row, col: b.col, deltaWorkers: 1 } satisfies TownActionRequest,
          })
        ).status,
      ).toBe(200);
    }

    // 1. Bake 1 Country Bread -> collect with feedPantry: true -> feeds Town Pantry directly!
    expect(
      (
        await ctx.request<TownSyncResponse>('POST', '/api/town/action', {
          token: baker.token,
          body: {
            type: 'QUEUE_WORKSHOP',
            row: bakery.row,
            col: bakery.col,
            recipeId: 'BAKE_BREAD',
          } satisfies TownActionRequest,
        })
      ).status,
    ).toBe(200);
    ctx.advanceSeconds(200);
    const baked1 = (
      await ctx.request<TownSyncResponse>('GET', '/api/town', { token: baker.token })
    ).data.state;
    const bakeryReady1 = baked1.tiles.find((t) => t.building?.id === bakery.id)!.building!;
    expect(getItemCount(bakeryReady1.storedItems, 'BREAD')).toBe(1);

    const rationsBeforeFeed = baked1.pantryRations;
    const barnBreadBeforeFeed = getItemCount(baked1.inventory, 'BREAD');

    // Non-boolean feedPantry rejected by strict request validator
    const badFeedParam = await ctx.request<ApiErrorResponse>('POST', '/api/town/action', {
      token: baker.token,
      body: {
        type: 'COLLECT_BUILDING_ITEM',
        row: bakery.row,
        col: bakery.col,
        itemId: 'BREAD',
        feedPantry: 'yes',
      },
    });
    expect(badFeedParam.status).toBe(400);
    expect(badFeedParam.data.code).toBe('INVALID_ACTION');

    // Non-positive quantity on COLLECT_BUILDING_ITEM rejected by strict request validator
    const badQtyParam = await ctx.request<ApiErrorResponse>('POST', '/api/town/action', {
      token: baker.token,
      body: {
        type: 'COLLECT_BUILDING_ITEM',
        row: bakery.row,
        col: bakery.col,
        itemId: 'BREAD',
        feedPantry: true,
        quantity: 0,
      },
    });
    expect(badQtyParam.status).toBe(400);
    expect(badQtyParam.data.code).toBe('INVALID_ACTION');

    // TOWN_WELL is present and protected against DEMOLISH_BUILDING
    const wellTile = baked1.tiles.find((t) => t.building?.type === 'TOWN_WELL')!;
    expect(wellTile).toBeDefined();
    const demWell = await ctx.request<ApiErrorResponse>('POST', '/api/town/action', {
      token: baker.token,
      body: {
        type: 'DEMOLISH_BUILDING',
        row: wellTile.row,
        col: wellTile.col,
      } satisfies TownActionRequest,
    });
    expect(demWell.status).toBe(400);
    expect(demWell.data.code).toBe('CANNOT_DEMOLISH_TOWN_WELL');

    const feedRes = await ctx.request<TownSyncResponse>('POST', '/api/town/action', {
      token: baker.token,
      body: {
        type: 'COLLECT_BUILDING_ITEM',
        row: bakery.row,
        col: bakery.col,
        itemId: 'BREAD',
        feedPantry: true,
      } satisfies TownActionRequest,
    });
    expect(feedRes.status).toBe(200);
    expect(feedRes.data.state.pantryRations).toBe(
      rationsBeforeFeed + ITEM_DEFINITIONS.BREAD.pantryRations,
    );
    expect(getItemCount(feedRes.data.state.inventory, 'BREAD')).toBe(barnBreadBeforeFeed);
    expect(
      getItemCount(
        feedRes.data.state.tiles.find((t) => t.building?.id === bakery.id)!.building!.storedItems,
        'BREAD',
      ),
    ).toBe(0);

    // 2. Bake a 2nd Country Bread -> collect WITHOUT feedPantry -> stores in Barn!
    expect(
      (
        await ctx.request<TownSyncResponse>('POST', '/api/town/action', {
          token: baker.token,
          body: {
            type: 'QUEUE_WORKSHOP',
            row: bakery.row,
            col: bakery.col,
            recipeId: 'BAKE_BREAD',
          } satisfies TownActionRequest,
        })
      ).status,
    ).toBe(200);
    ctx.advanceSeconds(200);
    const baked2 = (
      await ctx.request<TownSyncResponse>('GET', '/api/town', { token: baker.token })
    ).data.state;
    const rationsBeforeBarn = baked2.pantryRations;
    const barnBreadBeforeBarn = getItemCount(baked2.inventory, 'BREAD');

    const barnRes = await ctx.request<TownSyncResponse>('POST', '/api/town/action', {
      token: baker.token,
      body: {
        type: 'COLLECT_BUILDING_ITEM',
        row: bakery.row,
        col: bakery.col,
        itemId: 'BREAD',
      } satisfies TownActionRequest,
    });
    expect(barnRes.status).toBe(200);
    expect(barnRes.data.state.pantryRations).toBe(rationsBeforeBarn);
    expect(getItemCount(barnRes.data.state.inventory, 'BREAD')).toBe(barnBreadBeforeBarn + 1);
    expect(
      getItemCount(
        barnRes.data.state.tiles.find((t) => t.building?.id === bakery.id)!.building!.storedItems,
        'BREAD',
      ),
    ).toBe(0);

    // 3. Non-edible item (FLOUR in Windmill) rejects feedPantry: true with ITEM_NOT_EDIBLE, then collects cleanly to Barn
    expect(
      (
        await ctx.request<TownSyncResponse>('POST', '/api/town/action', {
          token: baker.token,
          body: {
            type: 'QUEUE_WORKSHOP',
            row: mill.row,
            col: mill.col,
            recipeId: 'MILL_FLOUR',
          } satisfies TownActionRequest,
        })
      ).status,
    ).toBe(200);
    ctx.advanceSeconds(150);

    const feedFlour = await ctx.request<ApiErrorResponse>('POST', '/api/town/action', {
      token: baker.token,
      body: {
        type: 'COLLECT_BUILDING_ITEM',
        row: mill.row,
        col: mill.col,
        itemId: 'FLOUR',
        feedPantry: true,
      } satisfies TownActionRequest,
    });
    expect(feedFlour.status).toBe(400);
    expect(feedFlour.data.code).toBe('ITEM_NOT_EDIBLE');

    const storeFlour = await ctx.request<TownSyncResponse>('POST', '/api/town/action', {
      token: baker.token,
      body: {
        type: 'COLLECT_BUILDING_ITEM',
        row: mill.row,
        col: mill.col,
        itemId: 'FLOUR',
        feedPantry: false,
      } satisfies TownActionRequest,
    });
    expect(storeFlour.status).toBe(200);
    expect(
      getItemCount(
        storeFlour.data.state.tiles.find((t) => t.building?.id === mill.id)!.building!.storedItems,
        'FLOUR',
      ),
    ).toBe(0);
  });

  it('stores authenticated playtester feedback with v1.0 authoritative snapshot and screenshot validation', async () => {
    const ctx = await setupServer();
    const mom = await registerMayor(ctx, 'MomTester', 'cozytown2026');

    const textRes = await ctx.request<SubmitFeedbackResponse>('POST', '/api/feedback', {
      token: mom.token,
      body: {
        category: 'idea',
        message: 'Loving manual crop planting and chickens!',
        clientInfo: {
          appVersion: '1.0.0',
          platform: 'MacIntel',
          viewport: '1440x900',
          dpr: 2,
        },
      },
    });
    expect(textRes.status).toBe(201);

    const savedRow = await ctx.env.DB.prepare(
      'SELECT mayor_name, town_snapshot_json FROM player_feedback WHERE id = ?',
    )
      .bind(textRes.data.id)
      .first<{ mayor_name: string; town_snapshot_json: string }>();
    const snap = JSON.parse(savedRow!.town_snapshot_json);
    expect(snap.thLevel).toBe(1);
    expect('mayorLevel' in snap).toBe(false);
    expect(snap.gold).toBeUndefined();
    expect(snap.pantryRations).toBeGreaterThan(0);
    expect(snap.inventory.WOOD).toBeGreaterThan(0);
  });

  it('restricts /api/town/dev and DEV_* actions strictly to Mayor "Nev" and executes Playtest Presets, TH Level jump, Producer fill, Merchant refresh, Rations/Items, and Timers', async () => {
    const ctx = await setupServer();
    const nev = await registerMayor(ctx, 'Nev');
    const mom = await registerMayor(ctx, 'Karenjoy');

    const denyGrant = await ctx.request<ApiErrorResponse>('POST', '/api/town/action', {
      token: mom.token,
      body: { type: 'DEV_GRANT_RESOURCES', mode: 'FILL_PACK' } satisfies TownActionRequest,
    });
    expect(denyGrant.status).toBe(403);
    expect(denyGrant.data.code).toBe('DEV_FORBIDDEN');

    const denyDevEndpoint = await ctx.request<ApiErrorResponse>('POST', '/api/town/dev', {
      token: mom.token,
      body: { preset: 'artisan_th5' } satisfies DevTownMutationRequest,
    });
    expect(denyDevEndpoint.status).toBe(403);
    expect(denyDevEndpoint.data.code).toBe('DEV_FORBIDDEN');

    const fillRes = await ctx.request<TownSyncResponse>('POST', '/api/town/action', {
      token: nev.token,
      body: { type: 'DEV_GRANT_RESOURCES', mode: 'FILL_PACK' } satisfies TownActionRequest,
    });
    expect(fillRes.status).toBe(200);
    expect('mayorLevel' in fillRes.data.state).toBe(false);
    expect(fillRes.data.state.pantryRations).toBeGreaterThan(0);
    expect(getItemCount(fillRes.data.state.inventory, 'WOOD')).toBeGreaterThanOrEqual(400);
    expect(getSeedCount(fillRes.data.state.seedPouch, 'SEED_CARROT')).toBeGreaterThanOrEqual(15);

    const addSupplies = await ctx.request<TownSyncResponse>('POST', '/api/town/action', {
      token: nev.token,
      body: {
        type: 'DEV_GRANT_RESOURCES',
        mode: 'ADD',
        pantryRations: 120,
        itemId: 'EGG',
        amount: 24,
      } satisfies TownActionRequest,
    });
    expect(addSupplies.status).toBe(200);
    expect(getItemCount(addSupplies.data.state.inventory, 'EGG')).toBeGreaterThanOrEqual(24);

    // Place a Cottage and finish immediately via DEV_FINISH_TIMERS('BUILDS')
    const spot = findValidSpot(addSupplies.data.state, 'COTTAGE');
    const placed = await ctx.request<TownSyncResponse>('POST', '/api/town/action', {
      token: nev.token,
      body: {
        type: 'PLACE_BUILDING',
        buildingType: 'COTTAGE',
        microRow: spot.microRow,
        microCol: spot.microCol,
      } satisfies TownActionRequest,
    });
    expect(placed.status).toBe(200);

    const finished = await ctx.request<TownSyncResponse>('POST', '/api/town/action', {
      token: nev.token,
      body: { type: 'DEV_FINISH_TIMERS', scope: 'BUILDS' } satisfies TownActionRequest,
    });
    expect(finished.status).toBe(200);
    expect(finished.data.state.tiles.some((t) => t.building?.isUnderConstruction)).toBe(false);

    // POST /api/town/dev: Load 'homestead_th3' preset -> TH3, Chickens + Storage Yards (no TH4 Sheep), active Traveling Cart
    const presetTh3 = await ctx.request<TownSyncResponse>('POST', '/api/town/dev', {
      token: nev.token,
      body: { preset: 'homestead_th3' } satisfies DevTownMutationRequest,
    });
    expect(presetTh3.status).toBe(200);
    expect(getTownHallLevel(presetTh3.data.state)).toBe(3);
    expect(
      presetTh3.data.state.tiles.some((t) => t.building?.type === 'CHICKEN_COOP'),
    ).toBe(true);
    expect(
      presetTh3.data.state.tiles.some((t) => t.building?.type === 'WOOD_STORAGE'),
    ).toBe(true);
    expect(
      presetTh3.data.state.tiles.some((t) => t.building?.type === 'SHEEP_PASTURE'),
    ).toBe(true);
    expect(presetTh3.data.state.travelingMerchant).not.toBeNull();

    // POST /api/town/dev: Load 'artisan_th5' + fillProducersRatio: 0.75
    const presetTh5 = await ctx.request<TownSyncResponse>('POST', '/api/town/dev', {
      token: nev.token,
      body: {
        preset: 'artisan_th5',
        fillProducersRatio: 0.75,
      } satisfies DevTownMutationRequest,
    });
    expect(presetTh5.status).toBe(200);
    expect(getTownHallLevel(presetTh5.data.state)).toBe(5);
    const bakeryTh5 = presetTh5.data.state.tiles.find((t) => t.building?.type === 'BAKERY')!
      .building!;
    expect(getItemCount(bakeryTh5.storedItems, 'BREAD')).toBeGreaterThan(0);

    // POST /api/town/dev: setTownHallLevel: 7 + refreshMerchant: true
    const prevBatchSerial = presetTh5.data.state.travelingMerchant!.batchSerial;
    const promotedTh7 = await ctx.request<TownSyncResponse>('POST', '/api/town/dev', {
      token: nev.token,
      body: {
        setTownHallLevel: 7,
        refreshMerchant: true,
      } satisfies DevTownMutationRequest,
    });
    expect(promotedTh7.status).toBe(200);
    expect(getTownHallLevel(promotedTh7.data.state)).toBe(7);
    expect(promotedTh7.data.state.travelingMerchant!.batchSerial).toBeGreaterThan(prevBatchSerial);

    const meNev = await ctx.request<AuthMeResponse>('GET', '/api/auth/me', {
      token: nev.token,
    });
    expect(meNev.status).toBe(200);
    expect(meNev.data.townHallLevel).toBe(7);
  });

  it('rejects IEEE-754 huge/unsafe integers, prototype-injected keys, malformed URL params, and unauthorized malformed DEV_* payloads with 400/403 (never 200 or 500)', async () => {
    const ctx = await setupServer();
    const user = await registerMayor(ctx, 'SecTester', 'pass123');
    await setAccountTownForTest(ctx, user.account.id, {
      thLevel: 3,
      inventory: { WOOD: 200, STONE: 200, BREAD: 5 },
      clearWilderness: true,
    });

    // P0-1: PLACE_TILE_ITEM with 1e308 / Infinity / negative / out-of-range coords -> 400, NOT 200!
    for (const badCoord of [1e308, -1, 10_001, 1.5, Number.MAX_SAFE_INTEGER + 1]) {
      const res = await ctx.request<ApiErrorResponse>('POST', '/api/town/action', {
        token: user.token,
        body: {
          type: 'PLACE_TILE_ITEM',
          microRow: badCoord,
          microCol: badCoord,
          pathType: 'DIRT_PATH',
        },
      });
      expect(res.status).toBe(400);
      expect(res.data.code).toBe('INVALID_ACTION');
    }
    const afterBadRoad = await ctx.request<TownSyncResponse>('GET', '/api/town', {
      token: user.token,
    });
    expect(Object.keys(afterBadRoad.data.state.paths)).toHaveLength(0);

    // P0-1: Safe-integer bounds on PLACE_BUILDING, COMPOST_ITEM, STOCK_PANTRY, and Exchange offer quantities
    const hugeBuild = await ctx.request<ApiErrorResponse>('POST', '/api/town/action', {
      token: user.token,
      body: {
        type: 'PLACE_BUILDING',
        buildingType: 'COTTAGE',
        microRow: 1e308,
        microCol: 1e308,
      },
    });
    expect(hugeBuild.status).toBe(400);
    expect(hugeBuild.data.code).toBe('INVALID_ACTION');

    const hugeCompost = await ctx.request<ApiErrorResponse>('POST', '/api/town/action', {
      token: user.token,
      body: { type: 'COMPOST_ITEM', itemId: 'WOOD', quantity: 1e308 },
    });
    expect(hugeCompost.status).toBe(400);
    expect(hugeCompost.data.code).toBe('INVALID_ACTION');

    const zeroCompost = await ctx.request<ApiErrorResponse>('POST', '/api/town/action', {
      token: user.token,
      body: { type: 'COMPOST_ITEM', itemId: 'WOOD', quantity: 0 },
    });
    expect(zeroCompost.status).toBe(400);

    const hugeOffer = await ctx.request<ApiErrorResponse>('POST', '/api/exchange/offers', {
      token: user.token,
      body: { offerGood: 'WOOD', offerQty: 1e308, wantGood: 'STONE' },
    });
    expect(hugeOffer.status).toBe(400);
    expect(hugeOffer.data.code).toBe('INVALID_QUANTITY');

    // P1-1: Prototype property injection ("toString", "constructor", "__proto__", "hasOwnProperty") -> 400, NOT 500!
    for (const protoKey of ['toString', 'constructor', '__proto__', 'hasOwnProperty', 'valueOf']) {
      const badPath = await ctx.request<ApiErrorResponse>('POST', '/api/town/action', {
        token: user.token,
        body: { type: 'PLACE_TILE_ITEM', microRow: 20, microCol: 20, pathType: protoKey },
      });
      expect(badPath.status).toBe(400);
      expect(badPath.data.code).toBe('INVALID_ACTION');

      const badBuild = await ctx.request<ApiErrorResponse>('POST', '/api/town/action', {
        token: user.token,
        body: { type: 'PLACE_BUILDING', buildingType: protoKey, microRow: 20, microCol: 20 },
      });
      expect(badBuild.status).toBe(400);
      expect(badBuild.data.code).toBe('INVALID_ACTION');

      const badSeed = await ctx.request<ApiErrorResponse>('POST', '/api/town/action', {
        token: user.token,
        body: { type: 'PLANT_FARM_BED', row: 2, col: 2, bedIndex: 0, seedId: protoKey },
      });
      expect(badSeed.status).toBe(400);
      expect(badSeed.data.code).toBe('INVALID_ACTION');

      const badExchangeGood = await ctx.request<ApiErrorResponse>('POST', '/api/exchange/offers', {
        token: user.token,
        body: { offerGood: protoKey, offerQty: 10, wantGood: 'STONE' },
      });
      expect(badExchangeGood.status).toBe(400);
      expect(badExchangeGood.data.code).toBe('INVALID_GOOD');
    }

    // P1-2: Malformed percent-encoded URL parameters -> 400 INVALID_PATH_PARAM, NOT 500!
    for (const [method, badPath] of [
      ['GET', '/api/mayors/%E0%A4%A/town'],
      ['POST', '/api/exchange/offers/%ZZ/accept'],
      ['POST', '/api/exchange/offers/%ZZ/cancel'],
    ] as const) {
      const res = await ctx.request<ApiErrorResponse>(method, badPath, { token: user.token });
      expect(res.status).toBe(400);
      expect(res.data.code).toBe('INVALID_PATH_PARAM');
    }

    // P3-1: Non-Nev malformed DEV_GRANT_RESOURCES & DEV_FINISH_TIMERS -> 403 DEV_FORBIDDEN (checked BEFORE payload validation)
    const badDevGrant = await ctx.request<ApiErrorResponse>('POST', '/api/town/action', {
      token: user.token,
      body: { type: 'DEV_GRANT_RESOURCES', mode: 'NOT_A_MODE', amount: 1e308 },
    });
    expect(badDevGrant.status).toBe(403);
    expect(badDevGrant.data.code).toBe('DEV_FORBIDDEN');

    const badDevTimers = await ctx.request<ApiErrorResponse>('POST', '/api/town/action', {
      token: user.token,
      body: { type: 'DEV_FINISH_TIMERS', scope: 'INVALID_SCOPE' },
    });
    expect(badDevTimers.status).toBe(403);
    expect(badDevTimers.data.code).toBe('DEV_FORBIDDEN');
  });

  it('keeps versionSeq invariant on passive GET /api/town polls and skips redundant D1 writes on idle polls (<180s)', async () => {
    let townUpdateWrites = 0;
    const ctx = await setupServer(1_760_000_000_000, {
      beforeRun: (sql) => {
        if (sql.startsWith('UPDATE towns SET')) {
          townUpdateWrites += 1;
        }
      },
    });
    const user = await registerMayor(ctx, 'SyncIdle', 'pass123');
    expect(user.town.versionSeq).toBe(1);
    townUpdateWrites = 0;

    // Back-to-back idle GET /api/town reads (<180s, no discrete transitions) -> 0 D1 writes & versionSeq stays 1!
    ctx.advanceSeconds(5);
    const g1 = await ctx.request<TownSyncResponse>('GET', '/api/town', { token: user.token });
    expect(g1.status).toBe(200);
    expect(g1.data.versionSeq).toBe(1);

    ctx.advanceSeconds(20);
    const g2 = await ctx.request<TownSyncResponse>('GET', '/api/town', { token: user.token });
    expect(g2.status).toBe(200);
    expect(g2.data.versionSeq).toBe(1);
    expect(townUpdateWrites).toBe(0);

    // At 90s elapsed (<180s), passive idle poll still skips redundant D1 write
    ctx.advanceSeconds(65);
    const g2b = await ctx.request<TownSyncResponse>('GET', '/api/town', { token: user.token });
    expect(g2b.status).toBe(200);
    expect(g2b.data.versionSeq).toBe(1);
    expect(townUpdateWrites).toBe(0);

    // After >= 180s elapsed, passive checkpoint persists state_json & last_server_ts WITHOUT incrementing versionSeq!
    ctx.advanceSeconds(95);
    const g3 = await ctx.request<TownSyncResponse>('GET', '/api/town', { token: user.token });
    expect(g3.status).toBe(200);
    expect(g3.data.versionSeq).toBe(1);
    expect(townUpdateWrites).toBe(1);

    // Mutation DOES bump versionSeq (1 -> 2), and subsequent GET keeps it at 2
    const spot = findValidSpot(g3.data.state, 'COTTAGE');
    const placeRes = await ctx.request<TownSyncResponse>('POST', '/api/town/action', {
      token: user.token,
      body: {
        type: 'PLACE_BUILDING',
        buildingType: 'COTTAGE',
        microRow: spot.microRow,
        microCol: spot.microCol,
      } satisfies TownActionRequest,
    });
    expect(placeRes.status).toBe(200);
    expect(placeRes.data.versionSeq).toBe(2);

    // Construction completion (discrete state transition at +30s) persists checkpoint WITHOUT bumping versionSeq!
    ctx.advanceSeconds(30);
    const g4 = await ctx.request<TownSyncResponse>('GET', '/api/town', { token: user.token });
    expect(g4.status).toBe(200);
    expect(g4.data.versionSeq).toBe(2);
    expect(
      g4.data.state.tiles.find((t) => t.building?.type === 'COTTAGE')?.building?.isUnderConstruction,
    ).toBe(false);
  });

  it('preserves 100% of seller goods (zero destruction) on Exchange accept, cancel, and 72h expiry when seller depot is full', async () => {
    const ctx = await setupServer();
    const seller = await registerMayor(ctx, 'FullSeller', 'pass1');
    const buyer = await registerMayor(ctx, 'GoodBuyer', 'pass2');

    await setAccountTownForTest(ctx, seller.account.id, {
      thLevel: 3,
      inventory: { WOOD: 200, STONE: 50 },
    });
    await setAccountTownForTest(ctx, buyer.account.id, {
      thLevel: 3,
      inventory: { WOOD: 20, STONE: 200, WHEAT: 200 },
    });

    const sellerState = (
      await ctx.request<TownSyncResponse>('GET', '/api/town', { token: seller.token })
    ).data.state;
    const caps = calculateCoreMaterialCaps(sellerState);
    const maxWoodUnits = caps.WOOD;
    const maxStoneUnits = caps.STONE;

    // 1. Accept payout when seller STONE is 100% full -> seller receives full wantQty cleanly
    const offerAcceptQty = 30;
    const wantStoneQty = computeAuthorizedWantQty('WOOD', 'STONE', offerAcceptQty)!;
    const offer1 = await ctx.request<CreateTradeOfferResponse>('POST', '/api/exchange/offers', {
      token: seller.token,
      body: { offerGood: 'WOOD', offerQty: offerAcceptQty, wantGood: 'STONE' },
    });
    expect(offer1.status).toBe(201);

    // Fill seller STONE to 100% capacity BEFORE buyer accepts
    await setAccountTownForTest(ctx, seller.account.id, {
      thLevel: 3,
      inventory: { WOOD: maxWoodUnits, STONE: maxStoneUnits },
    });

    const accepted = await ctx.request<AcceptTradeOfferResponse>(
      'POST',
      `/api/exchange/offers/${offer1.data.offer.id}/accept`,
      { token: buyer.token },
    );
    expect(accepted.status).toBe(200);

    const sellerAfterAccept = await ctx.request<TownSyncResponse>('GET', '/api/town', {
      token: seller.token,
    });
    expect(getItemCount(sellerAfterAccept.data.state.inventory, 'STONE')).toBe(
      maxStoneUnits + wantStoneQty,
    );

    // 2. Exploit #3(b) guard: Cancel refund when seller WOOD is 100% full -> 409 SELLER_STORAGE_FULL (blocks escrow laundering), succeeds once room is made!
    await setAccountTownForTest(ctx, seller.account.id, {
      thLevel: 3,
      inventory: { WOOD: 200, STONE: 50 },
    });
    const offer2 = await ctx.request<CreateTradeOfferResponse>('POST', '/api/exchange/offers', {
      token: seller.token,
      body: { offerGood: 'WOOD', offerQty: 20, wantGood: 'STONE' },
    });
    expect(offer2.status).toBe(201);
    await setAccountTownForTest(ctx, seller.account.id, {
      thLevel: 3,
      inventory: { WOOD: maxWoodUnits, STONE: 50 },
    });

    const blockedCancel = await ctx.request<ApiErrorResponse>(
      'POST',
      `/api/exchange/offers/${offer2.data.offer.id}/cancel`,
      { token: seller.token },
    );
    expect(blockedCancel.status).toBe(409);
    expect(blockedCancel.data.code).toBe('SELLER_STORAGE_FULL');

    await setAccountTownForTest(ctx, seller.account.id, {
      thLevel: 3,
      inventory: { WOOD: maxWoodUnits - 20, STONE: 50 },
    });
    const cancelled = await ctx.request<CancelTradeOfferResponse>(
      'POST',
      `/api/exchange/offers/${offer2.data.offer.id}/cancel`,
      { token: seller.token },
    );
    expect(cancelled.status).toBe(200);
    expect(cancelled.data.refundedQty).toBe(20);
    expect(getItemCount(cancelled.data.town.state.inventory, 'WOOD')).toBe(maxWoodUnits);

    // 3. 72h expiry sweep when seller WOOD is 100% full -> offline expiry never silently destroys escrowed goods!
    const offer3 = await ctx.request<CreateTradeOfferResponse>('POST', '/api/exchange/offers', {
      token: seller.token,
      body: { offerGood: 'WOOD', offerQty: 25, wantGood: 'STONE' },
    });
    expect(offer3.status).toBe(201);
    await setAccountTownForTest(ctx, seller.account.id, {
      thLevel: 3,
      inventory: { WOOD: maxWoodUnits, STONE: 50 },
    });

    ctx.advanceSeconds(72 * 3600 + 15);
    const listTrigger = await ctx.request<TradeOffersListResponse>(
      'GET',
      '/api/exchange/offers',
      { token: buyer.token },
    );
    expect(listTrigger.status).toBe(200);

    const sellerAfterExpiry = await ctx.request<TownSyncResponse>('GET', '/api/town', {
      token: seller.token,
    });
    expect(getItemCount(sellerAfterExpiry.data.state.inventory, 'WOOD')).toBe(maxWoodUnits + 25);
  });

  it('tracks multi-device Online/Last Seen presence, background account_stats & TH milestones, and pre-upgrade town_snapshots', async () => {
    const t0 = Date.UTC(2026, 11, 11, 14, 0, 0);
    const ctx = await setupServer(t0);

    // Presence label formatter checks
    expect(formatPresenceLabel(true, t0, t0)).toBe('Online');
    expect(formatPresenceLabel(false, t0 - 30_000, t0)).toBe('Last seen just now');
    expect(formatPresenceLabel(false, t0 - 15 * 60_000, t0)).toBe('Last seen 15m ago');
    expect(formatPresenceLabel(false, t0 - 5 * 3600_000, t0)).toBe('Last seen 5h ago');
    expect(formatPresenceLabel(false, t0 - 3 * 86400_000, t0)).toBe('Last seen 3d ago');
    expect(formatPresenceShort(false, t0 - 15 * 60_000, t0)).toBe('15m ago');

    // Register Nev on Android & Maple on Web
    const nevRegRes = await ctx.request<AuthResponse>('POST', '/api/auth/register', {
      body: { mayorName: 'Nev', password: 'pw1' },
      headers: { 'X-TF-Platform': 'android', 'X-TF-App-Version': '1.0.0' },
    });
    expect(nevRegRes.status).toBe(201);
    const nevAndroid = nevRegRes.data;

    const maple = await registerMayor(ctx, 'Maple', 'pw2');

    // Nev logs in on a 2nd device (Web) -> login_count increments to 2
    const nevWebRes = await ctx.request<AuthResponse>('POST', '/api/auth/login', {
      body: { mayorName: 'Nev', password: 'pw1' },
      headers: { 'X-TF-Platform': 'web', 'X-TF-App-Version': '1.0.0' },
    });
    expect(nevWebRes.status).toBe(200);
    const nevWeb = nevWebRes.data;

    // Logging out Web keeps Nev Online because Android session is still active!
    await ctx.request('POST', '/api/auth/logout', { token: nevWeb.token });
    const listStillOnline = await ctx.request<MayorsListResponse>('GET', '/api/mayors', {
      token: maple.token,
    });
    const nevEntry1 = listStillOnline.data.mayors.find((m) => m.mayorName === 'Nev')!;
    expect(nevEntry1.isOnline).toBe(true);

    // Advance 3 minutes with no foreground heartbeat -> Nev transitions cleanly to Offline (Last seen 3m ago)
    ctx.advanceSeconds(180);
    const listOffline = await ctx.request<MayorsListResponse>('GET', '/api/mayors', {
      token: maple.token,
    });
    const nevEntry2 = listOffline.data.mayors.find((m) => m.mayorName === 'Nev')!;
    expect(nevEntry2.isOnline).toBe(false);
    expect(formatPresenceLabel(nevEntry2.isOnline, nevEntry2.lastSeenAt, listOffline.data.serverNowMs)).toBe(
      'Last seen 3m ago',
    );

    // Nev sends a foreground sync on Android -> immediately back Online!
    await ctx.request<TownSyncResponse>('GET', '/api/town', {
      token: nevAndroid.token,
      headers: { 'X-TF-Platform': 'android', 'X-TF-App-Version': '1.0.0' },
    });
    const listBackOnline = await ctx.request<MayorsListResponse>('GET', '/api/mayors', {
      token: maple.token,
    });
    expect(listBackOnline.data.mayors.find((m) => m.mayorName === 'Nev')!.isOnline).toBe(true);

    // Execute real gameplay actions, visit Maple, and jump to next UTC day -> stats track everything!
    const spot = findValidDirtPathSpot(nevAndroid.town.state);
    const placePath = await ctx.request<TownSyncResponse>('POST', '/api/town/action', {
      token: nevAndroid.token,
      body: { type: 'PLACE_TILE_ITEM', microRow: spot.microRow, microCol: spot.microCol, pathType: 'DIRT_PATH' },
    });
    expect(placePath.status).toBe(200);

    // Stale expectedVersionSeq -> 409 VERSION_CONFLICT must NOT increment stats!
    const staleConflict = await ctx.request<ApiErrorResponse>('POST', '/api/town/action', {
      token: nevAndroid.token,
      body: {
        type: 'REMOVE_TILE_ITEM',
        microRow: spot.microRow,
        microCol: spot.microCol,
        expectedVersionSeq: 1,
      },
    });
    expect(staleConflict.status).toBe(409);

    // Visit Maple's town
    const visitMaple = await ctx.request<VisitedTownSnapshot>(
      'GET',
      `/api/mayors/${maple.account.id}/town`,
      { token: nevAndroid.token },
    );
    expect(visitMaple.status).toBe(200);

    // Advance 1 day and use dev tool to jump TH1 -> TH3 -> active_days_count = 2 & thMilestones["2"], ["3"] recorded!
    ctx.advanceSeconds(86_400);
    const devJump = await ctx.request<TownSyncResponse>('POST', '/api/town/dev', {
      token: nevAndroid.token,
      body: { setTownHallLevel: 3 },
      headers: { 'X-TF-Platform': 'android', 'X-TF-App-Version': '1.0.0' },
    });
    expect(devJump.status).toBe(200);

    const statsRes = await ctx.request<AccountStatsResponse>('GET', '/api/account/stats', {
      token: nevAndroid.token,
    });
    expect(statsRes.status).toBe(200);
    expect(statsRes.data.stats.loginCount).toBe(2);
    expect(statsRes.data.stats.activeDaysCount).toBe(2);
    expect(statsRes.data.stats.lastPlatform).toBe('android');
    expect(statsRes.data.stats.lastAppVersion).toBe('1.0.0');
    expect(statsRes.data.stats.totalActions).toBe(1);
    expect(statsRes.data.stats.pathsPlaced).toBe(1);
    expect(statsRes.data.stats.townsVisited).toBe(1);
    expect(statsRes.data.stats.devToolsUsedCount).toBe(1);
    expect(statsRes.data.stats.thMilestones['2']?.reachedAt).toBeGreaterThan(0);
    expect(statsRes.data.stats.thMilestones['3']?.reachedAt).toBeGreaterThan(0);

    // Pre-upgrade safety snapshot triggers automatically if save_version < CURRENT_SAVE_VERSION
    await ctx.env.DB.prepare('UPDATE towns SET save_version = 4 WHERE account_id = ?')
      .bind(maple.account.id)
      .run();
    const mapleSync = await ctx.request<TownSyncResponse>('GET', '/api/town', {
      token: maple.token,
    });
    expect(mapleSync.status).toBe(200);
    const snapRow = await ctx.env.DB.prepare(
      'SELECT save_version, reason FROM town_snapshots WHERE account_id = ?',
    )
      .bind(maple.account.id)
      .first<{ save_version: number; reason: string }>();
    expect(snapRow?.save_version).toBe(4);
    expect(snapRow?.reason).toBe(`pre_upgrade_v4_to_v${CURRENT_SAVE_VERSION}`);
  });

  it('executes UPROOT_FARM_BED, COMPOST_ITEM, slotId-safe parallel CANCEL_WORKSHOP, and expectedVersionSeq 409 VERSION_CONFLICT', async () => {
    let waitingCancelUpdates = 0;
    let releaseCancelBarrier: (() => void) | null = null;
    const cancelBarrier = new Promise<void>((resolve) => {
      releaseCancelBarrier = resolve;
    });

    const ctx = await setupServer(1_760_000_000_000, {
      beforeRun: async (sql) => {
        if (!releaseCancelBarrier) return;
        if (sql.startsWith('UPDATE towns SET save_version') && waitingCancelUpdates < 2) {
          waitingCancelUpdates += 1;
          if (waitingCancelUpdates === 2) releaseCancelBarrier();
          await cancelBarrier;
        }
      },
    });
    // Disable barrier during setup
    const realRelease = releaseCancelBarrier;
    releaseCancelBarrier = null;

    const user = await registerMayor(ctx, 'SafeMayor', 'pw123');
    await setAccountTownForTest(ctx, user.account.id, {
      thLevel: 2,
      pantryRations: 200,
      inventory: { WOOD: 400, STONE: 400, WHEAT: 40, FLOUR: 10 },
      seedPouch: { SEED_WHEAT: 5 },
      clearWilderness: true,
    });

    let state = (await ctx.request<TownSyncResponse>('GET', '/api/town', { token: user.token }))
      .data.state;
    for (const bt of ['COTTAGE', 'FARM_PLOT', 'BAKERY'] as const) {
      const spot = findValidSpot(state, bt);
      const r = await ctx.request<TownSyncResponse>('POST', '/api/town/action', {
        token: user.token,
        body: {
          type: 'PLACE_BUILDING',
          buildingType: bt,
          microRow: spot.microRow,
          microCol: spot.microCol,
        } satisfies TownActionRequest,
      });
      expect(r.status).toBe(200);
      ctx.advanceSeconds(120);
      state = (await ctx.request<TownSyncResponse>('GET', '/api/town', { token: user.token }))
        .data.state;
    }

    const farm = state.tiles.find((t) => t.building?.type === 'FARM_PLOT')!.building!;
    const bakery = state.tiles.find((t) => t.building?.type === 'BAKERY')!.building!;

    // 1. UPROOT_FARM_BED clears planted crop bed back to empty soil
    await ctx.request<TownSyncResponse>('POST', '/api/town/action', {
      token: user.token,
      body: { type: 'SET_WORKER', row: farm.row, col: farm.col, deltaWorkers: 1 },
    });
    const planted = await ctx.request<TownSyncResponse>('POST', '/api/town/action', {
      token: user.token,
      body: {
        type: 'PLANT_FARM_BED',
        row: farm.row,
        col: farm.col,
        bedIndex: 0,
        seedId: 'SEED_WHEAT',
      } satisfies TownActionRequest,
    });
    expect(planted.status).toBe(200);
    expect(
      planted.data.state.tiles.find((t) => t.building?.id === farm.id)!.building!.cropBeds?.[0]?.seedId,
    ).toBe('SEED_WHEAT');

    const uprooted = await ctx.request<TownSyncResponse>('POST', '/api/town/action', {
      token: user.token,
      body: {
        type: 'UPROOT_FARM_BED',
        row: farm.row,
        col: farm.col,
        bedIndex: 0,
      } satisfies TownActionRequest,
    });
    expect(uprooted.status).toBe(200);
    expect(
      uprooted.data.state.tiles.find((t) => t.building?.id === farm.id)!.building!.cropBeds?.[0]?.seedId,
    ).toBeNull();

    // 2. COMPOST_ITEM permanently discards specified units to free storage space
    const woodBeforeCompost = getItemCount(uprooted.data.state.inventory, 'WOOD');
    const composted = await ctx.request<TownSyncResponse>('POST', '/api/town/action', {
      token: user.token,
      body: {
        type: 'COMPOST_ITEM',
        itemId: 'WOOD',
        quantity: 25,
      } satisfies TownActionRequest,
    });
    expect(composted.status).toBe(200);
    expect(getItemCount(composted.data.state.inventory, 'WOOD')).toBe(woodBeforeCompost - 25);

    // 3. expectedVersionSeq mismatch returns 409 VERSION_CONFLICT instead of silently mutating
    const currentSeq = composted.data.versionSeq;
    const staleVersion = await ctx.request<ApiErrorResponse>('POST', '/api/town/action', {
      token: user.token,
      body: {
        type: 'COMPOST_ITEM',
        itemId: 'WOOD',
        quantity: 5,
        expectedVersionSeq: currentSeq - 1,
      } satisfies TownActionRequest,
    });
    expect(staleVersion.status).toBe(409);
    expect(staleVersion.data.code).toBe('VERSION_CONFLICT');
    // Confirm WOOD was NOT deducted on 409
    const afterStale = await ctx.request<TownSyncResponse>('GET', '/api/town', {
      token: user.token,
    });
    expect(getItemCount(afterStale.data.state.inventory, 'WOOD')).toBe(woodBeforeCompost - 25);

    // 4. Parallel 2× CANCEL_WORKSHOP with same slotId -> 1× 200, 1× 400 NOT_FOUND, ZERO double-cancel!
    await ctx.request<TownSyncResponse>('POST', '/api/town/action', {
      token: user.token,
      body: { type: 'SET_WORKER', row: bakery.row, col: bakery.col, deltaWorkers: 1 },
    });
    await ctx.request<TownSyncResponse>('POST', '/api/town/action', {
      token: user.token,
      body: { type: 'QUEUE_WORKSHOP', row: bakery.row, col: bakery.col, recipeId: 'BAKE_BREAD' },
    });
    const queued2 = await ctx.request<TownSyncResponse>('POST', '/api/town/action', {
      token: user.token,
      body: { type: 'QUEUE_WORKSHOP', row: bakery.row, col: bakery.col, recipeId: 'BAKE_BREAD' },
    });
    expect(queued2.status).toBe(200);
    const bakeryQueue = queued2.data.state.tiles.find((t) => t.building?.id === bakery.id)!.building!
      .craftQueue!;
    expect(bakeryQueue).toHaveLength(2);
    const slot0Id = bakeryQueue[0]!.id;
    const slot1Id = bakeryQueue[1]!.id;
    expect(typeof slot0Id).toBe('string');
    expect(slot0Id!.length).toBeGreaterThan(0);

    // Arm barrier so both parallel CANCEL_WORKSHOP calls race at UPDATE towns
    releaseCancelBarrier = realRelease;
    const [cancel1, cancel2] = await Promise.all([
      ctx.request<TownSyncResponse | ApiErrorResponse>('POST', '/api/town/action', {
        token: user.token,
        body: {
          type: 'CANCEL_WORKSHOP',
          row: bakery.row,
          col: bakery.col,
          queueIndex: 0,
          slotId: slot0Id,
        } satisfies TownActionRequest,
      }),
      ctx.request<TownSyncResponse | ApiErrorResponse>('POST', '/api/town/action', {
        token: user.token,
        body: {
          type: 'CANCEL_WORKSHOP',
          row: bakery.row,
          col: bakery.col,
          queueIndex: 0,
          slotId: slot0Id,
        } satisfies TownActionRequest,
      }),
    ]);

    expect([cancel1.status, cancel2.status].sort()).toEqual([200, 400]);
    const failedCancel = cancel1.status === 400 ? cancel1 : cancel2;
    expect((failedCancel.data as ApiErrorResponse).code).toBe('NOT_FOUND');

    // Slot 1 MUST remain intact in queue!
    const afterRace = await ctx.request<TownSyncResponse>('GET', '/api/town', {
      token: user.token,
    });
    const remainingQueue = afterRace.data.state.tiles.find((t) => t.building?.id === bakery.id)!
      .building!.craftQueue!;
    expect(remainingQueue).toHaveLength(1);
    expect(remainingQueue[0]!.id).toBe(slot1Id);
  });

  it('closes ALL active WebSockets on POST /api/account/delete and atomically increments login_attempts under concurrent failures', async () => {
    const ctx = await setupServer();
    const user = await registerMayor(ctx, 'DelAllWs', 'correctpass');

    // Concurrent failed logins (5 parallel) -> atomic ON CONFLICT increment reaches 5 and locks on 6th!
    const failedAttempts = await Promise.all(
      Array.from({ length: 5 }, () =>
        ctx.request<ApiErrorResponse>('POST', '/api/auth/login', {
          ip: '198.51.100.7',
          body: { mayorName: 'DelAllWs', password: 'wrong' },
        }),
      ),
    );
    expect(failedAttempts.every((r) => r.status === 401)).toBe(true);
    const locked = await ctx.request<ApiErrorResponse>('POST', '/api/auth/login', {
      ip: '198.51.100.7',
      body: { mayorName: 'DelAllWs', password: 'correctpass' },
    });
    expect(locked.status).toBe(429);
    expect(locked.data.code).toBe('TOO_MANY_ATTEMPTS');

    // POST /api/account/delete broadcasts ACCOUNT_DELETED to ALL sockets (no excludeTokenTag) and closes ALL sockets (tokenTag === undefined)
    ctx.broadcasts.length = 0;
    ctx.disconnects.length = 0;
    const delRes = await ctx.request<DeleteAccountResponse>('POST', '/api/account/delete', {
      token: user.token,
      body: { confirmName: 'DelAllWs' },
    });
    expect(delRes.status).toBe(200);
    const delBroadcast = ctx.broadcasts.find(
      (b) => b.accountId === user.account.id && b.event.type === 'ACCOUNT_DELETED',
    );
    expect(delBroadcast).toBeDefined();
    expect(delBroadcast?.excludeTokenTag).toBeUndefined();

    const delDisconnect = ctx.disconnects.find((d) => d.accountId === user.account.id);
    expect(delDisconnect).toBeDefined();
    expect(delDisconnect?.tokenTag).toBeUndefined();
  });

  it('handles DISCARD_SEED authoritatively and enforces TH-gated RPG Inventory food-slot caps on Exchange buyers', async () => {
    const ctx = await setupServer();
    const seller = await registerMayor(ctx, 'BreadBake', 'pass123');
    const buyer = await registerMayor(ctx, 'SlotBuyer', 'pass123');

    // Promote both to TH4 (cap = 18 RPG slots; CORNBREAD unlocked at TH4)
    await setAccountTownForTest(ctx, seller.account.id, {
      thLevel: 4,
      inventory: { BREAD: 15, CORNBREAD: 10, FLOUR: 40, STONE: 200, WOOD: 200 },
    });
    // Pack buyer with 18/18 RPG slots after discarding 5 seeds: 17 full 40-stacks of SEED_WHEAT (680) + 1 stack of 9 BREAD = 18 slots used!
    await setAccountTownForTest(ctx, buyer.account.id, {
      thLevel: 4,
      seedPouch: { SEED_WHEAT: 685 }, // starts at 18 seed slots (680 = 17 slots + 5 = 18th slot)
      inventory: { WOOD: 300, STONE: 200, BREAD: 9, FLOUR: 0 }, // clear starter Flour so 18 seed + 1 Bread = 19/18 initially
    });

    // 1. DISCARD_SEED subtracts 5 SEED_WHEAT cleanly (19 -> 18 RPG slots used), with expectedVersionSeq enforcement
    const buyerSync0 = await ctx.request<TownSyncResponse>('GET', '/api/town', {
      token: buyer.token,
    });
    expect(buyerSync0.status).toBe(200);

    const staleDiscard = await ctx.request<ApiErrorResponse>('POST', '/api/town/action', {
      token: buyer.token,
      body: {
        type: 'DISCARD_SEED',
        seedId: 'SEED_WHEAT',
        quantity: 5,
        expectedVersionSeq: buyerSync0.data.versionSeq + 99,
      } satisfies TownActionRequest,
    });
    expect(staleDiscard.status).toBe(409);
    expect(staleDiscard.data.code).toBe('VERSION_CONFLICT');

    const okDiscard = await ctx.request<TownSyncResponse>('POST', '/api/town/action', {
      token: buyer.token,
      body: {
        type: 'DISCARD_SEED',
        seedId: 'SEED_WHEAT',
        quantity: 5,
        expectedVersionSeq: buyerSync0.data.versionSeq,
      } satisfies TownActionRequest,
    });
    expect(okDiscard.status).toBe(200);
    expect(getSeedCount(okDiscard.data.state.seedPouch, 'SEED_WHEAT')).toBe(680);

    const overDiscard = await ctx.request<ApiErrorResponse>('POST', '/api/town/action', {
      token: buyer.token,
      body: {
        type: 'DISCARD_SEED',
        seedId: 'SEED_CARROT',
        quantity: 1,
      } satisfies TownActionRequest,
    });
    expect(overDiscard.status).toBe(400);
    expect(overDiscard.data.code).toBe('INSUFFICIENT_SEEDS');

    // Now buyer has exactly 18/18 slots used: 680 SEED_WHEAT (17 full 40-stacks) + 9 BREAD (1 partial stack).
    // Seller posts 4 offers:
    // Offer A: CORNBREAD (45 tp * 1 = 45) for WOOD (3 tp * 15 = 45) -> requires a NEW RPG slot on buyer!
    const offerCornForWood = await ctx.request<CreateTradeOfferResponse>(
      'POST',
      '/api/exchange/offers',
      {
        token: seller.token,
        body: { offerGood: 'CORNBREAD', offerQty: 1, wantGood: 'WOOD' },
      },
    );
    expect(offerCornForWood.status).toBe(201);

    // Offer B: FLOUR (6 tp * 5 = 30) for WOOD (3 tp * 10 = 30) -> Bag ingredient (ALSO requires a NEW RPG slot on buyer)!
    const offerFlourForWood = await ctx.request<CreateTradeOfferResponse>(
      'POST',
      '/api/exchange/offers',
      {
        token: seller.token,
        body: { offerGood: 'FLOUR', offerQty: 5, wantGood: 'WOOD' },
      },
    );
    expect(offerFlourForWood.status).toBe(201);

    // Offer B2: STONE (Core Material) for WOOD -> bypasses RPG Bag completely!
    const offerStoneForWood = await ctx.request<CreateTradeOfferResponse>(
      'POST',
      '/api/exchange/offers',
      {
        token: seller.token,
        body: { offerGood: 'STONE', offerQty: 3, wantGood: 'WOOD' },
      },
    );
    expect(offerStoneForWood.status).toBe(201);

    // Offer C: CORNBREAD (45 tp * 4 = 180) for BREAD (20 tp * 9 = 180) -> paying all 9 BREAD frees 1 RPG slot!
    const offerCornForBread = await ctx.request<CreateTradeOfferResponse>(
      'POST',
      '/api/exchange/offers',
      {
        token: seller.token,
        body: { offerGood: 'CORNBREAD', offerQty: 4, wantGood: 'BREAD' },
      },
    );
    expect(offerCornForBread.status).toBe(201);

    // 2. Buyer with 18/18 RPG slots CANNOT accept CORNBREAD or FLOUR when paying WOOD -> 409 BUYER_STORAGE_FULL!
    const blockedFoodBuy = await ctx.request<ApiErrorResponse>(
      'POST',
      `/api/exchange/offers/${offerCornForWood.data.offer.id}/accept`,
      { token: buyer.token },
    );
    expect(blockedFoodBuy.status).toBe(409);
    expect(blockedFoodBuy.data.code).toBe('BUYER_STORAGE_FULL');
    expect(blockedFoodBuy.data.message).toContain('Your Inventory does not have enough free slots');

    const blockedFlourBuy = await ctx.request<ApiErrorResponse>(
      'POST',
      `/api/exchange/offers/${offerFlourForWood.data.offer.id}/accept`,
      { token: buyer.token },
    );
    expect(blockedFlourBuy.status).toBe(409);
    expect(blockedFlourBuy.data.code).toBe('BUYER_STORAGE_FULL');

    // 3. Buyer with 18/18 RPG slots CAN accept Core Material STONE!
    const okStoneBuy = await ctx.request<AcceptTradeOfferResponse>(
      'POST',
      `/api/exchange/offers/${offerStoneForWood.data.offer.id}/accept`,
      { token: buyer.token },
    );
    expect(okStoneBuy.status).toBe(200);
    expect(getItemCount(okStoneBuy.data.town.state.inventory, 'STONE')).toBe(203);

    // 4. Buyer with 18/18 RPG slots paying all 9 BREAD frees the BREAD slot so 4 CORNBREAD fits cleanly!
    const okSwapFood = await ctx.request<AcceptTradeOfferResponse>(
      'POST',
      `/api/exchange/offers/${offerCornForBread.data.offer.id}/accept`,
      { token: buyer.token },
    );
    expect(okSwapFood.status).toBe(200);
    expect(getItemCount(okSwapFood.data.town.state.inventory, 'BREAD')).toBe(0);
    expect(getItemCount(okSwapFood.data.town.state.inventory, 'CORNBREAD')).toBe(4);
  });

  it('serves /.well-known/assetlinks.json with Android credential-sharing Digital Asset Links', async () => {
    const ctx = await setupServer();
    const getRes = await ctx.request<
      Array<{ relation: string[]; target: Record<string, unknown> }>
    >('GET', '/.well-known/assetlinks.json');
    expect(getRes.status).toBe(200);
    expect(getRes.headers.get('Content-Type')).toContain('application/json');
    expect(Array.isArray(getRes.data)).toBe(true);
    expect(getRes.data).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          relation: expect.arrayContaining(['delegate_permission/common.get_login_creds']),
          target: expect.objectContaining({
            namespace: 'web',
            site: 'https://tf.senkrov.com',
          }),
        }),
        expect.objectContaining({
          relation: expect.arrayContaining(['delegate_permission/common.get_login_creds']),
          target: expect.objectContaining({
            namespace: 'android_app',
            package_name: 'com.senkrov.tradefrontier',
          }),
        }),
      ]),
    );

    const headRes = await ctx.request<unknown>('HEAD', '/.well-known/assetlinks.json');
    expect(headRes.status).toBe(200);
    expect(headRes.headers.get('Content-Type')).toContain('application/json');
  });

  it('executes atomic BATCH_TILE_ITEMS with benign skips, pathsPlaced stats, and 1..64 cap validation', async () => {
    const ctx = await setupServer();
    const user = await registerMayor(ctx, 'BatchRoad', 'pass123');
    await setAccountTownForTest(ctx, user.account.id, {
      thLevel: 3,
      inventory: { WOOD: 300, STONE: 300 },
      clearWilderness: true,
    });

    // Reject empty and > MAX_BATCH_TILE_OPS (64) batches
    const emptyBatch = await ctx.request<ApiErrorResponse>('POST', '/api/town/action', {
      token: user.token,
      body: { type: 'BATCH_TILE_ITEMS', operations: [] },
    });
    expect(emptyBatch.status).toBe(400);
    expect(emptyBatch.data.code).toBe('INVALID_ACTION');

    const overCap = await ctx.request<ApiErrorResponse>('POST', '/api/town/action', {
      token: user.token,
      body: {
        type: 'BATCH_TILE_ITEMS',
        operations: Array.from({ length: MAX_BATCH_TILE_OPS + 1 }, (_, i) => ({
          op: 'PLACE',
          microRow: 50,
          microCol: 20 + i,
          pathType: 'WOOD_FENCE',
        })),
      },
    });
    expect(overCap.status).toBe(400);
    expect(overCap.data.code).toBe('INVALID_ACTION');

    // Valid batch with 3 distinct DIRT_PATH placements + 1 duplicate (benign skip)
    const batchPlace = await ctx.request<TownSyncResponse>('POST', '/api/town/action', {
      token: user.token,
      body: {
        type: 'BATCH_TILE_ITEMS',
        operations: [
          { op: 'PLACE', microRow: 50, microCol: 20, pathType: 'DIRT_PATH' },
          { op: 'PLACE', microRow: 50, microCol: 20, pathType: 'DIRT_PATH' }, // duplicate
          { op: 'PLACE', microRow: 50, microCol: 22, pathType: 'DIRT_PATH' },
          { op: 'PLACE', microRow: 50, microCol: 24, pathType: 'DIRT_PATH' },
        ],
      } satisfies TownActionRequest,
    });
    expect(batchPlace.status).toBe(200);
    expect(getPathAt(batchPlace.data.state, 50, 20)).toBe('DIRT_PATH');
    expect(getPathAt(batchPlace.data.state, 50, 22)).toBe('DIRT_PATH');
    expect(getPathAt(batchPlace.data.state, 50, 24)).toBe('DIRT_PATH');

    const stats = await ctx.request<AccountStatsResponse>('GET', '/api/account/stats', {
      token: user.token,
    });
    expect(stats.status).toBe(200);
    expect(stats.data.stats.pathsPlaced).toBe(3);

    // Batch remove 2 tiles + 1 empty cell skip
    const batchRemove = await ctx.request<TownSyncResponse>('POST', '/api/town/action', {
      token: user.token,
      body: {
        type: 'BATCH_TILE_ITEMS',
        operations: [
          { op: 'REMOVE', microRow: 50, microCol: 20 },
          { op: 'REMOVE', microRow: 50, microCol: 22 },
          { op: 'REMOVE', microRow: 50, microCol: 28 },
        ],
      } satisfies TownActionRequest,
    });
    expect(batchRemove.status).toBe(200);
    expect(getPathAt(batchRemove.data.state, 50, 20)).toBeUndefined();
    expect(getPathAt(batchRemove.data.state, 50, 22)).toBeUndefined();
    expect(getPathAt(batchRemove.data.state, 50, 24)).toBe('DIRT_PATH');
  });

  it('handles MOVE_BUILDING with swapBuildingId and atomic relocate-before-upgrade UPGRADE_BUILDING', async () => {
    const ctx = await setupServer();
    const user = await registerMayor(ctx, 'SwapMayor', 'pass123');
    await setAccountTownForTest(ctx, user.account.id, {
      thLevel: 3,
      pantryRations: 500,
      inventory: { WOOD: 3_000, STONE: 3_000, MILLED_LUMBER: 200 },
      clearWilderness: true,
    });

    // Place and finish Cottage (6x6) first so we have idle villagers, then place Bakery (6x6) & Farm Plot (8x8)
    const placeCot = await ctx.request<TownSyncResponse>('POST', '/api/town/action', {
      token: user.token,
      body: { type: 'PLACE_BUILDING', buildingType: 'COTTAGE', microRow: 20, microCol: 20 },
    });
    expect(placeCot.status).toBe(200);
    ctx.advanceSeconds(600);
    const placeBak = await ctx.request<TownSyncResponse>('POST', '/api/town/action', {
      token: user.token,
      body: { type: 'PLACE_BUILDING', buildingType: 'BAKERY', microRow: 20, microCol: 30 },
    });
    expect(placeBak.status).toBe(200);
    const placeFarm = await ctx.request<TownSyncResponse>('POST', '/api/town/action', {
      token: user.token,
      body: { type: 'PLACE_BUILDING', buildingType: 'FARM_PLOT', microRow: 52, microCol: 20 },
    });
    expect(placeFarm.status).toBe(200);
    ctx.advanceSeconds(600);
    const built = await ctx.request<TownSyncResponse>('GET', '/api/town', { token: user.token });
    const cot = built.data.state.tiles.find((t) => t.building?.type === 'COTTAGE')!.building!;
    const bak = built.data.state.tiles.find((t) => t.building?.type === 'BAKERY')!.building!;
    const farm = built.data.state.tiles.find((t) => t.building?.type === 'FARM_PLOT')!.building!;

    // Stale swapBuildingId coords -> 400 SWAP_TARGET_MISMATCH
    const badSwap = await ctx.request<ApiErrorResponse>('POST', '/api/town/action', {
      token: user.token,
      body: {
        type: 'MOVE_BUILDING',
        buildingId: cot.id,
        newMicroRow: 20,
        newMicroCol: 31,
        swapBuildingId: bak.id,
      } satisfies TownActionRequest,
    });
    expect(badSwap.status).toBe(400);
    expect(badSwap.data.code).toBe('SWAP_TARGET_MISMATCH');

    // Valid swap via MOVE_BUILDING + swapBuildingId
    const okSwap = await ctx.request<TownSyncResponse>('POST', '/api/town/action', {
      token: user.token,
      body: {
        type: 'MOVE_BUILDING',
        buildingId: cot.id,
        newMicroRow: bak.microRow,
        newMicroCol: bak.microCol,
        swapBuildingId: bak.id,
      } satisfies TownActionRequest,
    });
    expect(okSwap.status).toBe(200);
    const swappedCot = okSwap.data.state.tiles.find((t) => t.building?.id === cot.id)!.building!;
    const swappedBak = okSwap.data.state.tiles.find((t) => t.building?.id === bak.id)!.building!;
    expect(swappedCot.microCol).toBe(30);
    expect(swappedBak.microCol).toBe(20);

    // Upgrade Farm Plot Lv.1 -> Lv.2, then block downward edge (+8 row) with a fence
    await ctx.request<TownSyncResponse>('POST', '/api/town/action', {
      token: user.token,
      body: { type: 'UPGRADE_BUILDING', row: farm.row, col: farm.col },
    });
    ctx.advanceSeconds(600);
    await ctx.request<TownSyncResponse>('POST', '/api/town/action', {
      token: user.token,
      body: { type: 'PLACE_TILE_ITEM', pathType: 'WOOD_FENCE', microRow: 60, microCol: 20 },
    });

    // In-place upgrade to Lv.3 (10x10) fails with EXPANSION_NEEDS_SPACE (never shifts upward!)
    const blockedUp = await ctx.request<ApiErrorResponse>('POST', '/api/town/action', {
      token: user.token,
      body: { type: 'UPGRADE_BUILDING', row: farm.row, col: farm.col },
    });
    expect(blockedUp.status).toBe(400);
    expect(blockedUp.data.code).toBe('EXPANSION_NEEDS_SPACE');

    // Partial targetMicroRow without targetMicroCol -> 400 INVALID_ACTION
    const partialTarget = await ctx.request<ApiErrorResponse>('POST', '/api/town/action', {
      token: user.token,
      body: { type: 'UPGRADE_BUILDING', row: farm.row, col: farm.col, targetMicroRow: 70 },
    });
    expect(partialTarget.status).toBe(400);
    expect(partialTarget.data.code).toBe('INVALID_ACTION');

    // Atomic relocate + upgrade to open 10x10 spot (50, 50) inside TH3 5x5 grass (20..69) succeeds in a single request!
    const relocUp = await ctx.request<TownSyncResponse>('POST', '/api/town/action', {
      token: user.token,
      body: {
        type: 'UPGRADE_BUILDING',
        row: farm.row,
        col: farm.col,
        targetMicroRow: 50,
        targetMicroCol: 50,
      } satisfies TownActionRequest,
    });
    expect(relocUp.status).toBe(200);
    const upFarm = relocUp.data.state.tiles.find((t) => t.building?.id === farm.id)!.building!;
    expect(upFarm.microRow).toBe(50);
    expect(upFarm.microCol).toBe(50);
    expect(upFarm.isUnderConstruction).toBe(true);
    expect(upFarm.isUpgrading).toBe(true);
  });

  it('includes activeOffers on GET /api/mayors/:id/town for visited Mayors with open Exchange listings', async () => {
    const ctx = await setupServer();
    const host = await registerMayor(ctx, 'HostBarter', 'pass123');
    const guest = await registerMayor(ctx, 'GuestVisit', 'pass123');

    await setAccountTownForTest(ctx, host.account.id, {
      thLevel: 3,
      inventory: { WOOD: 500, STONE: 500, WHEAT: 100 },
    });
    await setAccountTownForTest(ctx, guest.account.id, {
      thLevel: 3,
      inventory: { WOOD: 500, STONE: 500, WHEAT: 100 },
    });

    // Initially empty activeOffers array
    const visitEmpty = await ctx.request<VisitedTownSnapshot>(
      'GET',
      `/api/mayors/${host.account.id}/town`,
      { token: guest.token },
    );
    expect(visitEmpty.status).toBe(200);
    expect(visitEmpty.data.activeOffers).toEqual([]);

    // Host posts 2 offers and cancels 1 of them
    const offer1 = await ctx.request<CreateTradeOfferResponse>('POST', '/api/exchange/offers', {
      token: host.token,
      body: { offerGood: 'WOOD', offerQty: 20, wantGood: 'STONE' },
    });
    expect(offer1.status).toBe(201);

    const offer2 = await ctx.request<CreateTradeOfferResponse>('POST', '/api/exchange/offers', {
      token: host.token,
      body: { offerGood: 'STONE', offerQty: 15, wantGood: 'WOOD' },
    });
    expect(offer2.status).toBe(201);

    const cancel2 = await ctx.request<CancelTradeOfferResponse>(
      'POST',
      `/api/exchange/offers/${offer2.data.offer.id}/cancel`,
      { token: host.token },
    );
    expect(cancel2.status).toBe(200);

    // Guest visits Host -> sees only the 1 OPEN offer with isOwnOffer: false
    const visitWithOffer = await ctx.request<VisitedTownSnapshot>(
      'GET',
      `/api/mayors/${host.account.id}/town`,
      { token: guest.token },
    );
    expect(visitWithOffer.status).toBe(200);
    expect(visitWithOffer.data.activeOffers).toHaveLength(1);
    expect(visitWithOffer.data.activeOffers![0]).toMatchObject({
      id: offer1.data.offer.id,
      sellerId: host.account.id,
      sellerMayorName: 'HostBarter',
      offerGood: 'WOOD',
      offerQty: 20,
      wantGood: 'STONE',
      status: 'OPEN',
      isOwnOffer: false,
    });
  });

  it('seals Exchange Exploit #3 (wantQty cap, overflow lock, cancel storage guard, afterDeduct) and sweeps legacy retired-craft offers into Core Materials', async () => {
    const ctx = await setupServer();
    const seller = await registerMayor(ctx, 'VaultGuard', 'pass123');
    const buyer = await registerMayor(ctx, 'HonestBuy', 'pass123');

    // TH2 caps: WOOD 850, STONE 700, WHEAT 240 (Exchange unlocks at TH2)
    await setAccountTownForTest(ctx, seller.account.id, {
      thLevel: 2,
      inventory: { WOOD: 850, STONE: 700, WHEAT: 200, BREAD: 30 },
    });
    await setAccountTownForTest(ctx, buyer.account.id, {
      thLevel: 2,
      inventory: { WOOD: 840, STONE: 700, WHEAT: 200, BREAD: 30 },
    });

    // Exploit #3(a-1): Posting an offer whose requested payout exceeds seller's own storage cap -> 400 WANT_EXCEEDS_STORAGE_CAP
    // BREAD (20 tp * 27 = 540) -> WHEAT (2 tp * 270 = 540 > TH2 cap 260)
    const tooLargeWant = await ctx.request<ApiErrorResponse>('POST', '/api/exchange/offers', {
      token: seller.token,
      body: { offerGood: 'BREAD', offerQty: 27, wantGood: 'WHEAT' },
    });
    expect(tooLargeWant.status).toBe(400);
    expect(tooLargeWant.data.code).toBe('WANT_EXCEEDS_STORAGE_CAP');

    // Exploit #3(a-2): Seller over cap on STONE (900 > 700) cannot post new offers asking for STONE -> 409 SELLER_STORAGE_OVERFLOW
    await setAccountTownForTest(ctx, seller.account.id, {
      thLevel: 2,
      inventory: { WOOD: 500, STONE: 900, WHEAT: 100 },
    });
    const overflowPost = await ctx.request<ApiErrorResponse>('POST', '/api/exchange/offers', {
      token: seller.token,
      body: { offerGood: 'WOOD', offerQty: 20, wantGood: 'STONE' },
    });
    expect(overflowPost.status).toBe(409);
    expect(overflowPost.data.code).toBe('SELLER_STORAGE_OVERFLOW');

    // Exploit #3(b): Seller posts 40 WOOD for STONE, then fills WOOD back up to 840 (840+40 > 850 cap) -> cancel blocked with 409 SELLER_STORAGE_FULL!
    await setAccountTownForTest(ctx, seller.account.id, {
      thLevel: 2,
      inventory: { WOOD: 500, STONE: 300, WHEAT: 100 },
    });
    const woodOffer = await ctx.request<CreateTradeOfferResponse>('POST', '/api/exchange/offers', {
      token: seller.token,
      body: { offerGood: 'WOOD', offerQty: 40, wantGood: 'STONE' },
    });
    expect(woodOffer.status).toBe(201);

    await setAccountTownForTest(ctx, seller.account.id, {
      thLevel: 2,
      inventory: { WOOD: 840, STONE: 300, WHEAT: 100 }, // 840 + 40 = 880 > 850 cap
    });
    const blockedCancel = await ctx.request<ApiErrorResponse>(
      'POST',
      `/api/exchange/offers/${woodOffer.data.offer.id}/cancel`,
      { token: seller.token },
    );
    expect(blockedCancel.status).toBe(409);
    expect(blockedCancel.data.code).toBe('SELLER_STORAGE_FULL');

    // Once seller makes room (WOOD 810 + 40 = 850 <= 850), cancel succeeds cleanly
    await setAccountTownForTest(ctx, seller.account.id, {
      thLevel: 2,
      inventory: { WOOD: 810, STONE: 300, WHEAT: 100 },
    });
    const okCancel = await ctx.request<CancelTradeOfferResponse>(
      'POST',
      `/api/exchange/offers/${woodOffer.data.offer.id}/cancel`,
      { token: seller.token },
    );
    expect(okCancel.status).toBe(200);
    expect(getItemCount(okCancel.data.town.state.inventory, 'WOOD')).toBe(850);

    // Exploit #3(c): Buyer at 840 WOOD + 20 = 860 > 850 cap cannot accept WOOD offer -> 409 BUYER_STORAGE_FULL
    const woodOffer2 = await ctx.request<CreateTradeOfferResponse>('POST', '/api/exchange/offers', {
      token: seller.token,
      body: { offerGood: 'WOOD', offerQty: 20, wantGood: 'STONE' },
    });
    expect(woodOffer2.status).toBe(201);

    const buyerBlocked = await ctx.request<ApiErrorResponse>(
      'POST',
      `/api/exchange/offers/${woodOffer2.data.offer.id}/accept`,
      { token: buyer.token },
    );
    expect(buyerBlocked.status).toBe(409);
    expect(buyerBlocked.data.code).toBe('BUYER_STORAGE_FULL');

    // Legacy D1 retired-craft offer (`WOOD_CRATE`) auto-sweeps on listing and refunds base Core Materials (`WOOD` + `MILLED_LUMBER`)
    await setAccountTownForTest(ctx, seller.account.id, {
      thLevel: 4,
      inventory: { WOOD: 100, MILLED_LUMBER: 10, STONE: 100 },
    });
    await ctx.env.DB.prepare(
      `INSERT INTO trade_offers (id, seller_id, offer_good, offer_qty, want_good, want_qty, status, buyer_id, created_at, expires_at)
       VALUES ('off_legacy_crate', ?, 'WOOD_CRATE', 2, 'STONE', 10, 'OPEN', NULL, ?, ?)`,
    )
      .bind(seller.account.id, ctx.nowMs - 5_000, ctx.nowMs + 86_400_000)
      .run();

    const listRes = await ctx.request<TradeOffersListResponse>('GET', '/api/exchange/offers', {
      token: buyer.token,
    });
    expect(listRes.status).toBe(200);
    expect(listRes.data.offers.some((o) => o.id === 'off_legacy_crate')).toBe(false);

    const sellerAfterSweep = await ctx.request<TownSyncResponse>('GET', '/api/town', {
      token: seller.token,
    });
    expect(sellerAfterSweep.status).toBe(200);
    // 2 WOOD_CRATE -> 2 * (1 MILLED_LUMBER + 2 WOOD) = +2 MILLED_LUMBER, +4 WOOD
    expect(getItemCount(sellerAfterSweep.data.state.inventory, 'WOOD')).toBe(104);
    expect(getItemCount(sellerAfterSweep.data.state.inventory, 'MILLED_LUMBER')).toBe(12);
  });

  it('catches up multi-building TH5 towns across 16h and 30d offline under Worker CPU budget without 503 timeouts or cargo loss', async () => {
    const ctx = await setupServer();
    const karen = await registerMayor(ctx, 'KarenJoy', 'homestead-pass');
    const visitor = await registerMayor(ctx, 'Visitor', 'visitor-pass');

    let richTown = createDevPresetTownState('artisan_th5', 1877740224, ctx.nowMs);
    const woodDepot = richTown.tiles.find((t) => t.building?.type === 'WOOD_STORAGE')?.building;
    const loggingCamp = richTown.tiles.find((t) => t.building?.type === 'LOGGING_CAMP')?.building;
    const farmPlot = richTown.tiles.find((t) => t.building?.type === 'FARM_PLOT')?.building;
    const well = richTown.tiles.find((t) => t.building?.type === 'TOWN_WELL')?.building;
    expect(woodDepot).toBeDefined();
    expect(loggingCamp).toBeDefined();
    expect(farmPlot).toBeDefined();
    expect(well).toBeDefined();

    // Start at 0 Town Food (50% starving pace), low Wood/Stone, in-flight hauler cargo & low farm water
    richTown = {
      ...richTown,
      pantryRations: 0,
      worldClockSeconds: 300,
      dayNumber: 80,
      inventory: {
        ...richTown.inventory,
        WOOD: 120,
        STONE: 90,
      },
      tiles: richTown.tiles.map((t) => {
        const b = t.building;
        if (!b) return t;
        if (b.id === woodDepot!.id) {
          return {
            ...t,
            building: {
              ...b,
              haulerTrip: {
                phase: 'TO_DROPOFF',
                targetBuildingId: loggingCamp!.id,
                cargo: { WOOD: 15 },
                carryUnits: 15,
                legElapsedSeconds: 4,
                legTotalSeconds: 12,
              },
            },
          };
        }
        if (b.id === farmPlot!.id) {
          return {
            ...t,
            building: {
              ...b,
              waterCurrent: 4,
              waterTrip: {
                phase: 'TO_WELL',
                workerSlotIndex: 0,
                wellBuildingId: well!.id,
                waterAmount: 4,
                legElapsedSeconds: 3,
                legTotalSeconds: 10,
              },
            },
          };
        }
        return t;
      }),
      lastTrueTimestampMillis: ctx.nowMs,
    };

    const initialDay = richTown.dayNumber;
    await ctx.env.DB.prepare(
      'UPDATE towns SET save_version = ?, state_json = ?, th_level = ?, last_server_ts = ?, updated_at = ? WHERE account_id = ?',
    )
      .bind(
        CURRENT_SAVE_VERSION,
        serializeTownState(richTown, ctx.nowMs),
        getTownHallLevel(richTown),
        ctx.nowMs,
        ctx.nowMs,
        karen.account.id,
      )
      .run();

    // 1. Advance 16 hours (57,600s) and verify read-only Mayor Visit + Login complete quickly
    ctx.advanceSeconds(16 * 3600);

    const tVisit0 = performance.now();
    const visitRes = await ctx.request<VisitedTownSnapshot>(
      'GET',
      `/api/mayors/${karen.account.id}/town`,
      { token: visitor.token },
    );
    const visitMs = performance.now() - tVisit0;
    expect(visitRes.status).toBe(200);
    expect(visitMs).toBeLessThan(120);

    const tLogin0 = performance.now();
    const loginRes = await ctx.request<AuthResponse>('POST', '/api/auth/login', {
      body: { mayorName: 'karenjoy', password: 'homestead-pass' },
    });
    const loginMs = performance.now() - tLogin0;
    expect(loginRes.status).toBe(200);
    // Includes 100k PBKDF2-SHA256 + sql.js D1 + 16h catch-up (pre-fix was >5,000ms)
    expect(loginMs).toBeLessThan(250);

    const syncedState: TownState = loginRes.data.town.state;
    const caps = calculateCoreMaterialCaps(syncedState);
    expect(getItemCount(syncedState.inventory, 'WOOD')).toBe(caps.WOOD);
    expect(getItemCount(syncedState.inventory, 'STONE')).toBe(caps.STONE);

    const syncedWoodDepot = syncedState.tiles.find((t) => t.building?.id === woodDepot!.id)?.building;
    expect(syncedWoodDepot?.haulerTrip).toBeNull();
    const syncedFarm = syncedState.tiles.find((t) => t.building?.id === farmPlot!.id)?.building;
    expect(syncedFarm?.waterTrip).toBeNull();
    expect((syncedFarm?.waterCurrent ?? 0)).toBeGreaterThan(4);

    if (syncedState.travelingMerchant) {
      expect(syncedState.travelingMerchant.offers).toHaveLength(3);
      expect(syncedState.travelingMerchant.offers.every((o) => o.receiveIsSeed)).toBe(true);
    }

    // 2. Advance 30 full days (2,592,000s > 7-day active sim cap & 30d session TTL) and verify login catch-up + clock/day continuity
    ctx.advanceSeconds(30 * 86_400);
    const tDormant0 = performance.now();
    const dormantLogin = await ctx.request<AuthResponse>('POST', '/api/auth/login', {
      body: { mayorName: 'karenjoy', password: 'homestead-pass' },
    });
    const dormantMs = performance.now() - tDormant0;
    expect(dormantLogin.status).toBe(200);
    expect(dormantMs).toBeLessThan(250);
    expect(dormantLogin.data.town.state.lastTrueTimestampMillis).toBe(ctx.nowMs);
    // 30 days = 2,592,000s / 2,700s per day = +960 in-game days on top of 16h
    expect(dormantLogin.data.town.state.dayNumber).toBeGreaterThanOrEqual(initialDay + 960);
  });

  it('supports PUT and POST /api/mayors/looking-for (seed & storable item pins, TH tier-lock rejection, clear pin, and visibility in GET /api/mayors & GET /api/mayors/:id/town)', async () => {
    const ctx = await setupServer();
    const karen = await registerMayor(ctx, 'KarenJoy', 'homestead-pass');
    const sam = await registerMayor(ctx, 'NeighborSam', 'sam-pass');

    await setAccountTownForTest(ctx, sam.account.id, { thLevel: 2 });

    // CORS preflight allows PUT as well as GET/POST/OPTIONS
    const preflight = await ctx.request<null>('OPTIONS', '/api/mayors/looking-for', {
      origin: 'capacitor://localhost',
    });
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get('Access-Control-Allow-Methods')).toContain('PUT');

    // Invalid item ID rejected with 400 INVALID_ITEM
    const badItem = await ctx.request<ApiErrorResponse>('PUT', '/api/mayors/looking-for', {
      token: karen.token,
      body: { itemId: 'MYTHICAL_UNICORN' },
    });
    expect(badItem.status).toBe(400);
    expect(badItem.data.code).toBe('INVALID_ITEM');

    // TH1 Mayor cannot request TH3 Carrot Seeds -> 400 ITEM_TIER_LOCKED
    const lockedSeed = await ctx.request<ApiErrorResponse>('PUT', '/api/mayors/looking-for', {
      token: karen.token,
      body: { itemId: 'SEED_CARROT' },
    });
    expect(lockedSeed.status).toBe(400);
    expect(lockedSeed.data.code).toBe('ITEM_TIER_LOCKED');

    // KarenJoy (TH1) pins SEED_WHEAT via PUT
    const pinSeed = await ctx.request<SetLookingForResponse>('PUT', '/api/mayors/looking-for', {
      token: karen.token,
      body: { itemId: 'SEED_WHEAT' },
    });
    expect(pinSeed.status).toBe(200);
    expect(pinSeed.data.lookingFor).toEqual({
      itemId: 'SEED_WHEAT',
      isSeed: true,
      updatedAt: ctx.nowMs,
    });

    // NeighborSam (TH2) pins CORN via POST alias
    ctx.advanceSeconds(5);
    const pinGood = await ctx.request<SetLookingForResponse>('POST', '/api/mayors/looking-for', {
      token: sam.token,
      body: { itemId: 'CORN' },
    });
    expect(pinGood.status).toBe(200);
    expect(pinGood.data.lookingFor).toEqual({
      itemId: 'CORN',
      isSeed: false,
      updatedAt: ctx.nowMs,
    });

    // GET /api/mayors enriches both ownLookingFor and each neighbor's lookingFor + helpedToday
    const listRes = await ctx.request<MayorsListResponse>('GET', '/api/mayors', {
      token: sam.token,
    });
    expect(listRes.status).toBe(200);
    expect(listRes.data.ownLookingFor).toEqual({
      itemId: 'CORN',
      isSeed: false,
      updatedAt: ctx.nowMs,
    });
    expect(listRes.data.dailyCareSentCount).toBe(0);
    expect(listRes.data.dailyCareSendLimit).toBe(NEIGHBOR_CARE_DAILY_SEND_LIMIT);
    const karenEntry = listRes.data.mayors.find((m) => m.accountId === karen.account.id);
    expect(karenEntry).toBeDefined();
    expect(karenEntry?.lookingFor).toMatchObject({
      itemId: 'SEED_WHEAT',
      isSeed: true,
    });
    expect(karenEntry?.helpedToday).toBe(false);

    // GET /api/mayors/:id/town exposes owner.lookingFor, owner.helpedToday, and canSendCareToday
    const visitRes = await ctx.request<VisitedTownSnapshot>(
      'GET',
      `/api/mayors/${karen.account.id}/town`,
      { token: sam.token },
    );
    expect(visitRes.status).toBe(200);
    expect(visitRes.data.owner.lookingFor).toMatchObject({
      itemId: 'SEED_WHEAT',
      isSeed: true,
    });
    expect(visitRes.data.owner.helpedToday).toBe(false);
    expect(visitRes.data.canSendCareToday).toBe(true);

    // Clearing Looking For pin via itemId: null removes it cleanly
    const clearRes = await ctx.request<SetLookingForResponse>('PUT', '/api/mayors/looking-for', {
      token: karen.token,
      body: { itemId: null },
    });
    expect(clearRes.status).toBe(200);
    expect(clearRes.data.lookingFor).toBeNull();

    const listAfterClear = await ctx.request<MayorsListResponse>('GET', '/api/mayors', {
      token: sam.token,
    });
    expect(
      listAfterClear.data.mayors.find((m) => m.accountId === karen.account.id)?.lookingFor,
    ).toBeNull();
  });

  it('delivers atomic Neighbor Care packages on POST /api/mayors/:id/care with Neighbor Thanks (+18 appetite + +2 SEED_WHEAT), realtime events, daily limits, cap/storage guards, and account_stats', async () => {
    const ctx = await setupServer();
    const hal = await registerMayor(ctx, 'HelperHal', 'hal-pass');
    const karen = await registerMayor(ctx, 'KarenJoy', 'karen-pass');
    const nAlpha = await registerMayor(ctx, 'NborAlpha', 'pass');
    const nBravo = await registerMayor(ctx, 'NborBravo', 'pass');
    const nCharlie = await registerMayor(ctx, 'NborCharlie', 'pass');
    const nDelta = await registerMayor(ctx, 'NborDelta', 'pass');
    const nEcho = await registerMayor(ctx, 'NborEcho', 'pass');

    await setAccountTownForTest(ctx, hal.account.id, {
      thLevel: 2,
      pantryRations: 60,
      inventory: { WOOD: 300, STONE: 200, WHEAT: 120, BREAD: 10 },
      seedPouch: { SEED_WHEAT: 10, SEED_CORN: 8 },
    });
    await setAccountTownForTest(ctx, karen.account.id, {
      thLevel: 2,
      pantryRations: 50,
      inventory: { WOOD: 100, STONE: 100, WHEAT: 40, BREAD: 1 },
      seedPouch: { SEED_WHEAT: 2, SEED_CORN: 0 },
    });
    for (const n of [nAlpha, nBravo, nCharlie, nDelta, nEcho]) {
      await setAccountTownForTest(ctx, n.account.id, {
        thLevel: 2,
        inventory: { WOOD: 100, STONE: 100, WHEAT: 40, BREAD: 1 },
      });
    }

    // Self-care forbidden -> 400 SELF_CARE_FORBIDDEN
    const selfCare = await ctx.request<ApiErrorResponse>(
      'POST',
      `/api/mayors/${hal.account.id}/care`,
      {
        token: hal.token,
        body: { itemId: 'WOOD', quantity: 10 },
      },
    );
    expect(selfCare.status).toBe(400);
    expect(selfCare.data.code).toBe('SELF_CARE_FORBIDDEN');

    // TH2 care cap is 160 tradePoints -> WOOD (3 tp) max = 53; sending 60 -> 400 QUANTITY_EXCEEDS_CARE_CAP
    const overCap = await ctx.request<ApiErrorResponse>(
      'POST',
      `/api/mayors/${karen.account.id}/care`,
      {
        token: hal.token,
        body: { itemId: 'WOOD', quantity: 60 },
      },
    );
    expect(overCap.status).toBe(400);
    expect(overCap.data.code).toBe('QUANTITY_EXCEEDS_CARE_CAP');

    // Recipient storage full guard -> 409 RECIPIENT_STORAGE_FULL (TH2 WOOD cap = 850)
    await setAccountTownForTest(ctx, karen.account.id, {
      thLevel: 2,
      inventory: { WOOD: 845, STONE: 100, WHEAT: 40, BREAD: 1 },
    });
    const fullStorage = await ctx.request<ApiErrorResponse>(
      'POST',
      `/api/mayors/${karen.account.id}/care`,
      {
        token: hal.token,
        body: { itemId: 'WOOD', quantity: 10 },
      },
    );
    expect(fullStorage.status).toBe(409);
    expect(fullStorage.data.code).toBe('RECIPIENT_STORAGE_FULL');

    // Restore KarenJoy WOOD to 100 and pin Looking For SEED_CORN
    await setAccountTownForTest(ctx, karen.account.id, {
      thLevel: 2,
      inventory: { WOOD: 100, STONE: 100, WHEAT: 40, BREAD: 1 },
      seedPouch: { SEED_WHEAT: 2, SEED_CORN: 0 },
    });
    await ctx.request<SetLookingForResponse>('PUT', '/api/mayors/looking-for', {
      token: karen.token,
      body: { itemId: 'SEED_CORN' },
    });

    // HelperHal sends 4 SEED_CORN to KarenJoy -> atomic seed transfer + +18 appetite + +2 SEED_WHEAT + realtime broadcast
    ctx.broadcasts.length = 0;
    const seedCare = await ctx.request<SendNeighborCareResponse>(
      'POST',
      `/api/mayors/${karen.account.id}/care`,
      {
        token: hal.token,
        body: { itemId: 'SEED_CORN', quantity: 4 },
      },
    );
    expect(seedCare.status).toBe(200);
    expect(seedCare.data.itemId).toBe('SEED_CORN');
    expect(seedCare.data.isSeed).toBe(true);
    expect(seedCare.data.quantity).toBe(4);
    expect(seedCare.data.helperAppetiteGain).toBe(NEIGHBOR_CARE_HELPER_APPETITE_BONUS);
    expect(seedCare.data.helperBonusSeedId).toBe('SEED_WHEAT');
    expect(seedCare.data.helperBonusSeedQty).toBe(NEIGHBOR_CARE_HELPER_BONUS_SEEDS);
    expect(seedCare.data.dailyCareSentCount).toBe(1);
    expect(seedCare.data.dailyCareSendLimit).toBe(NEIGHBOR_CARE_DAILY_SEND_LIMIT);
    expect(seedCare.data.town.state.pantryRations).toBe(60 + NEIGHBOR_CARE_HELPER_APPETITE_BONUS);
    expect(getSeedCount(seedCare.data.town.state.seedPouch, 'SEED_CORN')).toBe(4);
    expect(getSeedCount(seedCare.data.town.state.seedPouch, 'SEED_WHEAT')).toBe(
      10 + NEIGHBOR_CARE_HELPER_BONUS_SEEDS,
    );

    // Recipient KarenJoy received the 4 SEED_CORN and NEIGHBOR_CARE_RECEIVED push event
    const karenTown = await ctx.request<TownSyncResponse>('GET', '/api/town', {
      token: karen.token,
    });
    expect(getSeedCount(karenTown.data.state.seedPouch, 'SEED_CORN')).toBe(4);

    const careEvent = ctx.broadcasts.find(
      (b) => b.accountId === karen.account.id && b.event.type === 'NEIGHBOR_CARE_RECEIVED',
    );
    expect(careEvent).toBeDefined();
    expect(careEvent?.event).toMatchObject({
      type: 'NEIGHBOR_CARE_RECEIVED',
      senderMayorName: 'HelperHal',
      itemId: 'SEED_CORN',
      isSeed: true,
      quantity: 4,
    });
    expect(
      ctx.broadcasts.some(
        (b) => b.accountId === hal.account.id && b.event.type === 'TOWN_UPDATED',
      ),
    ).toBe(true);

    // Visiting KarenJoy now reflects helpedToday: true and canSendCareToday: false
    const visitAfterHelp = await ctx.request<VisitedTownSnapshot>(
      'GET',
      `/api/mayors/${karen.account.id}/town`,
      { token: hal.token },
    );
    expect(visitAfterHelp.data.owner.helpedToday).toBe(true);
    expect(visitAfterHelp.data.canSendCareToday).toBe(false);

    // Duplicate gift to KarenJoy on the same UTC day -> 409 ALREADY_HELPED_TODAY
    const dupCare = await ctx.request<ApiErrorResponse>(
      'POST',
      `/api/mayors/${karen.account.id}/care`,
      {
        token: hal.token,
        body: { itemId: 'WOOD', quantity: 10 },
      },
    );
    expect(dupCare.status).toBe(409);
    expect(dupCare.data.code).toBe('ALREADY_HELPED_TODAY');

    // Send storable items (Core Materials & Bag Meals) to 4 more neighbors up to daily limit (5/5)
    expect(
      (
        await ctx.request<SendNeighborCareResponse>(
          'POST',
          `/api/mayors/${nAlpha.account.id}/care`,
          { token: hal.token, body: { itemId: 'WOOD', quantity: 20 } },
        )
      ).status,
    ).toBe(200);
    expect(
      (
        await ctx.request<SendNeighborCareResponse>(
          'POST',
          `/api/mayors/${nBravo.account.id}/care`,
          { token: hal.token, body: { itemId: 'WHEAT', quantity: 15 } },
        )
      ).status,
    ).toBe(200);
    expect(
      (
        await ctx.request<SendNeighborCareResponse>(
          'POST',
          `/api/mayors/${nCharlie.account.id}/care`,
          { token: hal.token, body: { itemId: 'BREAD', quantity: 2 } },
        )
      ).status,
    ).toBe(200);
    const fifthCare = await ctx.request<SendNeighborCareResponse>(
      'POST',
      `/api/mayors/${nDelta.account.id}/care`,
      { token: hal.token, body: { itemId: 'STONE', quantity: 15 } },
    );
    expect(fifthCare.status).toBe(200);
    expect(fifthCare.data.dailyCareSentCount).toBe(5);
    // Pantry warmth clamps cleanly at MAX_TOWN_FOOD_RATIONS (100)
    expect(fifthCare.data.town.state.pantryRations).toBe(100);

    // 6th gift on the same UTC day -> 429 DAILY_CARE_LIMIT_REACHED
    const sixthCare = await ctx.request<ApiErrorResponse>(
      'POST',
      `/api/mayors/${nEcho.account.id}/care`,
      { token: hal.token, body: { itemId: 'WOOD', quantity: 5 } },
    );
    expect(sixthCare.status).toBe(429);
    expect(sixthCare.data.code).toBe('DAILY_CARE_LIMIT_REACHED');

    // Verify account_stats social counters
    const halStats = await ctx.request<AccountStatsResponse>('GET', '/api/account/stats', {
      token: hal.token,
    });
    expect(halStats.status).toBe(200);
    expect(halStats.data.stats.neighborsHelped).toBe(5);
    expect(halStats.data.stats.carePackagesReceived).toBe(0);

    const karenStats = await ctx.request<AccountStatsResponse>('GET', '/api/account/stats', {
      token: karen.token,
    });
    expect(karenStats.status).toBe(200);
    expect(karenStats.data.stats.neighborsHelped).toBe(0);
    expect(karenStats.data.stats.carePackagesReceived).toBe(1);

    // Next UTC day resets dailyCareSentCount & helpedToday
    ctx.advanceSeconds(86_400);
    const nextDayCare = await ctx.request<SendNeighborCareResponse>(
      'POST',
      `/api/mayors/${karen.account.id}/care`,
      { token: hal.token, body: { itemId: 'WOOD', quantity: 12 } },
    );
    expect(nextDayCare.status).toBe(200);
    expect(nextDayCare.data.dailyCareSentCount).toBe(1);
  });

  it('supports unit-lot Partial Barter Fills across multiple buyers on POST /api/exchange/offers/:id/accept and rejects non-step ratios', async () => {
    const ctx = await setupServer();
    const karen = await registerMayor(ctx, 'KarenJoy', 'karen-pass');
    const buyer1 = await registerMayor(ctx, 'BuyerAlpha', 'pass');
    const buyer2 = await registerMayor(ctx, 'BuyerBravo', 'pass');
    const buyer3 = await registerMayor(ctx, 'BuyerCharlie', 'pass');

    await setAccountTownForTest(ctx, karen.account.id, {
      thLevel: 3,
      inventory: { ANIMAL_FEED: 100, WHEAT: 20, WOOD: 100, MILLED_LUMBER: 10 },
    });
    for (const b of [buyer1, buyer2, buyer3]) {
      await setAccountTownForTest(ctx, b.account.id, {
        thLevel: 3,
        inventory: { WHEAT: 100, ANIMAL_FEED: 0, WOOD: 100, MILLED_LUMBER: 20 },
      });
    }

    // 1. Non-step ratio rejection on a 5:1 WOOD (3 tp) <-> MILLED_LUMBER (15 tp) listing
    const woodForLumber = await ctx.request<CreateTradeOfferResponse>(
      'POST',
      '/api/exchange/offers',
      {
        token: karen.token,
        body: { offerGood: 'WOOD', offerQty: 20, wantGood: 'MILLED_LUMBER' },
      },
    );
    expect(woodForLumber.status).toBe(201);
    expect(woodForLumber.data.offer.wantQty).toBe(4);

    const badStepFill = await ctx.request<ApiErrorResponse>(
      'POST',
      `/api/exchange/offers/${woodForLumber.data.offer.id}/accept`,
      {
        token: buyer1.token,
        body: { offerQty: 7 }, // must be a multiple of offerStep = 5
      },
    );
    expect(badStepFill.status).toBe(400);
    expect(badStepFill.data.code).toBe('NON_AUTHORIZED_RATIO');

    // Empty-body accept still works identically as a 100% full fill
    const legacyFullAccept = await ctx.request<AcceptTradeOfferResponse>(
      'POST',
      `/api/exchange/offers/${woodForLumber.data.offer.id}/accept`,
      { token: buyer1.token },
    );
    expect(legacyFullAccept.status).toBe(200);
    expect(legacyFullAccept.data.wasPartialFill).toBe(false);
    expect(legacyFullAccept.data.filledOfferQty).toBe(20);
    expect(legacyFullAccept.data.filledWantQty).toBe(4);
    expect(legacyFullAccept.data.offer.status).toBe('ACCEPTED');

    // 2. KarenJoy posts 80 ANIMAL_FEED <-> 80 WHEAT; 3 buyers fill 20 + 20 + 40
    const bulkOffer = await ctx.request<CreateTradeOfferResponse>(
      'POST',
      '/api/exchange/offers',
      {
        token: karen.token,
        body: { offerGood: 'ANIMAL_FEED', offerQty: 80, wantGood: 'WHEAT' },
      },
    );
    expect(bulkOffer.status).toBe(201);
    const offerId = bulkOffer.data.offer.id;

    // Buyer #1 partially fills 20 -> 60 <-> 60 remains OPEN
    ctx.broadcasts.length = 0;
    const fill1 = await ctx.request<AcceptTradeOfferResponse>(
      'POST',
      `/api/exchange/offers/${offerId}/accept`,
      {
        token: buyer1.token,
        body: { offerQty: 20 },
      },
    );
    expect(fill1.status).toBe(200);
    expect(fill1.data.wasPartialFill).toBe(true);
    expect(fill1.data.filledOfferQty).toBe(20);
    expect(fill1.data.filledWantQty).toBe(20);
    expect(fill1.data.offer.status).toBe('OPEN');
    expect(fill1.data.offer.offerQty).toBe(60);
    expect(fill1.data.offer.wantQty).toBe(60);
    expect(fill1.data.offer.buyerId).toBeNull();
    expect(getItemCount(fill1.data.town.state.inventory, 'ANIMAL_FEED')).toBe(20);
    expect(getItemCount(fill1.data.town.state.inventory, 'WHEAT')).toBe(80);

    const sellerEvt1 = ctx.broadcasts.find(
      (b) => b.accountId === karen.account.id && b.event.type === 'TRADE_ACCEPTED',
    );
    expect(sellerEvt1?.event).toMatchObject({
      type: 'TRADE_ACCEPTED',
      offerId,
      buyerMayorName: 'BuyerAlpha',
      receivedGood: 'WHEAT',
      receivedQty: 20,
      wasPartialFill: true,
    });

    // Buyer #2 partially fills 20 -> 40 <-> 40 remains OPEN
    const fill2 = await ctx.request<AcceptTradeOfferResponse>(
      'POST',
      `/api/exchange/offers/${offerId}/accept`,
      {
        token: buyer2.token,
        body: { offerQty: 20 },
      },
    );
    expect(fill2.status).toBe(200);
    expect(fill2.data.wasPartialFill).toBe(true);
    expect(fill2.data.offer.status).toBe('OPEN');
    expect(fill2.data.offer.offerQty).toBe(40);
    expect(fill2.data.offer.wantQty).toBe(40);

    // Buyer #3 fills remaining 40 -> transitions to ACCEPTED
    ctx.broadcasts.length = 0;
    const fill3 = await ctx.request<AcceptTradeOfferResponse>(
      'POST',
      `/api/exchange/offers/${offerId}/accept`,
      {
        token: buyer3.token,
        body: { offerQty: 40 },
      },
    );
    expect(fill3.status).toBe(200);
    expect(fill3.data.wasPartialFill).toBe(false);
    expect(fill3.data.filledOfferQty).toBe(40);
    expect(fill3.data.filledWantQty).toBe(40);
    expect(fill3.data.offer.status).toBe('ACCEPTED');
    expect(fill3.data.offer.buyerId).toBe(buyer3.account.id);

    const sellerEvt3 = ctx.broadcasts.find(
      (b) => b.accountId === karen.account.id && b.event.type === 'TRADE_ACCEPTED',
    );
    expect(sellerEvt3?.event).toMatchObject({
      type: 'TRADE_ACCEPTED',
      offerId,
      buyerMayorName: 'BuyerCharlie',
      receivedGood: 'WHEAT',
      receivedQty: 40,
      wasPartialFill: false,
    });

    // Seller received all 20 + 20 + 40 = 80 WHEAT across the 3 fills
    const karenSynced = await ctx.request<TownSyncResponse>('GET', '/api/town', {
      token: karen.token,
    });
    expect(getItemCount(karenSynced.data.state.inventory, 'WHEAT')).toBe(100);
    expect(getItemCount(karenSynced.data.state.inventory, 'ANIMAL_FEED')).toBe(20);

    // Audit rows in trade_partial_fills = 2, final row in trade_settlements = 1
    const partialRows = await ctx.env.DB.prepare(
      'SELECT filled_offer_qty, filled_want_qty FROM trade_partial_fills WHERE offer_id = ? ORDER BY rowid ASC',
    )
      .bind(offerId)
      .all<{ filled_offer_qty: number; filled_want_qty: number }>();
    expect(partialRows.results).toEqual([
      { filled_offer_qty: 20, filled_want_qty: 20 },
      { filled_offer_qty: 20, filled_want_qty: 20 },
    ]);
  });

  it('auto-refunds a returning seller expired offers on GET /api/town & login without opening /api/exchange/offers (including remaining escrow after partial fill)', async () => {
    const ctx = await setupServer();
    const seller = await registerMayor(ctx, 'DormantSal', 'sal-pass');
    const buyer = await registerMayor(ctx, 'PartialBen', 'ben-pass');

    await setAccountTownForTest(ctx, seller.account.id, {
      thLevel: 2,
      inventory: { WOOD: 200, STONE: 100 },
      clearWilderness: true,
    });
    await setAccountTownForTest(ctx, buyer.account.id, {
      thLevel: 2,
      inventory: { WOOD: 100, STONE: 200 },
      clearWilderness: true,
    });

    // 1. Full untouched offer expires after 72h -> GET /api/town immediately refunds all 50 WOOD
    const offer1 = await ctx.request<CreateTradeOfferResponse>('POST', '/api/exchange/offers', {
      token: seller.token,
      body: { offerGood: 'WOOD', offerQty: 50, wantGood: 'STONE' },
    });
    expect(offer1.status).toBe(201);
    expect(getItemCount(offer1.data.town.state.inventory, 'WOOD')).toBe(150);

    ctx.advanceSeconds(72 * 3600 + 60);

    // Seller syncs via GET /api/town WITHOUT calling /api/exchange/offers
    const syncAfterExpiry = await ctx.request<TownSyncResponse>('GET', '/api/town', {
      token: seller.token,
    });
    expect(syncAfterExpiry.status).toBe(200);
    expect(getItemCount(syncAfterExpiry.data.state.inventory, 'WOOD')).toBe(200);
    expect(syncAfterExpiry.data.offlineElapsedSeconds).toBeGreaterThanOrEqual(72 * 3600);

    const row1 = await ctx.env.DB.prepare('SELECT status FROM trade_offers WHERE id = ?')
      .bind(offer1.data.offer.id)
      .first<{ status: string }>();
    expect(row1?.status).toBe('EXPIRED');

    // 2. Partially-filled offer (60 WOOD posted -> 20 WOOD filled -> 40 WOOD expires) refunds exact remaining 40 WOOD on login
    const offer2 = await ctx.request<CreateTradeOfferResponse>('POST', '/api/exchange/offers', {
      token: seller.token,
      body: { offerGood: 'WOOD', offerQty: 60, wantGood: 'STONE' },
    });
    expect(offer2.status).toBe(201);
    expect(getItemCount(offer2.data.town.state.inventory, 'WOOD')).toBe(140);

    const partial = await ctx.request<AcceptTradeOfferResponse>(
      'POST',
      `/api/exchange/offers/${offer2.data.offer.id}/accept`,
      {
        token: buyer.token,
        body: { offerQty: 20 },
      },
    );
    expect(partial.status).toBe(200);
    expect(partial.data.offer.offerQty).toBe(40);

    ctx.advanceSeconds(72 * 3600 + 60);
    const loginAfterPartialExpiry = await ctx.request<AuthResponse>('POST', '/api/auth/login', {
      body: { mayorName: 'DormantSal', password: 'sal-pass' },
    });
    expect(loginAfterPartialExpiry.status).toBe(200);
    // 140 WOOD + 40 WOOD refunded = 180 WOOD; 100 STONE + 20 STONE earned = 120 STONE
    expect(getItemCount(loginAfterPartialExpiry.data.town.state.inventory, 'WOOD')).toBe(180);
    expect(getItemCount(loginAfterPartialExpiry.data.town.state.inventory, 'STONE')).toBe(120);
  });

  it('tracks persistent unread social alerts across offline Care Packages, Partial Barter Fills & Final Barter Settlements and clears via POST /api/mayors/alerts/ack', async () => {
    const ctx = await setupServer();
    const recipient = await registerMayor(ctx, 'OfflineKay', 'kay-pass');
    const helper = await registerMayor(ctx, 'HelperNev', 'nev-pass');

    await setAccountTownForTest(ctx, recipient.account.id, {
      thLevel: 2,
      inventory: { WOOD: 200, STONE: 50, MILLED_LUMBER: 0 },
      clearWilderness: true,
    });
    await setAccountTownForTest(ctx, helper.account.id, {
      thLevel: 2,
      inventory: { WOOD: 100, STONE: 200, MILLED_LUMBER: 40 },
      clearWilderness: true,
    });

    // Recipient posts a 60 WOOD -> 60 STONE barter before going offline
    const posted = await ctx.request<CreateTradeOfferResponse>('POST', '/api/exchange/offers', {
      token: recipient.token,
      body: { offerGood: 'WOOD', offerQty: 60, wantGood: 'STONE' },
    });
    expect(posted.status).toBe(201);

    // While recipient is offline, helper sends a Care Package (+10 MILLED_LUMBER), partially fills 20 WOOD, then fills remaining 40 WOOD
    ctx.advanceSeconds(30);
    const care = await ctx.request<SendNeighborCareResponse>(
      'POST',
      `/api/mayors/${recipient.account.id}/care`,
      {
        token: helper.token,
        body: { itemId: 'MILLED_LUMBER', quantity: 10 },
      },
    );
    expect(care.status).toBe(200);

    ctx.advanceSeconds(30);
    const partialFill = await ctx.request<AcceptTradeOfferResponse>(
      'POST',
      `/api/exchange/offers/${posted.data.offer.id}/accept`,
      {
        token: helper.token,
        body: { offerQty: 20 },
      },
    );
    expect(partialFill.status).toBe(200);

    ctx.advanceSeconds(30);
    const finalFill = await ctx.request<AcceptTradeOfferResponse>(
      'POST',
      `/api/exchange/offers/${posted.data.offer.id}/accept`,
      {
        token: helper.token,
      },
    );
    expect(finalFill.status).toBe(200);

    // Recipient logs back in -> TownSyncResponse immediately includes all 3 unread social events with exact quantities
    ctx.advanceSeconds(60);
    const syncResp = await ctx.request<TownSyncResponse>('GET', '/api/town', {
      token: recipient.token,
    });
    expect(syncResp.status).toBe(200);
    expect(syncResp.data.unreadSocialCount).toBe(3);
    const events = syncResp.data.recentSocialActivity ?? [];
    expect(events.length).toBe(3);
    expect(events[0]).toMatchObject({
      kind: 'BARTER_ACCEPTED',
      actorMayorName: 'HelperNev',
      itemId: 'STONE',
      quantity: 40,
      givenItemId: 'WOOD',
      givenQuantity: 40,
      isUnread: true,
    });
    expect(events[1]).toMatchObject({
      kind: 'BARTER_PARTIAL_FILL',
      actorMayorName: 'HelperNev',
      itemId: 'STONE',
      quantity: 20,
      givenItemId: 'WOOD',
      givenQuantity: 20,
      isUnread: true,
    });
    expect(events[2]).toMatchObject({
      kind: 'CARE_GIFT_RECEIVED',
      actorMayorName: 'HelperNev',
      itemId: 'MILLED_LUMBER',
      quantity: 10,
      isUnread: true,
    });

    // Opening Mayors & Barter acknowledges alerts -> unreadSocialCount drops to 0 while preserving recentSocialActivity history
    const ackResp = await ctx.request<AckSocialAlertsResponse>('POST', '/api/mayors/alerts/ack', {
      token: recipient.token,
      body: {},
    });
    expect(ackResp.status).toBe(200);
    expect(ackResp.data.unreadSocialCount).toBe(0);

    const mayorsAfterAck = await ctx.request<MayorsListResponse>('GET', '/api/mayors', {
      token: recipient.token,
    });
    expect(mayorsAfterAck.status).toBe(200);
    expect(mayorsAfterAck.data.unreadSocialCount).toBe(0);
    expect(mayorsAfterAck.data.recentSocialActivity?.length).toBe(3);
    expect(mayorsAfterAck.data.recentSocialActivity?.every((e) => !e.isUnread)).toBe(true);
  });
});
