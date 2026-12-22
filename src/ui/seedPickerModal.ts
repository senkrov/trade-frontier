import {
  ITEM_DEFINITIONS,
  SEED_DEFINITIONS,
  buildRpgInventorySlots,
  calculateAvailableWorkers,
  calculateRpgInventorySlotCap,
  expandFarmBedsForLevel,
  farmMaxWaterForLevel,
  farmPlotYieldPerBedForLevel,
  formatDurationCompact,
  getBuildingById,
  getSeedCount,
  getTownHallLevel,
  isSeedUnlockedForTownHall,
  seedWaterCost,
  type SeedItemId,
  type TownState,
} from '../core';
import { fmtNum } from './hud';
import { icon, itemIconFor } from './icons';
import { bindScrollFade, type ScrollFadeBinding } from './scrollCue';

export interface SeedPickerTarget {
  readonly buildingId: string;
  readonly row: number;
  readonly col: number;
  readonly bedIndex: number;
  readonly openedDirect?: boolean;
}

export interface SeedPickerModalCallbacks {
  readonly getState: () => TownState;
  readonly onSelectSeed: (
    row: number,
    col: number,
    bedIndex: number,
    seedId: SeedItemId,
    plantAllEmpty: boolean,
    openedDirect?: boolean,
  ) => boolean | void;
  readonly onAssignFarmer?: (row: number, col: number) => void;
  readonly onOpenCart?: () => void;
  readonly onClose?: () => void;
}

