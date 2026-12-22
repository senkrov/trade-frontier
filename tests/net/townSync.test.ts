import { describe, expect, it, vi } from 'vitest';
import {
  generateInitialTownState,
  getPathAt,
  isValidMayorName,
  placeTileItem,
  type AccountSummary,
  type AuthResponse,
  type TownSyncResponse,
} from '../../src/core';
import {
  AccountEventStream,
  ApiClientError,
  LiveVersionChecker,
  TownSyncManager,
  TradeFrontierApiClient,
  extractEntryBundleRef,
  isWebAutoReloadOrigin,
  resolveApiBaseUrl,
} from '../../src/net';
import { createWorkerApp } from '../../worker/src/app';
import type { Env } from '../../worker/src/types';
import { createTestD1 } from '../worker/d1Harness';

function makeAccount(mayorName = 'Nev'): AccountSummary {
  return {
    id: `acc_${mayorName.toLowerCase()}`,
    mayorName,
    createdAt: 1_700_000_000_000,
  };
}

function makeSyncResp(
  versionSeq: number,
  serverNowMs: number,
  wood = 280,
  mayorName = 'Nev',
): TownSyncResponse {
  const base = generateInitialTownState({
    initialTrueTimestampMillis: serverNowMs,
    clockSource: 'Server Clock',
    isNtpSynced: true,
  });
  return {
    ok: true,
    state: {
      ...base,
      inventory: { ...base.inventory, WOOD: wood },
    },
    account: makeAccount(mayorName),
    serverNowMs,
    versionSeq,
    offlineElapsedSeconds: 0,
  };
}

