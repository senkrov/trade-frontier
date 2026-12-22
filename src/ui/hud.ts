import {
  ALL_CORE_MATERIAL_IDS,
  ALL_EDIBLE_ITEM_IDS,
  ALL_SEED_IDS,
  BUILDING_DEFINITIONS,
  DAY_DURATION_SECONDS,
  EXCHANGE_UNLOCK_TH_LEVEL,
  ITEM_DEFINITIONS,
  MAX_MERCHANT_BATCHES_PER_DAY,
  MAX_TOWN_HALL_LEVEL,
  PATH_DEFINITIONS,
  SEED_DEFINITIONS,
  buildingMaxWorkers,
  calculateActiveClearingJobs,
  calculateAssignedWorkers,
  calculateAvailableWorkers,
  calculateCoreMaterialCaps,
  calculateProductionRatesPerHour,
  calculateRpgInventorySlotCap,
  calculateTotalResidents,
  computeTh1HomesteadGuide,
  countReadyCharterOrders,
  countUsedRpgInventorySlots,
  describeCoreMaterialCapacity,
  describeMealNourishmentForTown,
  describeNextTownHallUnlocks,
  describeTownAppetite,
  footprintHeightFor,
  footprintWidthFor,
  formatCountdownSeconds,
  getItemCount,
  getSeedCount,
  getTownHallLevel,
  isBuildingOperational,
  isCoreMaterialId,
  isDirectionalChainPathType,
  isGoodUnlockedForExchange,
  isItemUnlockedForTownHall,
  isRotatableBuilding,
  isSeedUnlockedForTownHall,
  isStorageBuildingType,
  isTwoByOnePathType,
  isValidStorableItemId,
  maxAddableToRpgInventory,
  merchantRemainingDaylightSeconds,
  normalizeCycleSeconds,
  requestableItemDisplayName,
  subtractItemBag,
  townHallBaseMaterialCapsForLevel,
  type CoreMaterialId,
  type CropItemId,
  type PathType,
  type PlacementPreviewState,
  type PlacedBuilding,
  type StorableItemId,
  type Th1GuideAction,
  type Th1HomesteadGuideStep,
  type TownState,
  type TradeOfferDto,
  type VisitedTownOwner,
} from '../core';
import { getTourGuideGivenName } from '../ai/villagerIdentity';
import type { VillagerLiveSummary } from '../ai/villagerSystem';
import type { ConnectionStatus } from '../net';
import { buildingIconFor, icon, itemIconFor, pathIconFor, type IconName } from './icons';
import type { InventoryTab } from './inventoryModal';
import { bindScrollFade, updateScrollFadeClasses, type ScrollFadeBinding } from './scrollCue';

export interface CollectBubbleTarget {
  readonly buildingId: string;
  readonly row: number;
  readonly col: number;
  readonly resourceType: StorableItemId;
  readonly amount: number;
  readonly collectTier?: 'ready' | 'urgent' | 'full';
  readonly isFull: boolean;
  readonly worldX: number;
  readonly worldY: number;
  readonly worldZ: number;
}

export type SelectBubbleTarget =
  | {
      readonly buildingId: string;
      readonly row: number;
      readonly col: number;
    }
  | { readonly merchant: true };

export interface AssignWorkerBubbleTarget {
  readonly buildingId: string;
  readonly row: number;
  readonly col: number;
  readonly worldX: number;
  readonly worldY: number;
  readonly worldZ: number;
}

export interface PlantBubbleTarget {
  readonly buildingId: string;
  readonly row: number;
  readonly col: number;
  readonly bedIndex: number;
}

export type PathToolMode = 'tap' | 'paint' | 'erase';

export interface PlacementPreviewBarOptions {
  readonly isMoving?: boolean;
  readonly willRefundRoad?: boolean;
  readonly swapTargetName?: string | null;
  readonly upgradeTargetLevel?: number | null;
}

export interface SocialSoftAlertOptions {
  readonly title: string;
  readonly subtitle: string;
  readonly iconName: IconName;
  readonly tone: 'care' | 'barter';
  readonly targetTab: 'mayors' | 'global';
}

export interface HudCallbacks {
  readonly onOpenBuild: () => void;
  readonly onOpenCart: () => void;
  readonly onOpenInventory: (tab?: InventoryTab) => void;
  readonly onInspectTownHall?: () => void;
  readonly onGuideAction?: (action: Th1GuideAction) => void;
  readonly onOpenExchange: (initialTab?: 'mayors' | 'global') => void;
  readonly onOpenFeedback?: () => void;
  readonly onOpenDev?: () => void;
  readonly onOpenSettings: () => void;
  readonly onFoodPopoverOpen?: () => void;
  readonly onQuickStockPantry?: (itemId: StorableItemId, quantity: number) => void;
  readonly onFeedFromBuilding?: (row: number, col: number, itemId: StorableItemId) => void;
  readonly onFocusBuilding?: (buildingId: string, row: number, col: number) => void;
  readonly onAdjustWorker?: (row: number, col: number, delta: 1 | -1) => void;
  readonly getResidentSummaries?: () => readonly VillagerLiveSummary[];
  readonly onSelectResident?: (villagerId: string) => void;
  readonly onVillagerCardTalk?: (villagerId: string) => void;
  readonly onVillagerCardToggleFollow?: (villagerId: string) => void;
  readonly onVillagerCardClose?: () => void;
  readonly onConfirmPlacement: () => void;
  readonly onRotatePlacement: () => void;
  readonly onCancelPlacement: () => void;
  readonly onChangePathToolMode?: (mode: PathToolMode) => void;
  readonly onRotatePathMode?: () => void;
  readonly onFinishPathMode: () => void;
  readonly onCollectBubble: (target: CollectBubbleTarget) => void;
  readonly onAssignWorkerBubble?: (target: AssignWorkerBubbleTarget) => void;
  readonly onPlantBubble?: (target: PlantBubbleTarget, pointerType?: string) => void;
  readonly onSelectBubble?: (target: SelectBubbleTarget) => void;
  readonly onRetryReconnect: () => void;
  readonly onReturnHomeFromVisit: () => void;
  readonly onToggleVisitPin?: () => void;
  readonly onSendVisitingCare?: (owner: VisitedTownOwner) => void;
  readonly onAcceptVisitingOffer?: (offerId: string) => Promise<void>;
}

export interface FloatingPip {
  readonly id: string;
  readonly text: string;
  readonly kind:
    | 'pop'
    | 'ready'
    | 'collect'
    | 'plantable'
    | 'hungry'
    | 'constructing'
    | 'clearing'
    | 'paused'
    | 'unassigned'
    | 'merchant'
    | 'chat_cue'
    | 'dialogue';
  readonly x: number;
  readonly y: number;
  /** Optional inline SVG / pill shell markup (used by collection, construction, clearing & status bubbles). */
  readonly html?: string;
  /** Optional dynamic label written into `[data-pip-label]` without rebuilding `innerHTML` (preserves smooth progress CSS transitions). */
  readonly labelText?: string;
  /** Optional left-to-right typewriter split written into `[data-vdlg-typed]` / `[data-vdlg-untyped]` without rebuilding `innerHTML` or causing word-wrap jumps. */
  readonly typewriterText?: {
    readonly typed: string;
    readonly untyped: string;
  };
  /** Optional `[0, 1]` progress fill ratio applied via `--pip-progress` / `--pip-progress-num` CSS custom properties. */
  readonly progressRatio?: number;
  /** Optional accessible label applied to the primary button/container inside the pip. */
  readonly ariaLabel?: string;
  /** Optional hover tooltip title applied to the primary button/container inside the pip. */
  readonly title?: string;
  /** Present on clickable one-tap world collection bubbles (`>= 50%` full). */
  readonly collectTarget?: CollectBubbleTarget;
  /** Present on actionable unassigned-worker `+` bubbles that immediately assign one idle villager on tap. */
  readonly assignWorkerTarget?: AssignWorkerBubbleTarget;
  /** Present on actionable staffed Farm Plot `+N` sprout bubbles that open the Seed Picker directly on tap. */
  readonly plantTarget?: PlantBubbleTarget;
  /** Present on actionable status badges (`constructing`, `paused`, muted `unassigned`, `hungry`) that open the building inspector on tap. */
  readonly selectTarget?: SelectBubbleTarget;
  /** Optional explicit z-index override for overlapping world pips. */
  readonly zIndex?: number;
}

export function fmtNum(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 10_000) return `${(n / 1_000).toFixed(1)}k`;
  return Math.floor(n).toLocaleString('en-US');
}

