import {
  ALL_TRADABLE_ITEMS,
  EXCHANGE_UNLOCK_TH_LEVEL,
  ITEM_DEFINITIONS,
  MAX_OPEN_EXCHANGE_OFFERS,
  MAYOR_NAME_MAX_LENGTH,
  NEIGHBOR_CARE_DAILY_SEND_LIMIT,
  NEIGHBOR_CARE_HELPER_BONUS_SEEDS,
  SEED_DEFINITIONS,
  calculateCoreMaterialCaps,
  calculateRpgInventorySlotCap,
  exchangeStepForPair,
  formatDurationCompact,
  formatPresenceLabel,
  formatPresenceShort,
  getItemCount,
  getSeedCount,
  getTownHallLevel,
  isCoreMaterialId,
  isGoodUnlockedForExchange,
  isRequestableItemSeed,
  isRpgInventoryFoodItem,
  maxAddableToRpgInventory,
  maxNeighborCareQuantityForItem,
  requestableItemDisplayName,
  subtractItemBag,
  unlockedRequestableItemsForTownHall,
  type AccountSummary,
  type CreateTradeOfferRequest,
  type MayorEntry,
  type MayorsListResponse,
  type RequestableItemId,
  type SeedItemId,
  type SocialActivityItem,
  type StorableItemId,
  type TownState,
  type TownSyncResponse,
  type TradableItemId,
  type TradeOfferDto,
  type TradeOffersListResponse,
} from '../core';
import type { TradeFrontierApiClient } from '../net';
import { fmtNum } from './hud';
import { icon, itemIconFor, type IconName } from './icons';
import { bindScrollFade, updateScrollFadeClasses, type ScrollFadeBinding } from './scrollCue';

export type ExchangeTab = 'mayors' | 'global' | 'post';

type PickerTarget = 'looking-for' | 'looking-for-auto' | 'care-item' | 'offer' | 'want';
type PickerCategory = 'all' | 'materials' | 'goods' | 'meals' | 'seeds';

export interface ExchangeModalCallbacks {
  readonly api: TradeFrontierApiClient;
  readonly getState: () => TownState;
  readonly getAccount: () => AccountSummary | null;
  readonly onTownReconciled: (town: TownSyncResponse) => void;
  readonly onVisitMayor: (mayor: MayorEntry) => Promise<void>;
  readonly onToast: (msg: string, tone?: 'info' | 'success' | 'error') => void;
  readonly onSocialAlertsViewed?: () => void;
  readonly onPlayConfirmSfx?: () => void;
  readonly onClose?: () => void;
}

function esc(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function requestableIconFor(id: RequestableItemId): IconName {
  if (isRequestableItemSeed(id)) {
    return itemIconFor(SEED_DEFINITIONS[id as SeedItemId].cropId);
  }
  return itemIconFor(id as StorableItemId);
}

function classifyPickerCategory(id: RequestableItemId): Exclude<PickerCategory, 'all'> {
  if (isRequestableItemSeed(id)) return 'seeds';
  const storable = id as StorableItemId;
  if (isCoreMaterialId(storable)) return 'materials';
  if (isRpgInventoryFoodItem(storable)) return 'meals';
  return 'goods';
}

function formatRelativeAgo(createdAtMs: number, nowMs: number): string {
  const diffSec = Math.max(0, Math.floor((nowMs - createdAtMs) / 1000));
  if (diffSec < 45) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86_400) return `${Math.floor(diffSec / 3600)}h ago`;
  return `${Math.floor(diffSec / 86_400)}d ago`;
}

/**
 * Combined "Mayors & Barter" Modal (v1.0.0):
 * - Spacious 2-pane layout on desktop & mobile landscape with zero native OS `<select>` menus
 * - Custom themed Visual Item Picker sheet (icons, category filters, live owned counts & neighbor request stars)
 * - Structured 2-tier Mayor cards with full-width "Looking For" ribbon so names, presence, and items never squish
 */
export class ExchangeModal {
  public readonly el: HTMLElement;
  private readonly headMetaEl: HTMLElement;
  private readonly tabsEl: HTMLElement;
  private readonly sidebarFootEl: HTMLElement;
  private readonly bodyEl: HTMLElement;
  private readonly pickerSheetEl: HTMLElement;
  private readonly bodyScrollFade: ScrollFadeBinding;
  private readonly callbacks: ExchangeModalCallbacks;
  private readonly onKeyDownBound: (e: KeyboardEvent) => void;

  private activeTab: ExchangeTab = 'mayors';
  private loading = false;
  private silentRefreshInFlight = false;
  private silentRefreshQueued = false;
  private busyAction = false;
  private errorMsg = '';

  private mayorsData: MayorsListResponse | null = null;
  private marketData: TradeOffersListResponse | null = null;

  private offerGood: TradableItemId = 'WOOD';
  private wantGood: TradableItemId = 'STONE';
  private stepCount = 1;
  private mayorFilterDraft = '';
  private lookingForDraft: RequestableItemId = 'WHEAT';
  private careExpandedMayorId: string | null = null;
  private careItemDraft: RequestableItemId = 'WHEAT';
  private careQtyDraft = 1;
  private readonly partialFillLots = new Map<string, number>();

