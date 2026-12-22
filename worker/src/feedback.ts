import {
  FEEDBACK_MESSAGE_MAX_LENGTH,
  FEEDBACK_SCREENSHOT_MAX_BYTES,
  type AccountSummary,
  type FeedbackCategory,
  type FeedbackClientInfo,
  type FeedbackScreenshotMime,
  type SubmitFeedbackResponse,
} from '../../src/core/apiTypes';
import { deserializeTownState } from '../../src/core/persistence';
import {
  calculateActiveClearingJobs,
  calculateAssignedWorkers,
  calculateAvailableWorkers,
  calculateCoreMaterialCaps,
  calculateRpgInventorySlotCap,
  calculateTotalResidents,
  getTownHallLevel,
  isTownHungry,
} from '../../src/core/simulation';
import { bytesToHex, randomBytes } from './crypto';
import { HttpError, isRecord } from './http';

/** Bound incoming feedback payload (supports compressed <=350KB screenshot + context). */
export const MAX_FEEDBACK_JSON_BYTES = 600_000;

const RATE_LIMIT_WINDOW_MS = 24 * 60 * 60 * 1000;
const RATE_LIMIT_MAX_PER_WINDOW = 20;

const VALID_CATEGORIES: ReadonlySet<FeedbackCategory> = new Set([
  'bug',
  'idea',
  'confusing',
]);

const VALID_MIMES: ReadonlySet<FeedbackScreenshotMime> = new Set([
  'image/webp',
  'image/jpeg',
  'image/png',
]);

const BASE64_REGEX = /^[A-Za-z0-9+/]+={0,2}$/;

function clipText(value: unknown, maxLen: number, fallback = ''): string {
  if (typeof value !== 'string') return fallback;
  const trimmed = value.trim();
  if (!trimmed) return fallback;
  return trimmed.length > maxLen ? trimmed.slice(0, maxLen) : trimmed;
}

function sanitizeClientInfo(raw: unknown): FeedbackClientInfo {
  if (!isRecord(raw)) {
    return {
      appVersion: 'unknown',
      platform: 'unknown',
      userAgent: '',
      viewport: '',
      dpr: 1,
    };
  }

  const recentErrors: string[] = [];
  if (Array.isArray(raw.recentErrors)) {
    for (const item of raw.recentErrors) {
      if (recentErrors.length >= 10) break;
      const clipped = clipText(item, 240);
      if (clipped) recentErrors.push(clipped);
    }
  }

  const rawDpr = Number(raw.dpr);
  const dpr = Number.isFinite(rawDpr) && rawDpr > 0 && rawDpr <= 10 ? Math.round(rawDpr * 100) / 100 : 1;

  return {
    appVersion: clipText(raw.appVersion, 32, 'unknown'),
    platform: clipText(raw.platform, 64, 'unknown'),
    userAgent: clipText(raw.userAgent, 240, ''),
    viewport: clipText(raw.viewport, 32, ''),
    dpr,
    qualityMode: clipText(raw.qualityMode, 24) || undefined,
    activeQuality: clipText(raw.activeQuality, 24) || undefined,
    visitingMayor: clipText(raw.visitingMayor, 32) || null,
    recentErrors: recentErrors.length > 0 ? recentErrors : undefined,
  };
}

interface ValidatedScreenshot {
  readonly mimeType: FeedbackScreenshotMime;
  readonly width: number;
  readonly height: number;
  readonly sizeBytes: number;
  readonly dataBase64: string;
}

