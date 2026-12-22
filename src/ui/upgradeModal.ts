import {
  BUILDING_DEFINITIONS,
  ITEM_DEFINITIONS,
  buildingMaxLocalUnits,
  canAffordTownCost,
  describeBuildingUpgrade,
  formatDurationCompact,
  getBuildingById,
  getItemCount,
  getRecipesForWorkshop,
  isMovableBuildingType,
  isRawProducerType,
  isWorkshopBuildingType,
  type PlacedBuilding,
  type StorableItemId,
  type TownState,
  type UpgradePreview,
  type UpgradeStatDelta,
  type WorkshopBuildingType,
} from '../core';
import { fmtNum } from './hud';
import { buildingThumbUrl, icon, itemIconFor, thumb3dImg } from './icons';
import { formatCostRatio } from './modals';

export interface UpgradeModalTarget {
  readonly buildingId: string;
  readonly row: number;
  readonly col: number;
}

export interface UpgradeModalCallbacks {
  readonly getState: () => TownState;
  readonly onConfirmUpgrade: (row: number, col: number) => void;
  readonly onMoveBuilding?: (buildingId: string) => void;
  readonly onAskNeighborsFor?: (itemId: StorableItemId) => void;
  readonly onClose?: () => void;
}

function esc(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatFriendlyStatDelta(delta: UpgradeStatDelta): UpgradeStatDelta {
  let label = delta.label;
  if (label === 'Hauler Carry') label = 'Hauler Carry Load';
  return {
    label,
    from: delta.from,
    to: delta.to,
  };
}

function buildDisplayDeltas(b: PlacedBuilding, preview: UpgradePreview): UpgradeStatDelta[] {
  const rows = preview.statDeltas.map(formatFriendlyStatDelta);

  if (isRawProducerType(b.type)) {
    const curCap = Math.max(1, buildingMaxLocalUnits(b));
    const nextCap = Math.max(
      1,
      buildingMaxLocalUnits({ type: b.type, level: preview.targetLevel }),
    );
    if (nextCap > curCap) {
      rows.push({
        label: 'Camp Crate Cap',
        from: fmtNum(curCap),
        to: fmtNum(nextCap),
      });
    }
  }

  return rows;
}

function conciseUpgradeCtaLabel(
  b: PlacedBuilding,
  preview: UpgradePreview,
  canAfford: boolean,
): string {
  if (preview.blockReason === null && canAfford) {
    return `Upgrade to Lv.${preview.targetLevel}`;
  }
  if (
    preview.blockReason === 'EXPANSION_NEEDS_SPACE' &&
    canAfford &&
    isMovableBuildingType(b.type)
  ) {
    return `Upgrade to Lv.${preview.targetLevel}`;
  }
  switch (preview.blockReason) {
    case 'EXPANSION_NEEDS_SPACE':
      return !canAfford ? 'Need Materials' : 'Move to Open Space First';
    case 'NO_IDLE_VILLAGERS':
      return 'Need 1 Idle Villager';
    case 'INSUFFICIENT_RESOURCES':
      return 'Need Materials';
    case 'TOWN_HALL_LEVEL_REQUIRED':
      return `Requires Town Hall Lv.${preview.targetLevel}`;
    case 'INSUFFICIENT_VILLAGERS':
      return (preview.blockMessage ?? 'Locked').replace(/\.$/, '');
    default:
      return !canAfford
        ? 'Need Materials'
        : preview.blockMessage
          ? preview.blockMessage.replace(/\.$/, '')
          : 'Blocked';
  }
}

export class UpgradeModal {
  public readonly el: HTMLElement;
  private readonly headerEl: HTMLElement;
  private readonly bodyEl: HTMLElement;
  private readonly footerEl: HTMLElement;
  private readonly callbacks: UpgradeModalCallbacks;
  private target: UpgradeModalTarget | null = null;
  private pointerDownInsideCard = false;
  private lastSig = '';

  constructor(callbacks: UpgradeModalCallbacks) {
    this.callbacks = callbacks;
    this.el = document.createElement('div');
    this.el.className = 'modal-backdrop submenu-backdrop upgrade-modal-backdrop hidden';
    this.el.id = 'modal-upgrade';
    this.el.innerHTML = `
      <div class="modal-card modal-submenu modal-upgrade tf-panel" role="dialog" aria-modal="true" aria-label="Upgrade Building">
        <div class="modal-header upgrade-modal-header"></div>
        <div class="modal-body upgrade-modal-body ui-no-scrollbar"></div>
        <div class="upgrade-modal-footer"></div>
      </div>
    `;

    this.headerEl = this.el.querySelector('.upgrade-modal-header') as HTMLElement;
    this.bodyEl = this.el.querySelector('.upgrade-modal-body') as HTMLElement;
    this.footerEl = this.el.querySelector('.upgrade-modal-footer') as HTMLElement;

    this.el.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      const t = e.target as HTMLElement | null;
      this.pointerDownInsideCard = Boolean(t && t !== this.el);
    });
    this.el.addEventListener(
      'wheel',
      (e) => {
        e.stopPropagation();
        const t = e.target as HTMLElement | null;
        if (t && t.closest('.upgrade-modal-body')) {
          return;
        }
        if (this.bodyEl.scrollHeight > this.bodyEl.clientHeight) {
          this.bodyEl.scrollTop += e.deltaY;
          e.preventDefault();
        }
      },
      { passive: false },
    );
    this.el.addEventListener('click', (e) => this.handleClick(e));
  }

  public isOpen(): boolean {
    return !this.el.classList.contains('hidden');
  }

  public open(target: UpgradeModalTarget): void {
    this.target = target;
    this.pointerDownInsideCard = false;
    this.lastSig = '';
    this.render();
    this.el.classList.remove('hidden');
  }

  public refresh(): void {
    if (!this.isOpen()) return;
    if (!this.target) {
      this.hide(true);
      return;
    }
    const state = this.callbacks.getState();
    const b = getBuildingById(state, this.target.buildingId);
    if (!b || b.isUnderConstruction) {
      this.hide(true);
      return;
    }
    this.render();
  }

  public hide(silent = false): void {
    if (this.el.classList.contains('hidden')) return;
    this.target = null;
    this.pointerDownInsideCard = false;
    this.lastSig = '';
    this.el.classList.add('hidden');
    if (!silent) this.callbacks.onClose?.();
  }

  private handleClick(e: MouseEvent): void {
    const t = e.target as HTMLElement | null;
    if (!t) return;
    if (t === this.el) {
      const startedInside = this.pointerDownInsideCard;
      this.pointerDownInsideCard = false;
      if (!startedInside) {
        this.hide();
      }
      return;
    }
    this.pointerDownInsideCard = false;

    const askBtn = t.closest<HTMLButtonElement>('[data-upg-ask]');
    if (askBtn && !askBtn.disabled && askBtn.dataset.upgAsk) {
      const itemId = askBtn.dataset.upgAsk as StorableItemId;
      this.hide(true);
      this.callbacks.onAskNeighborsFor?.(itemId);
      return;
    }

    const moveBtn = t.closest<HTMLButtonElement>('[data-upg-move]');
    if (moveBtn && !moveBtn.disabled && this.target) {
      const bId = this.target.buildingId;
      this.hide(true);
      this.callbacks.onMoveBuilding?.(bId);
      return;
    }

    const confirmBtn = t.closest<HTMLButtonElement>('[data-upg-confirm]');
    if (confirmBtn && !confirmBtn.disabled && this.target) {
      const { row, col } = this.target;
      this.hide(true);
      this.callbacks.onConfirmUpgrade(row, col);
    }
  }

  private render(): void {
    if (!this.target) return;
    const state = this.callbacks.getState();
    const b = getBuildingById(state, this.target.buildingId);
    if (!b) return;

    const def = BUILDING_DEFINITIONS[b.type];
    const preview = describeBuildingUpgrade(state, b);

    if (preview.blockReason === 'MAX_LEVEL' || !preview.cost) {
      const sig = `max:${b.id}:${b.level}`;
      if (sig === this.lastSig) return;
      this.lastSig = sig;
      this.headerEl.innerHTML = `
        <div class="upg-head-left">
          <span class="upg-thumb has-thumb">${thumb3dImg(buildingThumbUrl(b.type, b.level))}</span>
          <div class="upg-head-titles">
            <h2 class="modal-title">${esc(def.displayName)}</h2>
            <div class="upg-head-meta">
              <span class="insp-lv-pill">Lv.${b.level} · Max</span>
            </div>
          </div>
        </div>
      `;
      this.bodyEl.innerHTML = `
        <div class="upg-max-state">
          <span class="insp-max-pill">${icon('crown')}<span>Maximum Level Reached</span></span>
        </div>
      `;
      this.footerEl.innerHTML = '';
      return;
    }

    const canAfford = canAffordTownCost(state, preview.cost);
    const canRelocateExpand =
      canAfford &&
      preview.blockReason === 'EXPANSION_NEEDS_SPACE' &&
      isMovableBuildingType(b.type);
    const isBlocked = !canAfford || (preview.blockReason !== null && !canRelocateExpand);
    const durText = formatDurationCompact(preview.durationSeconds);

    const headHtml = `
      <div class="upg-head-left">
        <span class="upg-thumb has-thumb">${thumb3dImg(buildingThumbUrl(b.type, preview.targetLevel))}</span>
        <div class="upg-head-titles">
          <h2 class="modal-title">${esc(def.displayName)}</h2>
          <div class="upg-head-meta" aria-label="Upgrading from Level ${b.level} to Level ${preview.targetLevel}">
            <span class="insp-lv-pill">Lv.${b.level}</span>
            <span class="insp-lv-arrow" aria-hidden="true">→</span>
            <span class="insp-lv-pill is-target">Lv.${preview.targetLevel}</span>
            <span class="upg-dur-pill">${icon('clock')}<span>${esc(durText)}</span></span>
          </div>
        </div>
      </div>
    `;

    // 1. Changes & Unlocks at Target Level
    const deltas = buildDisplayDeltas(b, preview);
    const unlockedRecipes = isWorkshopBuildingType(b.type)
      ? getRecipesForWorkshop(b.type as WorkshopBuildingType).filter(
          (r) => r.unlockBuildingLevel === preview.targetLevel,
        )
      : [];

    const deltaRowsHtml = deltas
      .map(
        (d) => `
        <div class="upg-delta-row">
          <span class="upg-delta-label">${esc(d.label)}</span>
          <span class="upg-delta-vals">
            <span class="upg-val-from">${esc(d.from)}</span>
            <span class="upg-val-arrow" aria-hidden="true">→</span>
            <strong class="upg-val-to">${esc(d.to)}</strong>
          </span>
        </div>`,
      )
      .join('');

    const recipeUnlockHtml = unlockedRecipes
      .map((r) => {
        const outDef = ITEM_DEFINITIONS[r.outputItem];
        return `
          <div class="upg-delta-row is-unlock">
            <span class="upg-delta-label">New Recipe</span>
            <span class="upg-unlock-badge">${icon(itemIconFor(r.outputItem))}<strong>${esc(outDef.displayName)}</strong></span>
          </div>`;
      })
      .join('');

    const thTagsHtml =
      preview.unlockTags && preview.unlockTags.length > 0
        ? `<div class="insp-unlock-chips">${preview.unlockTags
            .map(
              (t) =>
                `<span class="insp-unlock-chip cat-${esc(t.category)}">${esc(t.label)}</span>`,
            )
            .join('')}</div>`
        : '';

    const noteHtml = preview.unlockNote
      ? `<div class="upg-unlock-note">${esc(preview.unlockNote)}</div>`
      : '';

    // 2. Required Materials (Needed / Owned)
    const costEntries = Object.entries(preview.cost.items).filter(
      ([, qty]) => (qty ?? 0) > 0,
    ) as [StorableItemId, number][];

    const costRowsHtml = costEntries
      .map(([itemId, need]) => {
        const itemDef = ITEM_DEFINITIONS[itemId];
        const have = getItemCount(state.inventory, itemId);
        const met = have >= need;
        const askBtnHtml =
          !met && this.callbacks.onAskNeighborsFor
            ? `<button type="button" class="insp-btn insp-btn-ghost insp-xs-btn upg-ask-btn" data-upg-ask="${itemId}" title="Pin as Looking For so neighbors can send help">Ask</button>`
            : '';
        return `
          <div class="upg-mat-chip ${met ? 'is-met' : 'is-short'}">
            <span class="upg-mat-name">${icon(itemIconFor(itemId))}<span>${esc(itemDef.displayName)}</span></span>
            <span class="upg-mat-right">
              <strong class="upg-mat-qty">${formatCostRatio(need, have, true)}</strong>
              ${askBtnHtml}
            </span>
          </div>`;
      })
      .join('');

    const blockBannerHtml =
      preview.blockReason &&
      preview.blockReason !== 'INSUFFICIENT_RESOURCES' &&
      !canRelocateExpand &&
      preview.blockMessage
        ? `
          <div class="upg-req-banner">
            <span>${esc(preview.blockMessage)}</span>
          </div>`
        : '';

    const bodyHtml = `
      ${blockBannerHtml}
      <div class="upg-section">
        <div class="upg-sec-label">Materials Needed</div>
        <div class="upg-mat-grid">${costRowsHtml}</div>
      </div>
      <div class="upg-section">
        <div class="upg-sec-label">What Changes</div>
        <div class="upg-delta-list">
          ${deltaRowsHtml}
          ${recipeUnlockHtml}
        </div>
        ${noteHtml}
        ${thTagsHtml}
      </div>
    `;

    const ctaLabel = conciseUpgradeCtaLabel(b, preview, canAfford);
    const footerHtml = `
      <button type="button" class="insp-btn insp-btn-primary upg-confirm-btn" data-upg-confirm="1" ${isBlocked ? 'disabled' : ''}>
        ${icon('upgrade')}<span>${esc(ctaLabel)}</span>
      </button>
    `;

    const sig = `${headHtml}|${bodyHtml}|${footerHtml}`;
    if (sig === this.lastSig) return;
    this.lastSig = sig;

    const prevScroll = this.bodyEl.scrollTop;
    this.headerEl.innerHTML = headHtml;
    this.bodyEl.innerHTML = bodyHtml;
    this.footerEl.innerHTML = footerHtml;
    if (prevScroll > 0) {
      this.bodyEl.scrollTop = prevScroll;
    }
  }
}