  private openPickerTarget: PickerTarget | null = null;
  private pickerCategory: PickerCategory = 'all';
  private readonly highlightedUnreadIds = new Set<string>();
  private justPinnedItemName: string | null = null;
  private justPinnedTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(callbacks: ExchangeModalCallbacks) {
    this.callbacks = callbacks;
    this.el = document.createElement('div');
    this.el.className = 'modal-backdrop hidden';
    this.el.id = 'modal-exchange';
    this.el.innerHTML = `
      <div class="modal-card modal-exchange" role="dialog" aria-modal="true" aria-label="Mayors & Barter">
        <div class="modal-header rpg-inv-header exchange-header">
          <div class="rpg-inv-title-row exchange-title-col">
            <h2 class="modal-title">${icon('exchange')}<span>Mayors &amp; Barter</span></h2>
            <div class="exchange-head-right">
              <div class="rpg-inv-header-meta exchange-identity" id="ex-identity"></div>
              <button type="button" class="insp-x exchange-close-btn" data-ex="close-modal" aria-label="Close Mayors & Barter" title="Close">${icon('close')}</button>
            </div>
          </div>
        </div>
        <div class="exchange-split">
          <aside class="exchange-sidebar" aria-label="Mayors & Barter Navigation">
            <div class="exchange-tabs" role="tablist" aria-orientation="vertical"></div>
            <div class="exchange-sidebar-foot" id="ex-sidebar-foot"></div>
          </aside>
          <div class="exchange-right-pane">
            <div class="modal-body exchange-body ui-no-scrollbar"></div>
            <div class="ex-picker-sheet hidden" id="ex-picker-sheet" role="dialog" aria-label="Choose Item"></div>
          </div>
        </div>
      </div>
    `;

    this.headMetaEl = this.el.querySelector('#ex-identity') as HTMLElement;
    this.tabsEl = this.el.querySelector('.exchange-tabs') as HTMLElement;
    this.sidebarFootEl = this.el.querySelector('#ex-sidebar-foot') as HTMLElement;
    this.bodyEl = this.el.querySelector('.exchange-body') as HTMLElement;
    this.pickerSheetEl = this.el.querySelector('#ex-picker-sheet') as HTMLElement;
    this.bodyScrollFade = bindScrollFade(this.bodyEl, 'y');

    this.el.addEventListener('pointerdown', (e) => e.stopPropagation());
    this.el.addEventListener('wheel', (e) => e.stopPropagation(), { passive: true });
    this.el.addEventListener('click', (e) => {
      void this.handleClick(e);
    });
    this.el.addEventListener('input', (e) => this.handleInput(e));
    this.pickerSheetEl.addEventListener(
      'scroll',
      (e) => {
        const target = e.target as HTMLElement | null;
        if (target && target.classList.contains('ex-picker-grid-wrap')) {
          updateScrollFadeClasses(target, 'y');
        }
      },
      { passive: true, capture: true },
    );

    this.onKeyDownBound = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && this.isOpen() && this.openPickerTarget !== null) {
        e.stopPropagation();
        e.preventDefault();
        this.closePicker();
      }
    };
    window.addEventListener('keydown', this.onKeyDownBound, true);
  }

  public isOpen(): boolean {
    return !this.el.classList.contains('hidden');
  }

  public hide(): void {
    const wasOpen = this.isOpen();
    this.openPickerTarget = null;
    this.highlightedUnreadIds.clear();
    this.clearJustPinnedBanner();
    this.el.classList.add('hidden');
    if (wasOpen) this.callbacks.onClose?.();
  }

  private clearJustPinnedBanner(): void {
    if (this.justPinnedTimer) {
      clearTimeout(this.justPinnedTimer);
      this.justPinnedTimer = null;
    }
    this.justPinnedItemName = null;
  }

  private flashJustPinned(itemId: RequestableItemId): void {
    if (this.justPinnedTimer) {
      clearTimeout(this.justPinnedTimer);
      this.justPinnedTimer = null;
    }
    this.justPinnedItemName = requestableItemDisplayName(itemId);
    this.callbacks.onPlayConfirmSfx?.();
  }

  private captureAndAckUnreadAlerts(): void {
    if (!this.isOpen()) return;
    const mayorsActivity = this.mayorsData?.recentSocialActivity ?? [];
    const marketActivity = this.marketData?.recentSocialActivity ?? [];
    const unreadCount = Math.max(
      this.mayorsData?.unreadSocialCount ?? 0,
      this.marketData?.unreadSocialCount ?? 0,
    );
    let sawNewUnread = unreadCount > 0;
    for (const item of [...mayorsActivity, ...marketActivity]) {
      if (item.isUnread) {
        this.highlightedUnreadIds.add(item.id);
        sawNewUnread = true;
      }
    }
    if (sawNewUnread) {
      this.callbacks.onSocialAlertsViewed?.();
      void this.callbacks.api.ackSocialAlerts().catch(() => undefined);
    }
  }

  public async open(initialTab: ExchangeTab = 'mayors'): Promise<void> {
    this.activeTab = initialTab;
    this.openPickerTarget = null;
    this.errorMsg = '';
    this.ensureValidComposerPair();
    this.bodyEl.scrollTop = 0;
    this.el.classList.remove('hidden');
    this.bodyScrollFade.refresh();
    await this.refreshAllData(true);
  }

  public async openCareForMayor(
    accountId: string,
    preferredItemId?: RequestableItemId | null,
  ): Promise<void> {
    this.careExpandedMayorId = accountId;
    if (preferredItemId) {
      this.careItemDraft = preferredItemId;
      this.careQtyDraft = 0;
    }
    await this.open('mayors');
  }

  public async pinAndOpenLookingFor(itemId: RequestableItemId): Promise<void> {
    this.lookingForDraft = itemId;
    await this.open('mayors');
    try {
      const resp = await this.callbacks.api.setLookingFor(itemId);
      if (this.mayorsData) {
        this.mayorsData = {
          ...this.mayorsData,
          ownLookingFor: resp.lookingFor,
          serverNowMs: resp.serverNowMs,
        };
      }
      this.flashJustPinned(itemId);
      this.callbacks.onToast(resp.message, 'success');
      this.render();
      void this.refreshSilently();
    } catch (err) {
      this.errorMsg = err instanceof Error ? err.message : 'Unable to pin request.';
      this.render();
    }
  }

  public async refreshSilently(): Promise<void> {
    if (!this.isOpen() || this.loading) return;
    if (this.silentRefreshInFlight) {
      this.silentRefreshQueued = true;
      return;
    }
    this.silentRefreshInFlight = true;
    try {
      const unlocked = this.isExchangeUnlocked();
      const [mayors, market] = await Promise.all([
        this.callbacks.api.listMayors(),
        unlocked ? this.callbacks.api.listExchangeOffers() : Promise.resolve(null),
      ]);
      this.mayorsData = mayors;
      this.marketData = market;
      this.captureAndAckUnreadAlerts();

      if (this.isOpen()) {
        this.renderPreservingFilterFocus();
      }
    } catch {
      // Keep current modal view intact on transient refresh errors
    } finally {
      this.silentRefreshInFlight = false;
      if (this.silentRefreshQueued) {
        this.silentRefreshQueued = false;
        if (this.isOpen()) {
          void this.refreshSilently();
        }
      }
    }
  }

  private closePicker(): void {
    if (this.openPickerTarget === null) return;
    this.openPickerTarget = null;
    this.renderPickerSheet();
  }

  private renderPreservingFilterFocus(): void {
    const activeEl = document.activeElement;
    const wasTypingFilter =
      activeEl instanceof HTMLInputElement &&
      activeEl.dataset.exfilter === 'mayors' &&
      this.bodyEl.contains(activeEl);
    const selStart = wasTypingFilter ? activeEl.selectionStart : null;
    const selEnd = wasTypingFilter ? activeEl.selectionEnd : null;

    this.render();

    if (wasTypingFilter) {
      const restored = this.bodyEl.querySelector<HTMLInputElement>('input[data-exfilter="mayors"]');
      if (restored) {
        restored.focus({ preventScroll: true });
        if (selStart !== null && selEnd !== null) {
          try {
            restored.setSelectionRange(selStart, selEnd);
          } catch {
            // Ignore unsupported selection range
          }
        }
      }
    }
  }

  private isExchangeUnlocked(): boolean {
    return getTownHallLevel(this.callbacks.getState()) >= EXCHANGE_UNLOCK_TH_LEVEL;
  }

  private async refreshAllData(syncOwnPinDraft = false): Promise<void> {
    this.loading = true;
    this.errorMsg = '';
    this.render();
    try {
      const unlocked = this.isExchangeUnlocked();
      const [mayors, market] = await Promise.all([
        this.callbacks.api.listMayors(),
        unlocked ? this.callbacks.api.listExchangeOffers() : Promise.resolve(null),
      ]);
      this.mayorsData = mayors;
      this.marketData = market;
      if (syncOwnPinDraft && mayors.ownLookingFor?.itemId) {
        this.lookingForDraft = mayors.ownLookingFor.itemId;
      }
      this.captureAndAckUnreadAlerts();
    } catch (err) {
      this.errorMsg = err instanceof Error ? err.message : 'Unable to load Mayors & Barter.';
    } finally {
      this.loading = false;
      this.render();
    }
  }

  private unlockedGoods(): TradableItemId[] {
    const thLv = getTownHallLevel(this.callbacks.getState());
    return ALL_TRADABLE_ITEMS.filter((g) => isGoodUnlockedForExchange(g, thLv));
  }

  private ensureValidComposerPair(): void {
    const unlocked = this.unlockedGoods();
    if (unlocked.length < 2) return;
    if (!unlocked.includes(this.offerGood)) this.offerGood = unlocked[0]!;
    if (!unlocked.includes(this.wantGood) || this.wantGood === this.offerGood) {
      this.wantGood = unlocked.find((g) => g !== this.offerGood) ?? unlocked[0]!;
    }
    const maxSteps = this.composerMaxSteps();
    this.stepCount = maxSteps <= 0 ? 0 : Math.max(1, Math.min(maxSteps, this.stepCount || 1));
  }

  private composerMaxSteps(): number {
    const state = this.callbacks.getState();
    if (this.offerGood === this.wantGood) return 0;
    const { offerStep } = exchangeStepForPair(this.offerGood, this.wantGood);
    const have = getItemCount(state.inventory, this.offerGood);
    return Math.max(0, Math.floor(have / offerStep));
  }

  private render(resetScroll = false): void {
    const acc = this.callbacks.getAccount();
    const thLv = getTownHallLevel(this.callbacks.getState());
    this.headMetaEl.innerHTML = acc
      ? `<span class="rpg-slots-pill">${esc(acc.mayorName)} · TH Lv.${thLv}</span>`
      : '';

    const totalMayors = this.mayorsData?.totalCount ?? 0;
    const onlineMayors = this.mayorsData?.onlineCount ?? 0;
    const openOfferCount = this.marketData?.offers.length ?? 0;
    const ownOfferCount = this.marketData?.ownOpenOffers.length ?? 0;
    const maxSlots = this.marketData?.maxOpenOffers ?? MAX_OPEN_EXCHANGE_OFFERS;
    const exchangeUnlocked = this.isExchangeUnlocked();

    const mayorsSub =
      onlineMayors > 0
        ? `${onlineMayors} online · ${totalMayors}`
        : totalMayors > 0
          ? `${totalMayors} mayor${totalMayors === 1 ? '' : 's'}`
          : 'Visit & pin';
    const globalSub = exchangeUnlocked
      ? `${openOfferCount} open`
      : `TH Lv.${EXCHANGE_UNLOCK_TH_LEVEL}`;
    const postSub = exchangeUnlocked
      ? `${ownOfferCount} / ${maxSlots} active`
      : `TH Lv.${EXCHANGE_UNLOCK_TH_LEVEL}`;

    const tabs: readonly {
      readonly id: ExchangeTab;
      readonly label: string;
      readonly sub: string;
      readonly ico: 'friends' | 'exchange' | 'plus';
      readonly locked?: boolean;
    }[] = [
      { id: 'mayors', label: 'Mayors', sub: mayorsSub, ico: 'friends' },
      {
        id: 'global',
        label: 'Barter Market',
        sub: globalSub,
        ico: 'exchange',
        locked: !exchangeUnlocked,
      },
      {
        id: 'post',
        label: 'Post Barter',
        sub: postSub,
        ico: 'plus',
        locked: !exchangeUnlocked,
      },
    ];
    this.tabsEl.innerHTML = tabs
      .map(
        (t) => `
        <button type="button" role="tab" class="ex-tab ${this.activeTab === t.id ? 'is-active' : ''} ${t.locked ? 'is-locked-tab' : ''}" data-extab="${t.id}" aria-selected="${this.activeTab === t.id}">
          <span class="ex-tab-ico" aria-hidden="true">${icon(t.locked ? 'lock' : t.ico)}</span>
          <span class="ex-tab-copy">
            <span class="ex-tab-label">${t.label}</span>
            <span class="ex-tab-sub">${esc(t.sub)}</span>
          </span>
        </button>`,
      )
      .join('');

    const refreshBtnHtml = `
      <button type="button" class="ex-refresh-btn" data-ex="refresh" ${this.loading || this.busyAction ? 'disabled' : ''}>
        ${icon('rotate')}<span>Refresh</span>
      </button>`;
    this.sidebarFootEl.innerHTML = exchangeUnlocked
      ? `
        <div class="ex-foot-meta">
          <span class="ex-foot-label">Open Offers</span>
          <strong class="ex-foot-val">${ownOfferCount} / ${maxSlots}</strong>
        </div>
        ${refreshBtnHtml}`
      : `
        <div class="ex-foot-locked">
          ${icon('lock')}<span>Barter unlocks at <strong>TH Lv.${EXCHANGE_UNLOCK_TH_LEVEL}</strong></span>
        </div>
        ${refreshBtnHtml}`;

    if (this.loading) {
      this.pickerSheetEl.classList.add('hidden');
      this.bodyEl.innerHTML = `
        <div class="ex-empty ex-loading-state">
          <span class="ex-empty-ico">${icon('exchange')}</span>
          <span>Loading Mayors &amp; Barter…</span>
        </div>`;
      this.bodyScrollFade.refresh();
      return;
    }

    const errBanner = this.errorMsg ? `<div class="auth-error">${esc(this.errorMsg)}</div>` : '';
    let content = '';
    switch (this.activeTab) {
      case 'mayors':
        content = this.renderMayorsTab();
        break;
      case 'global':
        content = this.renderGlobalTab();
        break;
      case 'post':
        content = this.renderPostTab();
        break;
    }
    const prevScroll = resetScroll ? 0 : this.bodyEl.scrollTop;
    this.bodyEl.innerHTML = `${errBanner}${content}`;
    if (resetScroll) {
      this.bodyEl.scrollTop = 0;
    } else if (prevScroll > 0) {
      this.bodyEl.scrollTop = prevScroll;
    }
    this.bodyScrollFade.refresh();
    this.renderPickerSheet();
  }

  private ownedRequestableQty(state: TownState, itemId: RequestableItemId): number {
    if (isRequestableItemSeed(itemId)) {
      return getSeedCount(state.seedPouch, itemId);
    }
    return getItemCount(state.inventory, itemId);
  }

  private renderPickerTrigger(opts: {
    readonly picker: PickerTarget;
    readonly itemId: RequestableItemId;
    readonly metaText: string;
    readonly starred?: boolean;
    readonly toneClass?: string;
    readonly extraClass?: string;
  }): string {
    const isOpen = this.openPickerTarget === opts.picker;
    const starBadge = opts.starred ? '<span class="ex-picker-star" aria-hidden="true">★</span>' : '';
    return `
      <button
        type="button"
        class="ex-picker-trigger ${opts.toneClass ?? ''} ${opts.extraClass ?? ''} ${isOpen ? 'is-open' : ''}"
        data-ex="open-picker"
        data-picker="${opts.picker}"
        aria-haspopup="listbox"
        aria-expanded="${isOpen}"
        ${this.busyAction ? 'disabled' : ''}
      >
        <span class="ex-picker-ico">${icon(requestableIconFor(opts.itemId))}</span>
        <span class="ex-picker-copy">
          <span class="ex-picker-name-row">${starBadge}<strong class="ex-picker-name">${esc(requestableItemDisplayName(opts.itemId))}</strong></span>
          <span class="ex-picker-meta">${esc(opts.metaText)}</span>
        </span>
        <span class="ex-picker-chev" aria-hidden="true">▾</span>
      </button>`;
  }

  private renderPickerSheet(): void {
    const target = this.openPickerTarget;
    if (!target || this.loading) {
      this.pickerSheetEl.classList.add('hidden');
      this.pickerSheetEl.innerHTML = '';
      return;
    }

    const state = this.callbacks.getState();
    const myTh = getTownHallLevel(state);

    let title = 'Choose Item';
    let allowSeeds = false;
    let items: RequestableItemId[] = [];
    let currentSelected: RequestableItemId = this.lookingForDraft;
    let requestedByMayor: RequestableItemId | null = null;
    let showTradePoints = false;

    if (target === 'looking-for' || target === 'looking-for-auto') {
      title = 'Choose Item to Request';
      allowSeeds = true;
      items = [...unlockedRequestableItemsForTownHall(myTh)];
      currentSelected =
        target === 'looking-for-auto'
          ? (this.mayorsData?.ownLookingFor?.itemId ?? this.lookingForDraft)
          : this.lookingForDraft;
    } else if (target === 'care-item') {
      const mayor = this.mayorsData?.mayors.find((m) => m.accountId === this.careExpandedMayorId);
      title = mayor ? `Choose Gift for ${mayor.mayorName}` : 'Choose Care Gift';
      allowSeeds = true;
      const sharedTh = mayor ? Math.min(myTh, mayor.townHallLevel) : myTh;
      items = [...unlockedRequestableItemsForTownHall(sharedTh)];
      requestedByMayor = mayor?.lookingFor?.itemId ?? null;
      currentSelected = this.careItemDraft;
      if (requestedByMayor) {
        items.sort((a, b) => {
          const aReq = a === requestedByMayor ? 0 : 1;
          const bReq = b === requestedByMayor ? 0 : 1;
          if (aReq !== bReq) return aReq - bReq;
          const aHave = this.ownedRequestableQty(state, a) > 0 ? 0 : 1;
          const bHave = this.ownedRequestableQty(state, b) > 0 ? 0 : 1;
          return aHave - bHave;
        });
      }
    } else if (target === 'offer') {
      title = 'Choose Item You Offer';
      items = [...this.unlockedGoods()];
      currentSelected = this.offerGood;
    } else if (target === 'want') {
      title = 'Choose Item You Want';
      items = this.unlockedGoods().filter((g) => g !== this.offerGood);
      currentSelected = this.wantGood;
      showTradePoints = true;
    }

    const availableCats: readonly { readonly id: PickerCategory; readonly label: string }[] = [
      { id: 'all', label: 'All' },
      { id: 'materials', label: 'Materials' },
      { id: 'goods', label: 'Goods' },
      { id: 'meals', label: 'Meals' },
      ...(allowSeeds && items.some((id) => isRequestableItemSeed(id))
        ? ([{ id: 'seeds', label: 'Seeds' }] as const)
        : []),
    ];
    if (!availableCats.some((c) => c.id === this.pickerCategory)) {
      this.pickerCategory = 'all';
    }

    const filteredItems =
      this.pickerCategory === 'all'
        ? items
        : items.filter((id) => classifyPickerCategory(id) === this.pickerCategory);

    const catsHtml = availableCats
      .map(
        (c) => `
        <button
          type="button"
          class="ex-picker-cat ${this.pickerCategory === c.id ? 'is-active' : ''}"
          data-ex="picker-cat"
          data-cat="${c.id}"
        >${c.label}</button>`,
      )
      .join('');

    const cardsHtml =
      filteredItems.length > 0
        ? filteredItems
            .map((id) => {
              const have = this.ownedRequestableQty(state, id);
              const isSelected = id === currentSelected;
              const isRequested = requestedByMayor === id;
              let subLabel = `Have ${fmtNum(have)}`;
              if (showTradePoints && !isRequestableItemSeed(id)) {
                const pts = ITEM_DEFINITIONS[id as StorableItemId].tradePoints;
                subLabel = `${pts} pts · Have ${fmtNum(have)}`;
              }
              const reqTag = isRequested
                ? '<span class="ex-picker-req-tag">★ Requested</span>'
                : '';
              return `
                <button
                  type="button"
                  role="option"
                  aria-selected="${isSelected}"
                  class="ex-picker-option ${isSelected ? 'is-selected' : ''} ${isRequested ? 'is-requested' : ''} ${have > 0 ? 'has-stock' : 'is-zero'}"
                  data-ex="pick-item"
                  data-item="${id}"
                >
                  <span class="ex-picker-opt-ico">${icon(requestableIconFor(id))}</span>
                  <span class="ex-picker-opt-body">
                    <span class="ex-picker-opt-top">
                      <strong class="ex-picker-opt-name">${esc(requestableItemDisplayName(id))}</strong>
                      ${reqTag}
                    </span>
                    <span class="ex-picker-opt-sub">${esc(subLabel)}</span>
                  </span>
                </button>`;
            })
            .join('')
        : '<div class="ex-empty">No unlocked items in this category yet.</div>';

    this.pickerSheetEl.innerHTML = `
      <div class="ex-picker-head">
        <strong class="ex-picker-title">${esc(title)}</strong>
        <button type="button" class="insp-btn insp-btn-ghost insp-xs-btn ex-picker-back" data-ex="close-picker">Done</button>
      </div>
      <div class="ex-picker-cats">${catsHtml}</div>
      <div class="ex-picker-grid-wrap ui-no-scrollbar scroll-fade-y" role="listbox" aria-label="${esc(title)}">
        <div class="ex-picker-grid">${cardsHtml}</div>
      </div>
    `;
    this.pickerSheetEl.classList.remove('hidden');

    const gridWrap = this.pickerSheetEl.querySelector<HTMLElement>('.ex-picker-grid-wrap');
    if (gridWrap) {
      updateScrollFadeClasses(gridWrap, 'y');
      if (typeof requestAnimationFrame === 'function') {
        requestAnimationFrame(() => updateScrollFadeClasses(gridWrap, 'y'));
      }
    }
  }

  private renderCareDrawerForMayor(mayor: MayorEntry): string {
    const state = this.callbacks.getState();
    const myTh = getTownHallLevel(state);
    const sharedItems = unlockedRequestableItemsForTownHall(
      Math.min(myTh, mayor.townHallLevel),
    );
    if (sharedItems.length === 0) return '';

    if (!sharedItems.includes(this.careItemDraft)) {
      const reqId = mayor.lookingFor?.itemId;
      if (reqId && sharedItems.includes(reqId)) {
        this.careItemDraft = reqId;
      } else {
        this.careItemDraft =
          sharedItems.find((id) => this.ownedRequestableQty(state, id) > 0) ??
          sharedItems[0]!;
      }
    }

    const capQty = maxNeighborCareQuantityForItem(
      this.careItemDraft,
      myTh,
      mayor.townHallLevel,
    );
    const haveQty = this.ownedRequestableQty(state, this.careItemDraft);
    const maxSend = Math.min(capQty, haveQty);
    const qty = maxSend <= 0 ? 0 : Math.max(1, Math.min(maxSend, this.careQtyDraft || maxSend));
    this.careQtyDraft = qty;

    const triggerHtml = this.renderPickerTrigger({
      picker: 'care-item',
      itemId: this.careItemDraft,
      metaText: `Have ${fmtNum(haveQty)} · Cap ${fmtNum(capQty)}/day`,
      starred: mayor.lookingFor?.itemId === this.careItemDraft,
      extraClass: 'ex-care-picker',
    });

    return `
      <div class="ex-care-drawer">
        <div class="ex-care-row">
          ${triggerHtml}
          <div class="ex-care-actions">
            <div class="ex-lot-stepper">
              <button type="button" class="mini-step-btn" data-ex="care-dec" ${this.busyAction || qty <= 1 ? 'disabled' : ''}>${icon('minus')}</button>
              <strong class="ex-lot-val">${fmtNum(qty)} / ${fmtNum(capQty)}</strong>
              <button type="button" class="mini-step-btn" data-ex="care-inc" ${this.busyAction || qty >= maxSend ? 'disabled' : ''}>${icon('plus')}</button>
              <button type="button" class="mini-max-btn" data-ex="care-max" ${this.busyAction || maxSend <= 0 ? 'disabled' : ''}>Max</button>
            </div>
            <button
              type="button"
              class="insp-btn insp-btn-confirm ex-sm-btn ex-care-send-btn"
              data-ex="send-care"
              data-id="${esc(mayor.accountId)}"
              ${this.busyAction || qty <= 0 ? 'disabled' : ''}
            >Send ${qty > 0 ? `+${fmtNum(qty)}` : 'Gift'}</button>
          </div>
        </div>
        <div class="ex-care-note">Neighbor's Thanks: warms Town Food &amp; grants +${NEIGHBOR_CARE_HELPER_BONUS_SEEDS} Wheat Seeds (1 gift/neighbor/day).</div>
      </div>`;
  }

  private renderMayorRow(mayor: MayorEntry, nowMs: number, canSendMoreToday: boolean): string {
    const state = this.callbacks.getState();
    const presenceText = formatPresenceLabel(mayor.isOnline, mayor.lastSeenAt, nowMs);
    const pinLabel = mayor.isPinned ? 'Unpin mayor' : 'Pin mayor';
    const req = mayor.lookingFor ?? null;
    const reqName = req ? requestableItemDisplayName(req.itemId) : '';
    const haveForReq = req ? this.ownedRequestableQty(state, req.itemId) : 0;
    const helped = Boolean(mayor.helpedToday);
    const isExpanded = !helped && this.careExpandedMayorId === mayor.accountId;

    const helpBtnHtml = helped
      ? `<span class="ex-helped-pill" title="Care package sent today">Helped ✓</span>`
      : `<button
          type="button"
          class="insp-btn ${req ? 'insp-btn-confirm' : 'insp-btn-ghost'} ex-sm-btn"
          data-ex="toggle-care"
          data-id="${esc(mayor.accountId)}"
          ${this.busyAction || !canSendMoreToday ? 'disabled' : ''}
        >${isExpanded ? 'Close' : req ? 'Help' : 'Gift'}</button>`;

    const requestRibbonHtml = req
      ? `
        <div class="ex-mayor-request-bar ${helped ? 'is-helped' : ''}">
          <span class="ex-looking-pill">
            ${icon(requestableIconFor(req.itemId))}
            <span>Looking for <strong>${esc(reqName)}</strong></span>
          </span>
          <span class="ex-req-stock ${haveForReq > 0 ? 'has-stock' : ''}">You have ${fmtNum(haveForReq)}</span>
        </div>`
      : '';

    return `
      <div class="ex-mayor-card ${mayor.isPinned ? 'is-pinned' : ''} ${req ? 'has-request' : ''} ${isExpanded ? 'is-care-open' : ''}">
        <div class="ex-friend-row ex-mayor-row ${mayor.isPinned ? 'is-pinned' : ''}">
          <div class="ex-mayor-main">
            <span class="ex-friend-avatar" aria-hidden="true">
              ${icon('townhall')}
              ${mayor.isOnline ? '<span class="ex-avatar-online-dot" title="Online"></span>' : ''}
            </span>
            <div class="ex-friend-info">
              <div class="ex-mayor-name-line">
                <strong class="ex-mayor-name">${esc(mayor.mayorName)}</strong>
                <span class="ex-th-pill">TH Lv.${mayor.townHallLevel}</span>
              </div>
              <div class="ex-mayor-sub-line">
                <span class="ex-presence ${mayor.isOnline ? 'is-online' : ''}">
                  <span class="ex-presence-dot" aria-hidden="true"></span>
                  <span>${esc(presenceText)}</span>
                </span>
              </div>
            </div>
            <div class="ex-friend-btns">
              <button
                type="button"
                class="insp-btn insp-btn-ghost ex-icon-sm ex-pin-btn ${mayor.isPinned ? 'is-pinned' : ''}"
                data-ex="toggle-pin"
                data-id="${esc(mayor.accountId)}"
                data-pinned="${mayor.isPinned ? '1' : '0'}"
                title="${pinLabel}"
                aria-label="${pinLabel}"
                aria-pressed="${mayor.isPinned ? 'true' : 'false'}"
                ${this.busyAction ? 'disabled' : ''}
              >${icon('pin')}</button>
              ${helpBtnHtml}
              <button
                type="button"
                class="insp-btn insp-btn-primary ex-sm-btn"
                data-ex="visit-mayor"
                data-id="${esc(mayor.accountId)}"
                ${this.busyAction ? 'disabled' : ''}
              >${icon('eye')}<span>Visit</span></button>
            </div>
          </div>
          ${requestRibbonHtml}
        </div>
        ${isExpanded ? this.renderCareDrawerForMayor(mayor) : ''}
      </div>`;
  }

  private renderLookingForBanner(): string {
    const state = this.callbacks.getState();
    const myTh = getTownHallLevel(state);
    const unlocked = unlockedRequestableItemsForTownHall(myTh);
    if (!unlocked.includes(this.lookingForDraft) && unlocked.length > 0) {
      this.lookingForDraft = unlocked[0]!;
    }
    const ownPin = this.mayorsData?.ownLookingFor ?? null;
    const sentToday = this.mayorsData?.dailyCareSentCount ?? 0;
    const limitToday = this.mayorsData?.dailyCareSendLimit ?? NEIGHBOR_CARE_DAILY_SEND_LIMIT;

    if (ownPin) {
      const ownHave = this.ownedRequestableQty(state, ownPin.itemId);
      const itemName = requestableItemDisplayName(ownPin.itemId);
      const justPinned = this.justPinnedItemName !== null;
      const confirmStripHtml = justPinned
        ? `
          <div class="ex-pin-confirm-strip" role="status">
            <span class="ex-pin-confirm-check" aria-hidden="true">✓</span>
            <span>Request posted! Neighbors can now send you <strong>${esc(itemName)}</strong>.</span>
          </div>`
        : '';
      return `
        <div class="ex-section ex-looking-banner is-pinned-active ${justPinned ? 'is-just-pinned' : ''}">
          <div class="ex-looking-head">
            <span class="ex-sec-title">
              ${icon('seed')}
              <span>Your Request</span>
              <span class="ex-live-badge" title="All mayors see this request on their board">✓ Live to All Mayors</span>
            </span>
            <span class="ex-sec-sub ex-gifts-sub">Gifts sent today: ${sentToday}/${limitToday}</span>
          </div>
          ${confirmStripHtml}
          <div class="ex-own-pin-row ex-own-pin-active">
            <div class="ex-own-pin-summary">
              <span class="ex-picker-ico is-own">${icon(requestableIconFor(ownPin.itemId))}</span>
              <div class="ex-own-pin-copy">
                <span class="ex-own-pin-title">Asking neighbors for <strong>${esc(itemName)}</strong></span>
                <span class="ex-own-pin-meta">Visible on every mayor's board · You have ${fmtNum(ownHave)}</span>
              </div>
            </div>
            <div class="ex-own-pin-btns">
              <button type="button" class="insp-btn insp-btn-ghost ex-sm-btn" data-ex="open-picker" data-picker="looking-for-auto" ${this.busyAction ? 'disabled' : ''}>Change ▾</button>
              <button type="button" class="insp-btn insp-btn-ghost ex-sm-btn" data-ex="clear-looking-for" ${this.busyAction ? 'disabled' : ''}>Clear</button>
            </div>
          </div>
        </div>`;
    }

    const draftHave = this.ownedRequestableQty(state, this.lookingForDraft);
    const triggerHtml = this.renderPickerTrigger({
      picker: 'looking-for',
      itemId: this.lookingForDraft,
      metaText: `Have ${fmtNum(draftHave)}`,
      extraClass: 'ex-looking-picker',
    });

    return `
      <div class="ex-section ex-looking-banner">
        <div class="ex-looking-head">
          <span class="ex-sec-title">${icon('seed')}<span>Looking For</span></span>
          <span class="ex-sec-sub ex-gifts-sub">Gifts sent today: ${sentToday}/${limitToday}</span>
        </div>
        <div class="ex-looking-controls">
          ${triggerHtml}
          <button type="button" class="insp-btn insp-btn-primary ex-sm-btn ex-ask-submit-btn" data-ex="save-looking-for" ${this.busyAction ? 'disabled' : ''}>
            Ask Neighbors
          </button>
        </div>
      </div>`;
  }

  private isActivityHighlighted(item: SocialActivityItem): boolean {
    return item.isUnread || this.highlightedUnreadIds.has(item.id);
  }

  private renderRecentActivitySection(
    items: readonly SocialActivityItem[],
    nowMs: number,
    title: string,
  ): string {
    if (items.length === 0) return '';
    const visible = items.slice(0, 4);
    const unreadInList = visible.filter((x) => this.isActivityHighlighted(x)).length;
    const rowsHtml = visible
      .map((entry) => {
        const isNew = this.isActivityHighlighted(entry);
        const itemLabel = requestableItemDisplayName(entry.itemId);
        const ago = formatRelativeAgo(entry.createdAt, nowMs);
        const newPill = isNew ? '<span class="ex-activity-new">NEW</span>' : '';
        let headline = '';
        let detail = '';
        if (entry.kind === 'CARE_GIFT_RECEIVED') {
          headline = `<strong>${esc(entry.actorMayorName)}</strong> sent you a Care Package`;
          detail = `+${fmtNum(entry.quantity)} ${esc(itemLabel)} added to storage`;
        } else {
          const givenLabel = entry.givenItemId
            ? ITEM_DEFINITIONS[entry.givenItemId].displayName
            : '';
          const partialNote = entry.kind === 'BARTER_PARTIAL_FILL' ? ' (partial fill)' : '';
          headline = `<strong>${esc(entry.actorMayorName)}</strong> ${
            entry.kind === 'BARTER_PARTIAL_FILL' ? 'filled part of your barter' : 'accepted your barter'
          }`;
          detail =
            entry.givenQuantity && givenLabel
              ? `+${fmtNum(entry.quantity)} ${esc(itemLabel)} for ${fmtNum(entry.givenQuantity)} ${esc(givenLabel)}${partialNote}`
              : `+${fmtNum(entry.quantity)} ${esc(itemLabel)} added to storage${partialNote}`;
        }
        return `
          <div class="ex-activity-row ${isNew ? 'is-unread' : ''} kind-${entry.kind === 'CARE_GIFT_RECEIVED' ? 'care' : 'barter'}">
            <span class="ex-picker-ico ex-activity-ico">${icon(requestableIconFor(entry.itemId))}</span>
            <div class="ex-activity-copy">
              <div class="ex-activity-top">
                ${newPill}
                <span class="ex-activity-headline">${headline}</span>
              </div>
              <span class="ex-activity-detail">${detail}</span>
            </div>
            <span class="ex-activity-time">${esc(ago)}</span>
          </div>`;
      })
      .join('');

    const headerBadge =
      unreadInList > 0
        ? `<span class="ex-activity-unread-pill">${unreadInList} new</span>`
        : `<span class="ex-sec-count">${visible.length}</span>`;

    return `
      <div class="ex-section ex-activity-section ${unreadInList > 0 ? 'has-unread' : ''}">
        <div class="ex-sec-title">
          ${icon('exchange')}
          <span>${esc(title)}</span>
          ${headerBadge}
        </div>
        <div class="ex-activity-list">${rowsHtml}</div>
      </div>`;
  }

  private renderMayorsTab(): string {
    const data = this.mayorsData;
    const nowMs = data?.serverNowMs ?? Date.now();
    const allMayors = data?.mayors ?? [];
    const activity = data?.recentSocialActivity ?? [];
    const hasUnreadActivity = activity.some((x) => this.isActivityHighlighted(x));
    const activityHtml = this.renderRecentActivitySection(
      activity,
      nowMs,
      'Recent Gifts & Trades',
    );
    const sentToday = data?.dailyCareSentCount ?? 0;
    const limitToday = data?.dailyCareSendLimit ?? NEIGHBOR_CARE_DAILY_SEND_LIMIT;
    const canSendMoreToday = sentToday < limitToday;
    const filter = this.mayorFilterDraft.trim().toLowerCase();
    const filtered = filter
      ? allMayors.filter((m) => m.mayorName.toLowerCase().includes(filter))
      : allMayors;

    const pinnedMayors = filtered.filter((m) => m.isPinned);
    const otherMayors = filtered.filter((m) => !m.isPinned);

    const pinnedSectionHtml =
      pinnedMayors.length > 0
        ? `
          <div class="ex-section">
            <div class="ex-sec-title">${icon('pin')}<span>Pinned Mayors</span><span class="ex-sec-count">${pinnedMayors.length}</span></div>
            <div class="ex-list">
              ${pinnedMayors.map((m) => this.renderMayorRow(m, nowMs, canSendMoreToday)).join('')}
            </div>
          </div>`
        : '';

    let allListHtml: string;
    if (allMayors.length === 0) {
      allListHtml =
        '<div class="ex-empty">No other mayors have settled on the frontier yet. Once others join, you can pin and visit their towns here!</div>';
    } else if (otherMayors.length === 0 && pinnedMayors.length === 0) {
      allListHtml = `<div class="ex-empty">No mayors match "${esc(this.mayorFilterDraft.trim())}".</div>`;
    } else if (otherMayors.length === 0) {
      allListHtml =
        '<div class="ex-empty">Every matching mayor is pinned above.</div>';
    } else {
      allListHtml = otherMayors.map((m) => this.renderMayorRow(m, nowMs, canSendMoreToday)).join('');
    }

    const otherCountLabel =
      pinnedMayors.length > 0 ? 'Other Mayors' : 'All Mayors';

    return `
      ${hasUnreadActivity ? activityHtml : ''}
      ${this.renderLookingForBanner()}
      ${!hasUnreadActivity ? activityHtml : ''}
      <div class="ex-search-wrap">
        <input
          type="search"
          class="ex-search-input"
          data-exfilter="mayors"
          value="${esc(this.mayorFilterDraft)}"
          placeholder="Search mayors…"
          maxlength="${MAYOR_NAME_MAX_LENGTH}"
          autocorrect="off"
          spellcheck="false"
          autocapitalize="off"
          aria-label="Filter mayors by name"
        />
      </div>
      ${pinnedSectionHtml}
      <div class="ex-section">
        <div class="ex-sec-title">
          ${icon('friends')}
          <span>${otherCountLabel}</span>
          <span class="ex-sec-count">${otherMayors.length}</span>
        </div>
        <div class="ex-list">${allListHtml}</div>
      </div>`;
  }

  private renderOfferRow(offer: TradeOfferDto, serverNowMs: number): string {
    const state = this.callbacks.getState();
    const thLv = getTownHallLevel(state);
    const caps = calculateCoreMaterialCaps(state);
    const slotCap = calculateRpgInventorySlotCap(state);
    const haveWant = getItemCount(state.inventory, offer.wantGood);

    const { offerStep, wantStep } = exchangeStepForPair(offer.offerGood, offer.wantGood);
    const totalLots = Math.max(1, Math.floor(offer.offerQty / offerStep));
    const affordableLots = Math.floor(haveWant / wantStep);

    let maxStorableLots = totalLots;
    if (isCoreMaterialId(offer.offerGood)) {
      const curHave = getItemCount(state.inventory, offer.offerGood);
      const freeCap = Math.max(0, caps[offer.offerGood] - curHave);
      maxStorableLots = Math.min(totalLots, Math.floor(freeCap / offerStep));
    } else {
      const freeBag = maxAddableToRpgInventory(
        state.seedPouch,
        state.inventory,
        thLv,
        { kind: 'item', itemId: offer.offerGood },
        { explicitSlotCap: slotCap },
      );
      maxStorableLots = Math.min(totalLots, Math.floor(freeBag / offerStep));
    }

    const maxFillableLots = offer.isOwnOffer
      ? totalLots
      : Math.min(totalLots, affordableLots, Math.max(1, maxStorableLots));
    const savedLots = this.partialFillLots.get(offer.id);
    const defaultLots =
      maxFillableLots >= 1 ? maxFillableLots : totalLots;
    const chosenLots = offer.isOwnOffer
      ? totalLots
      : Math.max(1, Math.min(totalLots, savedLots ?? defaultLots));
    if (!offer.isOwnOffer && totalLots > 1) {
      this.partialFillLots.set(offer.id, chosenLots);
    }

    const fillOfferQty = offer.isOwnOffer ? offer.offerQty : chosenLots * offerStep;
    const fillWantQty = offer.isOwnOffer ? offer.wantQty : chosenLots * wantStep;
    const canAfford = haveWant >= fillWantQty;

    const offerDef = ITEM_DEFINITIONS[offer.offerGood];
    const wantDef = ITEM_DEFINITIONS[offer.wantGood];
    const afterDeduct = canAfford
      ? subtractItemBag(state.inventory, { [offer.wantGood]: fillWantQty })
      : state.inventory;
    let hasStorageSpace = false;
    let bagBlocked = false;
    if (isCoreMaterialId(offer.offerGood)) {
      const curHave = getItemCount(afterDeduct, offer.offerGood);
      hasStorageSpace = curHave + fillOfferQty <= caps[offer.offerGood];
    } else {
      hasStorageSpace =
        maxAddableToRpgInventory(
          state.seedPouch,
          afterDeduct,
          thLv,
          { kind: 'item', itemId: offer.offerGood },
          { explicitSlotCap: slotCap },
        ) >= fillOfferQty;
      bagBlocked = !hasStorageSpace;
    }

    const remainSec = Math.max(0, Math.floor((offer.expiresAt - serverNowMs) / 1000));
    const sellerPresence = formatPresenceShort(
      offer.sellerIsOnline,
      offer.sellerLastSeenAt,
      serverNowMs,
    );

    const isPartial = !offer.isOwnOffer && fillOfferQty < offer.offerQty;
    let acceptLabel = isPartial ? `Fill +${fmtNum(fillOfferQty)}` : 'Accept';
    if (!canAfford) acceptLabel = `Need ${fmtNum(fillWantQty)}`;
    else if (bagBlocked) acceptLabel = 'Bag full';
    else if (!hasStorageSpace) acceptLabel = 'Storage full';

    const partialControlsHtml =
      !offer.isOwnOffer && totalLots > 1
        ? `
          <div class="ex-lot-stepper" title="Fill any fraction of this barter offer">
            <button type="button" class="mini-step-btn" data-ex="offer-lot-dec" data-id="${esc(offer.id)}" ${this.busyAction || chosenLots <= 1 ? 'disabled' : ''}>${icon('minus')}</button>
            <span class="ex-lot-val">${fmtNum(fillOfferQty)}/${fmtNum(offer.offerQty)}</span>
            <button type="button" class="mini-step-btn" data-ex="offer-lot-inc" data-id="${esc(offer.id)}" ${this.busyAction || chosenLots >= totalLots ? 'disabled' : ''}>${icon('plus')}</button>
            <button type="button" class="mini-max-btn" data-ex="offer-lot-all" data-id="${esc(offer.id)}" ${this.busyAction || chosenLots === totalLots ? 'disabled' : ''}>All</button>
          </div>`
        : '';

    return `
      <div class="ex-offer-row ${offer.isOwnOffer ? 'is-own' : ''}">
        <div class="ex-trade-pair">
          <span class="ex-good-pill is-receive">${icon(itemIconFor(offer.offerGood))}<strong>+${fmtNum(fillOfferQty)}</strong> <span>${esc(offerDef.displayName)}</span>${isPartial ? `<em class="ex-of-total">/${fmtNum(offer.offerQty)}</em>` : ''}</span>
          <span class="ex-pair-arrow">for</span>
          <span class="ex-good-pill ${!offer.isOwnOffer && !canAfford ? 'is-short' : ''}">${icon(itemIconFor(offer.wantGood))}<strong>${fmtNum(fillWantQty)}</strong> <span>${esc(wantDef.displayName)}</span></span>
        </div>
        <div class="ex-offer-foot">
          <div class="ex-offer-meta">
            <span class="ex-presence-dot ${offer.sellerIsOnline ? 'is-online' : ''}" title="${esc(sellerPresence)}"></span>
            <span class="ex-offer-seller">${esc(offer.sellerMayorName)}</span>
            <span class="ex-meta-dot">·</span>
            <span>TH${offer.sellerTownHallLevel}</span>
            <span class="ex-meta-dot">·</span>
            <span>${esc(sellerPresence)}</span>
            <span class="ex-meta-dot">·</span>
            <span>${formatDurationCompact(remainSec)}</span>
          </div>
          <div class="ex-offer-actions">
            ${partialControlsHtml}
            ${
              offer.isOwnOffer
                ? `<button type="button" class="insp-btn insp-btn-ghost is-danger ex-act-btn" data-ex="cancel-offer" data-id="${esc(offer.id)}" ${this.busyAction ? 'disabled' : ''}>Cancel</button>`
                : `<button type="button" class="insp-btn insp-btn-confirm ex-act-btn" data-ex="accept-offer" data-id="${esc(offer.id)}" data-offer-qty="${fillOfferQty}" ${this.busyAction || !canAfford || !hasStorageSpace ? 'disabled' : ''}>${acceptLabel}</button>`
            }
          </div>
        </div>
      </div>`;
  }

  private renderGlobalTab(): string {
    if (!this.isExchangeUnlocked()) {
      return `
        <div class="ex-locked-panel">
          <span class="ex-empty-ico">${icon('lock')}</span>
          <strong class="rpg-empty-title">Barter Market Locked</strong>
          <p class="rpg-empty-sub">Upgrade your Town Hall to <strong>Lv.${EXCHANGE_UNLOCK_TH_LEVEL}</strong> to browse and accept barter offers.</p>
        </div>`;
    }
    const g = this.marketData;
    const thLv = getTownHallLevel(this.callbacks.getState());
    const nowMs = g?.serverNowMs ?? Date.now();
    const openOffers = g?.offers ?? [];
    const ownOffers = g?.ownOpenOffers ?? [];
    const maxSlots = g?.maxOpenOffers ?? MAX_OPEN_EXCHANGE_OFFERS;

    const boardHtml =
      openOffers.length > 0
        ? openOffers.map((o) => this.renderOfferRow(o, nowMs)).join('')
        : '<div class="ex-empty">No open barter offers right now — post one from the Post Barter tab!</div>';

    const ownHtml =
      ownOffers.length > 0
        ? ownOffers.map((o) => this.renderOfferRow(o, nowMs)).join('')
        : '<div class="ex-empty">You have no active open barter offers.</div>';

    const rawActivity =
      g?.recentSocialActivity ?? this.mayorsData?.recentSocialActivity ?? [];
    const barterActivity = rawActivity.filter(
      (x) => x.kind === 'BARTER_ACCEPTED' || x.kind === 'BARTER_PARTIAL_FILL',
    );
    const hasUnreadBarter = barterActivity.some((x) => this.isActivityHighlighted(x));
    const barterActivityHtml = this.renderRecentActivitySection(
      barterActivity,
      nowMs,
      'Recent Barter Fills',
    );

    return `
      ${hasUnreadBarter ? barterActivityHtml : ''}
      <div class="ex-section">
        <div class="ex-sec-title">${icon('exchange')}<span>Open Market</span><span class="ex-sec-sub">≤ TH Lv.${thLv}</span><span class="ex-sec-count">${openOffers.length}</span></div>
        <div class="ex-list">${boardHtml}</div>
      </div>
      ${!hasUnreadBarter ? barterActivityHtml : ''}
      <div class="ex-section">
        <div class="ex-sec-title"><span>Your Open Barters</span><span class="ex-sec-count">${ownOffers.length}/${maxSlots}</span></div>
        <div class="ex-list">${ownHtml}</div>
      </div>`;
  }

  private renderPostTab(): string {
    if (!this.isExchangeUnlocked()) {
      return `
        <div class="ex-locked-panel">
          <span class="ex-empty-ico">${icon('lock')}</span>
          <strong class="rpg-empty-title">Post Barter Locked</strong>
          <p class="rpg-empty-sub">Upgrade your Town Hall to <strong>Lv.${EXCHANGE_UNLOCK_TH_LEVEL}</strong> to list your surplus goods for barter.</p>
        </div>`;
    }
    const state = this.callbacks.getState();
    const ownCount = this.marketData?.ownOpenOffers.length ?? 0;
    const maxSlots = this.marketData?.maxOpenOffers ?? MAX_OPEN_EXCHANGE_OFFERS;

    const { offerStep, wantStep } = exchangeStepForPair(this.offerGood, this.wantGood);
    const maxSteps = this.composerMaxSteps();
    const steps = Math.max(0, Math.min(maxSteps, this.stepCount));
    this.stepCount = steps;

    const offerQty = steps * offerStep;
    const wantQty = steps * wantStep;
    const slotsFull = ownCount >= maxSlots;

    const offerHave = getItemCount(state.inventory, this.offerGood);
    const wantHave = getItemCount(state.inventory, this.wantGood);
    const wantPts = ITEM_DEFINITIONS[this.wantGood].tradePoints;

    const offerTriggerHtml = this.renderPickerTrigger({
      picker: 'offer',
      itemId: this.offerGood,
      metaText: `Have ${fmtNum(offerHave)}`,
    });
    const wantTriggerHtml = this.renderPickerTrigger({
      picker: 'want',
      itemId: this.wantGood,
      metaText: `${wantPts} pts · Have ${fmtNum(wantHave)}`,
      toneClass: 'is-receive',
    });

    return `
      <div class="ex-composer">
        <div class="ex-select-stack ex-composer-grid">
          <div class="ex-select-field">
            <span class="ex-sec-title">You Offer <span class="ex-sec-sub">Escrowed</span></span>
            ${offerTriggerHtml}
          </div>
          <div class="ex-select-field">
            <span class="ex-sec-title">You Want <span class="ex-sec-sub">Direct to Storage</span></span>
            ${wantTriggerHtml}
          </div>
        </div>

        <div class="ex-ratio-box">
          <div class="ex-ratio-head">
            <span>Ratio: <strong>${offerStep} ${esc(ITEM_DEFINITIONS[this.offerGood].displayName)} ↔ ${wantStep} ${esc(ITEM_DEFINITIONS[this.wantGood].displayName)}</strong></span>
          </div>
          <div class="slider-top">
            <button type="button" class="mini-step-btn" data-ex="step-dec" ${steps <= 0 ? 'disabled' : ''}>${icon('minus')}</button>
            <input type="range" class="tf-slider" data-exslider="steps" min="0" max="${maxSteps}" step="1" value="${steps}" ${maxSteps <= 0 ? 'disabled' : ''} />
            <button type="button" class="mini-step-btn" data-ex="step-inc" ${steps >= maxSteps ? 'disabled' : ''}>${icon('plus')}</button>
            <button type="button" class="mini-max-btn" data-ex="step-max" ${maxSteps <= 0 ? 'disabled' : ''}>Max</button>
          </div>
          <div class="ex-preview-bar">
            <span class="ex-good-pill">${icon(itemIconFor(this.offerGood))}Send <strong data-ex-send>${fmtNum(offerQty)}</strong> ${esc(ITEM_DEFINITIONS[this.offerGood].displayName)}</span>
            <span class="slider-arrow">↔</span>
            <span class="ex-good-pill is-receive">${icon(itemIconFor(this.wantGood))}Get <strong data-ex-recv>${fmtNum(wantQty)}</strong> ${esc(ITEM_DEFINITIONS[this.wantGood].displayName)}</span>
          </div>
        </div>

        <button type="button" class="insp-btn insp-btn-primary ex-post-submit" data-ex="post-submit" data-ex-postbtn ${this.busyAction || steps <= 0 || slotsFull ? 'disabled' : ''}>
          ${icon('exchange')}<span>${slotsFull ? `Offer Limit Reached (${ownCount}/${maxSlots})` : 'Post Barter Offer'}</span>
        </button>
      </div>`;
  }

  private updateComposerSliderDom(nextSteps: number): void {
    const maxSteps = this.composerMaxSteps();
    const steps = Math.max(0, Math.min(maxSteps, Math.floor(nextSteps)));
    this.stepCount = steps;
    const { offerStep, wantStep } = exchangeStepForPair(this.offerGood, this.wantGood);
    const offerQty = steps * offerStep;
    const wantQty = steps * wantStep;

    const slider = this.bodyEl.querySelector<HTMLInputElement>('[data-exslider="steps"]');
    if (slider && Number(slider.value) !== steps) slider.value = String(steps);
    const sendEl = this.bodyEl.querySelector('[data-ex-send]');
    if (sendEl) sendEl.textContent = fmtNum(offerQty);
    const recvEl = this.bodyEl.querySelector('[data-ex-recv]');
    if (recvEl) recvEl.textContent = fmtNum(wantQty);
    const dec = this.bodyEl.querySelector<HTMLButtonElement>('[data-ex="step-dec"]');
    if (dec) dec.disabled = steps <= 0;
    const inc = this.bodyEl.querySelector<HTMLButtonElement>('[data-ex="step-inc"]');
    if (inc) inc.disabled = steps >= maxSteps;
    const ownCount = this.marketData?.ownOpenOffers.length ?? 0;
    const maxSlots = this.marketData?.maxOpenOffers ?? MAX_OPEN_EXCHANGE_OFFERS;
    const submit = this.bodyEl.querySelector<HTMLButtonElement>('[data-ex-postbtn]');
    if (submit) submit.disabled = this.busyAction || steps <= 0 || ownCount >= maxSlots;
  }

  private handleInput(e: Event): void {
    const t = e.target as HTMLInputElement;
    if (t.dataset.exslider === 'steps') {
      this.updateComposerSliderDom(Number(t.value));
    } else if (t.dataset.exfilter === 'mayors') {
      this.mayorFilterDraft = t.value;
      this.renderPreservingFilterFocus();
    }
  }

  private currentExpandedMayorMaxCareQty(): { readonly capQty: number; readonly maxSend: number } {
    const mayor = this.mayorsData?.mayors.find((m) => m.accountId === this.careExpandedMayorId);
    if (!mayor) return { capQty: 0, maxSend: 0 };
    const state = this.callbacks.getState();
    const myTh = getTownHallLevel(state);
    const capQty = maxNeighborCareQuantityForItem(
      this.careItemDraft,
      myTh,
      mayor.townHallLevel,
    );
    const haveQty = this.ownedRequestableQty(state, this.careItemDraft);
    return { capQty, maxSend: Math.min(capQty, haveQty) };
  }

  private adjustOfferLots(offerId: string, deltaOrAll: number | 'all'): void {
    const offer = this.marketData?.offers.find((o) => o.id === offerId);
    if (!offer) return;
    const { offerStep } = exchangeStepForPair(offer.offerGood, offer.wantGood);
    const totalLots = Math.max(1, Math.floor(offer.offerQty / offerStep));
    const current = this.partialFillLots.get(offerId) ?? totalLots;
    const next =
      deltaOrAll === 'all'
        ? totalLots
        : Math.max(1, Math.min(totalLots, current + deltaOrAll));
    this.partialFillLots.set(offerId, next);
    this.render();
  }

  private async handlePickedItem(pickedId: RequestableItemId): Promise<void> {
    const target = this.openPickerTarget;
    this.openPickerTarget = null;
    if (!target) return;

    if (target === 'looking-for') {
      this.lookingForDraft = pickedId;
      this.render();
      return;
    }
    if (target === 'looking-for-auto') {
      this.lookingForDraft = pickedId;
      if (this.busyAction) {
        this.render();
        return;
      }
      this.busyAction = true;
      this.errorMsg = '';
      this.render();
      try {
        const resp = await this.callbacks.api.setLookingFor(pickedId);
        if (this.mayorsData) {
          this.mayorsData = {
            ...this.mayorsData,
            ownLookingFor: resp.lookingFor,
            serverNowMs: resp.serverNowMs,
          };
        }
        this.flashJustPinned(pickedId);
        this.callbacks.onToast(resp.message, 'success');
        void this.refreshSilently();
      } catch (err) {
        this.errorMsg = err instanceof Error ? err.message : 'Action failed.';
      } finally {
        this.busyAction = false;
        this.render();
      }
      return;
    }
    if (target === 'care-item') {
      this.careItemDraft = pickedId;
      this.careQtyDraft = 0;
      this.render();
      return;
    }
    if (target === 'offer') {
      this.offerGood = pickedId as TradableItemId;
      if (this.wantGood === this.offerGood) {
        const unlocked = this.unlockedGoods();
        this.wantGood = unlocked.find((g) => g !== this.offerGood) ?? this.wantGood;
      }
      this.stepCount = 1;
      this.ensureValidComposerPair();
      this.render();
      return;
    }
    if (target === 'want') {
      this.wantGood = pickedId as TradableItemId;
      this.stepCount = 1;
      this.ensureValidComposerPair();
      this.render();
    }
  }

  private async handleClick(e: MouseEvent): Promise<void> {
    const t = e.target as HTMLElement;
    if (t === this.el) {
      this.hide();
      return;
    }

    const tabBtn = t.closest<HTMLElement>('[data-extab]');
    if (tabBtn) {
      const nextTab = tabBtn.dataset.extab as ExchangeTab;
      const switched = nextTab !== this.activeTab;
      this.activeTab = nextTab;
      this.openPickerTarget = null;
      if (switched) {
        this.clearJustPinnedBanner();
      }
      this.errorMsg = '';
      this.ensureValidComposerPair();
      this.render(switched);
      return;
    }

    const actBtn = t.closest<HTMLElement>('[data-ex]');
    if (!actBtn || (actBtn as HTMLButtonElement).disabled) return;
    const act = actBtn.dataset.ex;

    if (act === 'close-modal') {
      this.hide();
      return;
    }
    if (act === 'open-picker' && actBtn.dataset.picker) {
      const nextPicker = actBtn.dataset.picker as PickerTarget;
      if (this.openPickerTarget === nextPicker) {
        this.openPickerTarget = null;
      } else {
        this.openPickerTarget = nextPicker;
        this.pickerCategory = 'all';
      }
      this.render();
      return;
    }
    if (act === 'close-picker') {
      this.closePicker();
      return;
    }
    if (act === 'picker-cat' && actBtn.dataset.cat) {
      this.pickerCategory = actBtn.dataset.cat as PickerCategory;
      this.renderPickerSheet();
      return;
    }
    if (act === 'pick-item' && actBtn.dataset.item) {
      await this.handlePickedItem(actBtn.dataset.item as RequestableItemId);
      return;
    }
    if (act === 'step-dec') {
      this.updateComposerSliderDom(this.stepCount - 1);
      return;
    }
    if (act === 'step-inc') {
      this.updateComposerSliderDom(this.stepCount + 1);
      return;
    }
    if (act === 'step-max') {
      this.updateComposerSliderDom(this.composerMaxSteps());
      return;
    }
    if (act === 'toggle-care' && actBtn.dataset.id) {
      const mayorId = actBtn.dataset.id;
      const opening = this.careExpandedMayorId !== mayorId;
      if (!opening) {
        this.careExpandedMayorId = null;
      } else {
        this.careExpandedMayorId = mayorId;
        const mayor = this.mayorsData?.mayors.find((x) => x.accountId === mayorId);
        if (mayor?.lookingFor?.itemId) {
          this.careItemDraft = mayor.lookingFor.itemId;
        }
        this.careQtyDraft = 0;
      }
      this.openPickerTarget = null;
      this.errorMsg = '';
      this.render();
      if (opening && typeof requestAnimationFrame === 'function') {
        requestAnimationFrame(() => {
          this.bodyEl
            .querySelector<HTMLElement>('.ex-care-drawer')
            ?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        });
      }
      return;
    }
    if (act === 'care-dec') {
      this.careQtyDraft = Math.max(1, this.careQtyDraft - 1);
      this.render();
      return;
    }
    if (act === 'care-inc') {
      const { maxSend } = this.currentExpandedMayorMaxCareQty();
      this.careQtyDraft = Math.min(maxSend, Math.max(1, this.careQtyDraft + 1));
      this.render();
      return;
    }
    if (act === 'care-max') {
      const { maxSend } = this.currentExpandedMayorMaxCareQty();
      this.careQtyDraft = maxSend;
      this.render();
      return;
    }
    if (act === 'offer-lot-dec' && actBtn.dataset.id) {
      this.adjustOfferLots(actBtn.dataset.id, -1);
      return;
    }
    if (act === 'offer-lot-inc' && actBtn.dataset.id) {
      this.adjustOfferLots(actBtn.dataset.id, 1);
      return;
    }
    if (act === 'offer-lot-all' && actBtn.dataset.id) {
      this.adjustOfferLots(actBtn.dataset.id, 'all');
      return;
    }
    if (act === 'refresh') {
      this.openPickerTarget = null;
      await this.refreshAllData();
      return;
    }
    if (act === 'visit-mayor' && actBtn.dataset.id) {
      const mayor = this.mayorsData?.mayors.find((x) => x.accountId === actBtn.dataset.id);
      if (mayor) {
        this.hide();
        await this.callbacks.onVisitMayor(mayor);
      }
      return;
    }

    if (this.busyAction) return;
    this.busyAction = true;
    this.errorMsg = '';
    this.render();

    try {
      if (act === 'toggle-pin' && actBtn.dataset.id) {
        const accountId = actBtn.dataset.id;
        const nextPinned = actBtn.dataset.pinned !== '1';
        const resp = await this.callbacks.api.setMayorPin({ accountId, pinned: nextPinned });
        if (this.mayorsData) {
          this.mayorsData = {
            ...this.mayorsData,
            mayors: this.mayorsData.mayors.map((m) =>
              m.accountId === accountId
                ? { ...m, isPinned: resp.isPinned, pinnedAt: resp.pinnedAt }
                : m,
            ),
          };
        }
        this.callbacks.onToast(resp.message, 'info');
        void this.refreshSilently();
      } else if (act === 'save-looking-for') {
        const chosenId = this.lookingForDraft;
        const resp = await this.callbacks.api.setLookingFor(chosenId);
        if (this.mayorsData) {
          this.mayorsData = {
            ...this.mayorsData,
            ownLookingFor: resp.lookingFor,
            serverNowMs: resp.serverNowMs,
          };
        }
        this.flashJustPinned(chosenId);
        this.callbacks.onToast(resp.message, 'success');
        void this.refreshSilently();
      } else if (act === 'clear-looking-for') {
        const resp = await this.callbacks.api.setLookingFor(null);
        this.clearJustPinnedBanner();
        if (this.mayorsData) {
          this.mayorsData = {
            ...this.mayorsData,
            ownLookingFor: null,
            serverNowMs: resp.serverNowMs,
          };
        }
        this.callbacks.onToast(resp.message, 'info');
        void this.refreshSilently();
      } else if (act === 'send-care' && actBtn.dataset.id) {
        const resp = await this.callbacks.api.sendNeighborCare(actBtn.dataset.id, {
          itemId: this.careItemDraft,
          quantity: this.careQtyDraft,
        });
        this.careExpandedMayorId = null;
        this.callbacks.onTownReconciled(resp.town);
        this.callbacks.onToast(resp.message, 'success');
        await this.refreshAllData();
      } else if (act === 'post-submit') {
        const { offerStep, wantStep } = exchangeStepForPair(this.offerGood, this.wantGood);
        const payload: CreateTradeOfferRequest = {
          offerGood: this.offerGood,
          offerQty: this.stepCount * offerStep,
          wantGood: this.wantGood,
          wantQty: this.stepCount * wantStep,
        };
        const resp = await this.callbacks.api.createExchangeOffer(payload);
        this.callbacks.onTownReconciled(resp.town);
        this.callbacks.onToast(
          `Posted ${fmtNum(payload.offerQty)} ${ITEM_DEFINITIONS[this.offerGood].displayName} ↔ ${fmtNum(payload.wantQty ?? 0)} ${ITEM_DEFINITIONS[this.wantGood].displayName}!`,
          'success',
        );
        this.activeTab = 'global';
        await this.refreshAllData();
      } else if (act === 'accept-offer' && actBtn.dataset.id) {
        const reqOfferQty = actBtn.dataset.offerQty ? Number(actBtn.dataset.offerQty) : undefined;
        const resp = await this.callbacks.api.acceptExchangeOffer(actBtn.dataset.id, reqOfferQty);
        this.partialFillLots.delete(actBtn.dataset.id);
        this.callbacks.onTownReconciled(resp.town);
        this.callbacks.onToast(resp.town.message ?? 'Barter completed!', 'success');
        await this.refreshAllData();
      } else if (act === 'cancel-offer' && actBtn.dataset.id) {
        const resp = await this.callbacks.api.cancelExchangeOffer(actBtn.dataset.id);
        this.partialFillLots.delete(actBtn.dataset.id);
        this.callbacks.onTownReconciled(resp.town);
        this.callbacks.onToast(resp.town.message ?? 'Offer cancelled.', 'info');
        await this.refreshAllData();
      }
    } catch (err) {
      this.errorMsg = err instanceof Error ? err.message : 'Action failed.';
    } finally {
      this.busyAction = false;
      this.render();
    }
  }
}