describe('v0.2.1 TownSyncManager & API Client', () => {
  it('defaults API base to production tf.senkrov.com/api outside tf.senkrov.com host', () => {
    expect(resolveApiBaseUrl()).toBe('https://tf.senkrov.com/api');
  });

  it('calibrates monotonic authoritative clock offset from serverNowMs', () => {
    const sync = new TownSyncManager({
      onAuthoritativeState: vi.fn(),
      onRollback: vi.fn(),
      onConnectionChange: vi.fn(),
      onSessionExpired: vi.fn(),
    });
    const futureServerMs = Date.now() + 120_000;
    sync.calibrateClock(futureServerMs);
    const t1 = sync.getAuthoritativeNowMs();
    expect(t1).toBeGreaterThanOrEqual(futureServerMs);

    // Backward server skew cannot move monotonic clock backwards
    sync.calibrateClock(futureServerMs - 50_000);
    const t2 = sync.getAuthoritativeNowMs();
    expect(t2).toBeGreaterThanOrEqual(t1);
    sync.dispose();
  });

  it('executes queued TownActionRequests strictly sequentially and reconciles once drained', async () => {
    const onAuth = vi.fn();
    const onRollback = vi.fn();
    const sync = new TownSyncManager({
      onAuthoritativeState: onAuth,
      onRollback,
      onConnectionChange: vi.fn(),
      onSessionExpired: vi.fn(),
    });

    const initialResp = makeSyncResp(1, 1_800_000_000_000, 280, 'Nev');
    sync.applyAuthResponse({
      ok: true,
      token: 'tok_0123456789abcdef0123456789abcdef',
      expiresAt: 1_900_000_000_000,
      account: initialResp.account,
      town: initialResp,
    });

    const callOrder: string[] = [];
    let releaseFirst!: () => void;
    const firstGate = new Promise<void>((r) => {
      releaseFirst = r;
    });

    vi.spyOn(sync.api, 'executeTownAction').mockImplementation(async (action) => {
      callOrder.push(`start:${action.type}`);
      if (action.type === 'PLACE_TILE_ITEM') {
        await firstGate;
        callOrder.push(`end:${action.type}`);
        return makeSyncResp(2, 1_800_000_001_000, 275);
      }
      callOrder.push(`end:${action.type}`);
      return makeSyncResp(3, 1_800_000_002_000, 270);
    });

    const p1 = sync.enqueueAction({
      type: 'PLACE_TILE_ITEM',
      microRow: 25,
      microCol: 20,
      pathType: 'DIRT_PATH',
    });
    const p2 = sync.enqueueAction({
      type: 'REMOVE_TILE_ITEM',
      microRow: 25,
      microCol: 20,
    });

    // Wait a microtask — only action 1 should have started!
    await Promise.resolve();
    expect(callOrder).toEqual(['start:PLACE_TILE_ITEM']);

    releaseFirst();
    const [ok1, ok2] = await Promise.all([p1, p2]);
    expect(ok1).toBe(true);
    expect(ok2).toBe(true);
    expect(callOrder).toEqual([
      'start:PLACE_TILE_ITEM',
      'end:PLACE_TILE_ITEM',
      'start:REMOVE_TILE_ITEM',
      'end:REMOVE_TILE_ITEM',
    ]);
    // Only reconciled final drained state (avoiding mid-queue flicker)
    expect(onAuth).toHaveBeenCalledTimes(1);
    expect(sync.currentVersionSeq).toBe(3);
    expect(onRollback).not.toHaveBeenCalled();
    sync.dispose();
  });

  it('rolls back to lastConfirmedState on rejected server action', async () => {
    const onRollback = vi.fn();
    const sync = new TownSyncManager({
      onAuthoritativeState: vi.fn(),
      onRollback,
      onConnectionChange: vi.fn(),
      onSessionExpired: vi.fn(),
    });

    const initialResp = makeSyncResp(5, 1_800_000_000_000, 280);
    sync.applyAuthResponse({
      ok: true,
      token: 'tok_0123456789abcdef0123456789abcdef',
      expiresAt: 1_900_000_000_000,
      account: initialResp.account,
      town: initialResp,
    });

    vi.spyOn(sync.api, 'executeTownAction').mockRejectedValue(
      new Error('Insufficient resources.'),
    );
    vi.spyOn(sync.api, 'syncTown').mockResolvedValue(initialResp);

    const ok = await sync.enqueueAction({
      type: 'UPGRADE_BUILDING',
      row: 4,
      col: 4,
    });
    expect(ok).toBe(false);
    expect(onRollback).toHaveBeenCalledTimes(1);
    expect(onRollback.mock.calls[0]?.[0]).toEqual(initialResp.state);
    sync.dispose();
  });

  it('validates 3–12 ASCII alpha-only Mayor Names strictly on the client contract', () => {
    expect(isValidMayorName('Nev')).toBe(true);
    expect(isValidMayorName('Oakridge')).toBe(true);
    expect(isValidMayorName('Abcdefghijkl')).toBe(true); // 12 letters
    expect(isValidMayorName('ab')).toBe(false); // <3
    expect(isValidMayorName('Abcdefghijklm')).toBe(false); // >12
    expect(isValidMayorName('Nev1')).toBe(false);
    expect(isValidMayorName('Nev_a')).toBe(false);
    expect(isValidMayorName('Nev ')).toBe(false);
    expect(isValidMayorName('Nev!')).toBe(false);
  });

  it('cleanly reconciles higher server versionSeq across Web & Mobile clients without disruptive errors or stale overwrites', async () => {
    const webOnAuth = vi.fn();
    const webOnRollback = vi.fn();
    const webSync = new TownSyncManager({
      onAuthoritativeState: webOnAuth,
      onRollback: webOnRollback,
      onConnectionChange: vi.fn(),
      onSessionExpired: vi.fn(),
    });

    const mobileOnAuth = vi.fn();
    const mobileOnRollback = vi.fn();
    const mobileSync = new TownSyncManager({
      onAuthoritativeState: mobileOnAuth,
      onRollback: mobileOnRollback,
      onConnectionChange: vi.fn(),
      onSessionExpired: vi.fn(),
    });

    const v1 = makeSyncResp(1, 1_800_000_000_000, 280, 'Nev');
    webSync.applyAuthResponse({
      ok: true,
      token: 'web_token_0123456789abcdef0123456789',
      expiresAt: 1_900_000_000_000,
      account: v1.account,
      town: v1,
    });
    mobileSync.applyAuthResponse({
      ok: true,
      token: 'mob_token_fedcba9876543210fedcba9876',
      expiresAt: 1_900_000_000_000,
      account: v1.account,
      town: v1,
    });

    // Shared server truth advances via Mobile action (v1 -> v2, spent Wood)
    let serverTruth = makeSyncResp(2, 1_800_000_005_000, 220, 'Nev');
    vi.spyOn(mobileSync.api, 'executeTownAction').mockResolvedValue(serverTruth);
    const mobileCommitted = await mobileSync.enqueueAction({
      type: 'PLACE_TILE_ITEM',
      microRow: 25,
      microCol: 20,
      pathType: 'DIRT_PATH',
    });
    expect(mobileCommitted).toBe(true);
    expect(mobileSync.currentVersionSeq).toBe(2);

    // Web client (still at v1) submits an action that collides (409 VERSION_CONFLICT) with Mobile's commit.
    // TownSyncManager must immediately fetch fresh authoritative state (v2) and adopt it cleanly without rollback toast!
    vi.spyOn(webSync.api, 'executeTownAction').mockRejectedValueOnce(
      new ApiClientError(409, 'VERSION_CONFLICT', 'Concurrent update detected.'),
    );
    vi.spyOn(webSync.api, 'syncTown').mockImplementation(async () => serverTruth);

    const webAttempt = await webSync.enqueueAction({
      type: 'COLLECT_BUILDING',
      row: 4,
      col: 4,
    });
    expect(webAttempt).toBe(false);
    expect(webOnRollback).not.toHaveBeenCalled();
    expect(webOnAuth).toHaveBeenCalledWith(serverTruth, 'sync');
    expect(webSync.currentVersionSeq).toBe(2);
    expect(webSync.account?.mayorName).toBe('Nev');
    expect(webSync.lastConfirmedState?.inventory.WOOD).toBe(220);

    // Stale lower-versionSeq response (v1 arriving late) must NOT overwrite v2
    webSync.reconcileExternalTownSync(v1);
    expect(webSync.currentVersionSeq).toBe(2);
    expect(webSync.lastConfirmedState?.inventory.WOOD).toBe(220);

    // Next Web action succeeds cleanly on top of v2 -> v3, then Mobile picks it up on resume syncNow()!
    serverTruth = makeSyncResp(3, 1_800_000_010_000, 215, 'Nev');
    vi.spyOn(webSync.api, 'executeTownAction').mockResolvedValueOnce(serverTruth);
    const webNext = await webSync.enqueueAction({
      type: 'PLACE_TILE_ITEM',
      microRow: 25,
      microCol: 21,
      pathType: 'DIRT_PATH',
    });
    expect(webNext).toBe(true);
    expect(webSync.currentVersionSeq).toBe(3);

    vi.spyOn(mobileSync.api, 'syncTown').mockResolvedValueOnce(serverTruth);
    const mobileSynced = await mobileSync.syncNow(true);
    expect(mobileSynced?.versionSeq).toBe(3);
    expect(mobileSync.currentVersionSeq).toBe(3);
    expect(mobileOnAuth).toHaveBeenLastCalledWith(serverTruth, 'sync');

    webSync.dispose();
    mobileSync.dispose();
  });

  it('discards stale in-flight syncNow() snapshots whenever a local action was enqueued in the meantime', async () => {
    const onAuth = vi.fn();
    const sync = new TownSyncManager({
      onAuthoritativeState: onAuth,
      onRollback: vi.fn(),
      onConnectionChange: vi.fn(),
      onSessionExpired: vi.fn(),
    });

    const v1 = makeSyncResp(1, 1_800_000_000_000, 280, 'Nev');
    sync.applyAuthResponse({
      ok: true,
      token: 'tok_race_0123456789abcdef0123456',
      expiresAt: 1_900_000_000_000,
      account: v1.account,
      town: v1,
    });

    let releaseSync!: (resp: TownSyncResponse) => void;
    let releaseAction!: (resp: TownSyncResponse) => void;
    vi.spyOn(sync.api, 'syncTown').mockImplementationOnce(
      () => new Promise<TownSyncResponse>((r) => { releaseSync = r; }),
    );
    vi.spyOn(sync.api, 'executeTownAction').mockImplementationOnce(
      () => new Promise<TownSyncResponse>((r) => { releaseAction = r; }),
    );

    // 1. Background heartbeat GET /api/town starts
    const syncPromise = sync.syncNow(true);
    // 2. User places a Cottage before GET /api/town finishes!
    const actionPromise = sync.enqueueAction({
      type: 'PLACE_BUILDING',
      buildingType: 'COTTAGE',
      microRow: 15,
      microCol: 15,
    });

    // 3. Stale heartbeat response lands first (even with bumped versionSeq=2!) -> MUST be discarded!
    releaseSync(makeSyncResp(2, 1_800_000_001_000, 280, 'Nev'));
    const syncRes = await syncPromise;
    expect(syncRes).toBeNull();
    expect(onAuth).not.toHaveBeenCalled();

    // 4. Authoritative action response lands -> adopted cleanly!
    const v3 = makeSyncResp(3, 1_800_000_002_000, 185, 'Nev');
    releaseAction(v3);
    expect(await actionPromise).toBe(true);
    expect(onAuth).toHaveBeenCalledTimes(1);
    expect(onAuth).toHaveBeenCalledWith(v3, 'action');
    sync.dispose();
  });

  it('calls POST /api/account/delete with confirmName and clears online session cleanly', async () => {
    const onConn = vi.fn();
    const sync = new TownSyncManager({
      onAuthoritativeState: vi.fn(),
      onRollback: vi.fn(),
      onConnectionChange: onConn,
      onSessionExpired: vi.fn(),
    });

    const v1 = makeSyncResp(1, 1_800_000_000_000, 280, 'Nev');
    sync.applyAuthResponse({
      ok: true,
      token: 'tok_del_0123456789abcdef0123456789',
      expiresAt: 1_900_000_000_000,
      account: v1.account,
      town: v1,
    });

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    await sync.deleteAccount('Nev');

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0]!;
    expect(String(url)).toMatch(/\/account\/delete$/);
    expect(init?.method).toBe('POST');
    expect(init?.body).toBe(JSON.stringify({ confirmName: 'Nev' }));
    expect((init?.headers as Record<string, string>)?.Authorization).toBe(
      'Bearer tok_del_0123456789abcdef0123456789',
    );
    expect(sync.isOnlineMode).toBe(false);
    expect(sync.api.getToken()).toBeNull();
    expect(sync.status).toBe('SIGNED_OUT');
    fetchSpy.mockRestore();
    sync.dispose();
  });

  it('immediately signs out and invokes onSessionExpired when receiving ACCOUNT_DELETED realtime event', async () => {
    const onExpired = vi.fn();
    const onRealtime = vi.fn();
    const sync = new TownSyncManager({
      onAuthoritativeState: vi.fn(),
      onRollback: vi.fn(),
      onConnectionChange: vi.fn(),
      onSessionExpired: onExpired,
      onRealtimeEvent: onRealtime,
    });

    const v1 = makeSyncResp(1, 1_800_000_000_000, 280, 'Nev');
    sync.applyAuthResponse({
      ok: true,
      token: 'tok_ws_del_0123456789abcdef0123456',
      expiresAt: 1_900_000_000_000,
      account: v1.account,
      town: v1,
    });

    // Deliver ACCOUNT_DELETED directly through the internal eventStream callback
    const internalStream = (
      sync as unknown as {
        eventStream: { callbacks: { onEvent: (ev: { type: 'ACCOUNT_DELETED'; serverNowMs: number }) => void } };
      }
    ).eventStream;
    internalStream.callbacks.onEvent({
      type: 'ACCOUNT_DELETED',
      serverNowMs: 1_800_000_010_000,
    });

    expect(sync.isOnlineMode).toBe(false);
    expect(sync.api.getToken()).toBeNull();
    expect(sync.status).toBe('SIGNED_OUT');
    expect(onExpired).toHaveBeenCalledTimes(1);
    expect(onRealtime).not.toHaveBeenCalled();
    sync.dispose();
  });

  it('recovers cleanly from transient 502 on POST /api/town/action without double-applying or flashing error', async () => {
    const onAuth = vi.fn();
    const onRollback = vi.fn();
    const sync = new TownSyncManager({
      onAuthoritativeState: onAuth,
      onRollback,
      onConnectionChange: vi.fn(),
      onSessionExpired: vi.fn(),
    });

    // Prevent background realtime event stream from making a live network request during the 700ms retry test
    vi.spyOn(sync.api, 'requestEventTicket').mockResolvedValue({
      ok: true,
      ticket: '',
      accountId: '',
      expiresAt: 0,
    });

    const v1 = makeSyncResp(10, 1_800_000_000_000, 300, 'Nev');
    sync.applyAuthResponse({
      ok: true,
      token: 'tok_502_0123456789abcdef0123456789',
      expiresAt: 1_900_000_000_000,
      account: v1.account,
      town: v1,
    });

    // Case 1: 502 occurred BEFORE server committed (syncTown still returns v10) -> safely retries action once -> succeeds!
    const v11 = makeSyncResp(11, 1_800_000_005_000, 180, 'Nev');
    const execSpy = vi
      .spyOn(sync.api, 'executeTownAction')
      .mockRejectedValueOnce(new ApiClientError(502, 'HTTP_502', 'Temporary server hiccup — please try again.'))
      .mockResolvedValueOnce(v11);
    vi.spyOn(sync.api, 'syncTown').mockResolvedValueOnce(v1);

    const okRetry = await sync.enqueueAction({ type: 'UPGRADE_BUILDING', row: 1, col: 4 });
    expect(okRetry).toBe(true);
    expect(execSpy).toHaveBeenCalledTimes(2);
    expect(onRollback).not.toHaveBeenCalled();
    expect(sync.currentVersionSeq).toBe(11);

    // Case 2: 502 occurred AFTER server already committed (syncTown returns v12 > v11) -> adopts v12 WITHOUT retrying action!
    const v12 = makeSyncResp(12, 1_800_000_010_000, 120, 'Nev');
    execSpy.mockClear();
    execSpy.mockRejectedValueOnce(new ApiClientError(502, 'HTTP_502', 'Temporary server hiccup — please try again.'));
    vi.spyOn(sync.api, 'syncTown').mockResolvedValueOnce(v12);

    const okCommitted = await sync.enqueueAction({ type: 'UPGRADE_BUILDING', row: 1, col: 4 });
    expect(okCommitted).toBe(true);
    expect(execSpy).toHaveBeenCalledTimes(1); // Never double-applied!
    expect(onRollback).not.toHaveBeenCalled();
    expect(sync.currentVersionSeq).toBe(12);
    sync.dispose();
  });

  it('automatically retries transient 502 GET requests in TradeFrontierApiClient and formats 5xx errors cleanly', async () => {
    const api = new TradeFrontierApiClient({ baseUrl: 'https://tf.senkrov.com/api' });
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response('Bad Gateway', { status: 502 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ ok: true, service: 'trade-frontier', appVersion: '1.0.0', serverNowMs: 123, dbReady: true }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      );

    const health = await api.health();
    expect(health.ok).toBe(true);
    expect(health.appVersion).toBe('1.0.0');
    expect(fetchSpy).toHaveBeenCalledTimes(2);

    // Non-GET 502 throws friendly transient error without blindly retrying inside apiClient
    fetchSpy.mockResolvedValueOnce(new Response('Bad Gateway', { status: 502 }));
    await expect(api.login({ mayorName: 'Nev', password: 'pw' })).rejects.toMatchObject({
      status: 502,
      isTransientError: true,
      message: 'Temporary server hiccup — please try again.',
    });
    fetchSpy.mockRestore();
  });

  it('LiveVersionChecker detects new Vite entry bundle on tab reopen, guards origins, and prevents reload loops', async () => {
    expect(
      extractEntryBundleRef('<script type="module" crossorigin src="./assets/index-BCle6hYc.js"></script>'),
    ).toBe('assets/index-BCle6hYc.js');
    expect(
      isWebAutoReloadOrigin({ protocol: 'https:', hostname: 'tf.senkrov.com' } as Location),
    ).toBe(true);
    expect(
      isWebAutoReloadOrigin({ protocol: 'http:', hostname: 'localhost' } as Location),
    ).toBe(false);
    expect(
      isWebAutoReloadOrigin({ protocol: 'capacitor:', hostname: 'localhost' } as Location),
    ).toBe(false);

    let now = 100_000;
    const onUpdate = vi.fn();
    let servedHtml = '<script type="module" crossorigin src="./assets/index-OLD0001.js"></script>';
    const checker = new LiveVersionChecker({
      currentBundleRef: 'assets/index-OLD0001.js',
      enabled: true,
      minCheckIntervalMs: 15_000,
      nowFn: () => now,
      fetchFn: vi.fn(async () => new Response(servedHtml, { status: 200 })) as unknown as typeof fetch,
      onUpdateDetected: onUpdate,
    });

    // Same bundle -> no reload
    expect(await checker.checkForUpdate('resume')).toBe(false);
    expect(onUpdate).not.toHaveBeenCalled();

    // Within throttle window (without long hide) -> skipped
    now += 3_000;
    servedHtml = '<script type="module" crossorigin src="./assets/index-NEW0002.js"></script>';
    expect(await checker.checkForUpdate('focus')).toBe(false);
    expect(onUpdate).not.toHaveBeenCalled();

    // Tab hidden >= 5s then reopened -> immediately checks, detects new bundle, and fires onUpdateDetected once!
    checker.notifyHidden();
    now += 6_000;
    expect(await checker.checkForUpdate('resume')).toBe(true);
    expect(onUpdate).toHaveBeenCalledTimes(1);
    expect(onUpdate).toHaveBeenCalledWith('assets/index-NEW0002.js');

    // Subsequent calls after reload triggered -> no duplicate reload
    now += 30_000;
    expect(await checker.checkForUpdate('resume')).toBe(false);
    expect(onUpdate).toHaveBeenCalledTimes(1);
  });

  it('retries transient 503 PLACE_TILE_ITEM against real Worker+D1 without silently dropping it (P0-2)', async () => {
    const { harness, db } = await createTestD1();
    let nowMs = 1_760_000_000_000;
    const app = createWorkerApp({ now: () => nowMs });
    const env: Env = { DB: db };
    const execCtx = {
      waitUntil: () => {},
      passThroughOnException: () => {},
    } as unknown as ExecutionContext;

    const callWorker = async (input: string, init?: RequestInit): Promise<Response> => {
      const req = new Request(input, init);
      return app.fetch!(
        req as unknown as Parameters<NonNullable<typeof app.fetch>>[0],
        env,
        execCtx,
      );
    };

    let inject503Once = true;
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.endsWith('/api/town/action') && inject503Once) {
        inject503Once = false;
        // Advance clock by 5s before GET /api/town runs during recovery!
        nowMs += 5_000;
        return new Response('Service Unavailable', { status: 503 });
      }
      return callWorker(url, init);
    });

    try {
      const onAuth = vi.fn();
      const onRollback = vi.fn();
      const sync = new TownSyncManager({
        onAuthoritativeState: onAuth,
        onRollback,
        onConnectionChange: vi.fn(),
        onSessionExpired: vi.fn(),
      });
      vi.spyOn(sync.api, 'requestEventTicket').mockResolvedValue({
        ok: true,
        ticket: '',
        accountId: '',
        expiresAt: 0,
      });

      const regRes = await callWorker('https://tf.senkrov.com/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mayorName: 'RetryMayor', password: 'secret' }),
      });
      const reg = (await regRes.json()) as AuthResponse;
      sync.applyAuthResponse(reg);
      expect(sync.currentVersionSeq).toBe(1);

      let roadRow = 20;
      let roadCol = 20;
      outer: for (let r = 18; r <= 40; r += 2) {
        for (let c = 18; c <= 40; c += 2) {
          if (placeTileItem(reg.town.state, r, c, 'DIRT_PATH').ok) {
            roadRow = r;
            roadCol = c;
            break outer;
          }
        }
      }

      const ok = await sync.enqueueAction({
        type: 'PLACE_TILE_ITEM',
        microRow: roadRow,
        microCol: roadCol,
        pathType: 'DIRT_PATH',
      });
      expect(ok).toBe(true);
      expect(onRollback).not.toHaveBeenCalled();
      expect(sync.currentVersionSeq).toBe(2);

      // Verify the road actually committed in authoritative D1!
      const verifyRes = await callWorker('https://tf.senkrov.com/api/town', {
        method: 'GET',
        headers: { Authorization: `Bearer ${reg.token}` },
      });
      const verified = (await verifyRes.json()) as TownSyncResponse;
      expect(getPathAt(verified.state, roadRow, roadCol)).toBe('DIRT_PATH');
      expect(verified.versionSeq).toBe(2);
      sync.dispose();
    } finally {
      fetchSpy.mockRestore();
      harness.close();
    }
  });

  it('always invokes onRollback with server error message on 400 and 403 rejections even when another device advanced versionSeq (P1-5)', async () => {
    const onAuth = vi.fn();
    const onRollback = vi.fn();
    const sync = new TownSyncManager({
      onAuthoritativeState: onAuth,
      onRollback,
      onConnectionChange: vi.fn(),
      onSessionExpired: vi.fn(),
    });
    vi.spyOn(sync.api, 'requestEventTicket').mockResolvedValue({
      ok: true,
      ticket: '',
      accountId: '',
      expiresAt: 0,
    });

    const v1 = makeSyncResp(1, 1_800_000_000_000, 280, 'Nev');
    sync.applyAuthResponse({
      ok: true,
      token: 'tok_400_0123456789abcdef0123456789',
      expiresAt: 1_900_000_000_000,
      account: v1.account,
      town: v1,
    });

    // 400 rejection while another device bumped versionSeq to 2
    const v2 = makeSyncResp(2, 1_800_000_005_000, 260, 'Nev');
    vi.spyOn(sync.api, 'executeTownAction').mockRejectedValueOnce(
      new ApiClientError(400, 'CANNOT_DEMOLISH_TOWN_HALL', 'Town Hall cannot be demolished.'),
    );
    vi.spyOn(sync.api, 'syncTown').mockResolvedValueOnce(v2);

    const ok400 = await sync.enqueueAction({ type: 'DEMOLISH_BUILDING', row: 0, col: 0 });
    expect(ok400).toBe(false);
    expect(onRollback).toHaveBeenCalledTimes(1);
    expect(onRollback).toHaveBeenLastCalledWith(v2.state, 'Town Hall cannot be demolished.');
    expect(sync.currentVersionSeq).toBe(2);

    // 403 rejection while another device bumped versionSeq to 3
    const v3 = makeSyncResp(3, 1_800_000_010_000, 250, 'Nev');
    vi.spyOn(sync.api, 'executeTownAction').mockRejectedValueOnce(
      new ApiClientError(403, 'DEV_FORBIDDEN', 'Dev fast-track tools are restricted.'),
    );
    vi.spyOn(sync.api, 'syncTown').mockResolvedValueOnce(v3);

    const ok403 = await sync.enqueueAction({ type: 'DEV_FINISH_TIMERS', scope: 'ALL' });
    expect(ok403).toBe(false);
    expect(onRollback).toHaveBeenCalledTimes(2);
    expect(onRollback).toHaveBeenLastCalledWith(v3.state, 'Dev fast-track tools are restricted.');
    expect(sync.currentVersionSeq).toBe(3);
    sync.dispose();
  });

  it('isolates cross-account logout/login races via sessionEpoch so late Account A responses never overwrite Account B (P2-2)', async () => {
    const onAuth = vi.fn();
    const onRollback = vi.fn();
    const onExpired = vi.fn();
    const sync = new TownSyncManager({
      onAuthoritativeState: onAuth,
      onRollback,
      onConnectionChange: vi.fn(),
      onSessionExpired: onExpired,
    });
    vi.spyOn(sync.api, 'requestEventTicket').mockResolvedValue({
      ok: true,
      ticket: '',
      accountId: '',
      expiresAt: 0,
    });

    const townA = makeSyncResp(10, 1_800_000_000_000, 300, 'MayorA');
    sync.applyAuthResponse({
      ok: true,
      token: 'tok_acct_a_0123456789abcdef0123456',
      expiresAt: 1_900_000_000_000,
      account: townA.account,
      town: townA,
    });

    let resolveLateA!: (resp: TownSyncResponse) => void;
    vi.spyOn(sync.api, 'executeTownAction').mockImplementationOnce(
      () => new Promise<TownSyncResponse>((r) => { resolveLateA = r; }),
    );

    const actionA = sync.enqueueAction({
      type: 'PLACE_TILE_ITEM',
      microRow: 20,
      microCol: 20,
      pathType: 'DIRT_PATH',
    });

    // Account A logs out and Account B logs in while Account A's request is still in flight
    sync.clearOnlineSession();
    const townB = makeSyncResp(1, 1_800_000_001_000, 180, 'MayorB');
    sync.applyAuthResponse({
      ok: true,
      token: 'tok_acct_b_fedcba9876543210fedcba',
      expiresAt: 1_900_000_000_000,
      account: townB.account,
      town: townB,
    });

    // Account A's late response (with higher versionSeq = 11 > 1!) arrives
    resolveLateA(makeSyncResp(11, 1_800_000_002_000, 295, 'MayorA'));
    expect(await actionA).toBe(false);

    // Account B's state, versionSeq, account, and queue processing MUST be completely intact!
    expect(sync.account?.mayorName).toBe('MayorB');
    expect(sync.currentVersionSeq).toBe(1);
    expect(onAuth).not.toHaveBeenCalled();
    expect(onRollback).not.toHaveBeenCalled();
    expect(onExpired).not.toHaveBeenCalled();

    // Account B can immediately enqueue and commit its own actions
    const townB2 = makeSyncResp(2, 1_800_000_003_000, 175, 'MayorB');
    vi.spyOn(sync.api, 'executeTownAction').mockResolvedValueOnce(townB2);
    const okB = await sync.enqueueAction({
      type: 'PLACE_TILE_ITEM',
      microRow: 21,
      microCol: 21,
      pathType: 'DIRT_PATH',
    });
    expect(okB).toBe(true);
    expect(sync.account?.mayorName).toBe('MayorB');
    expect(sync.currentVersionSeq).toBe(2);
    sync.dispose();
  });

  it('continues exponential reconnect backoff in syncNow() on HTTP 503 transient errors (P2-3)', async () => {
    vi.useFakeTimers();
    try {
      const statuses: string[] = [];
      const sync = new TownSyncManager({
        onAuthoritativeState: vi.fn(),
        onRollback: vi.fn(),
        onConnectionChange: (s) => statuses.push(s),
        onSessionExpired: vi.fn(),
      });
      vi.spyOn(sync.api, 'requestEventTicket').mockResolvedValue({
        ok: true,
        ticket: '',
        accountId: '',
        expiresAt: 0,
      });

      const v1 = makeSyncResp(1, 1_800_000_000_000, 280, 'Nev');
      sync.applyAuthResponse({
        ok: true,
        token: 'tok_503_0123456789abcdef0123456789',
        expiresAt: 1_900_000_000_000,
        account: v1.account,
        town: v1,
      });

      // 1st and 2nd syncNow return 503 (isNetworkError: false, isTransientError: true); 3rd recovers!
      const syncSpy = vi
        .spyOn(sync.api, 'syncTown')
        .mockRejectedValueOnce(new ApiClientError(503, 'HTTP_503', 'Temporary server hiccup — please try again.'))
        .mockRejectedValueOnce(new ApiClientError(503, 'HTTP_503', 'Temporary server hiccup — please try again.'))
        .mockResolvedValueOnce(v1);

      expect(await sync.syncNow(true)).toBeNull();
      expect(sync.status).toBe('RECONNECTING');
      expect(syncSpy).toHaveBeenCalledTimes(1);

      // Advance 3s -> first reconnect backoff fires -> hits 503 -> MUST schedule 2nd backoff (5s) instead of stalling!
      await vi.advanceTimersByTimeAsync(3_000);
      expect(syncSpy).toHaveBeenCalledTimes(2);
      expect(sync.status).toBe('RECONNECTING');

      // Advance 5s -> second reconnect backoff fires -> succeeds -> ONLINE!
      await vi.advanceTimersByTimeAsync(5_000);
      expect(syncSpy).toHaveBeenCalledTimes(3);
      expect(sync.status).toBe('ONLINE');
      expect(statuses).toContain('RECONNECTING');
      sync.dispose();
    } finally {
      vi.useRealTimers();
    }
  });

  it('AccountEventStream guards connecting state across stale attempts and reconnects on graceful code-1000 eviction unless Logged out (P3-2)', async () => {
    vi.useFakeTimers();
    const createdSockets: FakeWs[] = [];

    class FakeWs {
      static readonly OPEN = 1;
      readyState = 0;
      onopen: (() => void) | null = null;
      onmessage: ((ev: { data: string }) => void) | null = null;
      onerror: (() => void) | null = null;
      onclose: ((ev: { code: number; reason: string }) => void) | null = null;
      readonly url: string;
      constructor(url: string) {
        this.url = url;
        createdSockets.push(this);
      }
      send(): void {}
      close(code = 1000, reason = ''): void {
        this.readyState = 3;
        this.onclose?.({ code, reason });
      }
    }

    const origWs = globalThis.WebSocket;
    (globalThis as unknown as { WebSocket: unknown }).WebSocket = FakeWs;
    try {
      const api = new TradeFrontierApiClient({ baseUrl: 'https://tf.senkrov.com/api' });
      api.setToken('tok_ws_test_0123456789abcdef0123456');

      let ticketSeq = 1;
      const ticketSpy = vi.spyOn(api, 'requestEventTicket').mockImplementation(async () => ({
        ok: true,
        ticket: `tkt_${ticketSeq++}_0123456789abcdef0123456789abcdef`,
        accountId: 'acc_ws',
        expiresAt: Date.now() + 60_000,
      }));

      const stream = new AccountEventStream(api, { onEvent: vi.fn() });
      stream.start();
      await Promise.resolve();
      await Promise.resolve();

      expect(createdSockets).toHaveLength(1);
      const ws1 = createdSockets[0]!;
      ws1.readyState = FakeWs.OPEN;
      ws1.onopen?.();

      // Graceful code-1000 proxy/DO eviction (reason !== 'Logged out') MUST schedule auto-reconnect!
      ws1.onclose?.({ code: 1000, reason: 'Edge restart' });
      await vi.advanceTimersByTimeAsync(1_500);
      await Promise.resolve();
      await Promise.resolve();

      expect(createdSockets).toHaveLength(2);
      expect(ticketSpy).toHaveBeenCalledTimes(2);
      const ws2 = createdSockets[1]!;
      ws2.readyState = FakeWs.OPEN;
      ws2.onopen?.();

      // Explicit 'Logged out' close MUST NOT schedule reconnect
      ws2.onclose?.({ code: 1000, reason: 'Logged out' });
      await vi.advanceTimersByTimeAsync(30_000);
      expect(createdSockets).toHaveLength(2);

      stream.stop();
    } finally {
      (globalThis as unknown as { WebSocket: unknown }).WebSocket = origWs;
      vi.useRealTimers();
    }
  });

  it('automatically guards DISCARD_SEED and COMPOST_ITEM with expectedVersionSeq', async () => {
    const sync = new TownSyncManager({
      onAuthoritativeState: vi.fn(),
      onRollback: vi.fn(),
      onConnectionChange: vi.fn(),
      onSessionExpired: vi.fn(),
    });
    vi.spyOn(sync.api, 'requestEventTicket').mockResolvedValue({
      ok: true,
      ticket: '',
      accountId: '',
      expiresAt: 0,
    });

    const v7 = makeSyncResp(7, 1_800_000_000_000, 280, 'Nev');
    sync.applyAuthResponse({
      ok: true,
      token: 'tok_guard_0123456789abcdef01234567',
      expiresAt: 1_900_000_000_000,
      account: v7.account,
      town: v7,
    });

    const execSpy = vi
      .spyOn(sync.api, 'executeTownAction')
      .mockResolvedValueOnce(makeSyncResp(8, 1_800_000_001_000, 280, 'Nev'))
      .mockResolvedValueOnce(makeSyncResp(9, 1_800_000_002_000, 280, 'Nev'));

    expect(
      await sync.enqueueAction({
        type: 'DISCARD_SEED',
        seedId: 'SEED_WHEAT',
        quantity: 2,
      }),
    ).toBe(true);
    expect(execSpy.mock.calls[0]?.[0]).toEqual({
      type: 'DISCARD_SEED',
      seedId: 'SEED_WHEAT',
      quantity: 2,
      expectedVersionSeq: 7,
    });

    expect(
      await sync.enqueueAction({
        type: 'COMPOST_ITEM',
        itemId: 'BREAD',
        quantity: 1,
      }),
    ).toBe(true);
    expect(execSpy.mock.calls[1]?.[0]).toEqual({
      type: 'COMPOST_ITEM',
      itemId: 'BREAD',
      quantity: 1,
      expectedVersionSeq: 8,
    });

    sync.dispose();
  });

  it('disables web auto-reload inside native Capacitor Android WebView even on tf.senkrov.com', () => {
    const fakeLoc = {
      protocol: 'https:',
      hostname: 'tf.senkrov.com',
    } as Location;
    const prevWindow = (globalThis as { window?: unknown }).window;
    try {
      (globalThis as { window?: unknown }).window = {
        location: fakeLoc,
      };
      expect(isWebAutoReloadOrigin(fakeLoc)).toBe(true);

      (globalThis as { window?: unknown }).window = {
        location: fakeLoc,
        Capacitor: { isNativePlatform: () => true },
      };
      expect(isWebAutoReloadOrigin(fakeLoc)).toBe(false);
    } finally {
      if (prevWindow === undefined) {
        delete (globalThis as { window?: unknown }).window;
      } else {
        (globalThis as { window?: unknown }).window = prevWindow;
      }
    }
  });

  it('v1.1.2 native Capacitor always resolves API & WS URLs to tf.senkrov.com, fails fast on boot restore timeout, and Worker CORS allows Capacitor origins', async () => {
    const prevWindow = (globalThis as { window?: unknown }).window;
    try {
      for (const loc of [
        { protocol: 'https:', hostname: 'tf.senkrov.com' },
        { protocol: 'https:', hostname: 'localhost' },
        { protocol: 'http:', hostname: 'localhost' },
        { protocol: 'capacitor:', hostname: 'localhost' },
      ]) {
        (globalThis as { window?: unknown }).window = {
          location: loc,
          Capacitor: { isNativePlatform: () => true },
        };
        expect(resolveApiBaseUrl()).toBe('https://tf.senkrov.com/api');
      }

      // Web hosted on tf.senkrov.com continues using same-origin /api
      (globalThis as { window?: unknown }).window = {
        location: { protocol: 'https:', hostname: 'tf.senkrov.com' },
      };
      expect(resolveApiBaseUrl()).toBe('/api');
    } finally {
      if (prevWindow === undefined) {
        delete (globalThis as { window?: unknown }).window;
      } else {
        (globalThis as { window?: unknown }).window = prevWindow;
      }
    }

    // Native client WS URL resolves explicitly to wss://tf.senkrov.com (even if constructed with relative baseUrl)
    const nativeApi = new TradeFrontierApiClient({ baseUrl: 'https://tf.senkrov.com/api' });
    expect(nativeApi.resolveEventsWsUrl('acc_1', 'tkt_1')).toBe(
      'wss://tf.senkrov.com/api/events/ws?accountId=acc_1&ticket=tkt_1',
    );
    try {
      (globalThis as { window?: unknown }).window = {
        location: { protocol: 'capacitor:', hostname: 'localhost', host: 'localhost' },
        Capacitor: { isNativePlatform: () => true },
      };
      const relNativeApi = new TradeFrontierApiClient({ baseUrl: '/api' });
      expect(relNativeApi.resolveEventsWsUrl('acc_1', 'tkt_1')).toBe(
        'wss://tf.senkrov.com/api/events/ws?accountId=acc_1&ticket=tkt_1',
      );
    } finally {
      if (prevWindow === undefined) {
        delete (globalThis as { window?: unknown }).window;
      } else {
        (globalThis as { window?: unknown }).window = prevWindow;
      }
    }

    // Worker CORS preflight allows Capacitor origins across GET, POST, PUT, DELETE, OPTIONS + auth headers
    const { harness, db } = await createTestD1();
    try {
      const app = createWorkerApp({ now: () => 1_760_000_000_000 });
      const env: Env = { DB: db };
      const ctx = { waitUntil: () => {}, passThroughOnException: () => {} } as unknown as ExecutionContext;
      for (const capOrigin of ['https://localhost', 'capacitor://localhost', 'http://localhost']) {
        const req = new Request('https://tf.senkrov.com/api/town', {
          method: 'OPTIONS',
          headers: {
            Origin: capOrigin,
            'Access-Control-Request-Method': 'DELETE',
            'Access-Control-Request-Headers': 'Authorization, Content-Type, X-TF-Platform, X-TF-App-Version',
          },
        });
        const res = await app.fetch!(req as unknown as Parameters<NonNullable<typeof app.fetch>>[0], env, ctx);
        expect(res.status).toBe(204);
        expect(res.headers.get('Access-Control-Allow-Origin')).toBe(capOrigin);
        expect(res.headers.get('Access-Control-Allow-Methods')).toBe('GET, POST, PUT, DELETE, OPTIONS');
        expect(res.headers.get('Access-Control-Allow-Headers')).toContain('Authorization');
        expect(res.headers.get('Access-Control-Allow-Headers')).toContain('X-TF-App-Version');
      }
    } finally {
      harness.close();
    }

    // Stored session restore fails fast on timeout with maxRetries: 0 (never hangs 46s across 3 retries)
    const prevStorage = (globalThis as { localStorage?: unknown }).localStorage;
    const store = new Map<string, string>();
    store.set(
      'trade_frontier_session_v3',
      JSON.stringify({
        token: 'tok_boot_timeout_0123456789abcdef',
        expiresAt: Date.now() + 60_000,
        account: makeAccount('Nev'),
      }),
    );
    (globalThis as { localStorage?: unknown }).localStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => { store.set(k, v); },
      removeItem: (k: string) => { store.delete(k); },
    };

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
      const abortErr = new Error('The operation was aborted.');
      abortErr.name = 'AbortError';
      throw abortErr;
    });
    const sync = new TownSyncManager({
      onAuthoritativeState: vi.fn(),
      onRollback: vi.fn(),
      onConnectionChange: vi.fn(),
      onSessionExpired: vi.fn(),
    });
    try {
      await expect(sync.tryRestoreStoredSession()).rejects.toMatchObject({
        status: 0,
        code: 'REQUEST_TIMEOUT',
        isNetworkError: true,
      });
      // Strictly 1 attempt (maxRetries: 0) — never amplified into 3 hanging attempts on boot
      expect(fetchSpy).toHaveBeenCalledTimes(1);
    } finally {
      fetchSpy.mockRestore();
      sync.dispose();
      if (prevStorage === undefined) {
        delete (globalThis as { localStorage?: unknown }).localStorage;
      } else {
        (globalThis as { localStorage?: unknown }).localStorage = prevStorage;
      }
    }
  });
});
