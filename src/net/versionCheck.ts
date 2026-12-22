/**
 * Trade Frontier — Live Web Auto-Update Checker
 *
 * Detects newly deployed builds on `https://tf.senkrov.com` whenever a player
 * returns to an existing browser tab (`visibilitychange`, `pageshow`, `focus`,
 * `online`) by fetching the live `index.html` with `cache: 'no-store'` and
 * comparing its hashed Vite entry bundle (`assets/index-XXXX.js`) against the
 * currently running page's module script.
 *
 * Strictly scoped to hosted web (`tf.senkrov.com`) — never triggers in local
 * dev (`localhost:5173`), Capacitor Android WebView, or unit tests, and uses a
 * `sessionStorage` loop-guard so a broken proxy/cache can never cause a reload loop.
 */

const ENTRY_BUNDLE_REGEX = /(?:^|["'./])(assets\/index-[A-Za-z0-9_-]+\.js)(?:["'?#]|$)/;
const RELOAD_GUARD_KEY = 'tf_auto_reload_bundle_v1';
const RELOAD_GUARD_WINDOW_MS = 60_000;
const DEFAULT_MIN_CHECK_INTERVAL_MS = 15_000;
const DEFAULT_FETCH_TIMEOUT_MS = 4_000;

export function extractEntryBundleRef(html: string): string | null {
  if (!html) return null;
  const scriptMatch = html.match(
    /<script[^>]+type=["']module["'][^>]+src=["']([^"']+)["'][^>]*>/i,
  );
  if (scriptMatch?.[1]) {
    const normalized = scriptMatch[1].match(ENTRY_BUNDLE_REGEX);
    if (normalized?.[1]) return normalized[1];
  }
  const fallback = html.match(ENTRY_BUNDLE_REGEX);
  return fallback?.[1] ?? null;
}

export function getCurrentEntryBundleRef(doc: Document | undefined = globalThis.document): string | null {
  if (!doc) return null;
  const scripts = doc.querySelectorAll('script[type="module"][src]');
  for (let i = 0; i < scripts.length; i += 1) {
    const src = scripts[i]?.getAttribute('src') ?? '';
    const match = src.match(ENTRY_BUNDLE_REGEX);
    if (match?.[1]) return match[1];
  }
  return null;
}

export function isWebAutoReloadOrigin(loc: Location | undefined = globalThis.window?.location): boolean {
  if (!loc) return false;
  // Never run web auto-reload inside native Capacitor Android WebView (even on tf.senkrov.com)
  const cap = (
    globalThis.window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } } | undefined
  )?.Capacitor;
  if (cap && typeof cap.isNativePlatform === 'function' && cap.isNativePlatform()) {
    return false;
  }
  const proto = (loc.protocol ?? '').toLowerCase();
  const host = (loc.hostname ?? '').toLowerCase();
  return (proto === 'https:' || proto === 'http:') && host === 'tf.senkrov.com';
}

export interface LiveVersionCheckerOptions {
  readonly currentBundleRef?: string | null;
  readonly enabled?: boolean;
  readonly minCheckIntervalMs?: number;
  readonly fetchTimeoutMs?: number;
  readonly fetchFn?: typeof fetch;
  readonly nowFn?: () => number;
  readonly onUpdateDetected: (nextBundleRef: string) => void | Promise<void>;
}

interface ReloadGuardRecord {
  readonly target: string;
  readonly at: number;
}

function readReloadGuard(): ReloadGuardRecord | null {
  try {
    const raw = globalThis.sessionStorage?.getItem(RELOAD_GUARD_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ReloadGuardRecord>;
    if (typeof parsed.target === 'string' && typeof parsed.at === 'number') {
      return { target: parsed.target, at: parsed.at };
    }
    return null;
  } catch {
    return null;
  }
}

function writeReloadGuard(record: ReloadGuardRecord): void {
  try {
    globalThis.sessionStorage?.setItem(RELOAD_GUARD_KEY, JSON.stringify(record));
  } catch {
    // Ignore restricted sessionStorage environments
  }
}

export class LiveVersionChecker {
  private readonly currentBundleRef: string | null;
  private readonly enabled: boolean;
  private readonly minCheckIntervalMs: number;
  private readonly fetchTimeoutMs: number;
  private readonly fetchFn: typeof fetch;
  private readonly nowFn: () => number;
  private readonly onUpdateDetected: (nextBundleRef: string) => void | Promise<void>;

  private lastCheckAtMs = 0;
  private hiddenSinceMs: number | null = null;
  private checkInFlight = false;
  private reloadTriggered = false;

  constructor(options: LiveVersionCheckerOptions) {
    this.currentBundleRef =
      options.currentBundleRef !== undefined
        ? options.currentBundleRef
        : getCurrentEntryBundleRef();
    this.enabled = options.enabled ?? isWebAutoReloadOrigin();
    this.minCheckIntervalMs = options.minCheckIntervalMs ?? DEFAULT_MIN_CHECK_INTERVAL_MS;
    this.fetchTimeoutMs = options.fetchTimeoutMs ?? DEFAULT_FETCH_TIMEOUT_MS;
    this.fetchFn = options.fetchFn ?? ((input, init) => fetch(input, init));
    this.nowFn = options.nowFn ?? (() => Date.now());
    this.onUpdateDetected = options.onUpdateDetected;
  }

  public notifyHidden(): void {
    if (this.hiddenSinceMs === null) {
      this.hiddenSinceMs = this.nowFn();
    }
  }

  public async checkForUpdate(reason: 'resume' | 'focus' | 'online' | 'manual'): Promise<boolean> {
    if (!this.enabled || !this.currentBundleRef || this.reloadTriggered || this.checkInFlight) {
      return false;
    }

    const now = this.nowFn();
    const wasHiddenLongEnough =
      this.hiddenSinceMs !== null && now - this.hiddenSinceMs >= 5_000;
    if (reason === 'resume') {
      this.hiddenSinceMs = null;
    }

    if (
      reason !== 'manual' &&
      !wasHiddenLongEnough &&
      now - this.lastCheckAtMs < this.minCheckIntervalMs
    ) {
      return false;
    }

    this.checkInFlight = true;
    this.lastCheckAtMs = now;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.fetchTimeoutMs);
    try {
      const resp = await this.fetchFn(`/?_tfv=${now}`, {
        method: 'GET',
        cache: 'no-store',
        headers: { Accept: 'text/html' },
        signal: controller.signal,
      });
      if (!resp.ok) return false;
      const html = await resp.text();
      const remoteBundleRef = extractEntryBundleRef(html);
      if (!remoteBundleRef || remoteBundleRef === this.currentBundleRef) {
        return false;
      }

      // Guard against reload loops if a browser/proxy repeatedly serves an older cached JS bundle
      const prevGuard = readReloadGuard();
      if (
        prevGuard &&
        prevGuard.target === remoteBundleRef &&
        now - prevGuard.at < RELOAD_GUARD_WINDOW_MS
      ) {
        return false;
      }

      writeReloadGuard({ target: remoteBundleRef, at: now });
      this.reloadTriggered = true;
      await this.onUpdateDetected(remoteBundleRef);
      return true;
    } catch {
      return false;
    } finally {
      clearTimeout(timer);
      this.checkInFlight = false;
    }
  }
}