function validateScreenshot(raw: unknown): ValidatedScreenshot | null {
  if (raw === undefined || raw === null) return null;
  if (!isRecord(raw)) {
    throw new HttpError(400, 'INVALID_SCREENSHOT', 'Screenshot attachment must be an object.');
  }

  const mimeType = raw.mimeType;
  if (typeof mimeType !== 'string' || !VALID_MIMES.has(mimeType as FeedbackScreenshotMime)) {
    throw new HttpError(
      400,
      'INVALID_SCREENSHOT_MIME',
      'Screenshot must be WebP, JPEG, or PNG.',
    );
  }

  const width = Math.floor(Number(raw.width));
  const height = Math.floor(Number(raw.height));
  if (
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width < 1 ||
    height < 1 ||
    width > 4096 ||
    height > 4096
  ) {
    throw new HttpError(400, 'INVALID_SCREENSHOT_SIZE', 'Screenshot dimensions are invalid.');
  }

  if (typeof raw.dataBase64 !== 'string') {
    throw new HttpError(400, 'INVALID_SCREENSHOT_DATA', 'Screenshot data is missing.');
  }

  // Strip optional data URL prefix if caller included it
  let cleaned = raw.dataBase64.trim();
  const dataPrefixIdx = cleaned.indexOf(';base64,');
  if (cleaned.startsWith('data:') && dataPrefixIdx !== -1) {
    cleaned = cleaned.slice(dataPrefixIdx + ';base64,'.length);
  }
  cleaned = cleaned.replace(/\s+/g, '');

  if (cleaned.length < 24 || cleaned.length % 4 !== 0 || !BASE64_REGEX.test(cleaned)) {
    throw new HttpError(400, 'INVALID_SCREENSHOT_DATA', 'Screenshot encoding is invalid.');
  }

  const padding = cleaned.endsWith('==') ? 2 : cleaned.endsWith('=') ? 1 : 0;
  const sizeBytes = Math.floor((cleaned.length * 3) / 4) - padding;
  if (sizeBytes < 16 || sizeBytes > FEEDBACK_SCREENSHOT_MAX_BYTES) {
    throw new HttpError(
      413,
      'SCREENSHOT_TOO_LARGE',
      `Screenshot must be smaller than ${Math.round(FEEDBACK_SCREENSHOT_MAX_BYTES / 1000)} KB.`,
    );
  }

  return {
    mimeType: mimeType as FeedbackScreenshotMime,
    width,
    height,
    sizeBytes,
    dataBase64: cleaned,
  };
}

async function buildAuthoritativeTownSnapshot(
  db: D1Database,
  account: AccountSummary,
  serverNowMs: number,
): Promise<Record<string, unknown>> {
  const row = await db
    .prepare(
      'SELECT state_json, th_level, version_seq, updated_at FROM towns WHERE account_id = ?',
    )
    .bind(account.id)
    .first<{
      state_json: string;
      th_level: number;
      version_seq: number;
      updated_at: number;
    }>();

  if (!row) {
    return { townMissing: true };
  }

  const state = deserializeTownState(row.state_json);
  if (!state) {
    return {
      thLevel: Number(row.th_level),
      versionSeq: Number(row.version_seq),
      parseError: true,
    };
  }

  const materialCaps = calculateCoreMaterialCaps(state);
  const bagSlotCap = calculateRpgInventorySlotCap(state);
  const buildingLevels: Record<string, number[]> = {};
  for (const tile of state.tiles) {
    const b = tile.building;
    if (!b) continue;
    const arr = buildingLevels[b.type] ?? [];
    arr.push(b.level);
    buildingLevels[b.type] = arr;
  }

  const townAgeDays = Math.max(
    1,
    Math.floor((serverNowMs - account.createdAt) / 86_400_000) + 1,
  );

  return {
    thLevel: getTownHallLevel(state),
    pantryRations: state.pantryRations,
    versionSeq: Number(row.version_seq),
    townAgeDays,
    dayNumber: state.dayNumber,
    isHungry: isTownHungry(state),
    inventory: state.inventory,
    coreMaterialCaps: materialCaps,
    inventorySlotCap: bagSlotCap,
    workers: {
      total: calculateTotalResidents(state),
      assigned: calculateAssignedWorkers(state),
      available: calculateAvailableWorkers(state),
      clearingJobs: calculateActiveClearingJobs(state),
    },
    buildings: buildingLevels,
    counts: {
      paths: Object.keys(state.paths).length,
      trees: state.wildTrees.length,
      obstacles: state.groundObstacles.length,
      ponds: state.ponds.length,
      natureFinds: (state.natureFinds ?? []).length,
      merchantActive: Boolean(state.travelingMerchant),
    },
  };
}

