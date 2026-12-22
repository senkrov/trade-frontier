import type { DevPresetName } from './devPresets';
import type {
  SeedItemId,
  StorableItemId,
  TradableItemId,
} from './items';
import type { WorkshopRecipeId } from './recipes';
import type {
  BuildingType,
  PathType,
  TownState,
} from './types';

// ===========================================================================
// SHARED API CONTRACT — CLIENT (`src/`) <-> CLOUDFLARE WORKER (`worker/src/`)
// 100% pure zero-dependency TypeScript types.
// ===========================================================================

export interface AccountSummary {
  readonly id: string;
  readonly mayorName: string;
  readonly createdAt: number;
  readonly lastLoginAt?: number;
  readonly lastSeenAt?: number;
}

export interface ApiErrorResponse {
  readonly ok: false;
  readonly code: string;
  readonly message: string;
}

export const TRADE_FRONTIER_VERSION = '1.1.0';

/** Mayor name granted access to the in-game Dev fast-track menu & endpoints. */
export const DEV_MAYOR_NAME = 'Nev';
export const DEV_MAX_GRANT_AMOUNT = 100_000;

export function isDevMayorName(mayorName: string | null | undefined): boolean {
  return (
    typeof mayorName === 'string' &&
    mayorName.trim().toLowerCase() === DEV_MAYOR_NAME.toLowerCase()
  );
}

export interface HealthResponse {
  readonly ok: true;
  readonly service: 'trade-frontier';
  readonly appVersion?: string;
  readonly serverNowMs: number;
  readonly dbReady: boolean;
}

// ---------------------------------------------------------------------------
// Auth (`/api/auth/*`)
// ---------------------------------------------------------------------------

export const MAYOR_NAME_MIN_LENGTH = 3;
export const MAYOR_NAME_MAX_LENGTH = 12;
export const MAYOR_NAME_REGEX = /^[A-Za-z]{3,12}$/;
export const MAYOR_NAME_RULE_TEXT = '3–12 letters only (A–Z)';
export const MAX_PASSWORD_UTF8_BYTES = 1024;

export function isValidMayorName(raw: string): boolean {
  return MAYOR_NAME_REGEX.test(raw);
}

export interface MayorNameCheckResponse {
  readonly ok: true;
  readonly valid: boolean;
  readonly available: boolean;
  readonly reason?: string;
}

export interface AuthRegisterRequest {
  readonly mayorName: string;
  readonly password: string;
}

export interface AuthLoginRequest {
  readonly mayorName: string;
  readonly password: string;
  /** Optional flag; defaults to `true` so legacy v1.0.0 clients still receive `town`. Pass `false` to skip `syncTown()` during login. */
  readonly includeTown?: boolean;
}

export interface AuthSessionResponse {
  readonly ok: true;
  readonly token: string;
  readonly expiresAt: number;
  readonly account: AccountSummary;
  readonly town?: TownSyncResponse;
}

export interface AuthResponse {
  readonly ok: true;
  readonly token: string;
  readonly expiresAt: number;
  readonly account: AccountSummary;
  readonly town: TownSyncResponse;
}

export interface AuthMeResponse {
  readonly ok: true;
  readonly account: AccountSummary;
  readonly townHallLevel: number;
  readonly serverNowMs: number;
}

export interface AuthLogoutResponse {
  readonly ok: true;
  readonly serverNowMs: number;
}

export interface DeleteAccountRequest {
  readonly confirmName: string;
}

export interface DeleteAccountResponse {
  readonly ok: true;
}

// ---------------------------------------------------------------------------
// Authoritative Town Sync & Gameplay Mutations (`/api/town/*`)
// ---------------------------------------------------------------------------

export interface TownActionRequestMeta {
  /** Optional optimistic concurrency guard checked by `POST /api/town/action` (`409 VERSION_CONFLICT` on mismatch). */
  readonly expectedVersionSeq?: number;
  /** Optional client-generated idempotency key for safe transient retries. */
  readonly clientMutationId?: string;
}

export type JobArrivalKind = 'CLEARING' | 'BUILDER' | 'WORKER';

export type TileBatchOperation =
  | {
      readonly op: 'PLACE';
      readonly microRow: number;
      readonly microCol: number;
      readonly pathType: PathType;
      readonly rotated?: boolean;
    }
  | {
      readonly op: 'REMOVE';
      readonly microRow: number;
      readonly microCol: number;
    };