function esc(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

interface ResourceChipEls {
  readonly root: HTMLElement;
  readonly val: HTMLElement;
  readonly cap: HTMLElement | null;
  readonly fill: HTMLElement | null;
}

interface PipDomCache {
  readonly el: HTMLElement;
  kind: FloatingPip['kind'];
  lastTransform: string;
  lastClass: string;
  lastHtml: string;
  lastLabelText: string;
  lastTypedText: string;
  lastUntypedText: string;
  lastProgress: string;
  lastAriaLabel: string;
  lastTitle: string;
  lastZIndex: string;
  exitTimerId: number | null;
}

const DIALOGUE_EXIT_ANIM_MS = 380;

interface ActivePipPointer {
  readonly pointerId: number;
  readonly pipId: string;
  readonly mode: 'collect' | 'assign' | 'plant' | 'select';
  readonly pointerType: string;
  readonly startX: number;
  readonly startY: number;
  moved: boolean;
}

const PIP_TAP_SLOP_PX = 12;

type BottomMaterialChipKey =
  | 'wood'
  | 'stone'
  | 'wheat'
  | 'milledLumber'
  | 'wool'
  | 'cutStone'
  | 'cloth';

type HudChipKey = 'town_hall' | 'pantry' | BottomMaterialChipKey;

const BOTTOM_MATERIAL_CHIP_SPECS: readonly {
  readonly key: BottomMaterialChipKey;
  readonly itemId: CoreMaterialId;
  readonly label: string;
  readonly iconName: IconName;
  readonly extraClass?: string;
}[] = [
  {
    key: 'wood',
    itemId: 'WOOD',
    label: 'Wood — Tap for storage & rate',
    iconName: 'wood',
  },
  {
    key: 'stone',
    itemId: 'STONE',
    label: 'Stone — Tap for storage & rate',
    iconName: 'stone',
  },
  {
    key: 'wheat',
    itemId: 'WHEAT',
    label: 'Wheat, Crops & Seeds — Tap for summary',
    iconName: 'wheat',
    extraClass: 'res-wheat',
  },
  {
    key: 'milledLumber',
    itemId: 'MILLED_LUMBER',
    label: 'Milled Lumber — Tap for details',
    iconName: 'lumber',
  },
  {
    key: 'wool',
    itemId: 'WOOL',
    label: 'Wool — Tap for details',
    iconName: 'wool',
  },
  {
    key: 'cutStone',
    itemId: 'CUT_STONE',
    label: 'Cut Stone — Tap for details',
    iconName: 'cutstone',
  },
  {
    key: 'cloth',
    itemId: 'WOVEN_CLOTH',
    label: 'Cloth — Tap for details',
    iconName: 'cloth',
  },
];

const POPOVER_CHIP_KEYS: readonly HudChipKey[] = [
  'town_hall',
  'pantry',
  'wood',
  'stone',
  'wheat',
  'milledLumber',
  'wool',
  'cutStone',
  'cloth',
];
const ALL_HUD_CHIP_KEYS: readonly HudChipKey[] = POPOVER_CHIP_KEYS;

const ALL_CROP_IDS: readonly CropItemId[] = [
  'WHEAT',
  'CARROT',
  'CORN',
  'POTATO',
  'CABBAGE',
  'PUMPKIN',
];

/**
 * Trade Frontier v2.0 Homestead HUD:
 * - Top-left vertical stack: Town Hall Level chip (`#hud-town-hall`) + Villagers Staffing chip directly beneath (+ Traveling Cart on desktop web)
 * - Top-right cluster: Unique Town Pantry gauge (`#hud-pantry`) to the left of [Cart] [Inventory] [Exchange] [Settings] (+ Dev)
 * - Centered progressive bottom resource bar: 7 Core Materials unlocking progressively (TH1: 3 -> TH2: 4 -> TH3: 5 -> TH4: 7) + Build button
 */
export class GameHud {
  public readonly el: HTMLElement;
  public readonly toastEl: HTMLElement;
  private readonly callbacks: HudCallbacks;
  private readonly topLeftEl: HTMLElement;
  private readonly topActionsEl: HTMLElement;
  private readonly topRightRowEl: HTMLElement;
  private readonly topStatusEl: HTMLElement;
  private readonly villagersChipEl: HTMLElement;
  private readonly bottomBarEl: HTMLElement;
  private readonly resourcesBarEl: HTMLElement;
  private readonly townHallChip: ResourceChipEls;
  private readonly pantryChip: ResourceChipEls;
  private readonly materialChips: Readonly<Record<BottomMaterialChipKey, ResourceChipEls>>;
  private readonly chipsByKey: Readonly<Record<HudChipKey, ResourceChipEls>>;
  private readonly foodPopoverEl: HTMLElement;
  private readonly foodPopoverFade: ScrollFadeBinding;
  private readonly villagersPopoverEl: HTMLElement;
  private readonly villagerCardEl: HTMLElement;
  private readonly popValEl: HTMLElement;
  private readonly popTotalEl: HTMLElement;
  private readonly popSubEl: HTMLElement;
  private readonly cartBtn: HTMLButtonElement;
  private readonly inventoryBtn: HTMLButtonElement;
  private readonly inventoryBadgeEl: HTMLElement;
  private readonly exchangeBtn: HTMLButtonElement;
  private readonly exchangeBadgeEl: HTMLElement;
  private readonly socialAlertEl: HTMLElement;
  private readonly socialAlertOpenBtn: HTMLButtonElement;
  private readonly socialAlertCloseBtn: HTMLButtonElement;
  private readonly socialAlertIcoEl: HTMLElement;
  private readonly socialAlertTitleEl: HTMLElement;
  private readonly socialAlertSubEl: HTMLElement;
  private readonly devBtn: HTMLButtonElement;
  private readonly reconnectBannerEl: HTMLElement;
  private readonly visitingBannerEl: HTMLElement;
  private readonly visitingLabelEl: HTMLElement;
  private readonly visitingPinBtn: HTMLButtonElement;
  private readonly visitingCareBtn: HTMLButtonElement;
  private readonly visitingBarterEl: HTMLElement;
  private readonly visitingBarterToggleBtn: HTMLButtonElement;
  private readonly visitingBarterTitleEl: HTMLElement;
  private readonly visitingBarterBodyEl: HTMLElement;
  private readonly placementBar: HTMLElement;
  private readonly placementLabel: HTMLElement;
  private readonly placementHint: HTMLElement;
  private readonly placementConfirmBtn: HTMLButtonElement;
  private readonly placementRotateBtn: HTMLButtonElement;
  private readonly pathBar: HTMLElement;
  private readonly pathLabel: HTMLElement;
  private readonly pathHint: HTMLElement;
  private readonly pathToolSegEl: HTMLElement;
  private readonly pathToolBtns: readonly HTMLButtonElement[];
  private readonly pathRotateBtn: HTMLButtonElement;
  private readonly buildFab: HTMLButtonElement;
  private readonly floatingLayer: HTMLElement;

  private readonly pipCache = new Map<string, PipDomCache>();
  private readonly pipCollectTargets = new Map<string, CollectBubbleTarget>();
  private readonly pipAssignTargets = new Map<string, AssignWorkerBubbleTarget>();
  private readonly pipPlantTargets = new Map<string, PlantBubbleTarget>();
  private readonly pipSelectTargets = new Map<string, SelectBubbleTarget>();
  private activePipPointer: ActivePipPointer | null = null;
  private lastPipPointerUpMs = 0;
  private cachedBottomDockTop = 0;
  private cachedTopLeftRect: { readonly right: number; readonly bottom: number } | null = null;
  private cachedTopRightRect: { readonly left: number; readonly bottom: number } | null = null;
  private cachedTopRightDevRect: { readonly left: number; readonly bottom: number } | null = null;
  private layoutObserver: ResizeObserver | null = null;
  private readonly onDocPointerDownBound: (e: PointerEvent) => void;
  private readonly onWindowPointerMoveBound: (e: PointerEvent) => void;
  private readonly onWindowPointerUpBound: (e: PointerEvent) => void;
  private readonly onWindowPointerCancelBound: (e: PointerEvent) => void;
  private readonly onWindowResizeBound: () => void;
  private toastTimer: ReturnType<typeof setTimeout> | null = null;
  private socialAlertTimer: ReturnType<typeof setTimeout> | null = null;
  private socialAlertTargetTab: 'mayors' | 'global' = 'mayors';
  private unreadSocialCount = 0;
  private visitingOwner: VisitedTownOwner | null = null;
  private visitingOffersOwner: VisitedTownOwner | null = null;
  private visitingOffers: readonly TradeOfferDto[] = [];
  private visitingBarterCollapsed = false;
  private visitingBarterBusyId: string | null = null;
  private activePopoverRes: HudChipKey | null = null;
  private lastResourcePopoverHtml = '';
  private villagersPopoverOpen = false;
  private villagersPopoverTab: 'staffing' | 'residents' = 'staffing';
  private lastVillagersPopoverSig = '';
  private inspectedVillagerId: string | null = null;
  private villagerCardFollowing = false;
  private villagerCardQuote = '';
  private lastVillagerCardSig = '';
  private lastState: TownState | null = null;
  private readonly th1GuideEl: HTMLElement;
  private readonly th1GuideExpandBtn: HTMLButtonElement;
  private readonly th1GuideMinBtn: HTMLButtonElement;
  private readonly th1GuideActBtn: HTMLButtonElement;
  private readonly th1GuideCtaLabelEl: HTMLElement;
  private readonly th1GuideSpeakerEl: HTMLElement;
  private readonly th1GuidePillNameEl: HTMLElement;
  private readonly th1GuidePillStepEl: HTMLElement;
  private readonly th1GuideStepEl: HTMLElement;
  private readonly th1GuideTypedEl: HTMLElement;
  private readonly th1GuideUntypedEl: HTMLElement;
  private readonly th1GuideSubEl: HTMLElement;
  private currentTh1GuideStep: Th1HomesteadGuideStep | null = null;
  private tourGuideName = 'Rowan';
  private tourGuideMinimized = false;
  private tourGuideHasUnread = false;
  private lastGuideDialogueKey = '';
  private guideDialogueFullText = '';
  private guideDialogueTypedFloat = 0;
  private guideDialogueRenderedChars = -1;

  constructor(callbacks: HudCallbacks) {
    this.callbacks = callbacks;
    this.el = document.createElement('div');
    this.el.className = 'game-hud hidden';

    const resChip = (
      key: HudChipKey,
      label: string,
      ico: IconName,
      opts: { readonly extraClass?: string } = {},
    ) => `
        <button type="button" aria-expanded="false" class="res-chip res-chip-btn res-kind-${key} ${opts.extraClass ?? ''}" data-res="${key}" title="${label}">
          <div class="res-top">
            <span class="res-ico">${icon(ico)}</span>
            <div class="res-line"><span class="res-val">0</span><span class="res-cap"></span></div>
          </div>
          <div class="res-meter"><span class="res-fill"></span></div>
        </button>`;

    this.el.innerHTML = `
      <div class="world-pips-layer"></div>

      <div class="hud-top-left" id="hud-top-left">
        <div class="hud-top-left-row">
          <button type="button" aria-expanded="false" class="hud-th-chip" id="hud-town-hall" data-res="town_hall" title="Town Hall Level &amp; Next Unlocks">
            <span class="hud-th-ico">${icon('townhall')}</span>
            <span class="hud-th-label">TH</span>
            <span class="hud-th-val res-val">Lv.1</span>
          </button>
          <div class="hud-th1-guide hidden" id="hud-th1-guide" role="region" aria-label="Frontier Guide">
            <button type="button" class="th1-guide-pill" id="btn-th1-guide-expand" aria-label="Open Frontier Guide dialogue" title="Tap to talk with your Frontier Guide">
              <span class="th1-guide-avatar" aria-hidden="true">${icon('villager')}</span>
              <span class="th1-guide-pill-name" id="th1-guide-pill-name">Rowan</span>
              <span class="th1-guide-step" id="th1-guide-pill-step">1/7</span>
              <span class="th1-guide-pill-dot" aria-hidden="true"></span>
            </button>
            <div class="th1-guide-card" id="th1-guide-card">
              <div class="th1-guide-head">
                <span class="th1-guide-avatar" aria-hidden="true">${icon('villager')}</span>
                <span class="th1-guide-who">
                  <strong class="th1-guide-speaker" id="th1-guide-speaker">Rowan</strong>
                  <span class="th1-guide-role">Frontier Guide</span>
                </span>
                <span class="th1-guide-step" id="th1-guide-step">1/7</span>
                <button type="button" class="th1-guide-min-btn" id="btn-th1-guide-min" aria-label="Minimize guide" title="Minimize">–</button>
              </div>
              <p class="th1-guide-dialogue" id="th1-guide-dialogue"><span class="th1-guide-typed" id="th1-guide-typed"></span><span class="vdlg-untyped" id="th1-guide-untyped"></span></p>
              <div class="th1-guide-foot">
                <span class="th1-guide-sub" id="th1-guide-sub">Build → Homestead</span>
                <button type="button" class="th1-guide-cta" id="btn-th1-guide-act" data-guide-act="1">
                  <span id="th1-guide-cta-label">Show me</span><span class="th1-guide-cta-arrow" aria-hidden="true">→</span>
                </button>
              </div>
            </div>
          </div>
        </div>
        <button type="button" class="hud-villagers-chip" id="hud-villagers" aria-expanded="false" title="Villagers — Tap to manage staffing" aria-label="Villagers">
          <span class="hud-villagers-ico">${icon('villager')}</span>
          <span class="hud-villagers-counts">
            <span class="hud-villagers-val" id="hud-pop-val">2</span><span class="hud-villagers-sep">/</span><span class="hud-villagers-total" id="hud-pop-total">2</span>
          </span>
          <span class="hud-villagers-sub" id="hud-pop-sub">idle</span>
        </button>
      </div>

      <div class="hud-top-actions" id="hud-top-actions">
        <div class="hud-top-right-row" id="hud-top-right-row">
          <button type="button" aria-expanded="false" class="hud-pantry-pill res-food" id="hud-pantry" data-res="pantry" data-appetite="satisfied" title="Town Food — Tap to feed town" aria-label="Town Food">
            <div class="hud-pantry-top">
              <span class="hud-pantry-ico">${icon('food')}</span>
              <div class="hud-pantry-nums"><span class="res-val">Satisfied</span></div>
            </div>
            <div class="hud-pantry-gauge"><span class="res-fill"></span></div>
          </button>
          <div class="hud-status">
            <button type="button" class="hud-icon-btn hud-cart-icon-btn is-away" id="btn-hud-cart" aria-label="Seed Wagon" title="Seed Wagon returns at Dawn">${icon('cart')}</button>
            <button type="button" class="hud-icon-btn hud-inv-icon-btn" id="btn-hud-inventory" aria-label="Inventory" title="Inventory">
              ${icon('bag')}
              <span class="hud-badge hud-inv-badge" id="hud-inv-badge">0/12</span>
            </button>
            <button type="button" class="hud-icon-btn hud-exchange-icon-btn" id="btn-hud-exchange" aria-label="Mayors & Barter" title="Mayors & Barter">
              ${icon('exchange')}
              <span class="hud-badge is-unread hud-exchange-badge hidden" id="hud-exchange-badge">0</span>
            </button>
            <button type="button" class="hud-icon-btn" id="btn-hud-settings" aria-label="Settings" title="Settings">${icon('gear')}</button>
          </div>
        </div>
        <div class="hud-top-sub-row">
          <div class="hud-social-alert hidden" id="hud-social-alert" role="status" aria-live="polite">
            <button type="button" class="hud-social-alert-main" id="btn-hud-social-alert-open">
              <span class="hud-social-alert-ico" id="hud-social-alert-ico">${icon('exchange')}</span>
              <span class="hud-social-alert-copy">
                <strong class="hud-social-alert-title" id="hud-social-alert-title"></strong>
                <span class="hud-social-alert-sub" id="hud-social-alert-sub"></span>
              </span>
              <span class="hud-social-alert-cta">View</span>
            </button>
            <button type="button" class="hud-social-alert-close" id="btn-hud-social-alert-close" aria-label="Dismiss notification" title="Dismiss">×</button>
          </div>
          <button type="button" class="hud-icon-btn hud-dev-btn hidden" id="btn-hud-dev" aria-label="Dev Fast-Track" title="Dev Fast-Track">${icon('devtools')}</button>
        </div>
      </div>

      <div class="food-popover res-popover ui-no-scrollbar hidden" id="hud-food-popover" role="dialog" aria-label="Details"></div>
      <div class="villagers-popover ui-no-scrollbar hidden" id="hud-villagers-popover" role="dialog" aria-label="Villagers"></div>
      <aside class="villager-mini-card hidden" id="hud-villager-card" role="dialog" aria-label="Resident Details"></aside>

      <div class="visiting-banner hidden" id="hud-visiting-banner" role="region" aria-label="Visiting Town">
        <span class="visiting-ico">${icon('eye')}</span>
        <span class="visiting-label" id="hud-visiting-label">Visiting</span>
        <button
          type="button"
          class="insp-btn insp-btn-confirm visiting-care-btn hidden"
          id="btn-visit-care"
          aria-label="Send Care Package"
          title="Send Care Package"
        >${icon('seed')}<span class="visiting-care-label">Help</span></button>
        <button
          type="button"
          class="insp-btn insp-btn-ghost visiting-pin-btn"
          id="btn-visit-pin"
          data-visit-pin="1"
          aria-pressed="false"
          aria-label="Pin mayor"
          title="Pin mayor"
        >${icon('pin')}<span class="visiting-pin-label">Pin</span></button>
        <button type="button" class="insp-btn insp-btn-primary visiting-home-btn" id="btn-visit-home">Return Home</button>
      </div>

      <aside class="visiting-barter hidden" id="hud-visiting-barter" role="region" aria-label="Mayor's Active Barter">
        <button type="button" class="visiting-barter-head" id="btn-visit-barter-toggle" aria-expanded="true">
          <span class="visiting-barter-title" id="hud-visit-barter-title">Barter</span>
          <span class="visiting-barter-chev" aria-hidden="true">▾</span>
        </button>
        <div class="visiting-barter-body ui-no-scrollbar" id="hud-visit-barter-body"></div>
      </aside>

      <div class="reconnect-banner hidden" id="hud-reconnect-banner" role="status">
        ${icon('wifi')}<span>Reconnecting to Server…</span>
        <button type="button" class="reconnect-retry" id="btn-reconnect-retry">Retry</button>
      </div>

      <div class="placement-bar hidden" id="hud-placement-bar">
        <div class="placement-text">
          <span class="placement-label" id="hud-placement-label">Place Building</span>
          <span class="placement-hint" id="hud-placement-hint">Drag the ghost or tap the map</span>
        </div>
        <div class="placement-actions">
          <button type="button" class="round-btn round-confirm" id="btn-place-confirm" aria-label="Confirm">${icon('check')}</button>
          <button type="button" class="round-btn" id="btn-place-rotate" aria-label="Rotate">${icon('rotate')}</button>
          <button type="button" class="round-btn round-cancel" id="btn-place-cancel" aria-label="Cancel">${icon('close')}</button>
        </div>
      </div>

      <div class="placement-bar path-mode-bar hidden" id="hud-path-bar">
        <div class="placement-text">
          <span class="placement-label" id="hud-path-label">Paths</span>
          <span class="placement-hint" id="hud-path-hint">Tap grass to place · Tap arrows to extend · Tap existing tile to branch</span>
        </div>
        <div class="path-tool-seg" id="hud-path-tool-seg" role="radiogroup" aria-label="Path tool mode">
          <button type="button" class="path-tool-btn is-active" data-path-tool="tap" role="radio" aria-checked="true">Tap</button>
          <button type="button" class="path-tool-btn" data-path-tool="paint" role="radio" aria-checked="false">Paint</button>
          <button type="button" class="path-tool-btn is-erase" data-path-tool="erase" role="radio" aria-checked="false">Erase</button>
        </div>
        <div class="placement-actions">
          <button type="button" class="round-btn hidden" id="btn-path-rotate" aria-label="Rotate">${icon('rotate')}</button>
          <button type="button" class="round-btn round-confirm" id="btn-path-done" aria-label="Done">${icon('check')}</button>
        </div>
      </div>

      <footer class="hud-bottom" id="hud-bottom">
        <div class="hud-bar hud-bottom-dock hud-resources" id="hud-resources" data-visible-count="3" style="--res-visible-count: 3">
          ${BOTTOM_MATERIAL_CHIP_SPECS.map((spec, idx) =>
            resChip(spec.key, spec.label, spec.iconName, {
              extraClass: `${spec.extraClass ?? ''}${idx >= 3 ? ' hidden' : ''}`.trim(),
            }),
          ).join('')}
        </div>

        <button type="button" class="build-fab" id="btn-hud-build" aria-label="Build">
          ${icon('hammer')}<span>Build</span>
        </button>
      </footer>
    `;

    const chip = (key: HudChipKey): ResourceChipEls => {
      const root = this.el.querySelector(`[data-res="${key}"]`) as HTMLElement;
      return {
        root,
        val: root.querySelector('.res-val') as HTMLElement,
        cap: root.querySelector<HTMLElement>('.res-cap'),
        fill: root.querySelector<HTMLElement>('.res-fill'),
      };
    };

    this.topLeftEl = this.el.querySelector('#hud-top-left') as HTMLElement;
    this.topActionsEl = this.el.querySelector('#hud-top-actions') as HTMLElement;
    this.topRightRowEl = this.el.querySelector('#hud-top-right-row') as HTMLElement;
    this.topStatusEl = this.el.querySelector('.hud-status') as HTMLElement;
    this.villagersChipEl = this.el.querySelector('#hud-villagers') as HTMLElement;
    this.bottomBarEl = this.el.querySelector('#hud-bottom') as HTMLElement;
    this.resourcesBarEl = this.el.querySelector('#hud-resources') as HTMLElement;
    this.townHallChip = chip('town_hall');
    this.pantryChip = chip('pantry');
    this.materialChips = {
      wood: chip('wood'),
      stone: chip('stone'),
      wheat: chip('wheat'),
      milledLumber: chip('milledLumber'),
      wool: chip('wool'),
      cutStone: chip('cutStone'),
      cloth: chip('cloth'),
    };
    this.chipsByKey = {
      town_hall: this.townHallChip,
      pantry: this.pantryChip,
      ...this.materialChips,
    };
    this.foodPopoverEl = this.el.querySelector('#hud-food-popover') as HTMLElement;
    this.villagersPopoverEl = this.el.querySelector('#hud-villagers-popover') as HTMLElement;
    this.villagerCardEl = this.el.querySelector('#hud-villager-card') as HTMLElement;
    this.popValEl = this.el.querySelector('#hud-pop-val') as HTMLElement;
    this.popTotalEl = this.el.querySelector('#hud-pop-total') as HTMLElement;
    this.popSubEl = this.el.querySelector('#hud-pop-sub') as HTMLElement;
    this.cartBtn = this.el.querySelector('#btn-hud-cart') as HTMLButtonElement;
    this.inventoryBtn = this.el.querySelector('#btn-hud-inventory') as HTMLButtonElement;
    this.inventoryBadgeEl = this.el.querySelector('#hud-inv-badge') as HTMLElement;
    this.exchangeBtn = this.el.querySelector('#btn-hud-exchange') as HTMLButtonElement;
    this.exchangeBadgeEl = this.el.querySelector('#hud-exchange-badge') as HTMLElement;
    this.socialAlertEl = this.el.querySelector('#hud-social-alert') as HTMLElement;
    this.socialAlertOpenBtn = this.el.querySelector(
      '#btn-hud-social-alert-open',
    ) as HTMLButtonElement;
    this.socialAlertCloseBtn = this.el.querySelector(
      '#btn-hud-social-alert-close',
    ) as HTMLButtonElement;
    this.socialAlertIcoEl = this.el.querySelector('#hud-social-alert-ico') as HTMLElement;
    this.socialAlertTitleEl = this.el.querySelector('#hud-social-alert-title') as HTMLElement;
    this.socialAlertSubEl = this.el.querySelector('#hud-social-alert-sub') as HTMLElement;
    this.devBtn = this.el.querySelector('#btn-hud-dev') as HTMLButtonElement;
    this.reconnectBannerEl = this.el.querySelector('#hud-reconnect-banner') as HTMLElement;
    this.visitingBannerEl = this.el.querySelector('#hud-visiting-banner') as HTMLElement;
    this.visitingLabelEl = this.el.querySelector('#hud-visiting-label') as HTMLElement;
    this.visitingPinBtn = this.el.querySelector('#btn-visit-pin') as HTMLButtonElement;
    this.visitingCareBtn = this.el.querySelector('#btn-visit-care') as HTMLButtonElement;
    this.visitingBarterEl = this.el.querySelector('#hud-visiting-barter') as HTMLElement;
    this.visitingBarterToggleBtn = this.el.querySelector(
      '#btn-visit-barter-toggle',
    ) as HTMLButtonElement;
    this.visitingBarterTitleEl = this.el.querySelector('#hud-visit-barter-title') as HTMLElement;
    this.visitingBarterBodyEl = this.el.querySelector('#hud-visit-barter-body') as HTMLElement;
    this.toastEl = document.createElement('div');
    this.toastEl.id = 'hud-toast';
    this.toastEl.className = 'toast-banner hidden';
    this.toastEl.setAttribute('role', 'status');
    this.toastEl.setAttribute('aria-live', 'polite');
    this.placementBar = this.el.querySelector('#hud-placement-bar') as HTMLElement;
    this.placementLabel = this.el.querySelector('#hud-placement-label') as HTMLElement;
    this.placementHint = this.el.querySelector('#hud-placement-hint') as HTMLElement;
    this.placementConfirmBtn = this.el.querySelector('#btn-place-confirm') as HTMLButtonElement;
    this.placementRotateBtn = this.el.querySelector('#btn-place-rotate') as HTMLButtonElement;
    this.pathBar = this.el.querySelector('#hud-path-bar') as HTMLElement;
    this.pathLabel = this.el.querySelector('#hud-path-label') as HTMLElement;
    this.pathHint = this.el.querySelector('#hud-path-hint') as HTMLElement;
    this.pathToolSegEl = this.el.querySelector('#hud-path-tool-seg') as HTMLElement;
    this.pathToolBtns = Array.from(
      this.pathToolSegEl.querySelectorAll<HTMLButtonElement>('[data-path-tool]'),
    );
    this.pathRotateBtn = this.el.querySelector('#btn-path-rotate') as HTMLButtonElement;
    this.buildFab = this.el.querySelector('#btn-hud-build') as HTMLButtonElement;
    this.floatingLayer = this.el.querySelector('.world-pips-layer') as HTMLElement;
    this.th1GuideEl = this.el.querySelector('#hud-th1-guide') as HTMLElement;
    this.th1GuideExpandBtn = this.el.querySelector('#btn-th1-guide-expand') as HTMLButtonElement;
    this.th1GuideMinBtn = this.el.querySelector('#btn-th1-guide-min') as HTMLButtonElement;
    this.th1GuideActBtn = this.el.querySelector('#btn-th1-guide-act') as HTMLButtonElement;
    this.th1GuideCtaLabelEl = this.el.querySelector('#th1-guide-cta-label') as HTMLElement;
    this.th1GuideSpeakerEl = this.el.querySelector('#th1-guide-speaker') as HTMLElement;
    this.th1GuidePillNameEl = this.el.querySelector('#th1-guide-pill-name') as HTMLElement;
    this.th1GuidePillStepEl = this.el.querySelector('#th1-guide-pill-step') as HTMLElement;
    this.th1GuideStepEl = this.el.querySelector('#th1-guide-step') as HTMLElement;
    this.th1GuideTypedEl = this.el.querySelector('#th1-guide-typed') as HTMLElement;
    this.th1GuideUntypedEl = this.el.querySelector('#th1-guide-untyped') as HTMLElement;
    this.th1GuideSubEl = this.el.querySelector('#th1-guide-sub') as HTMLElement;

    for (const interactive of Array.from(
      this.el.querySelectorAll(
        '.hud-bar, .hud-status, .hud-pantry-pill, .hud-th-chip, .hud-villagers-chip, .hud-cart-icon-btn, .hud-dev-btn, .hud-social-alert, .hud-th1-guide, .food-popover, .villagers-popover, .villager-mini-card, .placement-bar, .build-fab, .visiting-banner, .visiting-barter, .reconnect-banner',
      ),
    )) {
      interactive.addEventListener('pointerdown', (e) => e.stopPropagation());
    }
    this.visitingBarterEl.addEventListener('wheel', (e) => e.stopPropagation(), { passive: true });

    this.syncCartButtonDocking();

    this.th1GuideActBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (!this.currentTh1GuideStep) return;
      this.closeFoodPopover();
      this.callbacks.onGuideAction?.(this.currentTh1GuideStep.action);
    });
    this.th1GuideMinBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.tourGuideMinimized = true;
      this.syncTh1GuideDom();
      this.refreshTopSafeMetrics();
    });
    this.th1GuideExpandBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.expandTourGuideCard();
    });
    this.foodPopoverFade = bindScrollFade(this.foodPopoverEl, 'y');
    this.foodPopoverEl.addEventListener('wheel', (e) => e.stopPropagation(), { passive: true });
    this.villagersPopoverEl.addEventListener('wheel', (e) => e.stopPropagation(), { passive: true });
    this.villagersPopoverEl.addEventListener(
      'scroll',
      (e) => {
        const target = e.target as HTMLElement | null;
        if (target && target.classList.contains('vpop-list')) {
          updateScrollFadeClasses(target, 'y');
        }
      },
      { passive: true, capture: true },
    );

    for (const key of ALL_HUD_CHIP_KEYS) {
      this.chipsByKey[key].root.addEventListener('click', (e) => {
        e.stopPropagation();
        this.setPopoverResource(this.activePopoverRes === key ? null : key);
      });
    }

    this.foodPopoverEl.addEventListener('click', (e) => {
      e.stopPropagation();
      const target = e.target as HTMLElement | null;
      if (!target) return;
      const feedBldgBtn = target.closest<HTMLButtonElement>('[data-pop-feed-bldg]');
      if (feedBldgBtn && !feedBldgBtn.disabled) {
        const row = Number(feedBldgBtn.dataset.row);
        const col = Number(feedBldgBtn.dataset.col);
        const itemId = feedBldgBtn.dataset.item as StorableItemId | undefined;
        if (Number.isFinite(row) && Number.isFinite(col) && itemId) {
          this.callbacks.onFeedFromBuilding?.(row, col, itemId);
        }
        return;
      }
      const stockBtn = target.closest<HTMLButtonElement>('[data-pop-stock]');
      if (stockBtn && !stockBtn.disabled) {
        const itemId = stockBtn.dataset.popStock as StorableItemId | undefined;
        const qty = Math.max(1, Number(stockBtn.dataset.qty ?? '1'));
        if (itemId) {
          if (this.callbacks.onQuickStockPantry) {
            this.callbacks.onQuickStockPantry(itemId, qty);
          } else {
            this.closeFoodPopover();
            callbacks.onOpenInventory('all');
          }
        }
        return;
      }
      const btn = target.closest<HTMLButtonElement>('[data-pop-open]');
      if (!btn) return;
      this.closeFoodPopover();
      if (btn.dataset.popOpen === 'inventory') callbacks.onOpenInventory('all');
      else if (btn.dataset.popOpen === 'seeds') callbacks.onOpenInventory('seeds');
      else if (btn.dataset.popOpen === 'cart') callbacks.onOpenCart();
      else if (btn.dataset.popOpen === 'town_hall') callbacks.onInspectTownHall?.();
    });

    // Villagers chip toggles compact Staffing Popover anchored directly beneath it
    this.villagersChipEl.addEventListener('click', (e) => {
      e.stopPropagation();
      this.setVillagersPopoverOpen(!this.villagersPopoverOpen);
    });

    // Delegate taps inside the Villagers Staffing & Residents Popover
    this.villagersPopoverEl.addEventListener('click', (e) => {
      e.stopPropagation();
      const target = e.target as HTMLElement | null;
      if (!target) return;
      const tabBtn = target.closest<HTMLButtonElement>('[data-vpop-tab]');
      if (tabBtn) {
        const nextTab = tabBtn.dataset.vpopTab === 'residents' ? 'residents' : 'staffing';
        if (nextTab !== this.villagersPopoverTab) {
          this.villagersPopoverTab = nextTab;
          this.lastVillagersPopoverSig = '';
          if (this.lastState) {
            this.renderVillagersPopover(this.lastState);
          }
        }
        return;
      }
      const resBtn = target.closest<HTMLButtonElement>('[data-vpop-resident]');
      if (resBtn && resBtn.dataset.vpopResident) {
        const vid = resBtn.dataset.vpopResident;
        this.setVillagersPopoverOpen(false);
        this.callbacks.onSelectResident?.(vid);
        return;
      }
      const stepBtn = target.closest<HTMLButtonElement>('[data-vpop-step]');
      if (stepBtn && !stepBtn.disabled) {
        const row = Number(stepBtn.dataset.row);
        const col = Number(stepBtn.dataset.col);
        const delta = Number(stepBtn.dataset.delta);
        if (Number.isFinite(row) && Number.isFinite(col) && (delta === 1 || delta === -1)) {
          this.callbacks.onAdjustWorker?.(row, col, delta);
        }
        return;
      }
      const toggleBtn = target.closest<HTMLButtonElement>('[data-vpop-toggle]');
      if (toggleBtn && !toggleBtn.disabled) {
        const row = Number(toggleBtn.dataset.row);
        const col = Number(toggleBtn.dataset.col);
        const delta = toggleBtn.dataset.assigned === '1' ? -1 : 1;
        if (Number.isFinite(row) && Number.isFinite(col)) {
          this.callbacks.onAdjustWorker?.(row, col, delta);
        }
        return;
      }
      const focusBtn = target.closest<HTMLButtonElement>('[data-vpop-focus]');
      if (focusBtn && focusBtn.dataset.vpopFocus) {
        const row = Number(focusBtn.dataset.row);
        const col = Number(focusBtn.dataset.col);
        const id = focusBtn.dataset.vpopFocus;
        this.setVillagersPopoverOpen(false);
        if (Number.isFinite(row) && Number.isFinite(col)) {
          this.callbacks.onFocusBuilding?.(id, row, col);
        }
      }
    });

    this.villagerCardEl.addEventListener('wheel', (e) => e.stopPropagation(), { passive: true });
    this.villagerCardEl.addEventListener('click', (e) => {
      e.stopPropagation();
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (target.closest('[data-vcard-close]')) {
        this.hideVillagerCard();
        this.callbacks.onVillagerCardClose?.();
        return;
      }
      const talkBtn = target.closest<HTMLButtonElement>('[data-vcard-talk]');
      if (talkBtn && this.inspectedVillagerId) {
        this.callbacks.onVillagerCardTalk?.(this.inspectedVillagerId);
        return;
      }
      const followBtn = target.closest<HTMLButtonElement>('[data-vcard-follow]');
      if (followBtn && this.inspectedVillagerId) {
        this.callbacks.onVillagerCardToggleFollow?.(this.inspectedVillagerId);
        return;
      }
      const bldgBtn = target.closest<HTMLButtonElement>('[data-vcard-building]');
      if (bldgBtn && bldgBtn.dataset.vcardBuilding && this.lastState) {
        const bId = bldgBtn.dataset.vcardBuilding;
        const tile = this.lastState.tiles.find((t) => t.building?.id === bId);
        if (tile?.building) {
          this.hideVillagerCard();
          this.callbacks.onVillagerCardClose?.();
          this.callbacks.onFocusBuilding?.(tile.building.id, tile.row, tile.col);
        }
      }
    });

    // Close active resource or villagers popover when tapping anywhere outside
    this.onDocPointerDownBound = (e: PointerEvent) => {
      const t = e.target as Node | null;
      if (this.activePopoverRes !== null) {
        if (
          !(t && this.foodPopoverEl.contains(t)) &&
          !(t && POPOVER_CHIP_KEYS.some((k) => this.chipsByKey[k].root.contains(t)))
        ) {
          this.setPopoverResource(null);
        }
      }
      if (this.villagersPopoverOpen) {
        if (
          !(t && this.villagersPopoverEl.contains(t)) &&
          !(t && this.villagersChipEl.contains(t))
        ) {
          this.setVillagersPopoverOpen(false);
        }
      }
    };
    document.addEventListener('pointerdown', this.onDocPointerDownBound);

    // Drag-safe tap handling on actionable floating world bubbles (<= 12px movement slop)
    // `stopPropagation()` prevents canvas raycasts / camera tap selection from opening the building underneath.
    this.floatingLayer.addEventListener('pointerdown', (e) => {
      const el = e.target as HTMLElement | null;
      if (!el) return;
      const collectEl = el.closest<HTMLElement>('[data-collect-pip]');
      if (collectEl?.dataset.collectPip) {
        e.stopPropagation();
        this.activePipPointer = {
          pointerId: e.pointerId,
          pipId: collectEl.dataset.collectPip,
          mode: 'collect',
          pointerType: e.pointerType || 'mouse',
          startX: e.clientX,
          startY: e.clientY,
          moved: false,
        };
        return;
      }
      const assignEl = el.closest<HTMLElement>('[data-assign-pip]');
      if (assignEl?.dataset.assignPip) {
        e.stopPropagation();
        this.activePipPointer = {
          pointerId: e.pointerId,
          pipId: assignEl.dataset.assignPip,
          mode: 'assign',
          pointerType: e.pointerType || 'mouse',
          startX: e.clientX,
          startY: e.clientY,
          moved: false,
        };
        return;
      }
      const plantEl = el.closest<HTMLElement>('[data-plant-pip]');
      if (plantEl?.dataset.plantPip) {
        e.stopPropagation();
        this.activePipPointer = {
          pointerId: e.pointerId,
          pipId: plantEl.dataset.plantPip,
          mode: 'plant',
          pointerType: e.pointerType || 'mouse',
          startX: e.clientX,
          startY: e.clientY,
          moved: false,
        };
        return;
      }
      const selectEl = el.closest<HTMLElement>('[data-select-pip]');
      if (selectEl?.dataset.selectPip) {
        e.stopPropagation();
        this.activePipPointer = {
          pointerId: e.pointerId,
          pipId: selectEl.dataset.selectPip,
          mode: 'select',
          pointerType: e.pointerType || 'mouse',
          startX: e.clientX,
          startY: e.clientY,
          moved: false,
        };
      }
    });

    this.onWindowPointerMoveBound = (e: PointerEvent) => {
      const ap = this.activePipPointer;
      if (!ap || e.pointerId !== ap.pointerId || ap.moved) return;
      if (Math.hypot(e.clientX - ap.startX, e.clientY - ap.startY) > PIP_TAP_SLOP_PX) {
        ap.moved = true;
      }
    };
    window.addEventListener('pointermove', this.onWindowPointerMoveBound);

    this.onWindowPointerUpBound = (e: PointerEvent) => {
      const ap = this.activePipPointer;
      if (!ap || e.pointerId !== ap.pointerId) return;
      this.activePipPointer = null;
      const dist = Math.hypot(e.clientX - ap.startX, e.clientY - ap.startY);
      if (ap.moved || dist > PIP_TAP_SLOP_PX) return;
      this.lastPipPointerUpMs = performance.now();
      this.dispatchPipAction(ap.pipId, ap.mode, ap.pointerType);
    };
    window.addEventListener('pointerup', this.onWindowPointerUpBound);

    this.onWindowPointerCancelBound = (e: PointerEvent) => {
      if (this.activePipPointer && e.pointerId === this.activePipPointer.pointerId) {
        this.activePipPointer = null;
      }
    };
    window.addEventListener('pointercancel', this.onWindowPointerCancelBound);

    // Keyboard activation & programmatic click fallback (deduplicated against pointerup)
    this.floatingLayer.addEventListener('click', (e) => {
      if (performance.now() - this.lastPipPointerUpMs < 350) {
        e.stopPropagation();
        return;
      }
      const el = e.target as HTMLElement | null;
      if (!el) return;
      const collectEl = el.closest<HTMLElement>('[data-collect-pip]');
      if (collectEl?.dataset.collectPip) {
        e.stopPropagation();
        this.dispatchPipAction(collectEl.dataset.collectPip, 'collect');
        return;
      }
      const assignEl = el.closest<HTMLElement>('[data-assign-pip]');
      if (assignEl?.dataset.assignPip) {
        e.stopPropagation();
        this.dispatchPipAction(assignEl.dataset.assignPip, 'assign');
        return;
      }
      const plantEl = el.closest<HTMLElement>('[data-plant-pip]');
      if (plantEl?.dataset.plantPip) {
        e.stopPropagation();
        this.dispatchPipAction(plantEl.dataset.plantPip, 'plant');
        return;
      }
      const selectEl = el.closest<HTMLElement>('[data-select-pip]');
      if (selectEl?.dataset.selectPip) {
        e.stopPropagation();
        this.dispatchPipAction(selectEl.dataset.selectPip, 'select');
      }
    });

    this.buildFab.addEventListener('click', () => {
      this.closeFoodPopover();
      callbacks.onOpenBuild();
    });
    this.cartBtn.addEventListener('click', () => {
      this.closeFoodPopover();
      callbacks.onOpenCart();
    });
    this.inventoryBtn.addEventListener('click', () => {
      this.closeFoodPopover();
      callbacks.onOpenInventory('all');
    });
    this.exchangeBtn.addEventListener('click', () => {
      this.closeFoodPopover();
      this.dismissSocialAlert();
      callbacks.onOpenExchange();
    });
    this.socialAlertOpenBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const tab = this.socialAlertTargetTab;
      this.closeFoodPopover();
      this.dismissSocialAlert();
      callbacks.onOpenExchange(tab);
    });
    this.socialAlertCloseBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.dismissSocialAlert();
    });
    this.devBtn.addEventListener('click', () => {
      this.closeFoodPopover();
      callbacks.onOpenDev?.();
    });
    (this.el.querySelector('#btn-hud-settings') as HTMLButtonElement).addEventListener('click', () => {
      this.closeFoodPopover();
      callbacks.onOpenSettings();
    });
    (this.el.querySelector('#btn-reconnect-retry') as HTMLButtonElement).addEventListener(
      'click',
      () => callbacks.onRetryReconnect(),
    );
    this.visitingPinBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      callbacks.onToggleVisitPin?.();
    });
    this.visitingCareBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (this.visitingOwner && !this.visitingCareBtn.disabled) {
        callbacks.onSendVisitingCare?.(this.visitingOwner);
      }
    });
    this.visitingBarterToggleBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.visitingBarterCollapsed = !this.visitingBarterCollapsed;
      this.renderVisitingBarterCard();
    });
    this.visitingBarterBodyEl.addEventListener('click', (e) => {
      e.stopPropagation();
      const btn = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>(
        '[data-visit-accept]',
      );
      const offerId = btn?.dataset.visitAccept;
      if (!offerId || btn?.disabled || this.visitingBarterBusyId !== null) return;
      if (!this.callbacks.onAcceptVisitingOffer) return;
      this.visitingBarterBusyId = offerId;
      this.renderVisitingBarterCard();
      void this.callbacks.onAcceptVisitingOffer(offerId).finally(() => {
        this.visitingBarterBusyId = null;
        this.renderVisitingBarterCard();
      });
    });
    (this.el.querySelector('#btn-visit-home') as HTMLButtonElement).addEventListener('click', () =>
      callbacks.onReturnHomeFromVisit(),
    );
    this.placementConfirmBtn.addEventListener('click', () => callbacks.onConfirmPlacement());
    this.placementRotateBtn.addEventListener('click', () => callbacks.onRotatePlacement());
    (this.el.querySelector('#btn-place-cancel') as HTMLButtonElement).addEventListener('click', () =>
      callbacks.onCancelPlacement(),
    );
    this.pathToolSegEl.addEventListener('click', (e) => {
      e.stopPropagation();
      const btn = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>('[data-path-tool]');
      const mode = btn?.dataset.pathTool;
      if (mode === 'tap' || mode === 'paint' || mode === 'erase') {
        callbacks.onChangePathToolMode?.(mode);
      }
    });
    this.pathRotateBtn.addEventListener('click', () => callbacks.onRotatePathMode?.());
    (this.el.querySelector('#btn-path-done') as HTMLButtonElement).addEventListener('click', () =>
      callbacks.onFinishPathMode(),
    );

    if (typeof ResizeObserver !== 'undefined') {
      try {
        this.layoutObserver = new ResizeObserver((entries) => {
          for (let i = 0; i < entries.length; i += 1) {
            const target = entries[i]!.target;
            if (target === this.bottomBarEl) {
              this.refreshBottomDockMetrics();
            } else if (target === this.topLeftEl || target === this.topActionsEl) {
              this.refreshTopSafeMetrics();
            }
          }
        });
        this.layoutObserver.observe(this.bottomBarEl);
        this.layoutObserver.observe(this.topLeftEl);
        this.layoutObserver.observe(this.topActionsEl);
      } catch {
        this.layoutObserver = null;
      }
    }
    this.onWindowResizeBound = () => {
      this.syncCartButtonDocking();
      this.refreshBottomDockMetrics();
      this.refreshTopSafeMetrics();
      if (this.lastState) {
        this.updateState(this.lastState);
      }
      if (this.activePopoverRes !== null) {
        this.positionResourcePopover(this.activePopoverRes);
      }
      if (this.villagersPopoverOpen) {
        this.positionVillagersPopover();
      }
    };
    window.addEventListener('resize', this.onWindowResizeBound, { passive: true });
  }

  private isDesktopWebLayout(): boolean {
    return (
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(min-width: 961px) and (min-height: 540px)').matches
    );
  }

  private syncCartButtonDocking(): void {
    const dockLeft = this.isDesktopWebLayout();
    this.cartBtn.classList.toggle('is-left-docked', dockLeft);
    if (dockLeft) {
      if (this.cartBtn.parentElement !== this.topLeftEl) {
        this.topLeftEl.appendChild(this.cartBtn);
      }
    } else if (this.cartBtn.parentElement !== this.topStatusEl) {
      this.topStatusEl.insertBefore(this.cartBtn, this.topStatusEl.firstChild);
    }
  }

  private refreshBottomDockMetrics(): void {
    if (this.bottomBarEl.classList.contains('hidden')) {
      this.cachedBottomDockTop = 0;
      return;
    }
    const rect = this.bottomBarEl.getBoundingClientRect();
    if (rect.height > 0 && rect.top > 0) {
      this.cachedBottomDockTop = rect.top;
    }
  }

  private refreshTopSafeMetrics(): void {
    if (this.el.classList.contains('hidden') || this.visitingOwner !== null) {
      this.cachedTopLeftRect = null;
      this.cachedTopRightRect = null;
      this.cachedTopRightDevRect = null;
      return;
    }
    if (this.topLeftEl.classList.contains('hidden')) {
      this.cachedTopLeftRect = null;
    } else {
      const r = this.topLeftEl.getBoundingClientRect();
      this.cachedTopLeftRect =
        r.width > 0 && r.height > 0 ? { right: r.right, bottom: r.bottom } : null;
    }
    if (this.topActionsEl.classList.contains('hidden')) {
      this.cachedTopRightRect = null;
      this.cachedTopRightDevRect = null;
    } else {
      const r = this.topRightRowEl.getBoundingClientRect();
      this.cachedTopRightRect =
        r.width > 0 && r.height > 0 ? { left: r.left, bottom: r.bottom } : null;
      const devHidden = this.devBtn.classList.contains('hidden');
      const alertHidden = this.socialAlertEl.classList.contains('hidden');
      if (devHidden && alertHidden) {
        this.cachedTopRightDevRect = null;
      } else {
        let minLeft = Infinity;
        let maxBottom = 0;
        if (!devHidden) {
          const dr = this.devBtn.getBoundingClientRect();
          if (dr.width > 0 && dr.height > 0) {
            minLeft = Math.min(minLeft, dr.left);
            maxBottom = Math.max(maxBottom, dr.bottom);
          }
        }
        if (!alertHidden) {
          const ar = this.socialAlertEl.getBoundingClientRect();
          if (ar.width > 0 && ar.height > 0) {
            minLeft = Math.min(minLeft, ar.left);
            maxBottom = Math.max(maxBottom, ar.bottom);
          }
        }
        this.cachedTopRightDevRect =
          Number.isFinite(minLeft) && maxBottom > 0 ? { left: minLeft, bottom: maxBottom } : null;
      }
    }
  }

  private dispatchPipAction(
    pipId: string,
    mode: 'collect' | 'assign' | 'plant' | 'select',
    pointerType?: string,
  ): void {
    if (mode === 'collect') {
      const target = this.pipCollectTargets.get(pipId);
      if (target) this.callbacks.onCollectBubble(target);
      return;
    }
    if (mode === 'assign') {
      const target = this.pipAssignTargets.get(pipId);
      if (target) this.callbacks.onAssignWorkerBubble?.(target);
      return;
    }
    if (mode === 'plant') {
      const target = this.pipPlantTargets.get(pipId);
      if (target) this.callbacks.onPlantBubble?.(target, pointerType);
      return;
    }
    const target = this.pipSelectTargets.get(pipId);
    if (target) this.callbacks.onSelectBubble?.(target);
  }

  public show(): void {
    this.el.classList.remove('hidden');
    this.syncCartButtonDocking();
    this.refreshBottomDockMetrics();
    this.refreshTopSafeMetrics();
  }

  public hide(): void {
    this.setPopoverResource(null);
    this.el.classList.add('hidden');
  }

  public dispose(): void {
    document.removeEventListener('pointerdown', this.onDocPointerDownBound);
    window.removeEventListener('pointermove', this.onWindowPointerMoveBound);
    window.removeEventListener('pointerup', this.onWindowPointerUpBound);
    window.removeEventListener('pointercancel', this.onWindowPointerCancelBound);
    window.removeEventListener('resize', this.onWindowResizeBound);
    this.foodPopoverFade.dispose();
    this.layoutObserver?.disconnect();
    this.layoutObserver = null;
    if (this.toastTimer) {
      clearTimeout(this.toastTimer);
      this.toastTimer = null;
    }
    if (this.socialAlertTimer) {
      clearTimeout(this.socialAlertTimer);
      this.socialAlertTimer = null;
    }
  }

  /** Returns the cached screen Y coordinate of the top edge of the bottom dock (zero rAF layout reflow). */
  public getBottomDockTop(): number {
    if (this.bottomBarEl.classList.contains('hidden')) {
      return window.innerHeight - 78;
    }
    return this.cachedBottomDockTop > 0 ? this.cachedBottomDockTop : window.innerHeight - 78;
  }

  /** Returns cached DOM safe-zone bounds for top-left & top-right HUD clusters (includes `env(safe-area-inset-*)`). */
  public getTopSafeRects(): {
    readonly topLeft: { readonly right: number; readonly bottom: number } | null;
    readonly topRight: { readonly left: number; readonly bottom: number } | null;
    readonly topRightDev: { readonly left: number; readonly bottom: number } | null;
  } {
    return {
      topLeft: this.cachedTopLeftRect,
      topRight: this.cachedTopRightRect,
      topRightDev: this.cachedTopRightDevRect,
    };
  }

  public setModalSuppressed(suppressed: boolean): void {
    if (suppressed) {
      this.closeFoodPopover();
      this.hideVillagerCard();
    }
    this.el.classList.toggle('is-modal-suppressed', suppressed);
  }

  public setInspectorOpen(open: boolean): void {
    if (open) this.hideVillagerCard();
    this.el.classList.toggle('has-inspector', open);
    this.toastEl.classList.toggle('has-inspector', open);
    this.refreshTopSafeMetrics();
  }

  public setBuildDrawerOpen(open: boolean): void {
    if (open) this.hideVillagerCard();
    this.el.classList.toggle('has-build-drawer', open);
    this.buildFab.classList.toggle('is-open', open);
    this.buildFab.setAttribute('aria-expanded', String(open));
    this.refreshTopSafeMetrics();
  }

  public showVillagerCard(
    summary: VillagerLiveSummary,
    quote: string,
    following: boolean,
  ): void {
    this.closeFoodPopover();
    this.inspectedVillagerId = summary.id;
    this.villagerCardQuote = quote;
    this.villagerCardFollowing = following;
    this.lastVillagerCardSig = '';
    this.villagerCardEl.classList.remove('hidden');
    this.renderVillagerCard(summary);
  }

  public updateVillagerCard(
    summary: VillagerLiveSummary,
    quote: string | null,
    following: boolean,
  ): void {
    if (this.inspectedVillagerId !== summary.id) return;
    if (quote !== null) {
      this.villagerCardQuote = quote;
    }
    this.villagerCardFollowing = following;
    this.renderVillagerCard(summary);
  }

  public hideVillagerCard(): void {
    if (!this.inspectedVillagerId && this.villagerCardEl.classList.contains('hidden')) return;
    this.inspectedVillagerId = null;
    this.villagerCardFollowing = false;
    this.villagerCardQuote = '';
    this.lastVillagerCardSig = '';
    this.villagerCardEl.classList.add('hidden');
  }

  public getInspectedVillagerId(): string | null {
    return this.inspectedVillagerId;
  }

  public isVillagerCardOpen(): boolean {
    return this.inspectedVillagerId !== null && !this.villagerCardEl.classList.contains('hidden');
  }

  public refreshLiveVillagerUi(): void {
    if (this.villagersPopoverOpen && this.villagersPopoverTab === 'residents' && this.lastState) {
      this.renderVillagersPopover(this.lastState);
    }
  }

  private renderVillagerCard(summary: VillagerLiveSummary): void {
    const sig = `${summary.id}|${summary.givenName}|${summary.roleTitle}|${summary.traitLabel}|${summary.chronotype}|${summary.statusKind}|${summary.statusBadge}|${summary.intentLabel}|${summary.homeBuildingId ?? ''}|${summary.workBuildingId ?? ''}|${this.villagerCardQuote}|${this.villagerCardFollowing ? 1 : 0}`;
    if (sig === this.lastVillagerCardSig) return;
    this.lastVillagerCardSig = sig;

    const chronoLabel =
      summary.chronotype === 'EARLY_BIRD'
        ? 'Early Bird'
        : summary.chronotype === 'NIGHT_OWL'
          ? 'Night Owl'
          : 'Daylight';
    const chronoIcon: IconName = summary.chronotype === 'NIGHT_OWL' ? 'moon' : 'sun';

    const homeChip =
      summary.homeBuildingId && summary.homeCottageLabel
        ? `<button type="button" class="vcard-chip" data-vcard-building="${esc(summary.homeBuildingId)}" title="Focus ${esc(summary.homeCottageLabel)}">${icon('house')}<span>${esc(summary.homeCottageLabel)}</span></button>`
        : '';

    let workIcon: IconName = 'hammer';
    if (summary.workBuildingId && this.lastState) {
      const wb = this.lastState.tiles.find((t) => t.building?.id === summary.workBuildingId)?.building;
      if (wb) workIcon = buildingIconFor(wb.type);
    }
    const workChip =
      summary.workBuildingId && summary.workBuildingLabel
        ? `<button type="button" class="vcard-chip" data-vcard-building="${esc(summary.workBuildingId)}" title="Inspect ${esc(summary.workBuildingLabel)}">${icon(workIcon)}<span>${esc(summary.workBuildingLabel)}</span></button>`
        : '';

    const quoteHtml = this.villagerCardQuote
      ? `<p class="vcard-quote">“${esc(this.villagerCardQuote)}”</p>`
      : '';

    this.villagerCardEl.innerHTML = `
      <div class="vcard-head">
        <div class="vcard-title-wrap">
          <div class="vcard-name-line">
            <span class="vcard-name">${esc(summary.givenName)}</span>
            <span class="vcard-dot-sep" aria-hidden="true">·</span>
            <span class="vcard-role">${esc(summary.roleTitle)}</span>
          </div>
          <span class="vcard-trait">${esc(summary.traitLabel)}</span>
        </div>
        <button type="button" class="vcard-close" data-vcard-close="1" aria-label="Close resident card">${icon('close')}</button>
      </div>
      <div class="vcard-status-row">
        <span class="vres-dot tone-${summary.statusKind.toLowerCase()}" aria-hidden="true"></span>
        <span class="vcard-status-badge tone-${summary.statusKind.toLowerCase()}">${esc(summary.statusBadge)}</span>
        <span class="vcard-intent">${esc(summary.intentLabel)}</span>
      </div>
      <div class="vcard-chips">
        ${homeChip}
        ${workChip}
        <span class="vcard-chrono">${icon(chronoIcon)}<span>${chronoLabel}</span></span>
      </div>
      ${quoteHtml}
      <div class="vcard-actions">
        <button type="button" class="vcard-btn vcard-btn-talk" data-vcard-talk="1">${icon('villager')}<span>Talk</span></button>
        <button type="button" class="vcard-btn vcard-btn-follow ${this.villagerCardFollowing ? 'is-following' : ''}" data-vcard-follow="1" aria-pressed="${this.villagerCardFollowing ? 'true' : 'false'}">${icon('eye')}<span>${this.villagerCardFollowing ? 'Following' : 'Follow'}</span></button>
      </div>
    `;
  }

  public closeFoodPopover(): void {
    if (this.activePopoverRes !== null) this.setPopoverResource(null);
    if (this.villagersPopoverOpen) this.setVillagersPopoverOpen(false);
  }

  public isFoodPopoverOpen(): boolean {
    return this.activePopoverRes !== null || this.villagersPopoverOpen;
  }

  public isVillagersPopoverOpen(): boolean {
    return this.villagersPopoverOpen;
  }

  public openVillagersPopover(): void {
    this.setVillagersPopoverOpen(true);
  }

  public setDevToolsVisible(visible: boolean): void {
    this.devBtn.classList.toggle('hidden', !visible);
    this.refreshTopSafeMetrics();
  }

  public setConnectionStatus(status: ConnectionStatus): void {
    this.reconnectBannerEl.classList.toggle('hidden', status !== 'RECONNECTING');
  }

  public setVisitingOwner(owner: VisitedTownOwner | null, canSendCareToday = true): void {
    this.visitingOwner = owner;
    const isVisiting = owner !== null;
    if (isVisiting) {
      this.setPopoverResource(null);
      this.setVillagersPopoverOpen(false);
      this.hideVillagerCard();
    } else {
      this.visitingOffersOwner = null;
      this.visitingOffers = [];
      this.visitingBarterBusyId = null;
      this.visitingBarterCollapsed = false;
      this.visitingBarterEl.classList.add('hidden');
    }
    this.visitingBannerEl.classList.toggle('hidden', !isVisiting);
    this.topLeftEl.classList.toggle('hidden', isVisiting);
    this.topActionsEl.classList.toggle('hidden', isVisiting);
    this.bottomBarEl.classList.toggle('hidden', isVisiting);
    if (owner) {
      const onlineTag = owner.isOnline
        ? ' <span class="visiting-online-dot" title="Online"></span>'
        : '';
      const lookingHtml = owner.lookingFor
        ? ` <span class="ex-looking-pill is-visiting">${icon(itemIconFor(owner.lookingFor.itemId))}<span>Needs <strong>${esc(requestableItemDisplayName(owner.lookingFor.itemId))}</strong></span></span>`
        : '';
      this.visitingLabelEl.innerHTML = `Visiting <strong>${esc(owner.mayorName)}</strong>${onlineTag} <span class="visiting-meta">• TH${owner.townHallLevel}</span>${lookingHtml}`;
      this.visitingPinBtn.classList.toggle('is-pinned', owner.isPinned);
      this.visitingPinBtn.setAttribute('aria-pressed', String(owner.isPinned));
      this.visitingPinBtn.setAttribute(
        'aria-label',
        owner.isPinned ? `Unpin ${owner.mayorName}` : `Pin ${owner.mayorName}`,
      );
      this.visitingPinBtn.title = owner.isPinned ? 'Pinned — tap to unpin' : 'Pin mayor';
      const pinText = this.visitingPinBtn.querySelector('.visiting-pin-label');
      if (pinText) pinText.textContent = owner.isPinned ? 'Pinned' : 'Pin';

      this.visitingCareBtn.classList.remove('hidden');
      const helped = Boolean(owner.helpedToday);
      const canHelp = !helped && canSendCareToday;
      this.visitingCareBtn.disabled = !canHelp;
      this.visitingCareBtn.classList.toggle('insp-btn-confirm', Boolean(owner.lookingFor) && canHelp);
      this.visitingCareBtn.classList.toggle('insp-btn-ghost', !owner.lookingFor || !canHelp);
      const careLabel = this.visitingCareBtn.querySelector('.visiting-care-label');
      if (careLabel) {
        careLabel.textContent = helped ? 'Helped ✓' : owner.lookingFor ? 'Send Help' : 'Send Gift';
      }
      this.visitingCareBtn.title = helped
        ? `Care package sent to ${owner.mayorName} today`
        : !canSendCareToday
          ? 'Daily neighbor care limit reached for today'
          : `Send a neighbor care package to ${owner.mayorName}`;
    } else {
      this.visitingCareBtn.classList.add('hidden');
    }
    this.refreshBottomDockMetrics();
    this.refreshTopSafeMetrics();
    this.syncFabVisibility();
  }

  public setVisitingOffers(
    owner: VisitedTownOwner | null,
    offers: readonly TradeOfferDto[],
    visitorState?: TownState | null,
  ): void {
    if (visitorState) {
      this.lastState = visitorState;
    }
    if (!owner || offers.length === 0) {
      this.visitingOffersOwner = null;
      this.visitingOffers = [];
      this.visitingBarterBusyId = null;
      this.visitingBarterEl.classList.add('hidden');
      return;
    }
    if (this.visitingOffersOwner?.id !== owner.id) {
      this.visitingBarterCollapsed = false;
      this.visitingBarterBusyId = null;
    }
    this.visitingOffersOwner = owner;
    this.visitingOffers = offers;
    this.visitingBarterEl.classList.remove('hidden');
    this.renderVisitingBarterCard();
  }

  private renderVisitingBarterCard(): void {
    const owner = this.visitingOffersOwner;
    const offers = this.visitingOffers;
    if (!owner || offers.length === 0) {
      this.visitingBarterEl.classList.add('hidden');
      return;
    }

    this.visitingBarterEl.classList.toggle('is-collapsed', this.visitingBarterCollapsed);
    this.visitingBarterToggleBtn.setAttribute(
      'aria-expanded',
      String(!this.visitingBarterCollapsed),
    );
    this.visitingBarterTitleEl.innerHTML = `${icon('exchange')}<span>${esc(owner.mayorName)}'s Barter (${offers.length})</span>`;

    if (this.visitingBarterCollapsed) {
      return;
    }

    const visitor = this.lastState;
    const visitorTh = visitor ? getTownHallLevel(visitor) : 1;
    const exchangeUnlocked = visitorTh >= EXCHANGE_UNLOCK_TH_LEVEL;
    const materialCaps = visitor ? calculateCoreMaterialCaps(visitor) : null;
    const visitorSlotCap = visitor ? calculateRpgInventorySlotCap(visitor) : 12;

    const lockBanner = !exchangeUnlocked
      ? `<div class="visiting-barter-lock">${icon('lock')}<span>Barter unlocks at TH Lv.${EXCHANGE_UNLOCK_TH_LEVEL}</span></div>`
      : '';

    const rowsHtml = offers
      .map((offer) => {
        const offerDef = ITEM_DEFINITIONS[offer.offerGood];
        const wantDef = ITEM_DEFINITIONS[offer.wantGood];

        let canTrade = false;
        let btnLabel = 'Trade';
        let disabledReason = '';
        if (!exchangeUnlocked) {
          btnLabel = `TH Lv.${EXCHANGE_UNLOCK_TH_LEVEL}`;
          disabledReason = `Barter unlocks at TH Lv.${EXCHANGE_UNLOCK_TH_LEVEL}`;
        } else if (visitor && materialCaps) {
          const offerUnlocked = isGoodUnlockedForExchange(offer.offerGood, visitorTh);
          const wantUnlocked = isGoodUnlockedForExchange(offer.wantGood, visitorTh);
          const reqTh = Math.max(
            EXCHANGE_UNLOCK_TH_LEVEL,
            offerDef.unlockTownHallLevel,
            wantDef.unlockTownHallLevel,
          );
          const haveWant = getItemCount(visitor.inventory, offer.wantGood);
          const canAfford = haveWant >= offer.wantQty;

          const afterDeduct = canAfford
            ? subtractItemBag(visitor.inventory, { [offer.wantGood]: offer.wantQty })
            : visitor.inventory;
          let hasStorageSpace = false;
          let storageReason = '';
          if (isCoreMaterialId(offer.offerGood)) {
            const curHave = getItemCount(afterDeduct, offer.offerGood);
            hasStorageSpace = curHave + offer.offerQty <= materialCaps[offer.offerGood];
            storageReason = `${offerDef.displayName} storage full`;
          } else {
            hasStorageSpace =
              maxAddableToRpgInventory(
                visitor.seedPouch,
                afterDeduct,
                visitorTh,
                { kind: 'item', itemId: offer.offerGood },
                { explicitSlotCap: visitorSlotCap },
              ) >= offer.offerQty;
            storageReason = 'Inventory bag slots full';
          }

          if (!offerUnlocked || !wantUnlocked) {
            btnLabel = `TH Lv.${reqTh}`;
            disabledReason = `Unlocks at Town Hall Lv.${reqTh}`;
          } else if (!canAfford) {
            btnLabel = `Need ${wantDef.displayName}`;
            disabledReason = `Need ${fmtNum(offer.wantQty)} ${wantDef.displayName} (have ${fmtNum(haveWant)})`;
          } else if (!hasStorageSpace) {
            btnLabel = isCoreMaterialId(offer.offerGood) ? 'Storage Full' : 'Bag Full';
            disabledReason = storageReason;
          } else {
            canTrade = true;
            btnLabel = this.visitingBarterBusyId === offer.id ? 'Trading…' : 'Trade';
          }
        }

        const isDisabled = !canTrade || this.visitingBarterBusyId !== null;
        return `
          <div class="visiting-barter-row">
            <div class="visiting-barter-pair">
              <span class="visiting-barter-side">
                <span class="visiting-barter-verb">Give</span>
                ${icon(itemIconFor(offer.wantGood))}
                <strong>${fmtNum(offer.wantQty)}</strong>
                <span class="visiting-barter-name">${esc(wantDef.displayName)}</span>
              </span>
              <span class="visiting-barter-arrow" aria-hidden="true">→</span>
              <span class="visiting-barter-side is-get">
                <span class="visiting-barter-verb">Get</span>
                ${icon(itemIconFor(offer.offerGood))}
                <strong>${fmtNum(offer.offerQty)}</strong>
                <span class="visiting-barter-name">${esc(offerDef.displayName)}</span>
              </span>
            </div>
            ${
              exchangeUnlocked
                ? `<button
                    type="button"
                    class="insp-btn ${canTrade ? 'insp-btn-confirm' : 'insp-btn-ghost'} visiting-barter-btn"
                    data-visit-accept="${esc(offer.id)}"
                    ${isDisabled ? 'disabled' : ''}
                    ${disabledReason ? `title="${esc(disabledReason)}"` : ''}
                  >${esc(btnLabel)}</button>`
                : ''
            }
          </div>`;
      })
      .join('');

    this.visitingBarterBodyEl.innerHTML = `${lockBanner}<div class="visiting-barter-list">${rowsHtml}</div>`;
  }

  private setPopoverResource(key: HudChipKey | null): void {
    const wasOpen = this.activePopoverRes !== null;
    this.activePopoverRes = key;
    if (key !== null && this.villagersPopoverOpen) {
      this.setVillagersPopoverOpen(false);
    }

    for (const k of ALL_HUD_CHIP_KEYS) {
      const isThis = k === key;
      const chipEl = this.chipsByKey[k].root;
      chipEl.setAttribute('aria-expanded', String(isThis));
      chipEl.classList.toggle('is-popover-open', isThis);
    }

    const open = key !== null;
    this.foodPopoverEl.classList.toggle('hidden', !open);
    this.lastResourcePopoverHtml = '';
    if (open && !wasOpen) {
      this.callbacks.onFoodPopoverOpen?.();
    }
    if (key && this.lastState) {
      this.renderResourcePopover(this.lastState, key);
      this.positionResourcePopover(key);
      this.foodPopoverFade.refresh();
    }
  }

  private setVillagersPopoverOpen(open: boolean): void {
    const wasOpen = this.villagersPopoverOpen;
    this.villagersPopoverOpen = open;
    if (open && this.activePopoverRes !== null) {
      this.setPopoverResource(null);
    }

    this.villagersChipEl.setAttribute('aria-expanded', String(open));
    this.villagersChipEl.classList.toggle('is-popover-open', open);
    this.villagersPopoverEl.classList.toggle('hidden', !open);

    if (open && !wasOpen) {
      this.lastVillagersPopoverSig = '';
      this.callbacks.onFoodPopoverOpen?.();
    }
    if (open && this.lastState) {
      this.renderVillagersPopover(this.lastState);
      this.positionVillagersPopover();
      const vlist = this.villagersPopoverEl.querySelector<HTMLElement>('.vpop-list');
      if (vlist) {
        updateScrollFadeClasses(vlist, 'y');
        if (typeof requestAnimationFrame === 'function') {
          requestAnimationFrame(() => updateScrollFadeClasses(vlist, 'y'));
        }
      }
    }
  }

  private getConstantPopoverDims(): { readonly width: number; readonly height: number } {
    const compact = window.innerHeight <= 480;
    const width = Math.min(compact ? 268 : 276, window.innerWidth - 20);
    const height = Math.min(compact ? 216 : 236, Math.max(170, window.innerHeight - 96));
    return { width: Math.round(width), height: Math.round(height) };
  }

  private positionVillagersPopover(): void {
    const rect = this.villagersChipEl.getBoundingClientRect();
    if (rect.width <= 0) return;
    const stackRect = this.topLeftEl.getBoundingClientRect();
    const { width: popWidth, height: popHeight } = this.getConstantPopoverDims();
    const barRect = this.bottomBarEl.getBoundingClientRect();
    const bottomLimit = barRect.height > 0 ? barRect.top - 10 : window.innerHeight - 16;
    const belowTop = Math.round(rect.bottom + 8);
    const spaceBelow = Math.round(bottomLimit - belowTop);

    // Place right of #hud-villagers when the cart sits under it or space below is tight
    const cartBelowVillagers = this.cartBtn.classList.contains('is-left-docked');
    const colRight = Math.max(rect.right, this.townHallChip.root.getBoundingClientRect().right);
    const canDockRight =
      (cartBelowVillagers || spaceBelow < popHeight) &&
      colRight + 10 + popWidth <= window.innerWidth - 10;
    const leftPx = canDockRight
      ? Math.round(colRight + 10)
      : Math.max(10, Math.min(window.innerWidth - popWidth - 10, Math.round(rect.left)));
    const guideVisible = !this.th1GuideEl.classList.contains('hidden');
    const guideBottom = guideVisible
      ? Math.round(this.th1GuideEl.getBoundingClientRect().bottom + 8)
      : Math.round(stackRect.top);
    const rawTopPx = canDockRight
      ? Math.round(cartBelowVillagers ? Math.max(rect.top, guideBottom) : guideBottom)
      : belowTop;
    const topPx = Math.max(8, Math.min(Math.round(bottomLimit - popHeight), rawTopPx));

    this.villagersPopoverEl.style.width = `${popWidth}px`;
    this.villagersPopoverEl.style.height = `${popHeight}px`;
    this.villagersPopoverEl.style.minHeight = `${popHeight}px`;
    this.villagersPopoverEl.style.maxHeight = `${popHeight}px`;
    this.villagersPopoverEl.style.left = `${leftPx}px`;
    this.villagersPopoverEl.style.top = `${topPx}px`;
    this.villagersPopoverEl.style.bottom = 'auto';
  }

  private renderVillagersPopover(state: TownState): void {
    const totalPop = calculateTotalResidents(state);
    const idlePop = calculateAvailableWorkers(state);
    const assignedTotal = calculateAssignedWorkers(state);
    const clearingJobs = calculateActiveClearingJobs(state);
    const activeBuilders = state.tiles.reduce(
      (sum, t) => sum + (t.building?.isUnderConstruction ? 1 : 0),
      0,
    );
    const appetite = describeTownAppetite(state.pantryRations);
    const starving = appetite.tier === 'STARVING';

    const workerBuildings: PlacedBuilding[] = [];
    for (let i = 0; i < state.tiles.length; i += 1) {
      const b = state.tiles[i]!.building;
      if (!b || !isBuildingOperational(b) || buildingMaxWorkers(b) <= 0) continue;
      workerBuildings.push(b);
    }

    // Sort unstaffed buildings first so staffing gaps are immediately visible at top
    workerBuildings.sort((a, b) => {
      const aEmpty = a.assignedWorkers === 0 ? 0 : 1;
      const bEmpty = b.assignedWorkers === 0 ? 0 : 1;
      if (aEmpty !== bEmpty) return aEmpty - bEmpty;
      const nameA = BUILDING_DEFINITIONS[a.type].displayName;
      const nameB = BUILDING_DEFINITIONS[b.type].displayName;
      if (nameA !== nameB) return nameA.localeCompare(nameB);
      return a.id.localeCompare(b.id);
    });

    const tabBarHtml = `
      <div class="vpop-tabs" role="tablist" aria-label="Villagers views">
        <button
          type="button"
          role="tab"
          class="vpop-tab ${this.villagersPopoverTab === 'staffing' ? 'is-active' : ''}"
          data-vpop-tab="staffing"
          aria-selected="${this.villagersPopoverTab === 'staffing' ? 'true' : 'false'}"
        >Staffing</button>
        <button
          type="button"
          role="tab"
          class="vpop-tab ${this.villagersPopoverTab === 'residents' ? 'is-active' : ''}"
          data-vpop-tab="residents"
          aria-selected="${this.villagersPopoverTab === 'residents' ? 'true' : 'false'}"
        >Residents (${totalPop})</button>
      </div>
    `;

    if (this.villagersPopoverTab === 'residents') {
      const residents = [...(this.callbacks.getResidentSummaries?.() ?? [])];
      const statusOrder = (k: VillagerLiveSummary['statusKind']): number => {
        switch (k) {
          case 'HUNGRY':
            return 0;
          case 'WORKING':
            return 1;
          case 'HAULING':
            return 2;
          case 'BUILDING':
          case 'CLEARING':
            return 3;
          case 'OFF_DUTY':
            return 4;
          case 'STANDBY':
            return 5;
          case 'ROAMING':
            return 6;
          case 'SLEEPING':
          default:
            return 7;
        }
      };
      residents.sort((a, b) => {
        const aMayor = a.roleTitle === 'Mayor' ? 0 : 1;
        const bMayor = b.roleTitle === 'Mayor' ? 0 : 1;
        if (aMayor !== bMayor) return aMayor - bMayor;
        const so = statusOrder(a.statusKind) - statusOrder(b.statusKind);
        if (so !== 0) return so;
        return a.givenName.localeCompare(b.givenName);
      });

      const resSig = `residents|${totalPop}|${idlePop}|${assignedTotal}|${residents
        .map((r) => `${r.id}:${r.statusKind}:${r.intentLabel}`)
        .join('|')}`;
      if (resSig === this.lastVillagersPopoverSig) return;
      this.lastVillagersPopoverSig = resSig;

      const resRowsHtml =
        residents.length === 0
          ? `<div class="vpop-empty">Residents are settling into your town…</div>`
          : residents
              .map(
                (r) => `
                <button type="button" class="vpop-resident-row" data-vpop-resident="${esc(r.id)}" title="Focus ${esc(r.givenName)}">
                  <span class="vres-dot tone-${r.statusKind.toLowerCase()}" aria-hidden="true"></span>
                  <span class="vres-body">
                    <span class="vres-top">
                      <span class="vres-name">${esc(r.givenName)} <span class="vres-role">· ${esc(r.roleTitle)}</span></span>
                      <span class="vres-badge tone-${r.statusKind.toLowerCase()}">${esc(r.statusBadge)}</span>
                    </span>
                    <span class="vres-intent">${esc(r.intentLabel)}</span>
                  </span>
                </button>`,
              )
              .join('');

      const prevListScroll =
        this.villagersPopoverEl.querySelector<HTMLElement>('.vpop-list')?.scrollTop ?? 0;
      this.villagersPopoverEl.innerHTML = `
        <div class="vpop-head">
          <span class="vpop-head-title">${icon('villager')}<span>Villagers</span></span>
          <span class="vpop-head-stats"><strong>${idlePop}</strong> idle · <strong>${assignedTotal}</strong>/${totalPop} busy</span>
        </div>
        ${tabBarHtml}
        <div class="vpop-list ui-no-scrollbar scroll-fade-y">${resRowsHtml}</div>
      `;
      const nextList = this.villagersPopoverEl.querySelector<HTMLElement>('.vpop-list');
      if (nextList) {
        if (prevListScroll > 0) nextList.scrollTop = prevListScroll;
        updateScrollFadeClasses(nextList, 'y');
        if (typeof requestAnimationFrame === 'function') {
          requestAnimationFrame(() => updateScrollFadeClasses(nextList, 'y'));
        }
      }
      return;
    }

    const sig = `staffing|${totalPop}|${idlePop}|${assignedTotal}|${clearingJobs}|${activeBuilders}|${appetite.tier}|${workerBuildings
      .map((b) => `${b.id}:${b.level}:${b.assignedWorkers}:${buildingMaxWorkers(b)}`)
      .join(',')}`;
    if (sig === this.lastVillagersPopoverSig) return;
    this.lastVillagersPopoverSig = sig;

    const unstaffedBuildings = workerBuildings.filter((b) => b.assignedWorkers === 0);
    const workingBuildings = workerBuildings.filter((b) => b.assignedWorkers > 0);

    const idleBanner =
      idlePop === 0 && unstaffedBuildings.length > 0
        ? `<div class="vpop-idle-banner">All <strong>${totalPop}</strong> villagers are working — tap <strong>Active</strong> below to free one, or upgrade a Cottage.</div>`
        : '';
    const builderNote =
      activeBuilders > 0
        ? `<div class="vpop-clearing-note">${icon('hammer')}<span>${activeBuilders} villager${activeBuilders === 1 ? '' : 's'} building</span></div>`
        : '';
    const clearingNote =
      clearingJobs > 0
        ? `<div class="vpop-clearing-note">${icon('axe')}<span>${clearingJobs} villager${clearingJobs === 1 ? '' : 's'} clearing wilderness</span></div>`
        : '';

    const renderRow = (b: PlacedBuilding): string => {
      const def = BUILDING_DEFINITIONS[b.type];
      const maxW = buildingMaxWorkers(b);
      const assignedCount = b.assignedWorkers;
      const assigned = assignedCount > 0;
      const canAssign = !assigned && idlePop > 0;
      const slowedByStarving = assigned && starving && !isStorageBuildingType(b.type);
      const statusText = !assigned
        ? `${def.workerRoleTitle} · ${maxW > 1 ? `0/${maxW}` : 'Unstaffed'}`
        : slowedByStarving
          ? `${def.workerRoleTitle} · Half pace`
          : maxW > 1
            ? `${def.workerRoleTitle} · ${assignedCount}/${maxW}${assignedCount >= 2 ? ' (+50%)' : ''}`
            : `${def.workerRoleTitle} active`;
      const statusTone = !assigned
        ? 'is-dim'
        : slowedByStarving
          ? 'is-warn'
          : 'is-live';

      const controlsHtml =
        maxW > 1
          ? `
            <div class="vpop-stepper">
              <button
                type="button"
                class="vpop-step-btn"
                data-vpop-step="${esc(b.id)}"
                data-row="${b.row}"
                data-col="${b.col}"
                data-delta="-1"
                ${assignedCount <= 0 ? 'disabled' : ''}
                aria-label="Remove ${def.workerRoleTitle} from ${def.displayName}"
              >−</button>
              <span class="vpop-step-count ${assignedCount >= 2 ? 'is-boosted' : ''}">${assignedCount}/${maxW}</span>
              <button
                type="button"
                class="vpop-step-btn ${assignedCount < maxW && idlePop > 0 ? 'is-assignable' : ''}"
                data-vpop-step="${esc(b.id)}"
                data-row="${b.row}"
                data-col="${b.col}"
                data-delta="1"
                ${assignedCount >= maxW || idlePop <= 0 ? 'disabled' : ''}
                aria-label="Add ${def.workerRoleTitle} to ${def.displayName}"
              >+</button>
            </div>`
          : `
            <button
              type="button"
              class="vpop-toggle ${assigned ? 'is-active' : canAssign ? 'is-assignable' : 'is-no-idle'}"
              data-vpop-toggle="${esc(b.id)}"
              data-row="${b.row}"
              data-col="${b.col}"
              data-assigned="${assigned ? '1' : '0'}"
              ${!assigned && !canAssign ? 'disabled' : ''}
              aria-pressed="${assigned ? 'true' : 'false'}"
              aria-label="${assigned ? `Unassign ${def.displayName}` : canAssign ? `Assign ${def.displayName}` : `No idle villagers for ${def.displayName}`}"
            >
              ${assigned ? `${icon('check')}<span>Active</span>` : canAssign ? `${icon('plus')}<span>Assign</span>` : '<span>0 idle</span>'}
            </button>`;

      return `
        <div class="vpop-row ${assigned ? 'is-assigned' : 'is-unassigned'}">
          <button type="button" class="vpop-focus" data-vpop-focus="${esc(b.id)}" data-row="${b.row}" data-col="${b.col}" title="Jump to ${esc(def.displayName)}">
            <span class="vpop-ico">${icon(buildingIconFor(b.type))}</span>
            <span class="vpop-info">
              <span class="vpop-name">${esc(def.displayName)} <span class="vpop-lv">Lv.${b.level}</span></span>
              <span class="vpop-sub ${statusTone}">${statusText}</span>
            </span>
          </button>
          ${controlsHtml}
        </div>`;
    };

    let rowsHtml: string;
    if (workerBuildings.length === 0) {
      rowsHtml = `<div class="vpop-empty">Build a Farm, Camp, Quarry, or Bakery to assign villagers.</div>`;
    } else {
      const sections: string[] = [];
      if (unstaffedBuildings.length > 0) {
        sections.push(
          `<div class="vpop-section-label">Unstaffed (${unstaffedBuildings.length})</div>`,
          ...unstaffedBuildings.map(renderRow),
        );
      }
      if (workingBuildings.length > 0) {
        sections.push(
          `<div class="vpop-section-label">Working (${workingBuildings.length})</div>`,
          ...workingBuildings.map(renderRow),
        );
      }
      rowsHtml = sections.join('');
    }

    const prevListScroll =
      this.villagersPopoverEl.querySelector<HTMLElement>('.vpop-list')?.scrollTop ?? 0;
    this.villagersPopoverEl.innerHTML = `
      <div class="vpop-head">
        <span class="vpop-head-title">${icon('villager')}<span>Villagers</span></span>
        <span class="vpop-head-stats"><strong>${idlePop}</strong> idle · <strong>${assignedTotal}</strong>/${totalPop} busy</span>
      </div>
      ${tabBarHtml}
      ${idleBanner}
      ${builderNote}
      ${clearingNote}
      <div class="vpop-list ui-no-scrollbar scroll-fade-y">${rowsHtml}</div>
    `;
    const nextList = this.villagersPopoverEl.querySelector<HTMLElement>('.vpop-list');
    if (nextList) {
      if (prevListScroll > 0) nextList.scrollTop = prevListScroll;
      updateScrollFadeClasses(nextList, 'y');
      if (typeof requestAnimationFrame === 'function') {
        requestAnimationFrame(() => updateScrollFadeClasses(nextList, 'y'));
      }
    }
  }

  private positionResourcePopover(key: HudChipKey): void {
    const anchorEl = this.chipsByKey[key].root;
    const rect = anchorEl.getBoundingClientRect();
    const barRect = this.bottomBarEl.getBoundingClientRect();
    if (rect.width <= 0) return;
    const { width: popWidth, height: popHeight } = this.getConstantPopoverDims();

    // Top-left Town Hall chip: place beside left chip column (and below TH1 guide when visible)
    if (key === 'town_hall') {
      const bottomLimit = barRect.height > 0 ? barRect.top - 10 : window.innerHeight - 16;
      const colRight = Math.max(rect.right, this.villagersChipEl.getBoundingClientRect().right);
      const rightSpaceOk = colRight + 10 + popWidth <= window.innerWidth - 10;
      const guideVisible = !this.th1GuideEl.classList.contains('hidden');
      const leftPx = rightSpaceOk
        ? Math.round(colRight + 10)
        : Math.max(10, Math.min(window.innerWidth - popWidth - 10, Math.round(rect.left)));
      const rawTopPx = rightSpaceOk
        ? guideVisible
          ? Math.round(this.th1GuideEl.getBoundingClientRect().bottom + 8)
          : Math.round(rect.top)
        : Math.round(rect.bottom + 8);
      const maxAvailH = Math.max(140, Math.min(popHeight + 60, Math.round(bottomLimit - rawTopPx)));
      const topPx = Math.max(8, rawTopPx);
      this.foodPopoverEl.style.width = `${popWidth}px`;
      this.foodPopoverEl.style.height = 'auto';
      this.foodPopoverEl.style.minHeight = '0';
      this.foodPopoverEl.style.maxHeight = `${maxAvailH}px`;
      this.foodPopoverEl.style.left = `${leftPx}px`;
      this.foodPopoverEl.style.top = `${topPx}px`;
      this.foodPopoverEl.style.bottom = 'auto';
      return;
    }

    // Top-right Town Food widget: anchor directly below #hud-pantry, right-clamped inside viewport
    if (key === 'pantry') {
      const compact = window.innerHeight <= 480;
      const pantryWidth = Math.round(Math.min(compact ? 276 : 292, window.innerWidth - 20));
      const bottomLimit = barRect.height > 0 ? barRect.top - 10 : window.innerHeight - 16;
      const desiredLeft = rect.right - pantryWidth;
      const clampedLeft = Math.max(
        10,
        Math.min(window.innerWidth - pantryWidth - 10, Math.round(desiredLeft)),
      );
      const topPx = Math.max(8, Math.round(rect.bottom + 8));
      const maxAvailH = Math.max(
        140,
        Math.min(compact ? popHeight + 80 : 388, Math.round(bottomLimit - topPx)),
      );
      this.foodPopoverEl.style.width = `${pantryWidth}px`;
      this.foodPopoverEl.style.height = 'auto';
      this.foodPopoverEl.style.minHeight = '0';
      this.foodPopoverEl.style.maxHeight = `${maxAvailH}px`;
      this.foodPopoverEl.style.left = `${clampedLeft}px`;
      this.foodPopoverEl.style.top = `${topPx}px`;
      this.foodPopoverEl.style.bottom = 'auto';
      return;
    }

    const desiredLeft = rect.left + rect.width * 0.5 - popWidth * 0.5;
    const clampedLeft = Math.max(10, Math.min(window.innerWidth - popWidth - 10, desiredLeft));
    const anchorTop = barRect.height > 0 ? Math.min(rect.top, barRect.top) : rect.top;
    const bottomOffset = Math.max(10, Math.round(window.innerHeight - anchorTop + 8));
    const maxAvailH = Math.max(140, Math.min(popHeight + 60, Math.round(anchorTop - 16)));
    this.foodPopoverEl.style.width = `${popWidth}px`;
    this.foodPopoverEl.style.height = 'auto';
    this.foodPopoverEl.style.minHeight = '0';
    this.foodPopoverEl.style.maxHeight = `${maxAvailH}px`;
    this.foodPopoverEl.style.left = `${Math.round(clampedLeft)}px`;
    this.foodPopoverEl.style.top = 'auto';
    this.foodPopoverEl.style.bottom = `${bottomOffset}px`;
  }

  private renderResourcePopover(state: TownState, key: HudChipKey): void {
    const thLv = getTownHallLevel(state);
    const caps = calculateCoreMaterialCaps(state);
    const capSlots = calculateRpgInventorySlotCap(state);
    const usedSlots = countUsedRpgInventorySlots(state.seedPouch, state.inventory);
    let ariaLabel = 'Details';
    let html = '';

    if (key === 'town_hall') {
      const next = describeNextTownHallUnlocks(thLv);
      const formatUnlockRow = (
        catLabel: string,
        items: readonly string[],
        maxShow = 3,
      ): string => {
        if (items.length === 0) return '';
        const shown = items.slice(0, maxShow);
        const extra = items.length - shown.length;
        return `
          <div class="pop-unlock-row">
            <span class="pop-unlock-lv">${esc(catLabel)}</span>
            <span class="pop-unlock-items">${esc(shown.join(', '))}${extra > 0 ? ` <em class="pop-unlock-more">+${extra} more</em>` : ''}</span>
          </div>`;
      };

      let unlocksHtml: string;
      if (thLv >= MAX_TOWN_HALL_LEVEL || next.nextTownHallLevel === null) {
        unlocksHtml = `<div class="food-pop-note pop-th-max">Max Town Hall Level Reached — All Homestead Tiers Unlocked!</div>`;
      } else {
        const rows = [
          formatUnlockRow('Buildings', next.buildings, 3),
          formatUnlockRow('Seeds & Herds', next.seedsAndLivestock, 2),
          formatUnlockRow('Recipes & Tiers', next.recipesAndFeatures, 3),
          next.bagSlotsDelta
            ? `<div class="pop-unlock-row"><span class="pop-unlock-lv">Inventory</span><span class="pop-unlock-items">${esc(next.bagSlotsDelta)}</span></div>`
            : '',
        ]
          .filter(Boolean)
          .join('');
        unlocksHtml = `
          <div class="pop-unlocks">
            <div class="pop-section-label">Next at TH Lv.${next.nextTownHallLevel}</div>
            ${rows}
          </div>`;
      }

      const thBase = townHallBaseMaterialCapsForLevel(thLv);
      const thParts = ALL_CORE_MATERIAL_IDS.filter((id) =>
        isItemUnlockedForTownHall(id, thLv),
      ).map((id) => `${fmtNum(thBase[id])} ${ITEM_DEFINITIONS[id].displayName}`);
      const thBaseSummary = `TH Lv.${thLv} Base Stockpile: ${thParts.join(' · ')}`;

      ariaLabel = 'Town Hall Progress';
      html = `
        <div class="food-pop-head">${icon('townhall')} <span>Town Hall</span> <strong>Lv.${thLv}</strong></div>
        <div class="food-pop-note">${esc(thBaseSummary)}</div>
        ${unlocksHtml}
        <button type="button" class="insp-btn insp-btn-primary pop-inv-btn pop-th-inspect-btn" data-pop-open="town_hall">${icon('townhall')}Inspect Town Hall</button>
      `;
    } else if (key === 'pantry') {
      const appetite = describeTownAppetite(state.pantryRations);
      const tierSlug = appetite.tier.toLowerCase();
      const foodPct = Math.max(0, Math.min(100, Math.round(appetite.meterRatio * 100)));
      const isFullFood = appetite.isFull;
      const starving = appetite.tier === 'STARVING';
      const isLowFood = appetite.tier === 'HUNGRY' || appetite.tier === 'PECKISH';

      interface CrateFoodEntry {
        readonly buildingId: string;
        readonly buildingType: 'BAKERY' | 'SMOKEHOUSE';
        readonly row: number;
        readonly col: number;
        readonly itemId: StorableItemId;
        readonly qty: number;
        readonly gain: number;
      }
      const crateDishes: CrateFoodEntry[] = [];
      for (const tile of state.tiles) {
        const b = tile.building;
        if (!b || !isBuildingOperational(b)) continue;
        if (b.type !== 'BAKERY' && b.type !== 'SMOKEHOUSE') continue;
        for (const [rawId, rawQty] of Object.entries(b.storedItems)) {
          if (!isValidStorableItemId(rawId) || !rawQty || rawQty <= 0) continue;
          const def = ITEM_DEFINITIONS[rawId];
          if (def.pantryRations > 0) {
            crateDishes.push({
              buildingId: b.id,
              buildingType: b.type,
              row: b.row,
              col: b.col,
              itemId: rawId,
              qty: Math.floor(rawQty),
              gain: def.pantryRations,
            });
          }
        }
      }
      crateDishes.sort(
        (a, c) =>
          a.gain - c.gain ||
          a.buildingType.localeCompare(c.buildingType) ||
          a.buildingId.localeCompare(c.buildingId),
      );

      const edibleOwned = ALL_EDIBLE_ITEM_IDS.filter(
        (id) => getItemCount(state.inventory, id) > 0,
      ).sort((a, c) => ITEM_DEFINITIONS[a].pantryRations - ITEM_DEFINITIONS[c].pantryRations);

      const fullBadgeHtml = isFullFood ? '<span class="pop-full-badge">Satisfied</span>' : '';

      let crateSectionHtml = '';
      if (crateDishes.length > 0) {
        const crateBtns = crateDishes
          .map((entry) => {
            const def = ITEM_DEFINITIONS[entry.itemId];
            const meal = describeMealNourishmentForTown(state, entry.itemId);
            const sourceLabel = entry.buildingType === 'BAKERY' ? 'Bakery' : 'Smokehouse';
            const titleText = isFullFood
              ? 'Everyone in town is already Satisfied'
              : `Feed ${def.displayName} from ${sourceLabel} (${meal.label})`;
            return `
              <button
                type="button"
                class="pop-quick-dish-btn"
                data-pop-feed-bldg="${esc(entry.buildingId)}"
                data-row="${entry.row}"
                data-col="${entry.col}"
                data-item="${entry.itemId}"
                ${isFullFood ? 'disabled' : ''}
                title="${esc(titleText)}"
              >
                <span class="pop-quick-dish-left">
                  ${icon(itemIconFor(entry.itemId))}
                  <span class="pop-quick-dish-info">
                    <span class="pop-quick-dish-title">
                      <span class="pop-quick-dish-name">${esc(def.displayName)}</span>
                      <span class="pop-quick-dish-qty">×${fmtNum(entry.qty)}</span>
                    </span>
                    <span class="pop-quick-dish-source">${sourceLabel}</span>
                  </span>
                </span>
                <span class="pop-quick-dish-gain ${isFullFood ? 'is-full' : ''}">${isFullFood ? 'Full' : meal.shortLabel}</span>
              </button>`;
          })
          .join('');
        crateSectionHtml = `
          <div class="pop-quick-stock">
            <div class="pop-section-head">
              <span class="pop-section-label">Ready in Bakery &amp; Smokehouse</span>
              ${fullBadgeHtml}
            </div>
            <div class="pop-quick-list ${crateDishes.length > 4 ? 'is-scrollable ui-no-scrollbar' : ''}">${crateBtns}</div>
          </div>`;
      }

      let inventorySectionHtml = '';
      if (edibleOwned.length > 0) {
        const dishBtns = edibleOwned
          .map((id) => {
            const def = ITEM_DEFINITIONS[id];
            const meal = describeMealNourishmentForTown(state, id);
            const qty = getItemCount(state.inventory, id);
            const titleText = isFullFood
              ? 'Everyone in town is already Satisfied'
              : `Feed ${def.displayName} (${meal.label})`;
            return `
              <button
                type="button"
                class="pop-quick-dish-btn"
                data-pop-stock="${id}"
                data-qty="1"
                ${isFullFood ? 'disabled' : ''}
                title="${esc(titleText)}"
              >
                <span class="pop-quick-dish-left">
                  ${icon(itemIconFor(id))}
                  <span class="pop-quick-dish-name">${esc(def.displayName)}</span>
                  <span class="pop-quick-dish-qty">×${fmtNum(qty)}</span>
                </span>
                <span class="pop-quick-dish-gain ${isFullFood ? 'is-full' : ''}">${isFullFood ? 'Full' : meal.shortLabel}</span>
              </button>`;
          })
          .join('');
        inventorySectionHtml = `
          <div class="pop-quick-stock">
            <div class="pop-section-head">
              <span class="pop-section-label">In Your Inventory</span>
              ${fullBadgeHtml}
            </div>
            <div class="pop-quick-list ${edibleOwned.length > 4 ? 'is-scrollable ui-no-scrollbar' : ''}">${dishBtns}</div>
          </div>`;
      }

      const emptyHtml =
        crateDishes.length === 0 && edibleOwned.length === 0
          ? `<div class="food-pop-note pop-food-empty">No cooked meals ready in Bakery, Smokehouse, or Inventory. Bake Bread or smoke Fish &amp; Meats to feed your town!</div>`
          : '';

      ariaLabel = 'Town Food';
      html = `
        <div class="food-pop-head">${icon('food')} <span>Town Food</span> <strong class="appetite-tier-badge is-${tierSlug}">${appetite.label}</strong></div>
        <div class="appetite-meter-block">
          <div class="res-pop-meter is-food is-appetite is-${tierSlug} ${isFullFood ? 'is-full' : starving ? 'is-hungry' : isLowFood ? 'is-low' : ''}" role="img" aria-label="Town Food: ${appetite.label}"><span style="width:${foodPct}%"></span></div>
          <div class="appetite-scale-labels" aria-hidden="true">
            <span class="${appetite.tier === 'STARVING' ? 'is-current' : ''}">Starving</span>
            <span class="${appetite.tier === 'HUNGRY' ? 'is-current' : ''}">Hungry</span>
            <span class="${appetite.tier === 'PECKISH' ? 'is-current' : ''}">Peckish</span>
            <span class="${appetite.tier === 'CONTENT' ? 'is-current' : ''}">Content</span>
            <span class="${appetite.tier === 'SATISFIED' ? 'is-current' : ''}">Satisfied</span>
          </div>
        </div>
        <div class="food-pop-note">${esc(appetite.summaryNote)}</div>
        ${crateSectionHtml}
        ${inventorySectionHtml}
        ${emptyHtml}
        <button type="button" class="insp-btn insp-btn-ghost pop-inv-btn" data-pop-open="inventory">${icon('bag')}Open Inventory (${usedSlots}/${capSlots})</button>
      `;
    } else if (key === 'wheat') {
      const wheatCap = describeCoreMaterialCapacity(state.inventory, caps, 'WHEAT');
      const pct = Math.min(100, Math.round(wheatCap.fillRatio * 100));
      const flourQty = getItemCount(state.inventory, 'FLOUR');
      const otherCrops = ALL_CROP_IDS.filter(
        (cid) => cid !== 'WHEAT' && getItemCount(state.inventory, cid) > 0,
      );
      const ownedSeeds = ALL_SEED_IDS.filter(
        (sid) =>
          getSeedCount(state.seedPouch, sid) > 0 &&
          (isSeedUnlockedForTownHall(sid, thLv) || getSeedCount(state.seedPouch, sid) > 0),
      );
      const totalSeeds = ownedSeeds.reduce((s, sid) => s + getSeedCount(state.seedPouch, sid), 0);

      const otherCropsLine =
        otherCrops.length > 0
          ? `<div class="food-pop-note">In Inventory: ${otherCrops.map((cid) => `${esc(ITEM_DEFINITIONS[cid].displayName)} <strong>${fmtNum(getItemCount(state.inventory, cid))}</strong>`).join(' · ')}</div>`
          : '';
      const seedsLine =
        ownedSeeds.length > 0
          ? `<div class="pop-seed-chips">${ownedSeeds
              .map(
                (sid) =>
                  `<span class="pop-seed-pill">${icon(itemIconFor(SEED_DEFINITIONS[sid].cropId))}${esc(ITEM_DEFINITIONS[SEED_DEFINITIONS[sid].cropId].displayName)} ×${fmtNum(getSeedCount(state.seedPouch, sid))}</span>`,
              )
              .join('')}</div>`
          : `<div class="food-pop-note">No seeds in Seed Pouch — visit the Seed Wagon or gather Wild Grain!</div>`;

      const cartBtnHtml = state.travelingMerchant
        ? `<button type="button" class="insp-btn insp-btn-primary pop-inv-btn" data-pop-open="cart">${icon('cart')}Visit Seed Wagon</button>`
        : '';

      const millLine = `Bag Flour: <strong>${fmtNum(flourQty)}</strong>`;

      const describeMaterialCapSources = (
        totalCap: number,
        itemId: CoreMaterialId,
      ): string => {
        const thPart = townHallBaseMaterialCapsForLevel(thLv)[itemId];
        const yardBonus = Math.max(0, totalCap - thPart);
        const yardLabel =
          itemId === 'WOOD' || itemId === 'MILLED_LUMBER'
            ? 'Wood Yards'
            : itemId === 'STONE' || itemId === 'CUT_STONE'
              ? 'Stone Yards'
              : 'Granary & Barns';
        return yardBonus > 0
          ? `Cap Source: Town Hall +${fmtNum(thPart)} · ${yardLabel} +${fmtNum(yardBonus)}`
          : `Cap Source: Town Hall +${fmtNum(thPart)} (build ${yardLabel} at TH3+ to expand)`;
      };

      ariaLabel = 'Wheat, Crops & Seeds';
      html = `
        <div class="food-pop-head">${icon('wheat')}<span>Wheat</span><strong>${fmtNum(wheatCap.stored)} / ${fmtNum(wheatCap.cap)}</strong></div>
        <div class="res-pop-meter ${wheatCap.isFull ? 'is-full' : pct >= 75 ? 'is-high' : ''}"><span style="width:${pct}%"></span></div>
        <div class="res-pop-rate">${millLine}</div>
        <div class="food-pop-note">${esc(describeMaterialCapSources(wheatCap.cap, 'WHEAT'))}</div>
        ${otherCropsLine}
        <div class="pop-section-label">Seeds (${fmtNum(totalSeeds)})</div>
        ${seedsLine}
        <div class="pop-btn-row">
          <button type="button" class="insp-btn insp-btn-ghost pop-inv-btn" data-pop-open="seeds">${icon('bag')}Inventory (${usedSlots}/${capSlots})</button>
          ${cartBtnHtml}
        </div>
      `;
    } else {
      const rates = calculateProductionRatesPerHour(state);
      const spec = BOTTOM_MATERIAL_CHIP_SPECS.find((s) => s.key === key);
      if (spec) {
        const capInfo = describeCoreMaterialCapacity(state.inventory, caps, spec.itemId);
        const pct = Math.min(100, Math.round(capInfo.fillRatio * 100));
        const def = ITEM_DEFINITIONS[spec.itemId];
        const thPart = townHallBaseMaterialCapsForLevel(thLv)[spec.itemId];
        const yardBonus = Math.max(0, capInfo.cap - thPart);
        const yardLabel =
          spec.itemId === 'WOOD' || spec.itemId === 'MILLED_LUMBER'
            ? 'Wood Yards'
            : spec.itemId === 'STONE' || spec.itemId === 'CUT_STONE'
              ? 'Stone Yards'
              : 'Granary & Barns';
        let sourceNote: string;
        if (spec.itemId === 'WOOD') {
          sourceNote =
            rates.woodPerHour > 0
              ? `Rim Logging Camps: +${fmtNum(rates.woodPerHour)}/hr.`
              : 'Build a Logging Camp on a back-ridge Forest plot or chop wild trees.';
        } else if (spec.itemId === 'STONE') {
          sourceNote =
            rates.stonePerHour > 0
              ? `Rim Stone Quarries: +${fmtNum(rates.stonePerHour)}/hr.`
              : 'Build a Stone Quarry on a back-ridge Cliff plot or clear wild boulders.';
        } else if (spec.itemId === 'MILLED_LUMBER') {
          sourceNote = 'Sawn from Wood at your Sawmill. Used for mid & late-tier upgrades.';
        } else if (spec.itemId === 'WOOL') {
          sourceNote = 'Sheared from Sheep at your Sheep Pasture (TH3). Woven into Cloth at the Loom.';
        } else if (spec.itemId === 'CUT_STONE') {
          sourceNote = 'Carved from Stone at your Stonemason (TH4). Used for mid & high-tier building upgrades.';
        } else {
          sourceNote = 'Woven from Wool at your Loom (TH4). Used for advanced homestead & Town Hall upgrades.';
        }
        const storageNote =
          yardBonus > 0
            ? `Cap Source: Town Hall +${fmtNum(thPart)} · ${yardLabel} +${fmtNum(yardBonus)}`
            : `Cap Source: Town Hall +${fmtNum(thPart)} (build ${yardLabel} at TH3+ to expand)`;

        ariaLabel = `${def.displayName} Details`;
        html = `
          <div class="food-pop-head">${icon(spec.iconName)}<span>${esc(def.displayName)}</span><strong>${fmtNum(capInfo.stored)} / ${fmtNum(capInfo.cap)}</strong></div>
          <div class="res-pop-meter ${capInfo.isFull ? 'is-full' : pct >= 75 ? 'is-high' : ''}"><span style="width:${pct}%"></span></div>
          <div class="food-pop-note">${sourceNote}</div>
          <div class="food-pop-note">${esc(storageNote)}</div>
        `;
      }
    }

    if (html && html !== this.lastResourcePopoverHtml) {
      this.lastResourcePopoverHtml = html;
      this.foodPopoverEl.setAttribute('aria-label', ariaLabel);
      this.foodPopoverEl.innerHTML = html;
      this.foodPopoverFade.refresh();
    }
  }

  public setMayorName(mayorName?: string | null): void {
    const nextName = getTourGuideGivenName(mayorName);
    if (nextName === this.tourGuideName) return;
    this.tourGuideName = nextName;
    this.th1GuideSpeakerEl.textContent = nextName;
    this.th1GuidePillNameEl.textContent = nextName;
  }

  public expandTourGuideCard(): void {
    if (!this.currentTh1GuideStep || this.visitingOwner !== null) return;
    this.tourGuideMinimized = false;
    this.tourGuideHasUnread = false;
    this.syncTh1GuideDom();
    this.refreshTopSafeMetrics();
  }

  public stepTourGuideTypewriter(dtSec: number, instant = false): void {
    if (
      !this.currentTh1GuideStep ||
      this.visitingOwner !== null ||
      this.tourGuideMinimized ||
      !this.guideDialogueFullText
    ) {
      return;
    }
    const len = this.guideDialogueFullText.length;
    if (instant) {
      this.guideDialogueTypedFloat = len;
    } else if (this.guideDialogueTypedFloat < len) {
      this.guideDialogueTypedFloat = Math.min(
        len,
        this.guideDialogueTypedFloat + Math.max(0, dtSec) * 60,
      );
    }
    const visibleChars = Math.min(len, Math.max(1, Math.floor(this.guideDialogueTypedFloat)));
    if (visibleChars !== this.guideDialogueRenderedChars) {
      this.guideDialogueRenderedChars = visibleChars;
      this.th1GuideTypedEl.textContent = this.guideDialogueFullText.slice(0, visibleChars);
      this.th1GuideUntypedEl.textContent = this.guideDialogueFullText.slice(visibleChars);
    }
  }

  private syncTh1GuideDom(): void {
    const step = this.currentTh1GuideStep;
    if (!step || this.visitingOwner !== null) {
      this.th1GuideEl.classList.add('hidden');
      this.lastGuideDialogueKey = '';
      this.guideDialogueFullText = '';
      this.guideDialogueRenderedChars = -1;
      return;
    }
    this.th1GuideEl.classList.remove('hidden');
    this.th1GuideEl.classList.toggle('is-minimized', this.tourGuideMinimized);
    this.th1GuideEl.classList.toggle(
      'has-unread',
      this.tourGuideMinimized && this.tourGuideHasUnread,
    );

    const stepBadge = `${step.stepNumber}/${step.totalSteps}`;
    this.th1GuideSpeakerEl.textContent = this.tourGuideName;
    this.th1GuidePillNameEl.textContent = this.tourGuideName;
    this.th1GuideStepEl.textContent = stepBadge;
    this.th1GuidePillStepEl.textContent = stepBadge;
    this.th1GuideSubEl.textContent = step.subtitle;
    this.th1GuideCtaLabelEl.textContent = step.ctaLabel;
    this.th1GuideActBtn.title = `${step.title} — ${step.subtitle}`;

    const nextKey = `${step.stepNumber}|${step.title}|${step.dialogue}`;
    if (nextKey !== this.lastGuideDialogueKey) {
      if (this.lastGuideDialogueKey !== '' && this.tourGuideMinimized) {
        this.tourGuideHasUnread = true;
        this.th1GuideEl.classList.add('has-unread');
      }
      this.lastGuideDialogueKey = nextKey;
      this.guideDialogueFullText = step.dialogue;
      this.guideDialogueTypedFloat = 0;
      this.guideDialogueRenderedChars = -1;
      this.stepTourGuideTypewriter(0, false);
    }
  }

  public updateState(state: TownState): void {
    this.lastState = state;
    const thLv = getTownHallLevel(state);
    const caps = calculateCoreMaterialCaps(state);
    const rates = calculateProductionRatesPerHour(state);

    // 1. Top-Left Town Hall Level chip (no XP meter) & TH1-only Homestead Guide pill
    this.townHallChip.val.textContent = `Lv.${thLv}`;
    this.townHallChip.root.title =
      thLv >= MAX_TOWN_HALL_LEVEL
        ? `Town Hall Lv.${thLv} (Max Level) — Tap to inspect`
        : `Town Hall Lv.${thLv} — Tap for TH Lv.${thLv + 1} Unlocks`;

    const nextGuide = this.visitingOwner === null ? computeTh1HomesteadGuide(state) : null;
    const prevVisible = !this.th1GuideEl.classList.contains('hidden');
    this.currentTh1GuideStep = nextGuide;
    this.syncTh1GuideDom();
    const nowVisible = !this.th1GuideEl.classList.contains('hidden');
    if (prevVisible !== nowVisible) {
      this.refreshTopSafeMetrics();
    }

    // 2. Centered Progressive Bottom Resource Bar (7 Core Materials: TH1=3 -> TH2=4 -> TH3=5 -> TH4=7)
    let visibleCount = 0;
    for (let i = 0; i < BOTTOM_MATERIAL_CHIP_SPECS.length; i += 1) {
      const spec = BOTTOM_MATERIAL_CHIP_SPECS[i]!;
      const chipEl = this.materialChips[spec.key];
      const capInfo = describeCoreMaterialCapacity(state.inventory, caps, spec.itemId);
      const visible =
        i < 3 ||
        isItemUnlockedForTownHall(spec.itemId, thLv) ||
        capInfo.stored > 0;
      chipEl.root.classList.toggle('hidden', !visible);
      if (!visible) {
        if (this.activePopoverRes === spec.key) {
          this.setPopoverResource(null);
        }
        continue;
      }
      visibleCount += 1;
      chipEl.val.textContent = fmtNum(capInfo.stored);
      if (chipEl.cap) chipEl.cap.textContent = `/${fmtNum(capInfo.cap)}`;
      if (chipEl.fill) {
        chipEl.fill.style.transform = `scaleX(${capInfo.fillRatio.toFixed(3)})`;
      }
      chipEl.root.classList.toggle('is-full', capInfo.isFull);
      const rateSuffix =
        spec.itemId === 'WOOD' && rates.woodPerHour > 0
          ? ` · +${rates.woodPerHour}/h`
          : spec.itemId === 'STONE' && rates.stonePerHour > 0
            ? ` · +${rates.stonePerHour}/h`
            : '';
      const def = ITEM_DEFINITIONS[spec.itemId];
      chipEl.root.title = `${def.displayName}: ${fmtNum(capInfo.stored)} / ${fmtNum(capInfo.cap)}${capInfo.isFull ? ' · Full' : ''}${rateSuffix}`;
    }

    const safeVisibleCount = Math.max(3, visibleCount);
    if (this.resourcesBarEl.dataset.visibleCount !== String(safeVisibleCount)) {
      this.resourcesBarEl.dataset.visibleCount = String(safeVisibleCount);
      this.resourcesBarEl.style.setProperty('--res-visible-count', String(safeVisibleCount));
      this.resourcesBarEl.classList.toggle('is-dense', safeVisibleCount >= 5);
      this.resourcesBarEl.classList.toggle('is-compact-7', safeVisibleCount >= 6);
    }

    // 3. Top-Right Town Food Appetite Pill (number-free Starving -> Satisfied meter)
    const appetite = describeTownAppetite(state.pantryRations);
    const tierSlug = appetite.tier.toLowerCase();
    const starving = appetite.tier === 'STARVING';
    const isLowFood = appetite.tier === 'HUNGRY' || appetite.tier === 'PECKISH';
    this.pantryChip.val.textContent = appetite.label;
    if (this.pantryChip.cap) this.pantryChip.cap.textContent = '';
    if (this.pantryChip.fill) {
      this.pantryChip.fill.style.transform = `scaleX(${appetite.meterRatio.toFixed(3)})`;
    }
    this.pantryChip.root.dataset.appetite = tierSlug;
    this.pantryChip.root.classList.toggle('is-full', appetite.tier === 'SATISFIED');
    this.pantryChip.root.classList.toggle('is-low', isLowFood);
    this.pantryChip.root.classList.toggle('is-hungry', starving);
    this.pantryChip.root.title = `Town Food: ${appetite.label} — ${appetite.summaryNote}`;
    this.pantryChip.root.setAttribute('aria-label', `Town Food: ${appetite.label}`);

    // 4. Top-Right RPG Inventory Bag slot count badge (TH base + Granary & Barn slots)
    const usedSlots = countUsedRpgInventorySlots(state.seedPouch, state.inventory);
    const capSlots = calculateRpgInventorySlotCap(state);
    this.inventoryBadgeEl.textContent = `${usedSlots}/${capSlots}`;
    this.inventoryBadgeEl.classList.toggle('is-full', usedSlots >= capSlots);
    this.inventoryBtn.title = `Inventory (${usedSlots}/${capSlots} Slots)`;
    this.inventoryBtn.setAttribute('aria-label', `Inventory (${usedSlots}/${capSlots} Slots)`);

    // Seed Wagon daytime status + Frontier Caravan Charter ready indicator
    const readyCharters = countReadyCharterOrders(state);
    const charterSuffix =
      readyCharters > 0
        ? ` · ${readyCharters} Charter Order${readyCharters === 1 ? '' : 's'} ready!`
        : '';
    const merchant = state.travelingMerchant;
    if (merchant) {
      const unclaimed = merchant.offers.filter((o) => !o.claimed).length;
      const remSec = merchantRemainingDaylightSeconds(state);
      const remRounded = remSec > 0 ? Math.max(1, Math.round(remSec)) : 0;
      const pageNum = Math.min(MAX_MERCHANT_BATCHES_PER_DAY, merchant.batchSerial + 1);
      this.cartBtn.classList.add('is-present');
      this.cartBtn.classList.toggle('has-charter-ready', readyCharters > 0);
      this.cartBtn.classList.remove('is-away', 'is-daily-done');
      if (unclaimed > 0) {
        this.cartBtn.title = `Seed Wagon (Page ${pageNum}/${MAX_MERCHANT_BATCHES_PER_DAY} · ${unclaimed} seed bundle${unclaimed === 1 ? '' : 's'} left · departs in ${formatCountdownSeconds(remRounded)})${charterSuffix}`;
      } else {
        this.cartBtn.title = `Seed Wagon (departs in ${formatCountdownSeconds(remRounded)})${charterSuffix}`;
      }
    } else {
      this.cartBtn.classList.toggle('is-present', readyCharters > 0);
      this.cartBtn.classList.toggle('has-charter-ready', readyCharters > 0);
      this.cartBtn.classList.toggle('is-away', readyCharters === 0);
      this.cartBtn.classList.remove('is-daily-done');
      const isDaytime = normalizeCycleSeconds(state.worldClockSeconds) < DAY_DURATION_SECONDS;
      this.cartBtn.title = isDaytime
        ? `Seed Wagon — all pages finished for today (returns at Dawn)${charterSuffix}`
        : `Seed Wagon returns at Dawn${charterSuffix}`;
    }

    if (this.activePopoverRes !== null) {
      this.renderResourcePopover(state, this.activePopoverRes);
    }

    const totalPop = calculateTotalResidents(state);
    const idlePop = calculateAvailableWorkers(state);
    this.popValEl.textContent = `${idlePop}`;
    this.popTotalEl.textContent = `${totalPop}`;
    this.popSubEl.textContent = 'idle';
    this.villagersChipEl.classList.toggle('has-idle', idlePop > 0);
    this.villagersChipEl.title = `${idlePop} idle of ${totalPop} villagers — Tap to manage staffing`;

    if (this.villagersPopoverOpen) {
      this.renderVillagersPopover(state);
    }

    if (this.visitingOffersOwner && this.visitingOffers.length > 0 && !this.visitingBarterCollapsed) {
      this.renderVisitingBarterCard();
    }
  }

  public setUnreadSocialCount(count: number): void {
    const safe = Math.max(0, Math.floor(count));
    this.unreadSocialCount = safe;
    if (safe > 0) {
      this.exchangeBadgeEl.textContent = safe > 9 ? '9+' : String(safe);
      this.exchangeBadgeEl.classList.remove('hidden');
      this.exchangeBtn.classList.add('has-social-unread');
      this.exchangeBtn.setAttribute(
        'title',
        `Mayors & Barter (${safe} new gift${safe === 1 ? '' : 's'} or trade${safe === 1 ? '' : 's'})`,
      );
    } else {
      this.exchangeBadgeEl.textContent = '0';
      this.exchangeBadgeEl.classList.add('hidden');
      this.exchangeBtn.classList.remove('has-social-unread');
      this.exchangeBtn.setAttribute('title', 'Mayors & Barter');
    }
  }

  public getUnreadSocialCount(): number {
    return this.unreadSocialCount;
  }

  public showSocialAlert(opts: SocialSoftAlertOptions): void {
    if (this.socialAlertTimer) {
      clearTimeout(this.socialAlertTimer);
      this.socialAlertTimer = null;
    }
    this.socialAlertTargetTab = opts.targetTab;
    this.socialAlertIcoEl.innerHTML = icon(opts.iconName);
    this.socialAlertTitleEl.textContent = opts.title;
    this.socialAlertSubEl.textContent = opts.subtitle;
    this.socialAlertEl.classList.remove('hidden', 'tone-care', 'tone-barter');
    this.socialAlertEl.classList.add(opts.tone === 'care' ? 'tone-care' : 'tone-barter');
    this.refreshTopSafeMetrics();
  }

  public dismissSocialAlert(): void {
    if (this.socialAlertTimer) {
      clearTimeout(this.socialAlertTimer);
      this.socialAlertTimer = null;
    }
    if (!this.socialAlertEl.classList.contains('hidden')) {
      this.socialAlertEl.classList.add('hidden');
      this.refreshTopSafeMetrics();
    }
  }

  public showToast(
    message: string,
    tone: 'info' | 'success' | 'error' | 'ok' | 'warn' = 'info',
  ): void {
    const cssTone = tone === 'ok' ? 'success' : tone;
    const hasInsp = this.el.classList.contains('has-inspector');
    this.toastEl.textContent = message;
    this.toastEl.className = `toast-banner toast-${cssTone}${hasInsp ? ' has-inspector' : ''}`;
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => {
      this.toastEl.classList.add('hidden');
      this.toastTimer = null;
    }, tone === 'error' ? 3800 : 2500);
  }

  public setPlacementPreviewBar(
    preview: PlacementPreviewState | null,
    isMoveOrOpts: boolean | PlacementPreviewBarOptions = false,
    refundsRoadsArg = false,
  ): void {
    if (!preview) {
      this.placementBar.classList.add('hidden');
      this.placementBar.classList.remove('is-swap');
      this.syncFabVisibility();
      return;
    }
    const opts: PlacementPreviewBarOptions =
      typeof isMoveOrOpts === 'boolean'
        ? { isMoving: isMoveOrOpts, willRefundRoad: refundsRoadsArg }
        : isMoveOrOpts;
    const isMoveMode = Boolean(opts.isMoving);
    const refundsRoads = Boolean(opts.willRefundRoad);
    const swapTargetName = opts.swapTargetName ?? null;
    const upgradeTargetLevel = opts.upgradeTargetLevel ?? preview.upgradeTargetLevel ?? null;
    const def = BUILDING_DEFINITIONS[preview.type];
    const finePointer =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(pointer: fine)').matches;

    if (upgradeTargetLevel !== null && upgradeTargetLevel > 0) {
      const fw = footprintWidthFor(preview.type, preview.rotated, upgradeTargetLevel);
      const fh = footprintHeightFor(preview.type, preview.rotated, upgradeTargetLevel);
      this.placementLabel.textContent = `Place Lv.${upgradeTargetLevel} ${def.displayName} (${fw}×${fh})`;
      this.placementHint.textContent = !preview.isValid
        ? finePointer
          ? 'Blocked — move to an open spot to upgrade · Esc Cancel'
          : 'Blocked — drag to an open spot & tap ✓ to upgrade'
        : refundsRoads
          ? finePointer
            ? 'Click open spot to start upgrade (refunds roads) · Esc Cancel'
            : 'Clears & refunds roads · Tap ✓ to upgrade'
          : finePointer
            ? 'Click open spot to start upgrade · Esc Cancel'
            : 'Drag to open spot & tap ✓ to upgrade';
    } else if (swapTargetName && preview.isValid) {
      this.placementLabel.textContent = `Swap ${def.displayName} ↔ ${swapTargetName}`;
      this.placementHint.textContent = finePointer
        ? isRotatableBuilding(preview.type)
          ? 'Click to swap · R Rotate · Esc Cancel'
          : 'Click to swap · Esc Cancel'
        : 'Tap ✓ to swap places';
    } else {
      this.placementLabel.textContent = `${isMoveMode ? 'Move' : 'Place'} ${def.displayName}`;
      this.placementHint.textContent = !preview.isValid
        ? finePointer
          ? 'Blocked — click or Esc to cancel'
          : 'Blocked — move to open meadow'
        : refundsRoads
          ? finePointer
            ? 'Click to place (refunds road tiles) · Esc Cancel'
            : 'Clears & refunds road tiles'
          : finePointer
            ? isRotatableBuilding(preview.type)
              ? 'Click to place · R Rotate · Esc Cancel'
              : 'Click to place · Esc Cancel'
            : 'Drag the ghost or tap the map';
    }

    this.placementBar.classList.toggle('is-invalid', !preview.isValid);
    this.placementBar.classList.toggle('is-swap', Boolean(swapTargetName && preview.isValid));
    this.placementConfirmBtn.disabled = !preview.isValid;
    this.placementRotateBtn.classList.toggle('hidden', !isRotatableBuilding(preview.type));
    this.placementBar.classList.remove('hidden');
    this.syncFabVisibility();
  }

  public setPathModeBar(pathType: PathType | null, toolMode: PathToolMode = 'tap'): void {
    if (!pathType) {
      this.pathBar.classList.add('hidden');
      this.pathBar.classList.remove('is-erase-mode');
      this.syncFabVisibility();
      return;
    }
    const def = PATH_DEFINITIONS[pathType];
    const parts: string[] = [];
    for (const [itemId, qty] of Object.entries(def.cost.items)) {
      if ((qty ?? 0) > 0) {
        parts.push(`${icon(itemIconFor(itemId as StorableItemId))}${fmtNum(qty ?? 0)}`);
      }
    }
    const chainable = isDirectionalChainPathType(pathType);
    const activeMode: PathToolMode = !chainable && toolMode === 'paint' ? 'tap' : toolMode;

    for (const btn of this.pathToolBtns) {
      const m = btn.dataset.pathTool as PathToolMode | undefined;
      btn.classList.toggle('hidden', m === 'paint' && !chainable);
      const isSelected = m === activeMode;
      btn.classList.toggle('is-active', isSelected);
      btn.setAttribute('aria-checked', String(isSelected));
    }

    this.pathBar.classList.toggle('is-erase-mode', activeMode === 'erase');
    this.pathLabel.innerHTML = `${icon(pathIconFor(pathType))} ${def.displayName} <span class="cost-inline">${parts.join(' ')}</span>`;
    const rotatable = isTwoByOnePathType(pathType);
    this.pathRotateBtn.classList.toggle('hidden', !rotatable || activeMode === 'erase');
    if (activeMode === 'erase') {
      this.pathHint.textContent = 'Drag or tap tiles to remove (50% refund)';
    } else if (activeMode === 'paint') {
      this.pathHint.textContent = 'Drag to paint · 2-finger / Right-drag to pan';
    } else {
      this.pathHint.textContent = chainable
        ? 'Tap grass to place · Tap arrows to extend · Tap existing tile to branch'
        : rotatable
          ? 'Tap grass to place · R or Rotate to turn 90° · Tap Done when finished'
          : 'Tap open grass to place · Tap Done when finished';
    }
    this.pathBar.classList.remove('hidden');
    this.syncFabVisibility();
  }

  private syncFabVisibility(): void {
    const placing =
      !this.placementBar.classList.contains('hidden') || !this.pathBar.classList.contains('hidden');
    this.buildFab.classList.toggle('hidden', placing || this.visitingOwner !== null);
  }

  public updateFloatingPips(pips: readonly FloatingPip[]): void {
    const seen = new Set<string>();
    for (const p of pips) {
      seen.add(p.id);
      let cached = this.pipCache.get(p.id);
      if (!cached) {
        const el = document.createElement('div');
        el.dataset.pip = p.id;
        this.floatingLayer.appendChild(el);
        cached = {
          el,
          kind: p.kind,
          lastTransform: '',
          lastClass: '',
          lastHtml: '',
          lastLabelText: '',
          lastTypedText: '',
          lastUntypedText: '',
          lastProgress: '',
          lastAriaLabel: '',
          lastTitle: '',
          lastZIndex: '',
          exitTimerId: null,
        };
        this.pipCache.set(p.id, cached);
      } else {
        cached.kind = p.kind;
        if (cached.exitTimerId !== null) {
          window.clearTimeout(cached.exitTimerId);
          cached.exitTimerId = null;
          cached.el.classList.remove('is-exiting');
          cached.lastClass = '';
        }
      }
      const { el } = cached;

      if (p.collectTarget) {
        this.pipCollectTargets.set(p.id, p.collectTarget);
        el.dataset.collectPip = p.id;
      } else {
        this.pipCollectTargets.delete(p.id);
        delete el.dataset.collectPip;
      }

      if (p.assignWorkerTarget) {
        this.pipAssignTargets.set(p.id, p.assignWorkerTarget);
        el.dataset.assignPip = p.id;
      } else {
        this.pipAssignTargets.delete(p.id);
        delete el.dataset.assignPip;
      }

      if (p.plantTarget) {
        this.pipPlantTargets.set(p.id, p.plantTarget);
        el.dataset.plantPip = p.id;
      } else {
        this.pipPlantTargets.delete(p.id);
        delete el.dataset.plantPip;
      }

      if (p.selectTarget) {
        this.pipSelectTargets.set(p.id, p.selectTarget);
        el.dataset.selectPip = p.id;
      } else {
        this.pipSelectTargets.delete(p.id);
        delete el.dataset.selectPip;
      }

      const isInteractive = Boolean(
        p.collectTarget || p.assignWorkerTarget || p.plantTarget || p.selectTarget,
      );
      const cls = `world-pip pip-${p.kind}${p.collectTarget?.isFull ? ' is-full' : ''}${isInteractive ? ' is-interactive' : ''}`;
      if (cached.lastClass !== cls) {
        cached.lastClass = cls;
        el.className = cls;
      }

      const content = p.html ?? p.text;
      if (cached.lastHtml !== content) {
        cached.lastHtml = content;
        cached.lastLabelText = '';
        cached.lastTypedText = '';
        cached.lastUntypedText = '';
        cached.lastAriaLabel = '';
        cached.lastTitle = '';
        if (p.html !== undefined) el.innerHTML = p.html;
        else el.textContent = p.text;
      }

      if (p.labelText !== undefined && cached.lastLabelText !== p.labelText) {
        cached.lastLabelText = p.labelText;
        const labelEl = el.querySelector<HTMLElement>('[data-pip-label]');
        if (labelEl) labelEl.textContent = p.labelText;
      }

      if (
        p.typewriterText !== undefined &&
        (cached.lastTypedText !== p.typewriterText.typed ||
          cached.lastUntypedText !== p.typewriterText.untyped)
      ) {
        cached.lastTypedText = p.typewriterText.typed;
        cached.lastUntypedText = p.typewriterText.untyped;
        const typedEl = el.querySelector<HTMLElement>('[data-vdlg-typed]');
        const untypedEl = el.querySelector<HTMLElement>('[data-vdlg-untyped]');
        if (typedEl) typedEl.textContent = p.typewriterText.typed;
        if (untypedEl) untypedEl.textContent = p.typewriterText.untyped;
      }

      if (p.progressRatio !== undefined) {
        const clamped = Math.max(0, Math.min(1, p.progressRatio));
        const pctKey = clamped.toFixed(4);
        if (cached.lastProgress !== pctKey) {
          cached.lastProgress = pctKey;
          el.style.setProperty('--pip-progress', `${(clamped * 100).toFixed(2)}%`);
          el.style.setProperty('--pip-progress-num', pctKey);
        }
      } else if (cached.lastProgress !== '') {
        cached.lastProgress = '';
        el.style.removeProperty('--pip-progress');
        el.style.removeProperty('--pip-progress-num');
      }

      if (p.ariaLabel !== undefined && cached.lastAriaLabel !== p.ariaLabel) {
        cached.lastAriaLabel = p.ariaLabel;
        const target = el.firstElementChild as HTMLElement | null;
        target?.setAttribute('aria-label', p.ariaLabel);
      }

      if (p.title !== undefined && cached.lastTitle !== p.title) {
        cached.lastTitle = p.title;
        const target = el.firstElementChild as HTMLElement | null;
        target?.setAttribute('title', p.title);
      }

      const zStr = p.zIndex !== undefined ? String(p.zIndex) : '';
      if (cached.lastZIndex !== zStr) {
        cached.lastZIndex = zStr;
        el.style.zIndex = zStr;
      }

      const nextTransform = `translate3d(${p.x.toFixed(2)}px, ${p.y.toFixed(2)}px, 0)`;
      if (cached.lastTransform !== nextTransform) {
        cached.lastTransform = nextTransform;
        el.style.transform = nextTransform;
      }
    }
    for (const [id, cached] of this.pipCache) {
      if (!seen.has(id)) {
        if (cached.kind === 'dialogue') {
          if (cached.exitTimerId === null) {
            cached.el.classList.add('is-exiting');
            cached.lastClass = `${cached.lastClass} is-exiting`;
            cached.exitTimerId = window.setTimeout(() => {
              const current = this.pipCache.get(id);
              if (current === cached) {
                cached.exitTimerId = null;
                cached.el.remove();
                this.pipCache.delete(id);
                this.pipCollectTargets.delete(id);
                this.pipAssignTargets.delete(id);
                this.pipPlantTargets.delete(id);
                this.pipSelectTargets.delete(id);
              }
            }, DIALOGUE_EXIT_ANIM_MS);
          }
          continue;
        }
        if (cached.exitTimerId !== null) {
          window.clearTimeout(cached.exitTimerId);
          cached.exitTimerId = null;
        }
        cached.el.remove();
        this.pipCache.delete(id);
        this.pipCollectTargets.delete(id);
        this.pipAssignTargets.delete(id);
        this.pipPlantTargets.delete(id);
        this.pipSelectTargets.delete(id);
      }
    }
  }
}