export async function handleSubmitFeedback(
  db: D1Database,
  account: AccountSummary,
  body: unknown,
  serverNowMs: number,
): Promise<SubmitFeedbackResponse> {
  if (!isRecord(body)) {
    throw new HttpError(400, 'INVALID_PAYLOAD', 'Feedback payload must be a JSON object.');
  }

  const rawCategory = body.category;
  if (typeof rawCategory !== 'string' || !VALID_CATEGORIES.has(rawCategory as FeedbackCategory)) {
    throw new HttpError(
      400,
      'INVALID_FEEDBACK_CATEGORY',
      'Feedback category must be bug, idea, or confusing.',
    );
  }
  const category = rawCategory as FeedbackCategory;

  const rawMessage = typeof body.message === 'string' ? body.message.trim() : '';
  if (!rawMessage) {
    throw new HttpError(400, 'EMPTY_FEEDBACK', 'Please write a short note before sending.');
  }
  if (rawMessage.length > FEEDBACK_MESSAGE_MAX_LENGTH) {
    throw new HttpError(
      400,
      'FEEDBACK_TOO_LONG',
      `Feedback note must be ${FEEDBACK_MESSAGE_MAX_LENGTH} characters or fewer.`,
    );
  }

  const clientInfo = sanitizeClientInfo(body.clientInfo);
  const screenshot = validateScreenshot(body.screenshot);

  // Rolling 24-hour rate limit per account to guard against spam/accidental bursts
  const sinceMs = serverNowMs - RATE_LIMIT_WINDOW_MS;
  const recentCountRow = await db
    .prepare(
      'SELECT COUNT(*) AS cnt FROM player_feedback WHERE account_id = ? AND created_at_ms >= ?',
    )
    .bind(account.id, sinceMs)
    .first<{ cnt: number }>();

  if (Number(recentCountRow?.cnt ?? 0) >= RATE_LIMIT_MAX_PER_WINDOW) {
    throw new HttpError(
      429,
      'FEEDBACK_RATE_LIMITED',
      'You have sent several notes today — please try again later.',
    );
  }

  const townSnapshot = await buildAuthoritativeTownSnapshot(db, account, serverNowMs);
  const feedbackId = `fb_${bytesToHex(randomBytes(12))}`;

  const statements: D1PreparedStatement[] = [
    db
      .prepare(
        `INSERT INTO player_feedback (
           id, account_id, mayor_name, category, message, status,
           app_version, client_info_json, town_snapshot_json,
           has_screenshot, created_at_ms, updated_at_ms
         ) VALUES (?, ?, ?, ?, ?, 'new', ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        feedbackId,
        account.id,
        account.mayorName,
        category,
        rawMessage,
        clientInfo.appVersion,
        JSON.stringify(clientInfo),
        JSON.stringify(townSnapshot),
        screenshot ? 1 : 0,
        serverNowMs,
        serverNowMs,
      ),
  ];

  if (screenshot) {
    const imageId = `fbi_${bytesToHex(randomBytes(12))}`;
    statements.push(
      db
        .prepare(
          `INSERT INTO player_feedback_images (
             id, feedback_id, mime_type, width, height, size_bytes, data_base64, created_at_ms
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          imageId,
          feedbackId,
          screenshot.mimeType,
          screenshot.width,
          screenshot.height,
          screenshot.sizeBytes,
          screenshot.dataBase64,
          serverNowMs,
        ),
    );
  }

  await db.batch(statements);

  return {
    ok: true,
    id: feedbackId,
    createdAtMs: serverNowMs,
    hasScreenshot: screenshot !== null,
  };
}