export type TownActionPayload =
  | {
      readonly type: 'PLACE_BUILDING';
      readonly buildingType: BuildingType;
      readonly microRow: number;
      readonly microCol: number;
      readonly rotated?: boolean;
      readonly awaitPhysicalArrival?: boolean;
    }
  | {
      readonly type: 'UPGRADE_BUILDING';
      readonly row: number;
      readonly col: number;
      readonly awaitPhysicalArrival?: boolean;
      readonly targetMicroRow?: number;
      readonly targetMicroCol?: number;
      readonly rotated?: boolean;
    }
  | {
      readonly type: 'SET_WORKER';
      readonly row: number;
      readonly col: number;
      readonly deltaWorkers: 1 | -1;
      readonly awaitPhysicalArrival?: boolean;
    }
  | {
      readonly type: 'COLLECT_BUILDING_ITEM';
      readonly row: number;
      readonly col: number;
      readonly itemId: StorableItemId;
      readonly feedPantry?: boolean;
      readonly quantity?: number;
      readonly allowOverfill?: boolean;
    }
  | {
      readonly type: 'MOVE_BUILDING';
      readonly buildingId: string;
      readonly newMicroRow: number;
      readonly newMicroCol: number;
      readonly rotated?: boolean;
      readonly swapBuildingId?: string;
      readonly awaitPhysicalArrival?: boolean;
    }
  | {
      readonly type: 'DEMOLISH_BUILDING';
      readonly row: number;
      readonly col: number;
    }
  | {
      readonly type: 'PLANT_FARM_BED';
      readonly row: number;
      readonly col: number;
      readonly bedIndex: number;
      readonly seedId: SeedItemId;
    }
  | {
      readonly type: 'PLANT_ALL_FARM_BEDS';
      readonly row: number;
      readonly col: number;
      readonly seedId: SeedItemId;
    }
  | {
      readonly type: 'HARVEST_ALL_FARM_BEDS';
      readonly row: number;
      readonly col: number;
    }
  | {
      readonly type: 'SET_FARM_AUTO_REPLANT';
      readonly row: number;
      readonly col: number;
      readonly enabled: boolean;
    }
  | {
      readonly type: 'UPROOT_FARM_BED';
      readonly row: number;
      readonly col: number;
      readonly bedIndex: number;
    }
  | {
      readonly type: 'COMPOST_ITEM';
      readonly itemId: StorableItemId;
      readonly quantity: number;
    }
  | {
      readonly type: 'DISCARD_SEED';
      readonly seedId: SeedItemId;
      readonly quantity: number;
    }
  | {
      readonly type: 'QUEUE_WORKSHOP';
      readonly row: number;
      readonly col: number;
      readonly recipeId: WorkshopRecipeId;
    }
  | {
      readonly type: 'CANCEL_WORKSHOP';
      readonly row: number;
      readonly col: number;
      readonly queueIndex: number;
      readonly slotId?: string;
    }
  | {
      readonly type: 'SET_WORKSHOP_STANDING_ORDER';
      readonly row: number;
      readonly col: number;
      readonly recipeId: WorkshopRecipeId | null;
    }
  | {
      readonly type: 'CLAIM_CHARTER_ORDER';
      readonly orderId: string;
    }
  | {
      readonly type: 'STOCK_PANTRY';
      readonly itemId: StorableItemId;
      readonly quantity: number;
      readonly allowOverfill?: boolean;
    }
  | {
      readonly type: 'FISH_POND';
      readonly pondId: string;
    }
  | {
      readonly type: 'CHOP_TREE';
      readonly treeId: string;
    }
  | {
      readonly type: 'CLEAR_OBSTACLE';
      readonly obstacleId: string;
    }
  | {
      readonly type: 'FILL_POND';
      readonly pondId: string;
    }
  | {
      readonly type: 'PLACE_TILE_ITEM';
      readonly microRow: number;
      readonly microCol: number;
      readonly pathType: PathType;
      readonly rotated?: boolean;
    }
  | {
      readonly type: 'REMOVE_TILE_ITEM';
      readonly microRow: number;
      readonly microCol: number;
    }
  | {
      readonly type: 'BATCH_TILE_ITEMS';
      readonly operations: readonly TileBatchOperation[];
    }
  | {
      readonly type: 'TRADE_WITH_MERCHANT';
      readonly offerId: string;
    }
  | {
      readonly type: 'COLLECT_NATURE_FIND';
      readonly findId: string;
    }
  | {
      readonly type: 'MARK_JOB_ARRIVED';
      readonly kind: JobArrivalKind;
      readonly targetId: string;
    }
  | {
      readonly type: 'DEV_GRANT_RESOURCES';
      readonly mode: 'FILL_PACK' | 'ADD';
      readonly pantryRations?: number;
      readonly itemId?: StorableItemId;
      readonly seedId?: SeedItemId;
      readonly amount?: number;
    }
  | {
      readonly type: 'DEV_FINISH_TIMERS';
      readonly scope: 'BUILDS' | 'HARVESTS' | 'ALL';
    }
  | {
      readonly type: 'DEV_LOAD_PRESET';
      readonly preset: DevPresetName;
      readonly worldSeed?: number;
    }
  | {
      readonly type: 'DEV_SET_TOWN_HALL_LEVEL';
      readonly townHallLevel: number;
    }
  | {
      readonly type: 'DEV_FILL_PRODUCERS';
      readonly ratio: number;
    }
  | {
      readonly type: 'DEV_REFRESH_MERCHANT';
    };