function esc(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export class SeedPickerModal {
  public readonly el: HTMLElement;
  private readonly titleTextEl: HTMLElement;
  private readonly metaEl: HTMLElement;
  private readonly bodyEl: HTMLElement;
  private readonly bodyScrollFade: ScrollFadeBinding;
  private readonly callbacks: SeedPickerModalCallbacks;
  private target: SeedPickerTarget | null = null;
  private plantAllEmpty = false;
  private pointerDownInsideCard = false;
  private lastHtml = '';

  constructor(callbacks: SeedPickerModalCallbacks) {
    this.callbacks = callbacks;
    this.el = document.createElement('div');
    this.el.className = 'modal-backdrop submenu-backdrop seed-picker-backdrop hidden';
    this.el.id = 'modal-seed-picker';
    this.el.innerHTML = `
      <div class="modal-card modal-submenu modal-seed-picker tf-panel" role="dialog" aria-modal="true" aria-labelledby="seed-picker-title">
        <div class="modal-header seed-picker-header">
          <h2 class="modal-title" id="seed-picker-title">${icon('seed')}<span id="seed-picker-title-text">Plant Seed</span></h2>
          <div class="seed-picker-head-meta" id="seed-picker-meta"></div>
        </div>
        <div class="modal-body seed-picker-body ui-no-scrollbar"></div>
      </div>
    `;

    this.titleTextEl = this.el.querySelector('#seed-picker-title-text') as HTMLElement;
    this.metaEl = this.el.querySelector('#seed-picker-meta') as HTMLElement;
    this.bodyEl = this.el.querySelector('.seed-picker-body') as HTMLElement;
    this.bodyScrollFade = bindScrollFade(this.bodyEl, 'y');

    this.el.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      const t = e.target as HTMLElement | null;
      this.pointerDownInsideCard = Boolean(t && t !== this.el);
    });
    this.el.addEventListener('wheel', (e) => e.stopPropagation(), { passive: true });
    this.el.addEventListener('click', (e) => this.handleClick(e));
  }

  public isOpen(): boolean {
    return !this.el.classList.contains('hidden');
  }

  public open(target: SeedPickerTarget): void {
    this.target = target;
    this.plantAllEmpty = false;
    this.pointerDownInsideCard = false;
    this.lastHtml = '';
    this.render(true);
    this.el.classList.remove('hidden');
    this.bodyScrollFade.refresh();
  }

  public refresh(): void {
    if (!this.isOpen()) return;
    if (!this.target) {
      this.hide();
      return;
    }
    const state = this.callbacks.getState();
    const b = getBuildingById(state, this.target.buildingId);
    if (!b || b.type !== 'FARM_PLOT') {
      this.hide();
      return;
    }
    const beds = expandFarmBedsForLevel(b.cropBeds, b.level);
    const bed = beds.find((x) => x.bedIndex === this.target!.bedIndex);
    if (!bed || bed.seedId !== null) {
      this.hide(true);
      return;
    }
    this.render(false);
  }

  public hide(silent = false): void {
    if (this.el.classList.contains('hidden')) return;
    this.target = null;
    this.plantAllEmpty = false;
    this.pointerDownInsideCard = false;
    this.el.classList.add('hidden');
    if (!silent) {
      this.callbacks.onClose?.();
    }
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

    const toggleAllBtn = t.closest<HTMLButtonElement>('[data-seed-toggle-all]');
    if (toggleAllBtn) {
      this.plantAllEmpty = !this.plantAllEmpty;
      this.lastHtml = '';
      this.render();
      return;
    }

    const assignBtn = t.closest<HTMLButtonElement>('[data-seed-assign-farmer]');
    if (assignBtn && !assignBtn.disabled && this.target) {
      this.callbacks.onAssignFarmer?.(this.target.row, this.target.col);
      return;
    }

    const cartBtn = t.closest<HTMLButtonElement>('[data-seed-open-cart]');
    if (cartBtn) {
      this.hide();
      this.callbacks.onOpenCart?.();
      return;
    }

    const seedBtn = t.closest<HTMLButtonElement>('[data-pick-seed]');
    if (seedBtn && !seedBtn.disabled && this.target) {
      const seedId = seedBtn.dataset.pickSeed as SeedItemId | undefined;
      if (!seedId) return;
      const { row, col, bedIndex, openedDirect } = this.target;
      const fillAll = this.plantAllEmpty;
      const planted = this.callbacks.onSelectSeed(
        row,
        col,
        bedIndex,
        seedId,
        fillAll,
        Boolean(openedDirect),
      );
      if (planted !== false) {
        this.hide(true);
      }
    }
  }

  private render(resetScroll = false): void {
    if (!this.target) return;
    const state = this.callbacks.getState();
    const b = getBuildingById(state, this.target.buildingId);
    if (!b) return;

    const thLv = getTownHallLevel(state);
    const beds = expandFarmBedsForLevel(b.cropBeds, b.level);
    const emptyCount = beds.filter((bed) => !bed.seedId).length;
    const plantedBeds = beds.filter((bed) => Boolean(bed.seedId));
    const hasFarmer = b.assignedWorkers > 0;
    const waterMax = farmMaxWaterForLevel(b.level);
    const waterCur = Math.max(0, Math.min(waterMax, b.waterCurrent ?? waterMax));
    const hasWaterTrip = b.waterTrip != null;

    this.titleTextEl.textContent = `Bed #${this.target.bedIndex + 1}`;

    const waterBadgeHtml = `<span class="seed-water-pill ${waterCur < 10 ? 'is-low' : ''}" title="Farm Plot Water: ${fmtNum(waterCur)} / ${fmtNum(waterMax)}">${icon('water')}<span>${fmtNum(waterCur)}/${fmtNum(waterMax)}</span></span>`;
    if (emptyCount >= 2 && hasFarmer) {
      this.metaEl.innerHTML = `
        ${waterBadgeHtml}
        <button type="button" class="seed-fill-all-pill ${this.plantAllEmpty ? 'is-active' : ''}" data-seed-toggle-all="1" aria-pressed="${this.plantAllEmpty}">
          ${icon('check')}<span>Fill All (${emptyCount})</span>
        </button>
      `;
    } else {
      this.metaEl.innerHTML = `${waterBadgeHtml}`;
    }

    // Pull seed stacks directly from the player's RPG Inventory slots (deduped by seedId with total owned quantity)
    const rpgSeedSlots = buildRpgInventorySlots(
      state.seedPouch,
      state.inventory,
      thLv,
      calculateRpgInventorySlotCap(state),
    ).filter(
      (s): s is Extract<typeof s, { readonly kind: 'seed' }> =>
        s.kind === 'seed' && isSeedUnlockedForTownHall(s.seedId, thLv),
    );

    const uniqueSeeds: SeedItemId[] = [];
    for (const slot of rpgSeedSlots) {
      if (!uniqueSeeds.includes(slot.seedId)) {
        uniqueSeeds.push(slot.seedId);
      }
    }

    let html = '';
    if (!hasFarmer) {
      const idleWorkers = calculateAvailableWorkers(state);
      html += `
        <div class="seed-picker-notice">
          <span>Assign a Farmer to plant &amp; tend crops.</span>
          <button type="button" class="insp-btn insp-btn-confirm insp-xs-btn" data-seed-assign-farmer="1" ${idleWorkers <= 0 ? 'disabled' : ''}>${idleWorkers > 0 ? 'Assign' : 'No Idle'}</button>
        </div>
      `;
    } else if (hasWaterTrip) {
      html += `
        <div class="seed-picker-notice is-water">
          ${icon('water')}
          <span>${b.assignedWorkers >= 2 ? '2nd Farmer is fetching +20 Water from the Town Well…' : 'Farmer is fetching +20 Water from the Town Well…'}</span>
        </div>
      `;
    } else if (waterCur < 10) {
      html += `
        <div class="seed-picker-notice is-water">
          ${icon('water')}
          <span>${plantedBeds.length > 0 ? 'Low water — Farmer will fetch +20 Water from the Town Well once current crops finish.' : 'Low water — Farmer is heading to the Town Well for +20 Water.'}</span>
        </div>
      `;
    }

    if (uniqueSeeds.length === 0) {
      const cartBtn = state.travelingMerchant
        ? `<button type="button" class="insp-btn insp-btn-primary insp-xs-btn" data-seed-open-cart="1">${icon('cart')}<span>Visit Seed Wagon</span></button>`
        : '';
      html += `
        <div class="seed-picker-empty">
          <span class="rpg-empty-ico">${icon('seed')}</span>
          <strong class="rpg-empty-title">No Seeds in Inventory</strong>
          <p class="rpg-empty-sub">Trade surplus resources at the daily Seed Wagon or tap Wild Grain Pouches around your meadow.</p>
          ${cartBtn}
        </div>
      `;
    } else {
      const rows = uniqueSeeds
        .map((seedId) => {
          const sDef = SEED_DEFINITIONS[seedId];
          const cDef = ITEM_DEFINITIONS[sDef.cropId];
          const totalOwned = getSeedCount(state.seedPouch, seedId);
          const slotChunks = rpgSeedSlots.filter((s) => s.seedId === seedId).length;
          const yieldQty = farmPlotYieldPerBedForLevel(b.level, seedId);
          const cost = seedWaterCost(seedId);
          const maxByWater = Math.floor(waterCur / Math.max(1, cost));
          const plantCount = this.plantAllEmpty
            ? Math.min(emptyCount, totalOwned, maxByWater)
            : 1;
          const lowWater = hasFarmer && waterCur < cost;
          const slotNote = slotChunks > 1 ? ` · ${slotChunks} slots` : '';
          const ctaLabel = lowWater
            ? 'Low Water'
            : this.plantAllEmpty && plantCount > 1
              ? `Plant ×${plantCount}`
              : 'Plant';
          return `
            <button type="button" class="seed-picker-item ${lowWater ? 'is-low-water' : ''}" data-pick-seed="${seedId}" ${!hasFarmer || lowWater ? 'disabled' : ''}>
              <span class="rpg-slot is-filled is-seed seed-picker-slot" aria-hidden="true">
                <span class="rpg-slot-kind is-seed">${icon('seed')}</span>
                <span class="rpg-slot-ico">${icon(itemIconFor(sDef.cropId))}</span>
                <span class="rpg-slot-qty">${fmtNum(totalOwned)}</span>
              </span>
              <span class="seed-picker-info">
                <strong class="seed-picker-name">${esc(sDef.displayName)}</strong>
                <span class="seed-picker-sub">+${fmtNum(yieldQty)} ${esc(cDef.displayName)} · ${formatDurationCompact(sDef.growSeconds)} · <span class="seed-water-cost ${lowWater ? 'is-short' : ''}">${icon('water')}${cost} Water</span>${slotNote}</span>
              </span>
              <span class="seed-picker-cta">${ctaLabel}</span>
            </button>
          `;
        })
        .join('');
      html += `<div class="seed-picker-list">${rows}</div>`;
    }

    if (html !== this.lastHtml) {
      const prevScroll = resetScroll ? 0 : this.bodyEl.scrollTop;
      this.lastHtml = html;
      this.bodyEl.innerHTML = html;
      if (resetScroll) {
        this.bodyEl.scrollTop = 0;
      } else if (prevScroll > 0) {
        this.bodyEl.scrollTop = prevScroll;
      }
    } else if (resetScroll) {
      this.bodyEl.scrollTop = 0;
    }
    this.bodyScrollFade.refresh();
  }
}
