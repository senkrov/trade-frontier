import {
  ALL_CORE_MATERIAL_IDS,
  BUILDING_DEFINITIONS,
  CHARTER_UNLOCK_TH_LEVEL,
  FARM_WATER_BUCKET_AMOUNT,
  GROUND_OBSTACLE_SPECS,
  ITEM_DEFINITIONS,
  LIVESTOCK_SPECS,
  MAX_MERCHANT_BATCHES_PER_DAY,
  MERCHANT_SKIP_PAGE_OFFER_ID,
  PATH_DEFINITIONS,
  POND_FISHING_UNLOCK_TH_LEVEL,
  POND_FISH_REGEN_SECONDS,
  POND_MAX_FISH,
  SEED_DEFINITIONS,
  TREE_STAGE_SPECS,
  WORKSHOP_MAX_QUEUE_SLOTS,
  WORKSHOP_RECIPES,
  barnInventorySlotBonusForLevel,
  buildCostFor,
  buildingConstructionProgress,
  buildingMaxLocalUnits,
  buildingMaxWorkers,
  buildingProductionSpeedMultiplier,
  buildingStoredUnits,
  calculateAvailableWorkers,
  calculateCoreMaterialCaps,
  calculateRpgInventorySlotCap,
  calculateTotalResidents,
  canAffordTownCost,
  canFulfillCharterOrder,
  charterRemainingSeconds,
  computePenHourlyYields,
  countBuildingsOfType,
  countUsedRpgInventorySlots,
  cumulativeInvestmentForBuilding,
  describeBuildingUpgrade,
  describeCoreMaterialCapacity,
  describeCottageInspector,
  describeGroundObstacleClearing,
  describeMealNourishment,
  describeMealNourishmentForTown,
  describePondClearing,
  describeTownAppetite,
  describeWildTreeClearing,
  expandFarmBedsForLevel,
  farmMaxWaterForLevel,
  farmWaterRefillThreshold,
  formatCountdownSeconds,
  formatDurationCompact,
  getBuildingById,
  getItemCount,
  getPathAt,
  getRecipesForWorkshop,
  getScaledWorkshopRecipe,
  getSeedCount,
  getTileAt,
  getTownHallLevel,
  getUnlockedOwnedSeeds,
  herdCountForPenLevel,
  hungerProductionMultiplier,
  initialConstructionSecondsFor,
  isBuildingStorageFull,
  isCollectibleBuildingType,
  isCoreMaterialId,
  isItemUnlockedForTownHall,
  isLivestockBuildingType,
  isMovableBuildingType,
  isRawProducerType,
  isRpgInventoryFoodItem,
  isRpgInventoryItem,
  isStorageBuildingType,
  isWorkshopBuildingType,
  maxAddableToRpgInventory,
  maxAllowedBuildingsForType,
  merchantRemainingDaylightSeconds,
  nextBuildingCapUnlock,
  primaryYieldPerCycleForLevel,
  resolveActiveSeedForFarmPlot,
  rimOutputPerCycleForLevel,
  rimProductionCycleSeconds,
  rpgInventorySlotCapForTownHall,
  seedWaterCost,
  shortUpgradeBenefitLabel,
  storageMaterialBonusForBuilding,
  subtractItemBag,
  townHallBaseMaterialCapsForLevel,
  unlockTownHallLevel,
  workshopQueueCapacityForLevel,
  workshopQueueSlotUnlockLevel,
  type BuildingType,
  type CoreMaterialId,
  type GroundObstacle,
  type NaturalPond,
  type PlacedBuilding,
  type SeedItemId,
  type StorableItemId,
  type TownCost,
  type TownState,
  type UpgradePreview,
  type WildTree,
  type WorkshopBuildingType,
  type WorkshopRecipeId,
} from '../core';
import type { SelectionScreenAnchor } from '../render/worldScene';
import { fmtNum } from './hud';
import {
  buildingIconFor,
  buildingThumbUrl,
  icon,
  itemIconFor,
  obstacleThumbUrl,
  pathThumbUrl,
  thumb3dImg,
  treeThumbUrl,
} from './icons';
import { formatCostRatio, formatCostTooltip, townCostChips } from './modals';
import { updateScrollFadeClasses } from './scrollCue';

export type SelectedWorldTarget =
  | { readonly kind: 'building'; readonly buildingId: string; readonly row: number; readonly col: number }
  | { readonly kind: 'tree'; readonly treeId: string }
  | { readonly kind: 'obstacle'; readonly obstacleId: string }
  | { readonly kind: 'pond'; readonly pondId: string }
  | { readonly kind: 'rim_plot'; readonly row: number; readonly col: number; readonly terrain: 'FOREST' | 'ROCK' }
  | { readonly kind: 'path'; readonly microRow: number; readonly microCol: number }
  | { readonly kind: 'merchant' };

export interface SideInspectorCallbacks {
  readonly onChopTree: (treeId: string) => void;
  readonly onClearObstacle: (obstacleId: string) => void;
  readonly onFillPond: (pondId: string) => void;
  readonly onFishPond: (pondId: string) => void;
  readonly onBuildOnRimPlot: (type: BuildingType, row: number, col: number) => void;
  readonly onCollectBuildingItem: (
    row: number,
    col: number,
    itemId: StorableItemId,
    feedPantry?: boolean,
  ) => void;
  readonly onCollectAllFromBuilding?: (
    row: number,
    col: number,
    items: readonly StorableItemId[],
    feedPantry?: boolean,
  ) => void;
  readonly onAdjustWorker: (row: number, col: number, delta: 1 | -1) => void;
  readonly onUpgradeBuilding: (row: number, col: number) => void;
  readonly onOpenUpgrade?: (buildingId: string, row: number, col: number) => void;
  readonly onMoveBuilding: (buildingId: string) => void;
  readonly onDemolishBuilding: (row: number, col: number) => void;
  readonly onPlantFarmBed: (row: number, col: number, bedIndex: number, seedId: SeedItemId) => void;
  readonly onOpenSeedPicker?: (
    buildingId: string,
    row: number,
    col: number,
    bedIndex: number,
  ) => void;
  readonly onPlantAllEmptyBeds?: (row: number, col: number, seedId: SeedItemId) => void;
  readonly onHarvestAllFarmBeds?: (row: number, col: number) => void;
  readonly onToggleFarmAutoReplant?: (row: number, col: number, enabled: boolean) => void;
  readonly onUprootFarmBed: (row: number, col: number, bedIndex: number) => void;
  readonly onQueueWorkshop: (row: number, col: number, recipeId: WorkshopRecipeId) => void;
  readonly onCancelWorkshop: (row: number, col: number, queueIndex: number, slotId?: string) => void;
  readonly onSetWorkshopStandingOrder?: (
    row: number,
    col: number,
    recipeId: WorkshopRecipeId | null,
  ) => void;
  readonly onRemovePath: (microRow: number, microCol: number) => void;
  readonly onTradeWithMerchant: (offerId: string) => void;
  readonly onClaimCharterOrder?: (orderId: string) => void;
  readonly onOpenCart?: () => void;
  readonly onClose: () => void;
}

export interface SideInspectorRenderContext {
  readonly mayorName?: string;
  readonly accountCreatedAt?: number;
  readonly serverNowMs?: number;
}

const SLIDE_OUT_MS = 150;