export type TownActionRequest = TownActionPayload & TownActionRequestMeta;
export type TownActionRequestBody = TownActionRequest;

/**
 * Authoritative `/api/town/dev` payload (strictly gated to `DEV_MAYOR_NAME` on Worker).
 * Supports loading playtest presets (`fresh_th1`, `homestead_th3`, `artisan_th5`),
 * jumping Town Hall level (`1..10`), filling active producer crates (`0..1`),
 * refreshing the Traveling Cart, finishing timers, and granting goods/seeds/rations.
 */
export interface DevTownMutationRequest extends TownActionRequestMeta {
  readonly preset?: DevPresetName;
  readonly worldSeed?: number;
  readonly setTownHallLevel?: number;
  readonly fillProducersRatio?: number;
  readonly refreshMerchant?: boolean;
  readonly finishTimers?: 'BUILDS' | 'HARVESTS' | 'ALL';
  readonly grantMode?: 'FILL_PACK' | 'ADD';
  readonly pantryRations?: number;
  readonly itemId?: StorableItemId;
  readonly seedId?: SeedItemId;
  readonly amount?: number;
  readonly items?: Partial<Record<StorableItemId, number>>;
  readonly seeds?: Partial<Record<SeedItemId, number>>;
}

export interface TownSyncResponse {
  readonly ok: true;
  readonly state: TownState;
  readonly account: AccountSummary;
  readonly serverNowMs: number;
  readonly versionSeq: number;
  readonly offlineElapsedSeconds: number;
  readonly message?: string;
  readonly unreadSocialCount?: number;
  readonly recentSocialActivity?: readonly SocialActivityItem[];
}

// ---------------------------------------------------------------------------
// Mayors Directory, Pinning, "Looking For" & Neighbor Care (`/api/mayors/*`)
// ---------------------------------------------------------------------------

export type RequestableItemId = StorableItemId | SeedItemId;

export type SocialActivityKind =
  | 'CARE_GIFT_RECEIVED'
  | 'BARTER_ACCEPTED'
  | 'BARTER_PARTIAL_FILL';

export interface SocialActivityItem {
  readonly id: string;
  readonly kind: SocialActivityKind;
  readonly actorMayorName: string;
  readonly itemId: RequestableItemId;
  readonly isSeed: boolean;
  readonly quantity: number;
  readonly givenItemId?: TradableItemId;
  readonly givenQuantity?: number;
  readonly createdAt: number;
  readonly isUnread: boolean;
}

export interface AckSocialAlertsResponse {
  readonly ok: true;
  readonly unreadSocialCount: number;
  readonly seenAt: number;
  readonly serverNowMs: number;
}

export interface LookingForPin {
  readonly itemId: RequestableItemId;
  readonly isSeed: boolean;
  readonly updatedAt: number;
}

export interface MayorEntry {
  readonly accountId: string;
  readonly mayorName: string;
  readonly townHallLevel: number;
  readonly createdAt: number;
  readonly lastLoginAt: number;
  readonly lastSeenAt: number;
  readonly isOnline: boolean;
  readonly isPinned: boolean;
  readonly pinnedAt: number | null;
  readonly lookingFor?: LookingForPin | null;
  readonly helpedToday?: boolean;
}

export interface MayorsListResponse {
  readonly ok: true;
  readonly mayors: readonly MayorEntry[];
  readonly onlineCount: number;
  readonly totalCount: number;
  readonly serverNowMs: number;
  readonly ownLookingFor?: LookingForPin | null;
  readonly dailyCareSentCount?: number;
  readonly dailyCareSendLimit?: number;
  readonly unreadSocialCount?: number;
  readonly recentSocialActivity?: readonly SocialActivityItem[];
}

export interface PinMayorRequest {
  readonly accountId: string;
  readonly pinned: boolean;
}

export interface PinMayorResponse {
  readonly ok: true;
  readonly accountId: string;
  readonly mayorName: string;
  readonly isPinned: boolean;
  readonly pinnedAt: number | null;
  readonly message: string;
  readonly serverNowMs: number;
}

export interface SetLookingForRequest {
  readonly itemId: RequestableItemId | null;
}

export interface SetLookingForResponse {
  readonly ok: true;
  readonly lookingFor: LookingForPin | null;
  readonly message: string;
  readonly serverNowMs: number;
}

export interface SendNeighborCareRequest {
  readonly itemId: RequestableItemId;
  readonly quantity: number;
}

export interface SendNeighborCareResponse {
  readonly ok: true;
  readonly giftId: string;
  readonly recipientAccountId: string;
  readonly recipientMayorName: string;
  readonly itemId: RequestableItemId;
  readonly isSeed: boolean;
  readonly quantity: number;
  readonly helperAppetiteGain: number;
  readonly helperBonusSeedId: SeedItemId | null;
  readonly helperBonusSeedQty: number;
  readonly dailyCareSentCount: number;
  readonly dailyCareSendLimit: number;
  readonly message: string;
  readonly town: TownSyncResponse;
}

export interface VisitedTownOwner {
  readonly id: string;
  readonly mayorName: string;
  readonly townHallLevel: number;
  readonly isOnline: boolean;
  readonly lastSeenAt: number;
  readonly isPinned: boolean;
  readonly lookingFor?: LookingForPin | null;
  readonly helpedToday?: boolean;
}

export interface VisitedTownSnapshot {
  readonly ok: true;
  readonly owner: VisitedTownOwner;
  readonly state: TownState;
  readonly serverNowMs: number;
  readonly readOnly: true;
  readonly activeOffers?: readonly TradeOfferDto[];
  readonly canSendCareToday?: boolean;
}

// ---------------------------------------------------------------------------
// Background Personal Account Statistics (`/api/account/stats`)
// ---------------------------------------------------------------------------

export interface TownHallMilestoneRecord {
  readonly reachedAt: number;
  readonly totalActions: number;
  readonly activeDays: number;
}

export interface AccountStatsDto {
  readonly accountId: string;
  readonly loginCount: number;
  readonly activeDaysCount: number;
  readonly lastActiveDay: string;
  readonly totalActions: number;
  readonly lastAppVersion: string | null;
  readonly lastPlatform: string;
  readonly devToolsUsedCount: number;
  readonly thMilestones: Readonly<Record<string, TownHallMilestoneRecord>>;
  readonly buildingsBuilt: number;
  readonly buildingsUpgraded: number;
  readonly buildingsDemolished: number;
  readonly pathsPlaced: number;
  readonly treesChopped: number;
  readonly obstaclesCleared: number;
  readonly pondsFilled: number;
  readonly cropsPlanted: number;
  readonly cropsHarvested: number;
  readonly animalsBought: number;
  readonly animalsBred: number;
  readonly animalsHarvested: number;
  readonly troughRefills: number;
  readonly recipesQueued: number;
  readonly itemsCollected: number;
  readonly pantryRationsStocked: number;
  readonly hungryChecks: number;
  readonly fishCaught: number;
  readonly natureFindsCollected: number;
  readonly merchantTrades: number;
  readonly exchangeOffersPosted: number;
  readonly exchangeTradesCompleted: number;
  readonly townsVisited: number;
  readonly neighborsHelped?: number;
  readonly carePackagesReceived?: number;
  readonly updatedAt: number;
}

export interface AccountStatsResponse {
  readonly ok: true;
  readonly stats: AccountStatsDto;
  readonly serverNowMs: number;
}

// ---------------------------------------------------------------------------
// Fixed-Rate Goods-Only Barter Exchange (`/api/exchange/*`)
// ---------------------------------------------------------------------------

export type TradeOfferStatus = 'OPEN' | 'ACCEPTED' | 'CANCELLED' | 'EXPIRED';

export interface TradeOfferDto {
  readonly id: string;
  readonly sellerId: string;
  readonly sellerMayorName: string;
  readonly sellerTownHallLevel: number;
  readonly sellerIsOnline: boolean;
  readonly sellerLastSeenAt: number;
  readonly offerGood: TradableItemId;
  readonly offerQty: number;
  readonly wantGood: TradableItemId;
  readonly wantQty: number;
  readonly status: TradeOfferStatus;
  readonly buyerId: string | null;
  readonly createdAt: number;
  readonly expiresAt: number;
  readonly isOwnOffer: boolean;
}