function esc(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function roundCountdownSeconds(seconds: number): number {
  if (!Number.isFinite(seconds) || seconds <= 0) return 0;
  return Math.max(1, Math.round(seconds));
}

export function targetKey(t: SelectedWorldTarget): string {
  switch (t.kind) {
    case 'building':
      return `b:${t.buildingId}`;
    case 'tree':
      return `t:${t.treeId}`;
    case 'obstacle':
      return `o:${t.obstacleId}`;
    case 'pond':
      return `p:${t.pondId}`;
    case 'rim_plot':
      return `r:${t.row}_${t.col}`;
    case 'path':
      return `w:${t.microRow}_${t.microCol}`;
    case 'merchant':
      return 'merchant';
  }
}

function formatTreeSpecies(species: WildTree['species']): string {
  return species.charAt(0).toUpperCase() + species.slice(1).toLowerCase();
}

function halfRefundChips(cost: TownCost): string {
  const parts: string[] = [];
  for (const [key, qty] of Object.entries(cost.items)) {
    const h = Math.floor((qty ?? 0) * 0.5);
    if (h <= 0) continue;
    const id = key as StorableItemId;
    parts.push(`<span class="cost-chip">${icon(itemIconFor(id))}${fmtNum(h)}</span>`);
  }
  return parts.length > 0 ? parts.join('') : '<span class="cost-chip is-free">None</span>';
}

export class SideInspector {
  public readonly el: HTMLElement;
  private readonly bodyEl: HTMLElement;
  private readonly callbacks: SideInspectorCallbacks;
  private currentKey = '';
  private lastSignature = '';
  private demolishArmedId: string | null = null;
  private cancelActiveCraftArmedKey: string | null = null;
  private uprootArmedKey: string | null = null;
  private selectedSeedByFarmId = new Map<string, SeedItemId>();
  private lastSkipPageAtMs = 0;
  private swapTimer: ReturnType<typeof setTimeout> | null = null;
  private pending: {
    state: TownState;
    target: SelectedWorldTarget;
    meta: SideInspectorRenderContext;
  } | null = null;
  private lastRenderArgs: {
    state: TownState;
    target: SelectedWorldTarget;
    meta: SideInspectorRenderContext;
  } | null = null;

  private hasDesktopPos = false;
  private lastDesktopX = 0;
  private lastDesktopY = 0;
  private lastDesktopSide: 'right' | 'left' | 'center' | null = null;

  private ctx: {
    row: number;
    col: number;
    id: string;
    microRow: number;
    microCol: number;
    buildType: BuildingType | null;
  } = {
    row: 0,
    col: 0,
    id: '',
    microRow: 0,
    microCol: 0,
    buildType: null,
  };
  private cachedCardWidth = 352;
  private cachedCardHeight = 388;
  private cachedLeftInset = 10;
  private resizeObserver: ResizeObserver | null = null;
  private readonly onResizeBound: () => void;

  constructor(callbacks: SideInspectorCallbacks) {
    this.callbacks = callbacks;
    this.el = document.createElement('aside');
    this.el.className = 'side-inspector';
    this.el.setAttribute('aria-live', 'polite');
    this.el.innerHTML = `<div class="insp-card"><div class="insp-body"></div></div>`;
    this.bodyEl = this.el.querySelector('.insp-body') as HTMLElement;
    this.onResizeBound = () => {
      if (!this.isDesktopFloatingMode()) {
        if (this.hasDesktopPos || this.el.classList.contains('is-desktop-popover')) {
          this.clearDesktopPosition();
        }
        if (this.isOpen) {
          this.cachedLeftInset = this.el.offsetLeft || 10;
        }
      }
    };
    window.addEventListener('resize', this.onResizeBound, { passive: true });
    if (typeof ResizeObserver !== 'undefined') {
      try {
        this.resizeObserver = new ResizeObserver((entries) => {
          const entry = entries[0];
          if (!entry) return;
          const box = entry.borderBoxSize?.[0];
          const w = box ? box.inlineSize : entry.contentRect.width;
          const h = box ? box.blockSize : entry.contentRect.height;
          if (w > 0) this.cachedCardWidth = Math.ceil(w);
          if (h > 0) this.cachedCardHeight = Math.ceil(h);
          if (!this.isDesktopFloatingMode()) {
            this.cachedLeftInset = this.el.offsetLeft || 10;
          }
          this.syncScrollFades();
        });
        this.resizeObserver.observe(this.el);
      } catch {
        this.resizeObserver = null;
      }
    }
    this.el.addEventListener('pointerdown', (e) => e.stopPropagation());
    this.bodyEl.addEventListener(
      'scroll',
      (e) => {
        const target = e.target as HTMLElement | null;
        if (target && target.classList.contains('scroll-fade-y')) {
          updateScrollFadeClasses(target, 'y');
        }
        if (target && target.classList.contains('scroll-fade-x')) {
          updateScrollFadeClasses(target, 'x');
        }
      },
      { passive: true, capture: true },
    );
    this.el.addEventListener(
      'wheel',
      (e) => {
        e.stopPropagation();
        const t = e.target as HTMLElement | null;
        if (t && t.closest('.insp-scroll-body, .insp-split-left')) {
          return;
        }
        const scrollEl = this.bodyEl.querySelector<HTMLElement>('.insp-scroll-body');
        if (scrollEl && scrollEl.scrollHeight > scrollEl.clientHeight) {
          scrollEl.scrollTop += e.deltaY;
          e.preventDefault();
        }
      },
      { passive: false },
    );
    this.el.addEventListener('click', (e) => this.handleClick(e));
  }

  private getLayoutTier(state: TownState, target: SelectedWorldTarget): 'half' | 'single' | 'split' {
    switch (target.kind) {
      case 'tree':
      case 'obstacle':
      case 'pond':
      case 'rim_plot':
      case 'path':
        return 'half';
      case 'merchant':
        return 'single';
      case 'building': {
        const b = getBuildingById(state, target.buildingId);
        if (!b || b.isUnderConstruction || b.type === 'COTTAGE') {
          return 'half';
        }
        if (
          b.type === 'FARM_PLOT' ||
          isLivestockBuildingType(b.type) ||
          isWorkshopBuildingType(b.type)
        ) {
          return 'split';
        }
        return 'single';
      }
    }
  }

  private syncScrollFades(): void {
    const updateAll = (): void => {
      const els = this.bodyEl.querySelectorAll<HTMLElement>('.scroll-fade-y');
      for (const el of els) {
        updateScrollFadeClasses(el, 'y');
      }
      const xEls = this.bodyEl.querySelectorAll<HTMLElement>('.scroll-fade-x');
      for (const el of xEls) {
        updateScrollFadeClasses(el, 'x');
      }
    };
    updateAll();
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(updateAll);
    }
  }

  public get isOpen(): boolean {
    return this.el.classList.contains('is-open');
  }

  public dispose(): void {
    window.removeEventListener('resize', this.onResizeBound);
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
  }

  public isDesktopFloatingMode(): boolean {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return false;
    }
    return window.matchMedia('(min-width: 961px) and (min-height: 540px)').matches;
  }

  public isMobileTouchFarmMode(): boolean {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return false;
    }
    return window.matchMedia('(pointer: coarse)').matches || !this.isDesktopFloatingMode();
  }

  public getSelectedSeedForFarm(buildingId: string): SeedItemId | null {
    return this.selectedSeedByFarmId.get(buildingId) ?? null;
  }

  public get occludedRightEdge(): number {
    if (!this.isOpen || this.isDesktopFloatingMode()) return 0;
    return this.cachedLeftInset + this.cachedCardWidth;
  }

  public clearDesktopPosition(): void {
    this.el.classList.remove('is-desktop-popover');
    if (this.el.style.transform) {
      this.el.style.transform = '';
    }
    this.hasDesktopPos = false;
    this.lastDesktopSide = null;
  }

  public updateDesktopAnchor(
    anchor: SelectionScreenAnchor | null,
    opts?: { readonly force?: boolean; readonly bottomSafeClear?: number },
  ): void {
    if (!this.isDesktopFloatingMode()) {
      if (this.hasDesktopPos || this.el.classList.contains('is-desktop-popover')) {
        this.clearDesktopPosition();
      }
      return;
    }

    this.el.classList.add('is-desktop-popover');
    if (!this.isOpen) return;

    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const marginX = 24;
    const marginTop = 64;
    const marginBottom = Math.max(86, opts?.bottomSafeClear ?? 86);

    if (opts?.force || this.cachedCardHeight < 120 || this.cachedCardWidth < 180) {
      const measuredW = this.el.offsetWidth;
      const measuredH = this.el.offsetHeight;
      if (measuredW > 0) this.cachedCardWidth = Math.ceil(measuredW);
      if (measuredH > 0) this.cachedCardHeight = Math.ceil(measuredH);
    }

    const cardW = this.cachedCardWidth || 352;
    const maxSafeH = Math.max(180, vh - marginTop - marginBottom);
    const cardH = Math.min(this.cachedCardHeight || 388, maxSafeH);

    const minX = marginX;
    const maxX = Math.max(marginX, vw - marginX - cardW);
    const minY = marginTop;
    const maxY = Math.max(marginTop, vh - marginBottom - cardH);

    let desiredX = (vw - cardW) * 0.5;
    let desiredY = marginTop + Math.max(0, maxSafeH - cardH) * 0.5;

    if (opts?.force) {
      this.lastDesktopSide = null;
    }

    if (anchor) {
      const objHalfW = Math.min(180, Math.max(24, anchor.halfWidthPx));
      const gap = 18;
      const rightX = anchor.x + objHalfW + gap;
      const leftX = anchor.x - objHalfW - gap - cardW;
      const inHorizView = anchor.x >= -objHalfW && anchor.x <= vw + objHalfW;
      const canRight = anchor.visible && inHorizView && rightX + cardW <= vw - marginX;
      const canLeft = anchor.visible && inHorizView && leftX >= marginX;

      if (this.lastDesktopSide === 'left' && canLeft) {
        if (canRight && rightX + cardW <= vw - marginX - 32) {
          this.lastDesktopSide = 'right';
          desiredX = rightX;
        } else {
          desiredX = leftX;
        }
      } else if (canRight) {
        this.lastDesktopSide = 'right';
        desiredX = rightX;
      } else if (canLeft) {
        this.lastDesktopSide = 'left';
        desiredX = leftX;
      } else if (!anchor.visible) {
        this.lastDesktopSide = 'center';
        desiredX = anchor.x < vw * 0.5 ? minX : maxX;
      } else {
        this.lastDesktopSide = 'center';
        desiredX = (vw - cardW) * 0.5;
      }

      const anchorMidY =
        Number.isFinite(anchor.topY) && Number.isFinite(anchor.bottomY)
          ? (anchor.topY + anchor.bottomY) * 0.5
          : anchor.y;
      desiredY = anchorMidY - cardH * 0.5;
    }

    const finalX = Math.max(minX, Math.min(maxX, desiredX));
    const finalY = Math.max(minY, Math.min(maxY, desiredY));

    if (
      !opts?.force &&
      this.hasDesktopPos &&
      Math.abs(finalX - this.lastDesktopX) < 0.5 &&
      Math.abs(finalY - this.lastDesktopY) < 0.5
    ) {
      return;
    }

    this.hasDesktopPos = true;
    this.lastDesktopX = finalX;
    this.lastDesktopY = finalY;
    this.el.style.transform = `translate3d(${finalX.toFixed(1)}px, ${finalY.toFixed(1)}px, 0)`;
  }

  public hide(): void {
    this.el.classList.remove('is-open', 'is-swapping', 'is-wide-split', 'is-half-height');
    this.cachedCardWidth = 0;
    this.cachedCardHeight = 0;
    if (!this.isDesktopFloatingMode()) {
      this.clearDesktopPosition();
    } else {
      this.hasDesktopPos = false;
      this.lastDesktopSide = null;
    }
    this.currentKey = '';
    this.lastSignature = '';
    this.demolishArmedId = null;
    this.cancelActiveCraftArmedKey = null;
    this.uprootArmedKey = null;
    this.pending = null;
    this.lastRenderArgs = null;
    if (this.swapTimer) {
      clearTimeout(this.swapTimer);
      this.swapTimer = null;
    }
  }

  public render(
    state: TownState,
    target: SelectedWorldTarget | null,
    meta: SideInspectorRenderContext = {},
  ): boolean {
    if (!target || !this.isTargetValid(state, target)) {
      this.hide();
      return false;
    }

    const key = targetKey(target);
    const desktopFloating = this.isDesktopFloatingMode();
    if (desktopFloating) {
      this.el.classList.add('is-desktop-popover');
      if (this.swapTimer) {
        clearTimeout(this.swapTimer);
        this.swapTimer = null;
        this.pending = null;
        this.el.classList.remove('is-swapping');
      }
      if (key !== this.currentKey) {
        this.lastDesktopSide = null;
        this.hasDesktopPos = false;
      }
      this.renderNow(state, target, meta);
      return true;
    }

    this.clearDesktopPosition();
    if (this.isOpen && key !== this.currentKey) {
      this.pending = { state, target, meta };
      if (!this.swapTimer) {
        this.el.classList.add('is-swapping');
        this.swapTimer = setTimeout(() => {
          this.swapTimer = null;
          const next = this.pending;
          this.pending = null;
          if (!next) return;
          this.renderNow(next.state, next.target, next.meta);
          this.el.classList.remove('is-swapping');
        }, SLIDE_OUT_MS);
      }
      return true;
    }

    this.renderNow(state, target, meta);
    return true;
  }

  private isTargetValid(state: TownState, target: SelectedWorldTarget): boolean {
    switch (target.kind) {
      case 'building':
        return Boolean(getBuildingById(state, target.buildingId));
      case 'tree':
        return state.wildTrees.some((t) => t.id === target.treeId);
      case 'obstacle':
        return state.groundObstacles.some((o) => o.id === target.obstacleId);
      case 'pond':
        return state.ponds.some((p) => p.id === target.pondId);
      case 'rim_plot': {
        const tile = getTileAt(state, target.row, target.col);
        return Boolean(
          tile && !tile.building && (tile.terrain === 'FOREST' || tile.terrain === 'ROCK'),
        );
      }
      case 'path':
        return Boolean(getPathAt(state, target.microRow, target.microCol));
      case 'merchant':
        return Boolean(state.travelingMerchant);
    }
  }

  private renderNow(
    state: TownState,
    target: SelectedWorldTarget,
    meta: SideInspectorRenderContext,
  ): void {
    const key = targetKey(target);
    const sameTarget = key === this.currentKey;
    const prevTier: 'half' | 'single' | 'split' = this.el.classList.contains('is-wide-split')
      ? 'split'
      : this.el.classList.contains('is-half-height')
        ? 'half'
        : 'single';
    const tier = this.getLayoutTier(state, target);
    this.el.classList.toggle('is-wide-split', tier === 'split');
    this.el.classList.toggle('is-half-height', tier === 'half');
    if (tier !== prevTier) {
      this.cachedCardWidth = 0;
      this.cachedCardHeight = 0;
      this.hasDesktopPos = false;
      this.lastDesktopSide = null;
    }
    const prevScrollTop = sameTarget
      ? (this.bodyEl.querySelector<HTMLElement>('.insp-scroll-body')?.scrollTop ?? 0)
      : 0;
    const prevLeftScrollTop = sameTarget
      ? (this.bodyEl.querySelector<HTMLElement>('.insp-split-left')?.scrollTop ?? 0)
      : 0;
    if (!sameTarget) {
      this.currentKey = key;
      this.demolishArmedId = null;
      this.cancelActiveCraftArmedKey = null;
      this.uprootArmedKey = null;
      this.lastSignature = '';
    }
    this.lastRenderArgs = { state, target, meta };

    const html = this.buildTargetHtml(state, target, meta);
    if (html !== this.lastSignature) {
      this.lastSignature = html;
      this.bodyEl.innerHTML = html;
      if (prevScrollTop > 0) {
        const nextScroll = this.bodyEl.querySelector<HTMLElement>('.insp-scroll-body');
        if (nextScroll) {
          nextScroll.scrollTop = prevScrollTop;
        }
      }
      if (prevLeftScrollTop > 0) {
        const nextLeftScroll = this.bodyEl.querySelector<HTMLElement>('.insp-split-left');
        if (nextLeftScroll) {
          nextLeftScroll.scrollTop = prevLeftScrollTop;
        }
      }
      this.syncScrollFades();
    }
    this.el.classList.add('is-open');
    if (this.cachedCardWidth < 180 || this.cachedCardHeight < 120) {
      const mw = this.el.offsetWidth;
      const mh = this.el.offsetHeight;
      if (mw > 0) this.cachedCardWidth = Math.ceil(mw);
      if (mh > 0) this.cachedCardHeight = Math.ceil(mh);
    }
  }

  private rerenderCurrent(): void {
    if (this.lastRenderArgs) {
      this.lastSignature = '';
      this.renderNow(
        this.lastRenderArgs.state,
        this.lastRenderArgs.target,
        this.lastRenderArgs.meta,
      );
    }
  }

  private handleClick(e: MouseEvent): void {
    const t = e.target as HTMLElement;
    const actBtn = t.closest<HTMLButtonElement>('[data-act]');
    if (!actBtn || actBtn.disabled) return;
    const act = actBtn.dataset.act;

    switch (act) {
      case 'select-farm-seed': {
        const seedId = actBtn.dataset.seed as SeedItemId | undefined;
        if (seedId && this.ctx.id) {
          this.selectedSeedByFarmId.set(this.ctx.id, seedId);
          this.rerenderCurrent();
        }
        return;
      }
      case 'open-seed-picker': {
        this.uprootArmedKey = null;
        const bedIndex = Number(actBtn.dataset.bed);
        if (Number.isInteger(bedIndex)) {
          this.callbacks.onOpenSeedPicker?.(this.ctx.id, this.ctx.row, this.ctx.col, bedIndex);
        }
        return;
      }
      case 'worker-toggle': {
        const delta = actBtn.dataset.assigned === '1' ? -1 : 1;
        this.callbacks.onAdjustWorker(this.ctx.row, this.ctx.col, delta);
        return;
      }
      case 'worker-step': {
        const rawDelta = Number(actBtn.dataset.delta);
        if (rawDelta === 1 || rawDelta === -1) {
          this.callbacks.onAdjustWorker(this.ctx.row, this.ctx.col, rawDelta);
        }
        return;
      }
      case 'collect-feed': {
        const itemId = actBtn.dataset.item as StorableItemId | undefined;
        if (itemId) this.callbacks.onCollectBuildingItem(this.ctx.row, this.ctx.col, itemId, true);
        return;
      }
      case 'collect-item': {
        const itemId = actBtn.dataset.item as StorableItemId | undefined;
        if (itemId) this.callbacks.onCollectBuildingItem(this.ctx.row, this.ctx.col, itemId, false);
        return;
      }
      case 'collect-feed-all': {
        const state = this.lastRenderArgs?.state;
        const b = state ? getBuildingById(state, this.ctx.id) : null;
        if (!b) return;
        const edibleItems = Object.entries(b.storedItems)
          .filter(
            ([id, qty]) => (qty ?? 0) > 0 && isRpgInventoryFoodItem(id as StorableItemId),
          )
          .map(([id]) => id as StorableItemId);
        if (edibleItems.length === 0) return;
        if (this.callbacks.onCollectAllFromBuilding) {
          this.callbacks.onCollectAllFromBuilding(this.ctx.row, this.ctx.col, edibleItems, true);
        } else {
          for (const itemId of edibleItems) {
            this.callbacks.onCollectBuildingItem(this.ctx.row, this.ctx.col, itemId, true);
          }
        }
        return;
      }
      case 'collect-all': {
        const state = this.lastRenderArgs?.state;
        const b = state ? getBuildingById(state, this.ctx.id) : null;
        if (!state || !b) return;
        const thLv = getTownHallLevel(state);
        const materialCaps = calculateCoreMaterialCaps(state);
        const slotCap = calculateRpgInventorySlotCap(state);
        const items = Object.entries(b.storedItems)
          .filter(([id, qty]) => {
            if ((qty ?? 0) <= 0) return false;
            const itemId = id as StorableItemId;
            if (isCoreMaterialId(itemId)) {
              return getItemCount(state.inventory, itemId) < materialCaps[itemId];
            }
            return (
              maxAddableToRpgInventory(
                state.seedPouch,
                state.inventory,
                thLv,
                { kind: 'item', itemId },
                { explicitSlotCap: slotCap },
              ) > 0
            );
          })
          .map(([id]) => id as StorableItemId);
        if (items.length === 0) {
          const seedEntries = Object.entries(b.storedSeeds ?? {}).filter(
            ([, qty]) => (qty ?? 0) > 0,
          ) as [SeedItemId, number][];
          const canSweepSeed = seedEntries.some(
            ([seedId]) =>
              maxAddableToRpgInventory(
                state.seedPouch,
                state.inventory,
                thLv,
                { kind: 'seed', seedId },
                { explicitSlotCap: slotCap },
              ) > 0,
          );
          if (canSweepSeed) {
            this.callbacks.onCollectBuildingItem(this.ctx.row, this.ctx.col, 'WHEAT', false);
          }
          return;
        }
        if (this.callbacks.onCollectAllFromBuilding) {
          this.callbacks.onCollectAllFromBuilding(this.ctx.row, this.ctx.col, items, false);
        } else {
          for (const itemId of items) {
            this.callbacks.onCollectBuildingItem(this.ctx.row, this.ctx.col, itemId, false);
          }
        }
        return;
      }
      case 'plant-bed': {
        this.uprootArmedKey = null;
        const bedIndex = Number(actBtn.dataset.bed);
        const seedId = actBtn.dataset.seed as SeedItemId | undefined;
        if (Number.isInteger(bedIndex) && seedId) {
          this.selectedSeedByFarmId.set(this.ctx.id, seedId);
          this.callbacks.onPlantFarmBed(this.ctx.row, this.ctx.col, bedIndex, seedId);
        }
        return;
      }
      case 'uproot-bed': {
        const bedIndex = Number(actBtn.dataset.bed);
        if (!Number.isInteger(bedIndex)) return;
        const armKey = `${this.ctx.id}:${bedIndex}`;
        if (this.uprootArmedKey !== armKey) {
          this.uprootArmedKey = armKey;
          this.rerenderCurrent();
          return;
        }
        this.uprootArmedKey = null;
        this.callbacks.onUprootFarmBed(this.ctx.row, this.ctx.col, bedIndex);
        return;
      }
      case 'plant-all-empty': {
        const seedId = actBtn.dataset.seed as SeedItemId | undefined;
        if (!seedId) return;
        if (this.callbacks.onPlantAllEmptyBeds) {
          this.callbacks.onPlantAllEmptyBeds(this.ctx.row, this.ctx.col, seedId);
        } else if (this.lastRenderArgs) {
          const b = getBuildingById(this.lastRenderArgs.state, this.ctx.id);
          if (!b) return;
          const beds = expandFarmBedsForLevel(b.cropBeds, b.level);
          const wMax = farmMaxWaterForLevel(b.level);
          let waterLeft = Math.min(wMax, b.waterCurrent ?? wMax);
          const wCost = seedWaterCost(seedId);
          let remaining = getSeedCount(this.lastRenderArgs.state.seedPouch, seedId);
          for (const bed of beds) {
            if (remaining <= 0 || waterLeft < wCost) break;
            if (!bed.seedId) {
              this.callbacks.onPlantFarmBed(this.ctx.row, this.ctx.col, bed.bedIndex, seedId);
              remaining -= 1;
              waterLeft -= wCost;
            }
          }
        }
        return;
      }
      case 'open-cart': {
        this.callbacks.onOpenCart?.();
        return;
      }
      case 'harvest-all-farm': {
        this.callbacks.onHarvestAllFarmBeds?.(this.ctx.row, this.ctx.col);
        return;
      }
      case 'toggle-auto-replant': {
        const nextVal = actBtn.dataset.next === '1';
        this.callbacks.onToggleFarmAutoReplant?.(this.ctx.row, this.ctx.col, nextVal);
        return;
      }
      case 'set-standing-order': {
        const rawRid = actBtn.dataset.rid ?? '';
        const rid = rawRid.length > 0 ? (rawRid as WorkshopRecipeId) : null;
        this.callbacks.onSetWorkshopStandingOrder?.(this.ctx.row, this.ctx.col, rid);
        return;
      }
      case 'claim-charter': {
        const orderId = actBtn.dataset.oid;
        if (orderId) this.callbacks.onClaimCharterOrder?.(orderId);
        return;
      }
      case 'queue-craft': {
        const rid = actBtn.dataset.rid as WorkshopRecipeId | undefined;
        if (rid) this.callbacks.onQueueWorkshop(this.ctx.row, this.ctx.col, rid);
        return;
      }
      case 'cancel-craft': {
        const idx = Number(actBtn.dataset.idx);
        if (!Number.isInteger(idx)) return;
        const slotId = actBtn.dataset.slotId || undefined;
        const armKey = slotId ? `${this.ctx.id}:${slotId}` : `${this.ctx.id}:${idx}`;
        if (idx === 0 && this.cancelActiveCraftArmedKey !== armKey) {
          this.cancelActiveCraftArmedKey = armKey;
          this.rerenderCurrent();
          return;
        }
        this.cancelActiveCraftArmedKey = null;
        this.callbacks.onCancelWorkshop(this.ctx.row, this.ctx.col, idx, slotId);
        return;
      }
      case 'open-upgrade':
        this.demolishArmedId = null;
        if (this.callbacks.onOpenUpgrade) {
          this.callbacks.onOpenUpgrade(this.ctx.id, this.ctx.row, this.ctx.col);
        } else {
          this.callbacks.onUpgradeBuilding(this.ctx.row, this.ctx.col);
        }
        return;
      case 'upgrade':
        this.callbacks.onUpgradeBuilding(this.ctx.row, this.ctx.col);
        return;
      case 'move':
        this.demolishArmedId = null;
        this.callbacks.onMoveBuilding(this.ctx.id);
        return;
      case 'demolish-cancel':
        this.demolishArmedId = null;
        this.rerenderCurrent();
        return;
      case 'demolish': {
        if (this.demolishArmedId !== this.ctx.id) {
          this.demolishArmedId = this.ctx.id;
          this.rerenderCurrent();
          return;
        }
        this.demolishArmedId = null;
        this.callbacks.onDemolishBuilding(this.ctx.row, this.ctx.col);
        return;
      }
      case 'chop-tree':
        this.callbacks.onChopTree(this.ctx.id);
        return;
      case 'clear-obstacle':
        this.callbacks.onClearObstacle(this.ctx.id);
        return;
      case 'fish-pond':
        this.callbacks.onFishPond(this.ctx.id);
        return;
      case 'fill-pond':
        this.callbacks.onFillPond(this.ctx.id);
        return;
      case 'build-rim':
        if (this.ctx.buildType) {
          this.callbacks.onBuildOnRimPlot(this.ctx.buildType, this.ctx.row, this.ctx.col);
        }
        return;
      case 'remove-path':
        this.callbacks.onRemovePath(this.ctx.microRow, this.ctx.microCol);
        return;
      case 'merchant-trade': {
        const offerId = actBtn.dataset.offer ?? actBtn.dataset.oid;
        if (offerId) {
          if (offerId === MERCHANT_SKIP_PAGE_OFFER_ID) {
            const now = Date.now();
            if (now - this.lastSkipPageAtMs < 260) return;
            this.lastSkipPageAtMs = now;
          }
          this.callbacks.onTradeWithMerchant(offerId);
        }
        return;
      }
    }
  }

  private buildTargetHtml(
    state: TownState,
    target: SelectedWorldTarget,
    meta: SideInspectorRenderContext,
  ): string {
    switch (target.kind) {
      case 'building': {
        const b = getBuildingById(state, target.buildingId);
        if (!b) return '';
        this.ctx = {
          row: b.row,
          col: b.col,
          id: b.id,
          microRow: b.microRow,
          microCol: b.microCol,
          buildType: null,
        };
        return this.renderBuilding(state, b, meta);
      }
      case 'tree': {
        const tr = state.wildTrees.find((x) => x.id === target.treeId);
        if (!tr) return '';
        this.ctx = { row: 0, col: 0, id: tr.id, microRow: tr.microRow, microCol: tr.microCol, buildType: null };
        return this.renderTree(state, tr);
      }
      case 'obstacle': {
        const ob = state.groundObstacles.find((x) => x.id === target.obstacleId);
        if (!ob) return '';
        this.ctx = { row: 0, col: 0, id: ob.id, microRow: ob.microRow, microCol: ob.microCol, buildType: null };
        return this.renderObstacle(state, ob);
      }
      case 'pond': {
        const pd = state.ponds.find((x) => x.id === target.pondId);
        if (!pd) return '';
        this.ctx = { row: 0, col: 0, id: pd.id, microRow: 0, microCol: 0, buildType: null };
        return this.renderPond(state, pd);
      }
      case 'rim_plot': {
        const bType: BuildingType = target.terrain === 'FOREST' ? 'LOGGING_CAMP' : 'STONE_QUARRY';
        this.ctx = { row: target.row, col: target.col, id: '', microRow: 0, microCol: 0, buildType: bType };
        return this.renderRimPlot(state, bType);
      }
      case 'path': {
        this.ctx = { row: 0, col: 0, id: '', microRow: target.microRow, microCol: target.microCol, buildType: null };
        return this.renderPath(state, target.microRow, target.microCol);
      }
      case 'merchant': {
        this.ctx = { row: 0, col: 0, id: 'merchant', microRow: 0, microCol: 0, buildType: null };
        return this.renderMerchant(state);
      }
    }
  }

  private renderHeader(
    thumbHtml: string,
    title: string,
    subtitle = '',
    opts?: {
      readonly level?: number;
      readonly targetLevel?: number;
      readonly isMaxLevel?: boolean;
      readonly pillLabel?: string;
      readonly canUpgrade?: boolean;
      readonly upgradeReady?: boolean;
      readonly upgradeTitle?: string;
      readonly canMove?: boolean;
      readonly canDemolish?: boolean;
      readonly demolishArmed?: boolean;
      readonly extraActionsHtml?: string;
    },
  ): string {
    const isUpgradingHeader =
      typeof opts?.level === 'number' &&
      typeof opts?.targetLevel === 'number' &&
      opts.targetLevel > opts.level;
    const lvHtml = opts?.pillLabel
      ? `<span class="insp-lv-pill">${esc(opts.pillLabel)}</span>`
      : typeof opts?.level === 'number'
        ? isUpgradingHeader
          ? `<span class="insp-lv-pill">Lv.${opts.level}</span><span class="insp-lv-arrow" aria-hidden="true">→</span><span class="insp-lv-pill is-target">Lv.${opts.targetLevel}</span>`
          : `<span class="insp-lv-pill">Lv.${opts.level}${opts.isMaxLevel ? ' · Max' : ''}</span>`
        : '';
    const subHtml = subtitle ? `<span class="insp-sub">${esc(subtitle)}</span>` : '';
    const metaAria = isUpgradingHeader
      ? ` aria-label="Upgrading from Level ${opts!.level} to Level ${opts!.targetLevel}"`
      : '';
    const metaRow =
      lvHtml || subHtml ? `<div class="insp-meta-row"${metaAria}>${lvHtml}${subHtml}</div>` : '';
    const upgradeBtn = opts?.canUpgrade
      ? `<button type="button" class="insp-head-btn is-upgrade ${opts.upgradeReady ? 'is-ready' : ''}" data-act="open-upgrade" title="${esc(opts.upgradeTitle || 'Upgrade')}" aria-label="Upgrade">${icon('upgrade')}</button>`
      : '';
    const moveBtn = opts?.canMove
      ? `<button type="button" class="insp-head-btn" data-act="move" title="Move" aria-label="Move">${icon('move')}</button>`
      : '';
    const demolishBtn = opts?.canDemolish
      ? opts.demolishArmed
        ? `<button type="button" class="insp-head-btn is-armed" data-act="demolish" title="Confirm demolish (50% material refund)" aria-label="Confirm demolish">${icon('trash')}<span>Confirm?</span></button>`
        : `<button type="button" class="insp-head-btn is-danger" data-act="demolish" title="Demolish — 50% material refund" aria-label="Demolish">${icon('trash')}</button>`
      : '';
    const extraBtn = opts?.extraActionsHtml ?? '';
    const actionsHtml =
      upgradeBtn || moveBtn || demolishBtn || extraBtn
        ? `<div class="insp-head-actions">${upgradeBtn}${moveBtn}${demolishBtn}${extraBtn}</div>`
        : '';
    return `
      <div class="insp-head">
        <span class="insp-badge has-thumb">${thumbHtml}</span>
        <div class="insp-titles">
          <h3 class="insp-title">${esc(title)}</h3>
          ${metaRow}
        </div>
        ${actionsHtml}
      </div>`;
  }

  private renderCampRateLine(state: TownState, b: PlacedBuilding): string {
    const def = BUILDING_DEFINITIONS[b.type];
    const outItem = def.blueprint.producesItem!;
    const outDef = ITEM_DEFINITIONS[outItem];
    const qty = getItemCount(b.storedItems, outItem);
    const maxUnits = Math.max(1, buildingMaxLocalUnits(b));
    const isFull = isBuildingStorageFull(b);
    const perCycle = rimOutputPerCycleForLevel(b.level);
    const cycSec = rimProductionCycleSeconds();
    const hungerMult = hungerProductionMultiplier(state);
    const speedMult = b.assignedWorkers > 0 ? buildingProductionSpeedMultiplier(b) * hungerMult : 1;
    const perHr = Math.round(((perCycle * 3600) / cycSec) * speedMult);
    const active = b.assignedWorkers > 0 && !isFull;

    let statusText: string;
    let statusWarn = false;
    if (b.assignedWorkers <= 0) {
      statusText = 'Unassigned';
      statusWarn = true;
    } else if (isFull) {
      statusText = 'Full';
      statusWarn = true;
    } else {
      const remainingUnits = Math.max(0, maxUnits - qty);
      const remainingCycles = Math.ceil(remainingUnits / Math.max(1, perCycle));
      const secToFull = Math.max(
        1,
        Math.round(
          (remainingCycles * cycSec - (b.cycleSecondsElapsed ?? 0)) / Math.max(0.1, speedMult),
        ),
      );
      statusText = `Full in ${formatCountdownSeconds(secToFull)}`;
    }

    return `
      <div class="insp-summary-row insp-camp-rate-row">
        ${icon(itemIconFor(outItem))}
        <span class="insp-camp-rate ${active ? '' : 'is-paused'}">+${fmtNum(perHr)} ${esc(outDef.displayName)}/hr</span>
        <span class="insp-camp-status ${statusWarn ? 'is-warn' : ''}">${esc(statusText)}</span>
      </div>`;
  }

  private renderWorkerRow(state: TownState, b: PlacedBuilding): string {
    const maxW = buildingMaxWorkers(b);
    if (maxW <= 0) return '';
    const assignedCount = b.assignedWorkers;
    const assigned = assignedCount > 0;
    const idle = calculateAvailableWorkers(state);
    const def = BUILDING_DEFINITIONS[b.type];

    if (maxW > 1) {
      const canAdd = assignedCount < maxW && idle > 0;
      const canRemove = assignedCount > 0;
      const boosted = assignedCount >= 2;
      const bonusPill = boosted
        ? '<span class="insp-speed-pill" title="2 workers assigned: +50% production speed">+50%</span>'
        : '';
      return `
        <div class="insp-worker-row is-multi ${assigned ? 'is-assigned' : 'is-unassigned'}">
          <div class="insp-worker-role">
            ${icon('villager')}
            <strong>${esc(def.workerRoleTitle)}</strong>
            ${bonusPill}
          </div>
          <div class="insp-worker-stepper" role="group" aria-label="${esc(def.workerRoleTitle)} count">
            <button type="button" class="insp-btn insp-btn-ghost insp-worker-step-btn" data-act="worker-step" data-delta="-1" ${canRemove ? '' : 'disabled'} title="Unassign ${esc(def.workerRoleTitle)}" aria-label="Remove ${esc(def.workerRoleTitle)}">−</button>
            <span class="insp-worker-count ${boosted ? 'is-boosted' : ''}">${assignedCount}/${maxW}</span>
            <button type="button" class="insp-btn ${canAdd ? 'insp-btn-confirm' : 'insp-btn-ghost'} insp-worker-step-btn" data-act="worker-step" data-delta="1" ${canAdd ? '' : 'disabled'} title="${assignedCount >= maxW ? 'All slots filled' : idle > 0 ? (assignedCount === 1 ? 'Assign 2nd worker (+50% speed)' : `Assign ${esc(def.workerRoleTitle)}`) : 'No idle villagers'}" aria-label="Add ${esc(def.workerRoleTitle)}">+</button>
          </div>
        </div>`;
    }

    return `
      <div class="insp-worker-row ${assigned ? 'is-assigned' : 'is-unassigned'}">
        <div class="insp-worker-role">
          ${icon('villager')}
          <strong>${esc(def.workerRoleTitle)}</strong>
        </div>
        <button type="button" class="insp-btn ${assigned ? 'insp-btn-ghost' : idle > 0 ? 'insp-btn-confirm' : 'insp-btn-ghost'} insp-sm-btn" data-act="worker-toggle" data-assigned="${assigned ? '1' : '0'}" ${!assigned && idle <= 0 ? 'disabled' : ''}>
          ${assigned ? 'Unassign' : idle > 0 ? 'Assign' : 'No Idle'}
        </button>
      </div>`;
  }

  private renderActiveProgressBody(opts: {
    readonly iconHtml: string;
    readonly label: string;
    readonly pct: number;
    readonly remainingSeconds: number;
    readonly enRoute: boolean;
    readonly toneClass?: string;
  }): string {
    const clampedPct = opts.enRoute ? 0 : Math.max(0, Math.min(100, opts.pct));
    const timeLabel = opts.enRoute
      ? 'En route'
      : `${formatCountdownSeconds(roundCountdownSeconds(opts.remainingSeconds))} left`;
    const tone = opts.toneClass ? ` ${opts.toneClass}` : '';
    return `
      <div class="insp-build-body">
        <div class="insp-build-row">
          ${opts.iconHtml}
          <span>${esc(opts.label)}</span>
          <strong>${esc(timeLabel)}</strong>
        </div>
        <div class="insp-progress is-hero${tone}" role="progressbar" aria-label="${esc(opts.label)}" aria-valuenow="${Math.round(clampedPct)}" aria-valuemin="0" aria-valuemax="100">
          <span style="width:${clampedPct.toFixed(1)}%"></span>
        </div>
      </div>`;
  }

  private renderBuilding(
    state: TownState,
    b: PlacedBuilding,
    meta: SideInspectorRenderContext,
  ): string {
    const def = BUILDING_DEFINITIONS[b.type];
    const isWell = b.type === 'TOWN_WELL';
    const canMove = isMovableBuildingType(b.type);
    const canDemolish = b.type !== 'TOWN_HALL' && !isWell;
    const demolishArmed = canDemolish && this.demolishArmedId === b.id;
    const builderEnRoute = b.isUnderConstruction && b.builderArrived === false;
    const subtitle = isWell ? 'Village Water' : '';
    const targetLevel =
      b.isUnderConstruction && b.isUpgrading ? b.level + 1 : undefined;
    const preview: UpgradePreview | null =
      b.isUnderConstruction || isWell ? null : describeBuildingUpgrade(state, b);
    const isMaxLevel = b.level >= def.maxLevel;
    const canUpgrade = !isWell && !b.isUnderConstruction && !isMaxLevel;
    const upgradeReady = Boolean(
      canUpgrade &&
        preview &&
        preview.cost &&
        (preview.blockReason === null ||
          (preview.blockReason === 'EXPANSION_NEEDS_SPACE' && canMove)) &&
        preview.canAfford &&
        canAffordTownCost(state, preview.cost),
    );
    const upgradeTitle =
      canUpgrade && preview
        ? `${upgradeReady ? 'Ready to upgrade' : 'Upgrade'} to Lv.${preview.targetLevel} — ${shortUpgradeBenefitLabel(state, b, preview)}`
        : 'Max Level';

    const head = this.renderHeader(
      thumb3dImg(buildingThumbUrl(b.type, b.level)),
      def.displayName,
      subtitle,
      {
        level: isWell ? undefined : b.level,
        targetLevel,
        isMaxLevel,
        canUpgrade,
        upgradeReady,
        upgradeTitle,
        canMove,
        canDemolish,
        demolishArmed,
      },
    );

    const demolishStrip = demolishArmed
      ? `
        <div class="insp-demolish-strip">
          <span class="insp-demolish-label">50% Refund:</span>
          <div class="insp-cost-row">${halfRefundChips(cumulativeInvestmentForBuilding(b.type, b.level, b.isUpgrading))}</div>
          <button type="button" class="insp-demolish-cancel" data-act="demolish-cancel">Cancel</button>
        </div>`
      : '';

    if (b.isUnderConstruction) {
      return `
        ${head}
        ${demolishStrip}
        ${this.renderActiveProgressBody({
          iconHtml: icon('hammer'),
          label: b.isUpgrading ? 'Upgrading' : 'Building',
          pct: buildingConstructionProgress(b) * 100,
          remainingSeconds: b.constructionSecondsRemaining,
          enRoute: builderEnRoute,
        })}`;
    }

    if (b.type === 'TOWN_HALL') {
      const mayorLabel = meta.mayorName ?? 'Frontier Mayor';
      const thLv = getTownHallLevel(state);
      const totalResidents = calculateTotalResidents(state);
      const idleWorkers = calculateAvailableWorkers(state);
      const materialCaps = calculateCoreMaterialCaps(state);
      const thBaseCaps = townHallBaseMaterialCapsForLevel(thLv);
      const thBaseSlots = rpgInventorySlotCapForTownHall(thLv);
      const usedSlots = countUsedRpgInventorySlots(state.seedPouch, state.inventory);
      const capSlots = calculateRpgInventorySlotCap(state);
      const unlockedMaterialRows = ALL_CORE_MATERIAL_IDS.filter(
        (id) => isItemUnlockedForTownHall(id, thLv) || getItemCount(state.inventory, id) > 0,
      )
        .map((id) => {
          const cap = describeCoreMaterialCapacity(state.inventory, materialCaps, id);
          const thProvided = thBaseCaps[id];
          return `
            <div class="insp-summary-row">
              ${icon(itemIconFor(id))}
              <span>${esc(ITEM_DEFINITIONS[id].displayName)} <em class="insp-storage-bonus">(+${fmtNum(thProvided)} TH)</em></span>
              <strong>${fmtNum(cap.stored)} / ${fmtNum(cap.cap)}</strong>
            </div>`;
        })
        .join('');
      return `
        ${head}
        ${demolishStrip}
        <div class="insp-flat-list insp-scroll-body ui-no-scrollbar scroll-fade-y">
          <div class="insp-summary-row">
            ${icon('crown')}
            <span>Mayor</span>
            <strong>${esc(mayorLabel)}</strong>
          </div>
          <div class="insp-summary-row">
            ${icon('clock')}
            <span>Town Age</span>
            <strong>Day ${state.dayNumber}</strong>
          </div>
          <div class="insp-summary-row">
            ${icon('villager')}
            <span>Villagers</span>
            <strong>${fmtNum(totalResidents)} (${fmtNum(idleWorkers)} Idle)</strong>
          </div>
          <div class="insp-summary-row">
            ${icon('food')}
            <span>Town Food</span>
            <strong>${esc(describeTownAppetite(state.pantryRations).label)}</strong>
          </div>
          <div class="insp-summary-row">
            ${icon('bag')}
            <span>Inventory Bag <em class="insp-storage-bonus">(+${thBaseSlots} TH)</em></span>
            <strong>${usedSlots} / ${capSlots} Slots</strong>
          </div>
          ${
            thLv >= CHARTER_UNLOCK_TH_LEVEL || (state.charterSeals ?? 0) > 0
              ? `<div class="insp-summary-row">
                  ${icon('crown')}
                  <span>Charter Seals</span>
                  <strong>${fmtNum(state.charterSeals ?? 0)}</strong>
                </div>`
              : ''
          }
          <div class="insp-pane-head insp-th-storage-head">
            <span>Stockpile Storage</span>
            <span class="insp-pane-count">TH Lv.${thLv} Base</span>
          </div>
          ${unlockedMaterialRows}
        </div>`;
    }

    if (b.type === 'TOWN_WELL') {
      const operationalFarms = state.tiles
        .map((t) => t.building)
        .filter((fb): fb is PlacedBuilding =>
          Boolean(fb && fb.type === 'FARM_PLOT' && !fb.isUnderConstruction),
        );
      const farmCount = operationalFarms.length;
      let wellWateredCount = 0;
      let fetchingCount = 0;
      for (const fb of operationalFarms) {
        const wMax = farmMaxWaterForLevel(fb.level);
        const wCur = Math.min(wMax, fb.waterCurrent ?? wMax);
        if (wCur > farmWaterRefillThreshold(fb.level)) {
          wellWateredCount += 1;
        }
        if (fb.waterTrip != null) {
          fetchingCount += 1;
        }
      }
      const statusSummary = `Supplying ${farmCount} Farm Plot${farmCount === 1 ? '' : 's'} · ${fetchingCount} fetching water`;
      return `
        ${head}
        <div class="insp-single-col">
          <div class="tf-split-pane insp-well-card">
            <p class="insp-well-desc">Persistent spring-fed village well. Farmers automatically walk here with buckets whenever a Farm Plot needs water.</p>
            <div class="insp-well-status ${fetchingCount > 0 ? 'is-fetching' : ''}">
              ${icon('water')}
              <span>${esc(statusSummary)}</span>
            </div>
            <div class="insp-kv-divider" aria-hidden="true"></div>
            <div class="insp-summary-row">
              ${icon('farm')}
              <span>Well-Watered Plots</span>
              <strong>${wellWateredCount} / ${farmCount}</strong>
            </div>
            <div class="insp-summary-row">
              ${icon('water')}
              <span>Bucket Delivery</span>
              <strong>+${FARM_WATER_BUCKET_AMOUNT} Water / trip</strong>
            </div>
          </div>
        </div>`;
    }

    if (b.type === 'COTTAGE') {
      const ci = describeCottageInspector(b);
      return `
        ${head}
        ${demolishStrip}
        <div class="insp-cottage-rows">
          <div class="insp-cottage-row">
            <span class="insp-cottage-key">${icon('villager')}<span>Residents</span></span>
            <strong class="insp-cottage-val">+${fmtNum(ci.residents)}</strong>
          </div>
        </div>`;
    }

    if (isRawProducerType(b.type)) {
      const outItem = def.blueprint.producesItem!;
      const maxUnits = Math.max(1, buildingMaxLocalUnits(b));
      return `
        ${head}
        ${demolishStrip}
        <div class="insp-single-col">
          ${this.renderWorkerRow(state, b)}
          ${this.renderCampRateLine(state, b)}
          ${this.renderCollectZone(state, b, { singleItemCap: { itemId: outItem, maxUnits }, campBar: true })}
        </div>`;
    }

    if (isStorageBuildingType(b.type)) {
      return `
        ${head}
        ${demolishStrip}
        <div class="insp-single-col">
          ${this.renderWorkerRow(state, b)}
          ${this.renderStorageDepotCard(state, b)}
        </div>`;
    }

    if (b.type === 'FARM_PLOT') {
      return this.renderFarmSplitBuilding(state, b, head, demolishStrip);
    }

    if (isLivestockBuildingType(b.type)) {
      return this.renderLivestockSplitBuilding(state, b, head, demolishStrip);
    }

    if (isWorkshopBuildingType(b.type)) {
      return this.renderWorkshopSplitBuilding(state, b, head, demolishStrip);
    }

    return `
      ${head}
      ${demolishStrip}
      <div class="insp-single-col">
        ${this.renderWorkerRow(state, b)}
        ${isCollectibleBuildingType(b.type) ? this.renderCollectZone(state, b) : ''}
      </div>`;
  }

  private renderStorageDepotCard(state: TownState, b: PlacedBuilding): string {
    const thLv = getTownHallLevel(state);
    const caps = calculateCoreMaterialCaps(state);
    const bonus = storageMaterialBonusForBuilding(b.type, b.level);
    const managedItems: readonly CoreMaterialId[] =
      b.type === 'WOOD_STORAGE'
        ? ['WOOD', 'MILLED_LUMBER']
        : b.type === 'STONE_STORAGE'
          ? ['STONE', 'CUT_STONE']
          : ['WHEAT', 'WOOL', 'WOVEN_CLOTH'];

    const visibleItems = managedItems.filter(
      (id, idx) => idx === 0 || isItemUnlockedForTownHall(id, thLv) || getItemCount(state.inventory, id) > 0,
    );

    const rowsHtml = visibleItems
      .map((id) => {
        const cap = describeCoreMaterialCapacity(state.inventory, caps, id);
        const pct = Math.min(100, Math.round(cap.fillRatio * 100));
        const bBonus = bonus[id] ?? 0;
        return `
          <div class="insp-storage-mat-row">
            <div class="insp-summary-row">
              ${icon(itemIconFor(id))}
              <span>${esc(ITEM_DEFINITIONS[id].displayName)} <em class="insp-storage-bonus">(+${fmtNum(bBonus)})</em></span>
              <strong>${fmtNum(cap.stored)} / ${fmtNum(cap.cap)}</strong>
            </div>
            <div class="insp-progress insp-camp-bar ${cap.isFull ? 'is-full' : ''}"><span style="width:${pct}%"></span></div>
          </div>`;
      })
      .join('');

    const bagBonusRow =
      b.type === 'GRANARY_BARN'
        ? (() => {
            const usedSlots = countUsedRpgInventorySlots(state.seedPouch, state.inventory);
            const capSlots = calculateRpgInventorySlotCap(state);
            const slotBonus = barnInventorySlotBonusForLevel(b.level);
            return `
              <div class="insp-summary-row insp-storage-bag-row">
                ${icon('bag')}
                <span>Inventory Bag <em class="insp-storage-bonus">(+${slotBonus} Slots)</em></span>
                <strong>${usedSlots} / ${capSlots}</strong>
              </div>`;
          })()
        : '';

    const haulerStatusText = (() => {
      if (b.assignedWorkers <= 0) {
        return 'Assign a Hauler to auto-collect nearby producers';
      }
      const trip = b.haulerTrip;
      if (trip) {
        const cargoUnits =
          Object.values(trip.cargo ?? {}).reduce((s, q) => s + (q ?? 0), 0) +
          Object.values(trip.seedCargo ?? {}).reduce((s, q) => s + (q ?? 0), 0);
        if (trip.phase === 'TO_PRODUCER') {
          const targetB = getBuildingById(state, trip.targetBuildingId);
          const targetLabel = targetB
            ? BUILDING_DEFINITIONS[targetB.type].displayName
            : 'producer';
          return `Hauler en route to ${targetLabel}…`;
        }
        return cargoUnits > 0
          ? `Hauler returning with +${fmtNum(cargoUnits)} cargo…`
          : 'Hauler returning to depot…';
      }
      return b.type === 'GRANARY_BARN'
        ? 'Hauler deposits Seeds & Goods into Inventory until full'
        : b.type === 'WOOD_STORAGE'
          ? 'Hauler collects Camp Timber & Sawmill Lumber'
          : 'Hauler collects Quarry Stone & Cut Stone';
    })();

    return `
      <div class="insp-depot-flat">
        <div class="insp-pane-head">
          <span>Storage Caps</span>
          <span class="insp-pane-count">Lv.${b.level} Bonus</span>
        </div>
        <div class="insp-farm-summary-note ${b.assignedWorkers <= 0 ? 'is-warn' : ''}">${esc(haulerStatusText)}</div>
        <div class="insp-flat-list insp-scroll-body ui-no-scrollbar scroll-fade-y">
          ${rowsHtml}
          ${bagBonusRow}
        </div>
      </div>`;
  }

  /**
   * Universal borderless stored-output strip paired directly above `Collect` (or `Feed` + `Bag`).
   * Displays crisp `[icon] count` tokens across every collectible building (1-output camps/refineries
   * up to 6-output farms & bakeries) with zero nested card chrome and a subtle 2px fill hairline.
   */
  private renderCollectZone(
    state: TownState,
    b: PlacedBuilding,
    opts?: {
      readonly singleItemCap?: { readonly itemId: StorableItemId; readonly maxUnits: number };
      readonly campBar?: boolean;
      readonly hideMeter?: boolean;
    },
  ): string {
    const entries = Object.entries(b.storedItems).filter(([, qty]) => (qty ?? 0) > 0) as [
      StorableItemId,
      number,
    ][];
    const seedEntries = Object.entries(b.storedSeeds ?? {}).filter(
      ([, qty]) => (qty ?? 0) > 0,
    ) as [SeedItemId, number][];
    const hasItems = entries.length > 0 || seedEntries.length > 0;
    const maxUnits = buildingMaxLocalUnits(b);
    const fillPct =
      maxUnits > 0 ? Math.min(100, Math.round((buildingStoredUnits(b) / maxUnits) * 100)) : 0;
    const isFull = isBuildingStorageFull(b);

    let tokensHtml: string;
    if (opts?.singleItemCap) {
      const { itemId, maxUnits } = opts.singleItemCap;
      const qty = getItemCount(b.storedItems, itemId);
      const itemDef = ITEM_DEFINITIONS[itemId];
      tokensHtml = `
        <div class="insp-output-tokens">
          <span class="insp-output-token ${qty === 0 ? 'is-zero' : ''}" title="${esc(itemDef.displayName)}: ${fmtNum(qty)} / ${fmtNum(maxUnits)}">
            ${icon(itemIconFor(itemId))}
            <strong>${fmtNum(qty)}<span class="insp-output-cap"> / ${fmtNum(maxUnits)}</span></strong>
          </span>
        </div>`;
    } else if (hasItems) {
      const itemTokens = entries
        .map(([itemId, qty]) => {
          const itemDef = ITEM_DEFINITIONS[itemId];
          return `
            <span class="insp-output-token" title="${esc(itemDef.displayName)} ×${fmtNum(qty)}">
              ${icon(itemIconFor(itemId))}
              <strong>${fmtNum(qty)}</strong>
            </span>`;
        })
        .join('');
      const seedTokens = seedEntries
        .map(([seedId, qty]) => {
          const sDef = SEED_DEFINITIONS[seedId];
          return `
            <span class="insp-output-token" title="${esc(sDef.displayName)} ×${fmtNum(qty)}">
              ${icon('seed')}
              <strong>${fmtNum(qty)}</strong>
            </span>`;
        })
        .join('');
      tokensHtml = `
        <div class="insp-output-tokens ui-no-scrollbar scroll-fade-x">
          ${itemTokens}${seedTokens}
        </div>`;
    } else {
      tokensHtml = `<span class="insp-output-empty">Empty</span>`;
    }

    const fullBadge = isFull && !opts?.singleItemCap ? '<span class="insp-output-full">Full</span>' : '';
    const meterHtml = opts?.campBar
      ? `<div class="insp-progress insp-camp-bar ${isFull ? 'is-full' : ''}" role="progressbar" aria-label="Camp fill level" aria-valuenow="${fillPct}" aria-valuemin="0" aria-valuemax="100"><span style="width:${fillPct}%"></span></div>`
      : opts?.hideMeter
        ? ''
        : `<div class="insp-output-meter ${hasItems ? '' : 'is-empty'} ${isFull ? 'is-full' : ''}" aria-hidden="true"><span style="width:${hasItems ? Math.max(4, fillPct) : 0}%"></span></div>`;

    return `
      <div class="insp-collect-zone ${opts?.campBar ? 'is-camp-zone' : ''}">
        <div class="insp-output-strip ${hasItems ? 'has-items' : 'is-empty'} ${isFull ? 'is-full' : ''}">
          ${tokensHtml}
          ${fullBadge}
        </div>
        ${meterHtml}
        ${this.renderFixedCollectDock(state, b)}
      </div>`;
  }

  private renderFixedCollectDock(state: TownState, b: PlacedBuilding): string {
    const entries = Object.entries(b.storedItems).filter(([, qty]) => (qty ?? 0) > 0) as [
      StorableItemId,
      number,
    ][];
    const seedEntries = Object.entries(b.storedSeeds ?? {}).filter(
      ([, qty]) => (qty ?? 0) > 0,
    ) as [SeedItemId, number][];
    const totalUnits = entries.reduce((sum, [, qty]) => sum + qty, 0);
    const hasItems = entries.length > 0 || seedEntries.length > 0;
    const isPureFoodWorkshop = b.type === 'BAKERY' || b.type === 'SMOKEHOUSE';
    const edibleEntries = entries.filter(([id]) => isRpgInventoryFoodItem(id));
    const showDualFoodDock = isPureFoodWorkshop || edibleEntries.length > 0;

    if (showDualFoodDock) {
      const thLv = getTownHallLevel(state);
      const appetite = describeTownAppetite(state.pantryRations);
      const pantryFull = appetite.isFull;
      const sortedEdible = [...edibleEntries].sort(
        (a, c) => ITEM_DEFINITIONS[a[0]].pantryRations - ITEM_DEFINITIONS[c[0]].pantryRations,
      );
      const primaryEdible = sortedEdible.length > 0 ? sortedEdible[0]![0] : null;
      const meal = primaryEdible
        ? describeMealNourishmentForTown(state, primaryEdible)
        : describeMealNourishment(0);
      const canFeed = primaryEdible !== null && !pantryFull;
      const feedActAttr = primaryEdible
        ? `data-act="collect-feed" data-item="${primaryEdible}"`
        : 'data-act="collect-feed-all"';
      const feedLabel = pantryFull ? 'Satisfied' : 'Feed Town';
      const feedTitle = pantryFull
        ? 'Everyone in town is already Satisfied'
        : primaryEdible === null
          ? 'Nothing to feed'
          : `Feed ${ITEM_DEFINITIONS[primaryEdible].displayName} (${meal.label})`;

      const slotCap = calculateRpgInventorySlotCap(state);
      const materialCaps = calculateCoreMaterialCaps(state);
      const canBag =
        hasItems &&
        entries.some(([id]) => {
          if (isCoreMaterialId(id)) {
            return getItemCount(state.inventory, id) < materialCaps[id];
          }
          return (
            maxAddableToRpgInventory(
              state.seedPouch,
              state.inventory,
              thLv,
              { kind: 'item', itemId: id },
              { explicitSlotCap: slotCap },
            ) > 0
          );
        });
      const singleEntry = entries.length === 1 ? entries[0]![0] : null;
      const bagActAttr = singleEntry
        ? `data-act="collect-item" data-item="${singleEntry}"`
        : 'data-act="collect-all"';
      const hasCoreMaterial = entries.some(([id]) => isCoreMaterialId(id));
      const bagLabel = hasCoreMaterial ? 'Collect' : 'Bag';
      const bagTitle = !hasItems
        ? 'Nothing to store'
        : canBag
          ? hasCoreMaterial
            ? 'Collect materials & bag items'
            : 'Store in Inventory'
          : 'Inventory slots full';

      return `
        <div class="insp-collect-dock is-dual">
          <button
            type="button"
            class="insp-btn insp-collect-btn ${canFeed ? 'is-active' : 'is-empty'}"
            ${feedActAttr}
            ${canFeed ? '' : 'disabled'}
            title="${esc(feedTitle)}"
          >${icon('food')}<span>${esc(feedLabel)}</span></button>
          <button
            type="button"
            class="insp-btn insp-collect-btn is-bag-btn ${canBag ? 'is-active-alt' : 'is-empty'}"
            ${bagActAttr}
            ${canBag ? '' : 'disabled'}
            title="${esc(bagTitle)}"
          >${icon('bag')}<span>${esc(bagLabel)}</span></button>
        </div>`;
    }

    const singleItem = entries.length === 1 && seedEntries.length === 0 ? entries[0]![0] : null;
    const actAttr = singleItem
      ? `data-act="collect-item" data-item="${singleItem}"`
      : 'data-act="collect-all"';
    const thLv = getTownHallLevel(state);
    const materialCaps = calculateCoreMaterialCaps(state);
    const slotCap = calculateRpgInventorySlotCap(state);
    const anyBagItem = seedEntries.length > 0 || entries.some(([id]) => isRpgInventoryItem(id));
    const canCollectAny =
      hasItems &&
      (entries.some(([id]) => {
        if (isCoreMaterialId(id)) {
          return getItemCount(state.inventory, id) < materialCaps[id];
        }
        return (
          maxAddableToRpgInventory(
            state.seedPouch,
            state.inventory,
            thLv,
            { kind: 'item', itemId: id },
            { explicitSlotCap: slotCap },
          ) > 0
        );
      }) ||
        seedEntries.some(
          ([seedId]) =>
            maxAddableToRpgInventory(
              state.seedPouch,
              state.inventory,
              thLv,
              { kind: 'seed', seedId },
              { explicitSlotCap: slotCap },
            ) > 0,
        ));
    const totalStoredWithSeeds =
      totalUnits + seedEntries.reduce((sum, [, qty]) => sum + qty, 0);
    const collectBtnIcon =
      anyBagItem && entries.every(([id]) => isRpgInventoryItem(id)) ? 'bag' : 'crate';
    const collectBtnLabel = !hasItems ? 'Collect' : canCollectAny ? 'Collect' : anyBagItem ? 'Bag Full' : 'Full';
    return `
      <div class="insp-collect-dock">
        <button
          type="button"
          class="insp-btn insp-collect-btn ${canCollectAny ? 'is-active' : 'is-empty'}"
          ${actAttr}
          ${canCollectAny ? '' : 'disabled'}
          title="${hasItems ? (canCollectAny ? `Collect ${fmtNum(totalStoredWithSeeds)} stored ${totalStoredWithSeeds === 1 ? 'item' : 'items'}` : 'Storage or Inventory is full') : 'Nothing to collect'}"
        >${icon(collectBtnIcon)}<span>${collectBtnLabel}</span></button>
      </div>`;
  }

  private renderFarmSplitBuilding(
    state: TownState,
    b: PlacedBuilding,
    head: string,
    demolishStrip: string,
  ): string {
    const beds = expandFarmBedsForLevel(b.cropBeds, b.level);
    const plantedBeds = beds.filter((bed) => Boolean(bed.seedId));
    const hasFarmer = b.assignedWorkers > 0;
    const hungerMult = hungerProductionMultiplier(state);
    const baseSpeedMult =
      b.assignedWorkers >= 2 && b.waterTrip != null
        ? 1.0
        : hasFarmer
          ? buildingProductionSpeedMultiplier(b)
          : 1;
    const effectiveBedRate = hasFarmer ? baseSpeedMult * hungerMult : 1;
    let nextRemSec = Infinity;
    for (const bed of plantedBeds) {
      if (!bed.seedId) continue;
      const rawRem = Math.max(0, SEED_DEFINITIONS[bed.seedId].growSeconds - bed.elapsedSeconds);
      const rem = Math.max(0, Math.ceil(rawRem / Math.max(0.01, effectiveBedRate)));
      if (rem < nextRemSec) nextRemSec = rem;
    }
    const waterMax = farmMaxWaterForLevel(b.level);
    const waterCur = Math.max(0, Math.min(waterMax, b.waterCurrent ?? waterMax));
    const waterPct = Math.max(
      0,
      Math.min(100, Math.round((waterCur / Math.max(1, waterMax)) * 100)),
    );
    const threshold = farmWaterRefillThreshold(b.level);
    const hasWaterTrip = b.waterTrip != null;

    const statusText = !hasFarmer
      ? plantedBeds.length === 0
        ? 'Assign a Farmer to plant'
        : 'Paused — assign Farmer'
      : b.assignedWorkers === 1 && hasWaterTrip && plantedBeds.length > 0
        ? 'Finishing well trip, then tending'
        : plantedBeds.length === 0
          ? 'Tap an empty bed to plant'
          : `Next harvest · ${formatCountdownSeconds(roundCountdownSeconds(nextRemSec))}`;

    let waterNote: string;
    let waterNoteTone = '';
    if (hasWaterTrip) {
      waterNote =
        b.assignedWorkers >= 2
          ? '2nd Farmer fetching water (+20)…'
          : 'Farmer fetching water (+20)…';
      waterNoteTone = 'is-fetching';
    } else if (!hasFarmer && waterCur <= threshold) {
      waterNote = 'Assign a Farmer to refill water';
      waterNoteTone = 'is-warn';
    } else if (hasFarmer && plantedBeds.length > 0 && waterCur <= threshold) {
      waterNote = 'Refill queued — after harvest';
    } else if (waterCur >= waterMax) {
      waterNote = 'Full — ready for planting';
    } else {
      waterNote = `Auto-refills at ≤ ${threshold} Water`;
    }

    const thLv = getTownHallLevel(state);
    const ownedSeeds = getUnlockedOwnedSeeds(state.seedPouch, thLv);
    const selectedSeed = resolveActiveSeedForFarmPlot(
      state.seedPouch,
      thLv,
      beds,
      this.selectedSeedByFarmId.get(b.id) ?? null,
    );
    if (selectedSeed) {
      this.selectedSeedByFarmId.set(b.id, selectedSeed);
    } else {
      this.selectedSeedByFarmId.delete(b.id);
    }
    const mobileTouchMode = this.isMobileTouchFarmMode();

    const seedsHtml =
      ownedSeeds.length > 0
        ? `<div class="insp-farm-seeds-row ui-no-scrollbar scroll-fade-x" role="group" aria-label="Select seed">${ownedSeeds
            .map((sid) => {
              const sDef = SEED_DEFINITIONS[sid];
              const cDef = ITEM_DEFINITIONS[sDef.cropId];
              const qty = getSeedCount(state.seedPouch, sid);
              const isSelected = sid === selectedSeed;
              return `<button type="button" class="insp-farm-seed-token is-selectable ${isSelected ? 'is-selected' : ''}" data-act="select-farm-seed" data-seed="${sid}" aria-pressed="${isSelected}" title="Select ${esc(cDef.displayName)} (${fmtNum(qty)} in Seed Pouch)">${icon(itemIconFor(sDef.cropId))}<strong>${fmtNum(qty)}</strong></button>`;
            })
            .join('')}</div>`
        : state.travelingMerchant
          ? `<button type="button" class="insp-btn insp-btn-ghost insp-xs-btn" data-act="open-cart">${icon('cart')}Seed Wagon</button>`
          : `<span class="insp-farm-seeds-empty">No seeds in Seed Pouch</span>`;

    const emptyCount = beds.filter((bed) => bed.seedId === null).length;
    const readyCount = beds.filter(
      (bed) => bed.seedId !== null && bed.totalSeconds > 0 && bed.elapsedSeconds + 1e-7 >= bed.totalSeconds,
    ).length;
    const hasCrateItems = buildingStoredUnits(b) > 0 || Object.keys(b.storedSeeds ?? {}).length > 0;
    const autoReplantOn = Boolean(b.autoReplant);
    const farmToolsHtml = `
      <div class="insp-care-actions" style="margin-bottom:6px;gap:4px;flex-wrap:wrap;">
        <button type="button" class="insp-btn insp-btn-primary insp-xs-btn" data-act="plant-all-empty" data-seed="${selectedSeed ?? ''}" ${!hasFarmer || emptyCount === 0 || !selectedSeed ? 'disabled' : ''}>Plant All${selectedSeed ? ` (${esc(ITEM_DEFINITIONS[SEED_DEFINITIONS[selectedSeed].cropId].displayName)})` : ''}</button>
        <button type="button" class="insp-btn insp-btn-confirm insp-xs-btn" data-act="harvest-all-farm" ${readyCount === 0 && !hasCrateItems ? 'disabled' : ''}>Harvest All</button>
        <button type="button" class="insp-btn ${autoReplantOn ? 'insp-btn-confirm' : 'insp-btn-ghost'} insp-xs-btn" data-act="toggle-auto-replant" data-next="${autoReplantOn ? '0' : '1'}" aria-pressed="${autoReplantOn}">Auto-Replant: ${autoReplantOn ? 'On' : 'Off'}</button>
      </div>`;

    return `
      ${head}
      ${demolishStrip}
      <div class="tf-split-body is-sidebar-split insp-split-body">
        <div class="tf-split-col insp-split-left is-template-left ui-no-scrollbar">
          ${this.renderWorkerRow(state, b)}
          <div class="tf-split-pane insp-farm-summary-pane">
            <div class="insp-pane-head">
              <span>Field</span>
              <span class="insp-pane-count">${plantedBeds.length} / ${beds.length}</span>
            </div>
            <div class="insp-farm-summary-note insp-farm-field-note ${!hasFarmer ? 'is-warn' : plantedBeds.length === 0 && !b.waterTrip ? 'is-idle-hint' : ''}">${esc(statusText)}</div>
            <div class="insp-kv-divider" aria-hidden="true"></div>
            <div class="insp-pane-head insp-water-head">
              <span class="insp-water-head-label">${icon('water')}<span>Water</span></span>
              <span class="insp-pane-count">${fmtNum(waterCur)} / ${fmtNum(waterMax)}</span>
            </div>
            <div class="insp-progress insp-water-bar is-water ${waterCur <= threshold ? 'is-low' : ''}" role="progressbar" aria-label="Farm Plot Water" aria-valuenow="${waterPct}" aria-valuemin="0" aria-valuemax="100"><span style="width:${waterPct}%"></span></div>
            <div class="insp-farm-summary-note insp-farm-water-note ${waterNoteTone}">${esc(waterNote)}</div>
            <div class="insp-kv-divider" aria-hidden="true"></div>
            <div class="insp-pane-head insp-seeds-inline-head">
              <span>Seeds</span>
              ${seedsHtml}
            </div>
          </div>
          ${this.renderCollectZone(state, b)}
        </div>
        <div class="tf-split-pane is-scroll insp-scroll-body ui-no-scrollbar scroll-fade-y insp-split-right">
          <div class="insp-pane-head">
            <span>Crop Beds</span>
            <span class="insp-pane-count">${beds.length} Plots</span>
          </div>
          ${farmToolsHtml}
          ${this.renderFarmBedsList(state, b, selectedSeed, mobileTouchMode)}
        </div>
      </div>`;
  }

  private renderFarmBedsList(
    state: TownState,
    b: PlacedBuilding,
    selectedSeed: SeedItemId | null,
    mobileTouchMode: boolean,
  ): string {
    const beds = expandFarmBedsForLevel(b.cropBeds, b.level);
    const hasFarmer = b.assignedWorkers > 0;
    const hungerMult = hungerProductionMultiplier(state);
    const baseSpeedMult =
      b.assignedWorkers >= 2 && b.waterTrip != null
        ? 1.0
        : hasFarmer
          ? buildingProductionSpeedMultiplier(b)
          : 1;
    const bedRate = hasFarmer ? baseSpeedMult * hungerMult : 1;
    const selCropName = selectedSeed
      ? ITEM_DEFINITIONS[SEED_DEFINITIONS[selectedSeed].cropId].displayName
      : null;

    const pills = beds
      .map((bed) => {
        if (bed.seedId) {
          const sDef = SEED_DEFINITIONS[bed.seedId];
          const cDef = ITEM_DEFINITIONS[sDef.cropId];
          const pct =
            bed.totalSeconds > 0
              ? Math.max(0, Math.min(100, (bed.elapsedSeconds / bed.totalSeconds) * 100))
              : 100;
          const rawRem = Math.max(0, bed.totalSeconds - bed.elapsedSeconds);
          const rem = roundCountdownSeconds(rawRem / Math.max(0.01, bedRate));
          const uprootArmed = this.uprootArmedKey === `${b.id}:${bed.bedIndex}`;
          return `
            <div class="farm-bed-pill is-growing">
              <span class="farm-bed-ico">${icon(itemIconFor(sDef.cropId))}</span>
              <div class="farm-bed-main">
                <div class="farm-bed-top">
                  <strong class="farm-bed-title">${esc(cDef.displayName)}</strong>
                  <span class="farm-bed-time">${rem > 0 ? `${formatCountdownSeconds(rem)} left` : 'Done'}</span>
                </div>
                <div class="insp-progress farm-bed-prog"><span style="width:${pct.toFixed(1)}%"></span></div>
              </div>
              <button type="button" class="insp-btn ${uprootArmed ? 'insp-btn-danger' : 'insp-btn-ghost is-danger'} insp-xs-btn farm-bed-uproot" data-act="uproot-bed" data-bed="${bed.bedIndex}" title="${uprootArmed ? 'Tap again to uproot' : `Uproot ${esc(cDef.displayName)}`}" aria-label="${uprootArmed ? 'Confirm uproot' : 'Uproot'}">
                ${uprootArmed ? 'Uproot?' : icon('trash')}
              </button>
            </div>`;
        }

        // On mobile/touch inside the Farm Plot menu, tapping an empty bed plants the selected seed
        // directly in 1 tap so players can mix crops effortlessly without a secondary modal detour.
        const directPlant = mobileTouchMode && hasFarmer && selectedSeed !== null;
        if (directPlant) {
          return `
            <button type="button" class="farm-bed-pill is-empty" data-act="plant-bed" data-bed="${bed.bedIndex}" data-seed="${selectedSeed}">
              <span class="farm-bed-ico is-empty">${icon(itemIconFor(SEED_DEFINITIONS[selectedSeed].cropId))}</span>
              <span class="farm-bed-main">
                <strong class="farm-bed-title">Bed #${bed.bedIndex + 1}</strong>
                <span class="farm-bed-sub">Tap to plant ${esc(selCropName!)}</span>
              </span>
            </button>`;
        }

        return `
          <button type="button" class="farm-bed-pill is-empty" data-act="open-seed-picker" data-bed="${bed.bedIndex}">
            <span class="farm-bed-ico is-empty">${icon('seed')}</span>
            <span class="farm-bed-main">
              <strong class="farm-bed-title">Bed #${bed.bedIndex + 1}</strong>
              <span class="farm-bed-sub">${hasFarmer ? 'Tap to select seed' : 'Tap to assign & plant'}</span>
            </span>
          </button>`;
      })
      .join('');

    return `<div class="farm-bed-list">${pills}</div>`;
  }

  private renderLivestockSplitBuilding(
    state: TownState,
    b: PlacedBuilding,
    head: string,
    demolishStrip: string,
  ): string {
    const def = BUILDING_DEFINITIONS[b.type];
    const species = def.blueprint.livestockSpecies!;
    const spec = LIVESTOCK_SPECS[species];
    const pen = b.livestock ?? {
      species,
      cycleSecondsElapsed: 0,
      yieldCycleCounter: 0,
    };
    const herdCount = herdCountForPenLevel(b.level);
    const hungerMult = hungerProductionMultiplier(state);
    const hasWorker = b.assignedWorkers > 0;
    const primaryQty = primaryYieldPerCycleForLevel(species, b.level);
    const primaryName = ITEM_DEFINITIONS[spec.primaryYieldItem].displayName;
    const hourly = computePenHourlyYields(species, b.level);
    const storageFull = isBuildingStorageFull(b);
    const cyclePct =
      spec.cycleSeconds > 0
        ? Math.min(100, Math.max(0, (pen.cycleSecondsElapsed / spec.cycleSeconds) * 100))
        : 0;
    const remSec = hasWorker
      ? roundCountdownSeconds(Math.max(0, (spec.cycleSeconds - pen.cycleSecondsElapsed) / hungerMult))
      : 0;
    const statusLabel = !hasWorker
      ? `Assign ${def.workerRoleTitle} to tend`
      : storageFull
        ? 'Crate full — Collect or wait for Hauler'
        : `${primaryName} ×${primaryQty} · ${formatCountdownSeconds(remSec)} left`;
    const hourlyParts = [
      `${Math.round(hourly.primaryPerHour * hungerMult)} ${primaryName}/hr`,
    ];
    if (hourly.secondaryItem && hourly.secondaryPerHour > 0) {
      hourlyParts.push(
        `+${hourly.secondaryPerHour.toFixed(1).replace(/\.0$/, '')} ${ITEM_DEFINITIONS[hourly.secondaryItem].displayName}/hr`,
      );
    }

    return `
      ${head}
      ${demolishStrip}
      <div class="tf-split-body is-sidebar-split insp-split-body">
        <div class="tf-split-col insp-split-left is-template-left">
          ${this.renderWorkerRow(state, b)}
          <div class="insp-left-middle-stack">
            <div class="tf-split-pane insp-care-pane">
              <div class="insp-pane-head">
                <span>Pasture Grazing</span>
                <span class="insp-pane-count">${herdCount} ${esc(spec.pluralName)}</span>
              </div>
              <div class="insp-progress insp-trough-prog"><span style="width:${cyclePct.toFixed(1)}%"></span></div>
              <div class="insp-farm-summary-note ${!hasWorker || storageFull ? 'is-warn' : ''}">${esc(statusLabel)}</div>
            </div>
          </div>
          ${this.renderCollectZone(state, b)}
        </div>
        <div class="tf-split-pane is-scroll insp-scroll-body ui-no-scrollbar scroll-fade-y insp-split-right">
          <div class="insp-pane-head">
            <span>Herd Output</span>
            <span class="insp-pane-count">${herdCount} ${esc(spec.pluralName)} Grazing</span>
          </div>
          <div class="insp-summary-row">
            ${icon(buildingIconFor(b.type))}
            <span>Hourly Yield</span>
            <strong>${esc(hourlyParts.join(' · '))}</strong>
          </div>
          <div class="insp-summary-row">
            ${icon('clock')}
            <span>Cycle Time</span>
            <strong>${esc(formatDurationCompact(spec.cycleSeconds))}</strong>
          </div>
          <div class="insp-farm-summary-note">Free-grazing herd — no trough refills or breeding needed. Upgrade ${esc(def.displayName)} to grow your herd and output.</div>
        </div>
      </div>`;
  }

  private renderWorkshopSplitBuilding(
    state: TownState,
    b: PlacedBuilding,
    head: string,
    demolishStrip: string,
  ): string {
    const def = BUILDING_DEFINITIONS[b.type];
    const recipes = getRecipesForWorkshop(b.type as WorkshopBuildingType);
    const queue = b.craftQueue ?? [];
    const qLen = queue.length;
    const qCap = workshopQueueCapacityForLevel(b.level);
    const qMaxTotal = Math.max(WORKSHOP_MAX_QUEUE_SLOTS, qCap, qLen);
    const queueFull = qLen >= qCap;
    const hasWorker = b.assignedWorkers > 0;
    const hungerMult = hungerProductionMultiplier(state);
    const storageFull = isBuildingStorageFull(b);

    let queueStatusHtml = '';
    if (qLen > 0) {
      const activeSlot = queue[0]!;
      const activeSlotId = activeSlot.id ?? '';
      const activeArmKey = activeSlotId ? `${b.id}:${activeSlotId}` : `${b.id}:0`;
      const activeArmed = this.cancelActiveCraftArmedKey === activeArmKey;
      const rem = roundCountdownSeconds(
        (activeSlot.totalSeconds - activeSlot.elapsedSeconds) / hungerMult,
      );
      if (activeArmed) {
        queueStatusHtml = `<span class="insp-q-status is-armed">Tap again to cancel (0% refund)</span>`;
      } else if (!hasWorker) {
        queueStatusHtml = `<span class="insp-q-status is-paused">Paused</span>`;
      } else if (storageFull) {
        queueStatusHtml = `<span class="insp-q-status is-paused">Output Full</span>`;
      } else {
        queueStatusHtml = `<span class="insp-q-status is-active">${formatCountdownSeconds(rem)} left</span>`;
      }
    }

    const slotCells: string[] = [];
    for (let idx = 0; idx < qMaxTotal; idx += 1) {
      const slot = queue[idx];
      if (slot) {
        const outDef = ITEM_DEFINITIONS[slot.outputItem];
        const rem = roundCountdownSeconds(
          (slot.totalSeconds - slot.elapsedSeconds) / hungerMult,
        );
        const slotId = slot.id ?? '';
        const armKey = slotId ? `${b.id}:${slotId}` : `${b.id}:${idx}`;
        const isActive = idx === 0;
        const armed = isActive && this.cancelActiveCraftArmedKey === armKey;
        const pct =
          isActive && slot.totalSeconds > 0
            ? Math.min(100, Math.max(0, (slot.elapsedSeconds / slot.totalSeconds) * 100))
            : 0;
        const qtyBadge =
          slot.outputQty > 1
            ? `<span class="insp-q-slot-qty">×${fmtNum(slot.outputQty)}</span>`
            : '';
        const progBar = isActive
          ? `<span class="insp-q-slot-prog" aria-hidden="true"><span style="width:${pct.toFixed(1)}%"></span></span>`
          : '';
        const slotTitle = isActive
          ? armed
            ? `Tap again to cancel ${outDef.displayName} (0% refund)`
            : `${outDef.displayName} · ${formatCountdownSeconds(rem)} left — tap to cancel (0% refund)`
          : `${outDef.displayName} (queued) — tap to cancel (100% refund)`;
        slotCells.push(`
          <button
            type="button"
            class="insp-q-slot ${isActive ? 'is-active' : 'is-filled'} ${armed ? 'is-armed' : ''}"
            data-act="cancel-craft"
            data-idx="${idx}"
            data-slot-id="${esc(slotId)}"
            title="${esc(slotTitle)}"
            aria-label="${esc(slotTitle)}"
          >
            <span class="insp-q-slot-ico">${icon(itemIconFor(slot.outputItem))}</span>
            ${qtyBadge}
            <span class="insp-q-slot-x" aria-hidden="true">×</span>
            ${progBar}
          </button>`);
      } else if (idx < qCap) {
        slotCells.push(
          `<div class="insp-q-slot is-empty" title="Open queue slot" aria-label="Open queue slot ${idx + 1}"></div>`,
        );
      } else {
        const unlockLv = workshopQueueSlotUnlockLevel(idx);
        slotCells.push(
          `<div class="insp-q-slot is-locked" title="Unlocks at ${esc(def.displayName)} Lv.${unlockLv}" aria-label="Locked queue slot (Lv.${unlockLv})"><span class="insp-q-slot-lv">Lv.${unlockLv}</span></div>`,
        );
      }
    }
    const queueBodyHtml = `<div class="insp-queue-grid" role="list" aria-label="Craft queue slots">${slotCells.join('')}</div>`;

    const thLv = getTownHallLevel(state);
    const rows = recipes
      .map((raw) => {
        const scaled = getScaledWorkshopRecipe(raw.id, b.level);
        const reqTh = Math.max(
          WORKSHOP_RECIPES[raw.id].unlockTownHallLevel,
          ITEM_DEFINITIONS[scaled.outputItem].unlockTownHallLevel,
        );
        const lockedByTh = thLv < reqTh || !isItemUnlockedForTownHall(scaled.outputItem, thLv);
        const lockedByBldg = b.level < scaled.unlockBuildingLevel;
        const locked = lockedByTh || lockedByBldg;
        const outDef = ITEM_DEFINITIONS[scaled.outputItem];
        const canPay = Object.entries(scaled.inputs).every(
          ([k, qty]) => getItemCount(state.inventory, k as StorableItemId) >= (qty ?? 0),
        );
        const inputChips = Object.entries(scaled.inputs)
          .map(([k, qty]) => {
            const id = k as StorableItemId;
            const need = qty ?? 0;
            const have = getItemCount(state.inventory, id);
            const ok = have >= need;
            const inDef = ITEM_DEFINITIONS[id];
            return `<span class="cost-chip ${ok ? 'is-ready' : 'is-short'}" title="${esc(formatCostTooltip(inDef.displayName, need, have))}">${icon(itemIconFor(id))}<span>${formatCostRatio(need, have, false)}</span></span>`;
          })
          .join('');
        const rationsPill =
          outDef.pantryRations > 0
            ? (() => {
                const meal = describeMealNourishmentForTown(state, scaled.outputItem);
                return `<span class="insp-rations-pill" title="${meal.label} for Town Food">${icon('food')}${meal.shortLabel}</span>`;
              })()
            : '';
        const batchSuffix =
          scaled.outputQty > 1
            ? `<span class="insp-recipe-qty">×${scaled.outputQty}</span>`
            : '';
        const lockText = lockedByTh
          ? `TH Lv.${reqTh}`
          : `Lv.${scaled.unlockBuildingLevel}`;
        return `
          <div class="insp-recipe-row ${locked ? 'is-locked' : ''}">
            <div class="insp-recipe-info">
              <div class="insp-recipe-title">
                ${icon(itemIconFor(scaled.outputItem))}
                <strong>${esc(outDef.displayName)}</strong>${batchSuffix}
                ${rationsPill}
              </div>
              <div class="insp-cost-row">${inputChips}</div>
            </div>
            <button type="button" class="insp-btn insp-btn-primary insp-xs-btn insp-recipe-btn" data-act="queue-craft" data-rid="${scaled.id}" ${locked || !hasWorker || queueFull || !canPay ? 'disabled' : ''}>
              ${locked ? esc(lockText) : queueFull ? 'Full' : 'Craft'}
            </button>
          </div>`;
      })
      .join('');

    const standingRid = b.standingRecipeId ?? null;
    const standingLabel = standingRid
      ? ITEM_DEFINITIONS[WORKSHOP_RECIPES[standingRid].outputItem].displayName
      : 'Off';
    const standingChipsHtml = [
      `<button type="button" class="insp-btn ${standingRid === null ? 'insp-btn-confirm' : 'insp-btn-ghost'} insp-xs-btn" data-act="set-standing-order" data-rid="">Off</button>`,
      ...recipes
        .filter(
          (r) =>
            thLv >= Math.max(r.unlockTownHallLevel, ITEM_DEFINITIONS[r.outputItem].unlockTownHallLevel) &&
            b.level >= r.unlockBuildingLevel,
        )
        .map((r) => {
          const active = standingRid === r.id;
          return `<button type="button" class="insp-btn ${active ? 'insp-btn-confirm' : 'insp-btn-ghost'} insp-xs-btn" data-act="set-standing-order" data-rid="${r.id}">${esc(ITEM_DEFINITIONS[r.outputItem].displayName)}</button>`;
        }),
    ].join('');

    return `
      ${head}
      ${demolishStrip}
      <div class="tf-split-body is-sidebar-split insp-split-body">
        <div class="tf-split-col insp-split-left is-template-left">
          ${this.renderWorkerRow(state, b)}
          <div class="insp-left-middle-stack">
            <div class="tf-split-pane insp-queue-pane">
              <div class="insp-pane-head">
                <span>Queue</span>
                <span class="insp-q-head-meta">${queueStatusHtml}<span class="insp-pane-count">${qLen} / ${qCap}</span></span>
              </div>
              ${queueBodyHtml}
              <div class="insp-kv-divider" aria-hidden="true"></div>
              <div class="insp-pane-head">
                <span>Auto-Maintain</span>
                <span class="insp-pane-count">${esc(standingLabel)}</span>
              </div>
              <div class="insp-care-actions" style="flex-wrap:wrap;gap:4px;">${standingChipsHtml}</div>
            </div>
          </div>
          ${this.renderCollectZone(state, b)}
        </div>
        <div class="tf-split-pane is-scroll insp-scroll-body ui-no-scrollbar scroll-fade-y insp-split-right">
          <div class="insp-pane-head">
            <span>Recipes</span>
            <span class="insp-pane-count">${recipes.length}</span>
          </div>
          <div class="insp-recipe-list">${rows}</div>
        </div>
      </div>`;
  }

  private renderTree(state: TownState, tree: WildTree): string {
    const spec = TREE_STAGE_SPECS[tree.stage];
    const info = describeWildTreeClearing(state, tree);
    const head = this.renderHeader(
      thumb3dImg(treeThumbUrl(tree.species)),
      spec.displayName,
      formatTreeSpecies(tree.species),
    );
    if (tree.clearingJob) {
      const job = tree.clearingJob;
      const pct = job.totalSeconds > 0 ? (1 - job.remainingSeconds / job.totalSeconds) * 100 : 100;
      return `
        ${head}
        ${this.renderActiveProgressBody({
          iconHtml: icon('axe'),
          label: 'Chopping',
          pct,
          remainingSeconds: job.remainingSeconds / hungerProductionMultiplier(state),
          enRoute: !job.workerArrived,
        })}`;
    }
    const disabled = !info.canDispatch;
    return `
      ${head}
      <div class="insp-single-col">
        <div class="tf-split-pane insp-left-middle insp-scroll-body ui-no-scrollbar scroll-fade-y insp-compact-card">
          <div class="insp-compact-meta-line">
            <span>${icon('wood')}+${fmtNum(info.woodYield)} Wood</span>
            <span>${icon('clock')}${formatDurationCompact(info.chopSeconds)}</span>
          </div>
          <button type="button" class="insp-btn insp-btn-primary insp-compact-action" data-act="chop-tree" ${disabled ? 'disabled' : ''}>
            ${icon('axe')}<span>${disabled ? esc(info.disabledReason ?? 'Cannot Chop') : `Chop (+${info.woodYield} Wood)`}</span>
          </button>
        </div>
      </div>`;
  }

  private renderObstacle(state: TownState, obs: GroundObstacle): string {
    const spec = GROUND_OBSTACLE_SPECS[obs.kind];
    const info = describeGroundObstacleClearing(state, obs);
    const head = this.renderHeader(
      thumb3dImg(obstacleThumbUrl(obs.kind)),
      spec.displayName,
    );
    if (obs.clearingJob) {
      const job = obs.clearingJob;
      const pct = job.totalSeconds > 0 ? (1 - job.remainingSeconds / job.totalSeconds) * 100 : 100;
      return `
        ${head}
        ${this.renderActiveProgressBody({
          iconHtml: icon('shovel'),
          label: 'Clearing',
          pct,
          remainingSeconds: job.remainingSeconds / hungerProductionMultiplier(state),
          enRoute: !job.workerArrived,
        })}`;
    }
    const yieldName = ITEM_DEFINITIONS[info.yieldItem].displayName;
    return `
      ${head}
      <div class="insp-single-col">
        <div class="tf-split-pane insp-left-middle insp-scroll-body ui-no-scrollbar scroll-fade-y insp-compact-card">
          <div class="insp-compact-meta-line">
            <span>${icon(itemIconFor(info.yieldItem))}+${fmtNum(info.yieldAmount)} ${esc(yieldName)}</span>
            <span>${icon('clock')}${formatDurationCompact(info.clearSeconds)}</span>
          </div>
          <button type="button" class="insp-btn insp-btn-primary insp-compact-action" data-act="clear-obstacle" ${!info.canDispatch ? 'disabled' : ''}>
            ${icon('shovel')}<span>${info.canDispatch ? `Clear (+${info.yieldAmount} ${yieldName})` : esc(info.disabledReason ?? 'Blocked')}</span>
          </button>
        </div>
      </div>`;
  }

  private renderPond(state: TownState, pond: NaturalPond): string {
    const info = describePondClearing(state, pond);
    const head = this.renderHeader(
      icon('pond'),
      pond.name || 'Natural Pond',
      `${info.fishAvailable}/${POND_MAX_FISH} Fish`,
    );
    if (pond.clearingJob) {
      const job = pond.clearingJob;
      const pct = job.totalSeconds > 0 ? (1 - job.remainingSeconds / job.totalSeconds) * 100 : 100;
      return `
        ${head}
        ${this.renderActiveProgressBody({
          iconHtml: icon('shovel'),
          label: 'Filling',
          pct,
          remainingSeconds: job.remainingSeconds / hungerProductionMultiplier(state),
          enRoute: !job.workerArrived,
          toneClass: 'is-pond',
        })}`;
    }
    const thLv = getTownHallLevel(state);
    const fishUnlocked =
      thLv >= POND_FISHING_UNLOCK_TH_LEVEL && isItemUnlockedForTownHall('FISH', thLv);
    const cd = Math.ceil(pond.fishingCooldownRemainingSeconds ?? 0);
    let fishBtnLabel: string;
    if (!fishUnlocked) {
      fishBtnLabel = `Requires Town Hall Lv.${POND_FISHING_UNLOCK_TH_LEVEL}`;
    } else if (info.fishAvailable <= 0) {
      fishBtnLabel = `Restocking (${formatCountdownSeconds(Math.max(1, POND_FISH_REGEN_SECONDS - Math.floor(pond.fishRegenElapsedSeconds ?? 0)))})`;
    } else if (!info.canFish && info.fishDisabledReason) {
      fishBtnLabel = cd > 0 ? `Cast Line (${cd}s)` : info.fishDisabledReason;
    } else if (cd > 0) {
      fishBtnLabel = `Cast Line (${cd}s)`;
    } else {
      fishBtnLabel = `Cast Line (${info.fishAvailable}/${POND_MAX_FISH})`;
    }
    return `
      ${head}
      <div class="insp-single-col">
        <div class="tf-split-pane insp-left-middle insp-scroll-body ui-no-scrollbar scroll-fade-y insp-compact-card">
          <div class="insp-pond-actions">
            <button type="button" class="insp-btn insp-btn-confirm" data-act="fish-pond" ${!info.canFish ? 'disabled' : ''}>
              ${icon('fish')}<span>${esc(fishBtnLabel)}</span>
            </button>
            <button type="button" class="insp-btn insp-btn-ghost insp-pond-fill-btn" data-act="fill-pond" ${!info.canDispatch ? 'disabled' : ''}>
              <span class="insp-pond-fill-left">${icon('shovel')}<span>${info.canDispatch ? 'Fill In Pond' : esc(info.disabledReason ?? 'Blocked')}</span></span>
              <span class="insp-pond-fill-meta">${icon('clock')}${formatDurationCompact(info.fillDurationSeconds)}</span>
            </button>
          </div>
        </div>
      </div>`;
  }

  private renderRimPlot(state: TownState, bType: BuildingType): string {
    const def = BUILDING_DEFINITIONS[bType];
    const cost = buildCostFor(bType);
    const thLv = getTownHallLevel(state);
    const cur = countBuildingsOfType(state, bType);
    const max = maxAllowedBuildingsForType(bType, thLv);
    const reqTh = unlockTownHallLevel(bType);
    const locked = thLv < reqTh;
    const capped = !locked && cur >= max;
    const nextCap = capped ? nextBuildingCapUnlock(bType, thLv) : null;
    const afford = canAffordTownCost(state, cost);
    const idle = calculateAvailableWorkers(state);
    const disabled = locked || capped || !afford || idle <= 0;

    let label = `Build ${def.displayName}`;
    if (locked) label = `Requires Town Hall Lv.${reqTh}`;
    else if (capped) label = nextCap ? `Limit ${cur}/${max} (+${nextCap.delta} at TH${nextCap.thLevel})` : `Limit ${cur}/${max}`;
    else if (!afford) label = 'Need Materials';
    else if (idle <= 0) label = 'Need 1 Idle Villager';

    const head = this.renderHeader(
      thumb3dImg(buildingThumbUrl(bType, 1)),
      bType === 'LOGGING_CAMP' ? 'Forest Rim Plot' : 'Cliff Rim Plot',
      `${def.displayName} (${cur}/${max}) · ${formatDurationCompact(initialConstructionSecondsFor(bType))}`,
    );
    return `
      ${head}
      <div class="insp-single-col">
        <div class="tf-split-pane insp-left-middle insp-scroll-body ui-no-scrollbar scroll-fade-y insp-compact-card">
          <div class="insp-cost-row">${townCostChips(cost, state)}</div>
          <button type="button" class="insp-btn insp-btn-primary insp-compact-action" data-act="build-rim" ${disabled ? 'disabled' : ''}>
            ${icon('hammer')}<span>${esc(label)}</span>
          </button>
        </div>
      </div>`;
  }

  private renderPath(state: TownState, mr: number, mc: number): string {
    const pt = getPathAt(state, mr, mc);
    if (!pt) return '';
    const def = PATH_DEFINITIONS[pt];
    const head = this.renderHeader(
      thumb3dImg(pathThumbUrl(pt)),
      def.displayName,
      def.isRoad ? `+${Math.round((def.speedMultiplier - 1) * 100)}% walk speed` : '',
    );
    return `
      ${head}
      <div class="insp-single-col">
        <div class="tf-split-pane insp-left-middle insp-scroll-body ui-no-scrollbar scroll-fade-y insp-compact-card">
          <span class="insp-compact-note">Removing returns 50% of construction materials.</span>
          <button type="button" class="insp-btn insp-btn-ghost is-danger insp-compact-action" data-act="remove-path" title="50% material refund">
            ${icon('trash')}<span>Remove ${esc(def.displayName)}</span>
          </button>
        </div>
      </div>`;
  }

  private renderMerchant(state: TownState): string {
    const m = state.travelingMerchant;
    const thLv = getTownHallLevel(state);
    const board = state.charterBoard ?? null;
    const hasCharters = thLv >= CHARTER_UNLOCK_TH_LEVEL && board && board.orders.length > 0;
    if (!m && !hasCharters) return '';

    const remSec = m ? merchantRemainingDaylightSeconds(state) : 0;
    const leavesText = m
      ? `${formatCountdownSeconds(roundCountdownSeconds(remSec))} left`
      : 'Charter Board Open';
    const caps = calculateCoreMaterialCaps(state);
    const slotCap = calculateRpgInventorySlotCap(state);
    const totalPages = m ? Math.max(MAX_MERCHANT_BATCHES_PER_DAY, m.batchSerial + 1) : 0;
    const pageNum = m ? m.batchSerial + 1 : 0;
    const isFinalPage = !m || pageNum >= MAX_MERCHANT_BATCHES_PER_DAY;
    const skipBtnTitle = m
      ? `Skip Page ${pageNum} for today and view Page ${pageNum + 1} of ${MAX_MERCHANT_BATCHES_PER_DAY}`
      : '';
    const skipBtnHtml = isFinalPage
      ? ''
      : `<button type="button" class="insp-head-btn insp-skip-page-btn" data-act="merchant-trade" data-offer="${MERCHANT_SKIP_PAGE_OFFER_ID}" title="${esc(skipBtnTitle)}" aria-label="${esc(skipBtnTitle)}"><span>Skip</span><span class="insp-skip-arrow" aria-hidden="true">→</span></button>`;
    const head = this.renderHeader(
      icon('cart'),
      m ? 'Seed Wagon & Caravan' : 'Frontier Caravan',
      leavesText,
      {
        pillLabel: m ? `Page ${pageNum}/${totalPages}` : `${fmtNum(state.charterSeals ?? 0)} Seals`,
        extraActionsHtml: skipBtnHtml,
      },
    );

    const offerRows = m
      ? m.offers
          .map((o) => {
        const giveDef = ITEM_DEFINITIONS[o.giveItem];
        const have = getItemCount(state.inventory, o.giveItem);
        const hasEnoughGive = have >= o.giveQty;
        const invAfterGive = hasEnoughGive
          ? subtractItemBag(state.inventory, { [o.giveItem]: o.giveQty })
          : state.inventory;

        let recvName: string;
        let recvIcon: ReturnType<typeof itemIconFor>;
        let hasSpace = true;

        if (o.receiveIsSeed) {
          const seedId = o.receiveItem as SeedItemId;
          recvName = SEED_DEFINITIONS[seedId].displayName;
          recvIcon = itemIconFor(SEED_DEFINITIONS[seedId].cropId);
          hasSpace =
            maxAddableToRpgInventory(
              state.seedPouch,
              invAfterGive,
              thLv,
              { kind: 'seed', seedId },
              { explicitSlotCap: slotCap },
            ) >= o.receiveQty;
        } else {
          const recvId = o.receiveItem as StorableItemId;
          const recvDef = ITEM_DEFINITIONS[recvId];
          recvName = recvDef.displayName;
          recvIcon = itemIconFor(recvId);
          if (isCoreMaterialId(recvId)) {
            hasSpace = getItemCount(invAfterGive, recvId) + o.receiveQty <= caps[recvId];
          } else {
            hasSpace =
              maxAddableToRpgInventory(
                state.seedPouch,
                invAfterGive,
                thLv,
                { kind: 'item', itemId: recvId },
                { explicitSlotCap: slotCap },
              ) >= o.receiveQty;
          }
        }

        const canFulfill = !o.claimed && hasEnoughGive && hasSpace;
        const stateClass = o.claimed
          ? 'is-claimed'
          : !hasEnoughGive
            ? 'is-short'
            : !hasSpace
              ? 'is-full'
              : 'is-ready';
        const cardTitle = o.claimed
          ? `Already traded ${fmtNum(o.giveQty)} ${giveDef.displayName} for +${fmtNum(o.receiveQty)} ${recvName}`
          : !hasEnoughGive
            ? `Need ${fmtNum(o.giveQty - have)} more ${giveDef.displayName} (${formatCostTooltip(giveDef.displayName, o.giveQty, have)})`
            : !hasSpace
              ? 'Storage or Inventory slots full'
              : `Trade ${fmtNum(o.giveQty)} ${giveDef.displayName} for +${fmtNum(o.receiveQty)} ${recvName}`;

        const statusHtml = o.claimed
          ? `<span class="insp-cart-status is-claimed" aria-hidden="true">${icon('check')}</span>`
          : !hasSpace && hasEnoughGive
            ? '<span class="insp-cart-status is-full">Full</span>'
            : '';

        return `
          <button
            type="button"
            class="insp-cart-offer ${stateClass}"
            data-act="merchant-trade"
            data-offer="${esc(o.id)}"
            title="${esc(cardTitle)}"
            aria-label="${esc(cardTitle)}"
            ${o.claimed ? 'disabled' : `aria-disabled="${!canFulfill}"`}
          >
            <span class="insp-cart-give ${!o.claimed && !hasEnoughGive ? 'is-short' : 'is-ready'}">
              ${icon(itemIconFor(o.giveItem))}<strong>${fmtNum(o.giveQty)}</strong>
            </span>
            <span class="insp-cart-arrow" aria-hidden="true">→</span>
            <span class="insp-cart-recv">
              ${icon(recvIcon)}<strong><span class="insp-cart-plus">+${fmtNum(o.receiveQty)}</span> ${esc(recvName)}</strong>
            </span>
            ${statusHtml}
          </button>`;
      })
          .join('')
      : '';

    const charterSectionHtml = hasCharters && board
      ? (() => {
          const rotRem = charterRemainingSeconds(state.lastTrueTimestampMillis);
          const rows = board.orders
            .map((o) => {
              const ready = canFulfillCharterOrder(state, o);
              const costHtml = Object.entries(o.cost)
                .filter(([, q]) => (q ?? 0) > 0)
                .map(([k, q]) => {
                  const need = Math.floor(q ?? 0);
                  const have = getItemCount(state.inventory, k as StorableItemId);
                  return `<span class="cost-chip ${have >= need ? 'is-ready' : 'is-short'}">${icon(itemIconFor(k as StorableItemId))}<span>${formatCostRatio(need, have, false)}</span></span>`;
                })
                .join('');
              const rewardParts: string[] = [];
              for (const [k, q] of Object.entries(o.reward.items ?? {})) {
                if (q && q > 0) rewardParts.push(`+${fmtNum(q)} ${ITEM_DEFINITIONS[k as StorableItemId].displayName}`);
              }
              for (const [sk, q] of Object.entries(o.reward.seeds ?? {})) {
                if (q && q > 0) rewardParts.push(`+${fmtNum(q)} ${SEED_DEFINITIONS[sk as SeedItemId].displayName}`);
              }
              if ((o.reward.charterSeals ?? 0) > 0) {
                rewardParts.push(`+${o.reward.charterSeals} Seal`);
              }
              return `
                <div class="insp-recipe-row ${o.claimed ? 'is-locked' : ''}">
                  <div class="insp-recipe-info">
                    <div class="insp-recipe-title"><strong>${esc(o.title)}</strong></div>
                    <div class="insp-cost-row">${costHtml}</div>
                    <div class="insp-farm-summary-note">${esc(rewardParts.join(' · '))}</div>
                  </div>
                  <button type="button" class="insp-btn ${o.claimed ? 'insp-btn-ghost' : ready ? 'insp-btn-confirm' : 'insp-btn-primary'} insp-xs-btn" data-act="claim-charter" data-oid="${esc(o.id)}" ${o.claimed || !ready ? 'disabled' : ''}>
                    ${o.claimed ? 'Done' : ready ? 'Fulfill' : 'Short'}
                  </button>
                </div>`;
            })
            .join('');
          return `
            <div class="insp-kv-divider" aria-hidden="true"></div>
            <div class="insp-pane-head">
              <span>Caravan Charters</span>
              <span class="insp-pane-count">${formatCountdownSeconds(rotRem)} · ${fmtNum(state.charterSeals ?? 0)} Seals</span>
            </div>
            <div class="insp-recipe-list">${rows}</div>`;
        })()
      : '';

    const subnoteHtml =
      m && !isFinalPage
        ? `<div class="insp-farm-summary-note insp-cart-subnote">Skip removes Page ${pageNum} for today · Fresh pages arrive at Dawn</div>`
        : '';

    return `
      ${head}
      <div class="insp-flat-list insp-scroll-body ui-no-scrollbar scroll-fade-y insp-cart-body">
        ${subnoteHtml}
        ${m ? `<div class="insp-recipe-list insp-cart-list">${offerRows}</div>` : ''}
        ${charterSectionHtml}
      </div>`;
  }
}