export type TradeOfferRow = TradeOfferDto;

export interface CreateTradeOfferRequest {
  readonly offerGood: StorableItemId;
  readonly offerQty: number;
  readonly wantGood: StorableItemId;
  readonly wantQty?: number;
}

export interface TradeOffersListResponse {
  readonly ok: true;
  readonly offers: readonly TradeOfferDto[];
  readonly ownOpenOffers: readonly TradeOfferDto[];
  readonly maxOpenOffers: number;
  readonly serverNowMs: number;
  readonly unreadSocialCount?: number;
  readonly recentSocialActivity?: readonly SocialActivityItem[];
}

export interface CreateTradeOfferResponse {
  readonly ok: true;
  readonly offer: TradeOfferDto;
  readonly town: TownSyncResponse;
}

export interface AcceptTradeOfferRequest {
  /** Optional partial-fill lot size (must be a positive multiple of `offerStep` <= remaining `offerQty`). Defaults to full remaining `offerQty`. */
  readonly offerQty?: number;
}

export interface AcceptTradeOfferResponse {
  readonly ok: true;
  readonly offer: TradeOfferDto;
  readonly filledOfferQty?: number;
  readonly filledWantQty?: number;
  readonly wasPartialFill?: boolean;
  readonly town: TownSyncResponse;
}

export interface CancelTradeOfferResponse {
  readonly ok: true;
  readonly offer: TradeOfferDto;
  readonly refundedQty: number;
  readonly town: TownSyncResponse;
}

// ---------------------------------------------------------------------------
// Real-Time Account Events (`/api/events/ticket`, `/api/events/ws`)
// ---------------------------------------------------------------------------

export interface EventTicketResponse {
  readonly ok: true;
  readonly ticket: string;
  readonly accountId: string;
  readonly expiresAt: number;
}

export type AccountRealtimeEvent =
  | {
      readonly type: 'TRADE_ACCEPTED';
      readonly offerId: string;
      readonly activityId?: string;
      readonly buyerMayorName: string;
      readonly receivedGood: TradableItemId;
      readonly receivedQty: number;
      readonly givenGood?: TradableItemId;
      readonly givenQty?: number;
      readonly wasPartialFill?: boolean;
      readonly versionSeq: number;
      readonly serverNowMs: number;
    }
  | {
      readonly type: 'NEIGHBOR_CARE_RECEIVED';
      readonly giftId?: string;
      readonly activityId?: string;
      readonly senderMayorName: string;
      readonly itemId: RequestableItemId;
      readonly isSeed: boolean;
      readonly quantity: number;
      readonly versionSeq: number;
      readonly serverNowMs: number;
    }
  | {
      readonly type: 'TOWN_UPDATED';
      readonly versionSeq: number;
      readonly serverNowMs: number;
    }
  | {
      readonly type: 'ACCOUNT_DELETED';
      readonly serverNowMs: number;
    };

// ---------------------------------------------------------------------------
// Playtester Feedback (`/api/feedback`)
// ---------------------------------------------------------------------------

export type FeedbackCategory = 'bug' | 'idea' | 'confusing';
export type FeedbackScreenshotMime = 'image/webp' | 'image/jpeg' | 'image/png';

export const FEEDBACK_MESSAGE_MAX_LENGTH = 2000;
export const FEEDBACK_SCREENSHOT_MAX_BYTES = 350_000;

export interface FeedbackScreenshotPayload {
  readonly mimeType: FeedbackScreenshotMime;
  readonly width: number;
  readonly height: number;
  readonly dataBase64: string;
}

export interface FeedbackClientInfo {
  readonly appVersion: string;
  readonly platform: string;
  readonly userAgent: string;
  readonly viewport: string;
  readonly dpr: number;
  readonly qualityMode?: string;
  readonly activeQuality?: string;
  readonly visitingMayor?: string | null;
  readonly recentErrors?: readonly string[];
}

export interface SubmitFeedbackRequest {
  readonly category: FeedbackCategory;
  readonly message: string;
  readonly clientInfo?: Partial<FeedbackClientInfo>;
  readonly screenshot?: FeedbackScreenshotPayload | null;
}

export interface SubmitFeedbackResponse {
  readonly ok: true;
  readonly id: string;
  readonly createdAtMs: number;
  readonly hasScreenshot: boolean;
}
