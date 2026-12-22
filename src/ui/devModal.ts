import {
  ITEM_DEFINITIONS,
  MAX_TOWN_FOOD_RATIONS,
  MAX_TOWN_HALL_LEVEL,
  SEED_DEFINITIONS,
  calculateRpgInventorySlotCap,
  countUsedRpgInventorySlots,
  farmMaxWaterForLevel,
  getItemCount,
  getSeedCount,
  getTownHallLevel,
  isValidDevPresetName,
  type DevPresetName,
  type SeedItemId,
  type StorableItemId,
  type TownState,
} from '../core';
import { fmtNum } from './hud';
import { icon, itemIconFor } from './icons';

export interface DevGrantPayload {
  readonly mode: 'FILL_PACK' | 'ADD';
  readonly pantryRations?: number;
  readonly itemId?: StorableItemId;
  readonly seedId?: SeedItemId;
  readonly amount?: number;
}

export interface DevModalCallbacks {
  readonly onGrantResources: (opts: DevGrantPayload) => void;
  readonly onFinishTimers: (scope: 'BUILDS' | 'HARVESTS' | 'ALL') => void;
  readonly onLoadPreset?: (preset: DevPresetName) => void;
  readonly onSetTownHallLevel?: (level: number) => void;
  readonly onFillProducers?: (ratio: number) => void;
  readonly onRefreshMerchant?: () => void;
  readonly onClose?: () => void;
}

const DEV_QUICK_TH_LEVELS: readonly number[] = [1, 2, 3, 4, 5, 7, 10];

const DEV_KEY_ITEMS: readonly StorableItemId[] = [
  'WOOD',
  'STONE',
  'MILLED_LUMBER',
  'CUT_STONE',
  'WHEAT',
  'CARROT',
  'POTATO',
  'CORN',
  'FLOUR',
  'ANIMAL_FEED',
  'BREAD',
  'EGG',
  'WOOL',
  'WOVEN_CLOTH',
  'MILK',
  'FISH',
];

const DEV_KEY_SEEDS: readonly SeedItemId[] = [
  'SEED_WHEAT',
  'SEED_CARROT',
  'SEED_POTATO',
  'SEED_CORN',
  'SEED_CABBAGE',
  'SEED_PUMPKIN',
];

function countActiveTimers(state: TownState): {
  readonly builds: number;
  readonly clearing: number;
  readonly crafting: number;
  readonly crops: number;
  readonly waterRefills: number;
  readonly harvests: number;
  readonly total: number;
} {
  let builds = 0;
  let crafting = 0;
  let crops = 0;
  let waterRefills = 0;
  for (const t of state.tiles) {
    const b = t.building;
    if (!b) continue;
    if (b.isUnderConstruction) builds += 1;
    if (b.craftQueue && b.craftQueue.length > 0) crafting += b.craftQueue.length;
    if (b.cropBeds) {
      for (const bed of b.cropBeds) {
        if (bed.seedId && bed.elapsedSeconds < bed.totalSeconds) crops += 1;
      }
    }
    if (b.type === 'FARM_PLOT' && !b.isUnderConstruction) {
      const wMax = farmMaxWaterForLevel(b.level);
      const wCur = Math.min(wMax, b.waterCurrent ?? wMax);
      if (wCur < wMax || b.waterTrip != null) {
        waterRefills += 1;
      }
    }
  }
  const clearing =
    state.wildTrees.filter((x) => x.clearingJob).length +
    state.groundObstacles.filter((x) => x.clearingJob).length +
    state.ponds.filter((x) => x.clearingJob).length;
  return {
    builds,
    clearing,
    crafting,
    crops,
    waterRefills,
    harvests: crops + waterRefills,
    total: builds + clearing + crafting + crops + waterRefills,
  };
}

/**
 * Compact v1.0 Dev Fast-Track Modal (exclusively authorized server-side for Mayor "Nev").
 */
export class DevModal {
  public readonly el: HTMLElement;
  private readonly callbacks: DevModalCallbacks;
  private readonly bodyEl: HTMLElement;
  private readonly thCurrentEl: HTMLElement;
  private readonly thRowEl: HTMLElement;
  private readonly timerSummaryEl: HTMLElement;
  private readonly finishBuildsBtn: HTMLButtonElement;
  private readonly finishHarvestsBtn: HTMLButtonElement;
  private readonly finishAllBtn: HTMLButtonElement;
  private readonly resGridEl: HTMLElement;
  private currentThLv = 1;

  constructor(callbacks: DevModalCallbacks) {
    this.callbacks = callbacks;
    this.el = document.createElement('div');
    this.el.className = 'modal-backdrop hidden';
    this.el.id = 'modal-dev';
    this.el.innerHTML = `
      <div class="modal-card dev-card tf-panel" role="dialog" aria-modal="true" aria-labelledby="dev-modal-title">
        <div class="modal-header">
          <div class="modal-title" id="dev-modal-title">${icon('devtools')}<span>Dev Fast-Track (v1.0)</span></div>
        </div>
        <div class="modal-body dev-body ui-no-scrollbar">
          <div class="dev-section">
            <div class="dev-section-head">
              <span class="settings-label">1-Click Town Presets</span>
              <span class="dev-hint">Deterministic layouts</span>
            </div>
            <div class="dev-bulk-row" style="grid-template-columns:repeat(3,1fr)">
              <button type="button" class="insp-btn dev-bulk-btn" data-dev="preset" data-preset="fresh_th1">Reset Fresh TH1</button>
              <button type="button" class="insp-btn insp-btn-primary dev-bulk-btn" data-dev="preset" data-preset="homestead_th3">Load TH3 Homestead</button>
              <button type="button" class="insp-btn insp-btn-primary dev-bulk-btn" data-dev="preset" data-preset="artisan_th5">Load TH5 Artisan</button>
            </div>
          </div>

          <div class="dev-section">
            <div class="dev-section-head">
              <span class="settings-label">Town Hall Level</span>
              <span class="dev-hint" id="dev-th-current">Current: TH Lv.1</span>
            </div>
            <div class="dev-th-row" id="dev-th-row" style="display:flex;flex-wrap:wrap;gap:5px"></div>
          </div>

          <div class="dev-section">
            <div class="dev-section-head">
              <span class="settings-label">World Pop-Ups &amp; Cart Test</span>
              <span class="dev-hint">Crate bubbles &amp; daily merchant</span>
            </div>
            <div class="dev-bulk-row" style="grid-template-columns:repeat(4,1fr)">
              <button type="button" class="insp-btn dev-bulk-btn" data-dev="fill" data-ratio="0.5">Fill 50%</button>
              <button type="button" class="insp-btn dev-bulk-btn" data-dev="fill" data-ratio="0.75">Fill 75%</button>
              <button type="button" class="insp-btn insp-btn-confirm dev-bulk-btn" data-dev="fill" data-ratio="1">Fill 100%</button>
              <button type="button" class="insp-btn insp-btn-primary dev-bulk-btn" data-dev="cart">${icon('cart')}<span>Refresh Cart</span></button>
            </div>
          </div>

          <div class="dev-section">
            <div class="dev-section-head">
              <span class="settings-label">Instant Timers</span>
              <span class="dev-timer-summary" id="dev-timer-summary">No active timers</span>
            </div>
            <div class="dev-timer-actions">
              <button type="button" class="insp-btn insp-btn-primary dev-action-btn" id="btn-dev-finish-builds">
                ${icon('hammer')}<span>Finish Builds &amp; Upgrades</span>
              </button>
              <button type="button" class="insp-btn dev-action-btn" id="btn-dev-finish-harvests">
                ${icon('water')}<span>Finish Harvests &amp; Water</span>
              </button>
              <button type="button" class="insp-btn dev-action-btn" id="btn-dev-finish-all">
                ${icon('bolt')}<span>Finish All Timers</span>
              </button>
            </div>
          </div>

          <div class="dev-section">
            <div class="dev-section-head">
              <span class="settings-label">Economy &amp; Starter Pack</span>
              <span class="dev-hint">May exceed storage caps</span>
            </div>
            <div class="dev-timer-actions">
              <button type="button" class="insp-btn insp-btn-primary dev-bulk-btn" data-dev="pack">Full Dev Pack</button>
              <button type="button" class="insp-btn dev-bulk-btn" data-dev="pantry" data-amt="${MAX_TOWN_FOOD_RATIONS}">Fill Town Food (${MAX_TOWN_FOOD_RATIONS})</button>
            </div>
            <div class="dev-res-grid" id="dev-res-grid"></div>
          </div>
        </div>
      </div>
    `;

    this.bodyEl = this.el.querySelector('.dev-body') as HTMLElement;
    this.thCurrentEl = this.el.querySelector('#dev-th-current') as HTMLElement;
    this.thRowEl = this.el.querySelector('#dev-th-row') as HTMLElement;
    this.timerSummaryEl = this.el.querySelector('#dev-timer-summary') as HTMLElement;
    this.finishBuildsBtn = this.el.querySelector('#btn-dev-finish-builds') as HTMLButtonElement;
    this.finishHarvestsBtn = this.el.querySelector('#btn-dev-finish-harvests') as HTMLButtonElement;
    this.finishAllBtn = this.el.querySelector('#btn-dev-finish-all') as HTMLButtonElement;
    this.resGridEl = this.el.querySelector('#dev-res-grid') as HTMLElement;

    this.el.addEventListener('pointerdown', (e) => e.stopPropagation());
    this.el.addEventListener('wheel', (e) => e.stopPropagation(), { passive: true });
    this.el.addEventListener('click', (e) => {
      const target = e.target as HTMLElement | null;
      if (target === this.el) {
        this.hide();
        return;
      }

      const btn = target?.closest<HTMLButtonElement>('[data-dev]');
      if (!btn || btn.disabled) return;
      const kind = btn.dataset.dev;
      const amt = Number(btn.dataset.amt ?? '0');

      if (kind === 'preset') {
        const preset = btn.dataset.preset;
        if (isValidDevPresetName(preset)) {
          this.callbacks.onLoadPreset?.(preset);
        }
      } else if (kind === 'th') {
        const lv = Number(btn.dataset.lv);
        if (Number.isInteger(lv) && lv >= 1 && lv <= MAX_TOWN_HALL_LEVEL) {
          this.callbacks.onSetTownHallLevel?.(lv);
        }
      } else if (kind === 'th-step') {
        const delta = Number(btn.dataset.delta ?? '0');
        if (Number.isFinite(delta) && delta !== 0) {
          const nextLv = Math.max(
            1,
            Math.min(MAX_TOWN_HALL_LEVEL, this.currentThLv + Math.trunc(delta)),
          );
          if (nextLv !== this.currentThLv) {
            this.callbacks.onSetTownHallLevel?.(nextLv);
          }
        }
      } else if (kind === 'fill') {
        const ratio = Number(btn.dataset.ratio);
        if (Number.isFinite(ratio)) {
          this.callbacks.onFillProducers?.(Math.max(0, Math.min(1, ratio)));
        }
      } else if (kind === 'cart') {
        this.callbacks.onRefreshMerchant?.();
      } else if (kind === 'pack') {
        this.callbacks.onGrantResources({ mode: 'FILL_PACK' });
      } else if (kind === 'pantry' && amt > 0) {
        this.callbacks.onGrantResources({ mode: 'ADD', pantryRations: amt });
      } else if (kind === 'item' && btn.dataset.id && amt > 0) {
        this.callbacks.onGrantResources({
          mode: 'ADD',
          itemId: btn.dataset.id as StorableItemId,
          amount: amt,
        });
      } else if (kind === 'seed' && btn.dataset.id && amt > 0) {
        this.callbacks.onGrantResources({
          mode: 'ADD',
          seedId: btn.dataset.id as SeedItemId,
          amount: amt,
        });
      }
    });

    this.finishBuildsBtn.addEventListener('click', () => {
      this.callbacks.onFinishTimers('BUILDS');
    });
    this.finishHarvestsBtn.addEventListener('click', () => {
      this.callbacks.onFinishTimers('HARVESTS');
    });
    this.finishAllBtn.addEventListener('click', () => {
      this.callbacks.onFinishTimers('ALL');
    });
  }

  public isOpen(): boolean {
    return !this.el.classList.contains('hidden');
  }

  public open(state: TownState): void {
    this.render(state, true);
    this.el.classList.remove('hidden');
  }

  public refresh(state: TownState): void {
    if (!this.isOpen()) return;
    this.render(state, false);
  }

  public hide(): void {
    if (this.el.classList.contains('hidden')) return;
    this.el.classList.add('hidden');
    this.callbacks.onClose?.();
  }

  private render(state: TownState, resetScroll = false): void {
    const prevScroll = resetScroll ? 0 : this.bodyEl.scrollTop;
    const thLv = getTownHallLevel(state);
    this.currentThLv = thLv;

    const timers = countActiveTimers(state);
    const usedSlots = countUsedRpgInventorySlots(state.seedPouch, state.inventory);
    const capSlots = calculateRpgInventorySlotCap(state);

    this.thCurrentEl.textContent = `Current: TH Lv.${thLv}`;
    const quickThBtns = DEV_QUICK_TH_LEVELS.map((lv) => {
      const active = lv === thLv;
      return `<button type="button" class="dev-mini-btn ${active ? 'is-active' : ''}" data-dev="th" data-lv="${lv}" aria-pressed="${active}">TH${lv}</button>`;
    }).join('');
    this.thRowEl.innerHTML = `
      <button type="button" class="dev-mini-btn" data-dev="th-step" data-delta="-1" ${thLv <= 1 ? 'disabled' : ''}>-1</button>
      ${quickThBtns}
      <button type="button" class="dev-mini-btn" data-dev="th-step" data-delta="1" ${thLv >= MAX_TOWN_HALL_LEVEL ? 'disabled' : ''}>+1</button>
    `;

    const summaryParts: string[] = [];
    if (timers.builds > 0) summaryParts.push(`${timers.builds} builds`);
    if (timers.crops > 0) summaryParts.push(`${timers.crops} crops`);
    if (timers.waterRefills > 0) summaryParts.push(`${timers.waterRefills} water`);
    if (timers.crafting > 0) summaryParts.push(`${timers.crafting} crafts`);
    if (timers.clearing > 0) summaryParts.push(`${timers.clearing} clearing`);
    this.timerSummaryEl.textContent =
      summaryParts.length > 0 ? summaryParts.join(' · ') : 'No active timers';

    this.finishBuildsBtn.disabled = timers.builds === 0;
    this.finishBuildsBtn.innerHTML = `${icon('hammer')}<span>Finish Builds &amp; Upgrades${timers.builds > 0 ? ` (${timers.builds})` : ''}</span>`;

    this.finishHarvestsBtn.disabled = timers.harvests === 0;
    this.finishHarvestsBtn.innerHTML = `${icon('water')}<span>Finish Harvests &amp; Water${timers.harvests > 0 ? ` (${timers.harvests})` : ''}</span>`;

    this.finishAllBtn.disabled = timers.total === 0;
    this.finishAllBtn.innerHTML = `${icon('bolt')}<span>Finish All Timers${timers.total > 0 ? ` (${timers.total})` : ''}</span>`;

    const clampedFood = Math.max(0, Math.min(MAX_TOWN_FOOD_RATIONS, state.pantryRations));
    const summaryRow = `
      <div class="dev-res-row">
        <div class="dev-res-info">
          <span class="dev-res-ico">${icon('townhall')}</span>
          <div class="dev-res-text">
            <span class="dev-res-name">Town Hall Lv.${thLv}</span>
            <span class="dev-res-amt">Town Food ${fmtNum(clampedFood)}/${MAX_TOWN_FOOD_RATIONS} • Bag ${usedSlots}/${capSlots}</span>
          </div>
        </div>
      </div>`;

    const itemRows = DEV_KEY_ITEMS.map((id) => {
      const def = ITEM_DEFINITIONS[id];
      const cur = getItemCount(state.inventory, id);
      return `
        <div class="dev-res-row">
          <div class="dev-res-info">
            <span class="dev-res-ico">${icon(itemIconFor(id))}</span>
            <div class="dev-res-text">
              <span class="dev-res-name">${def.displayName}</span>
              <span class="dev-res-amt">${fmtNum(cur)} owned</span>
            </div>
          </div>
          <div class="dev-res-btns">
            <button type="button" class="dev-mini-btn" data-dev="item" data-id="${id}" data-amt="50">+50</button>
            <button type="button" class="dev-mini-btn" data-dev="item" data-id="${id}" data-amt="250">+250</button>
          </div>
        </div>`;
    }).join('');

    const seedRows = DEV_KEY_SEEDS.map((id) => {
      const def = SEED_DEFINITIONS[id];
      const cur = getSeedCount(state.seedPouch, id);
      return `
        <div class="dev-res-row">
          <div class="dev-res-info">
            <span class="dev-res-ico">${icon('seed')}</span>
            <div class="dev-res-text">
              <span class="dev-res-name">${def.displayName}</span>
              <span class="dev-res-amt">${fmtNum(cur)} in pouch</span>
            </div>
          </div>
          <div class="dev-res-btns">
            <button type="button" class="dev-mini-btn" data-dev="seed" data-id="${id}" data-amt="10">+10</button>
            <button type="button" class="dev-mini-btn" data-dev="seed" data-id="${id}" data-amt="50">+50</button>
          </div>
        </div>`;
    }).join('');

    this.resGridEl.innerHTML = `${summaryRow}${itemRows}${seedRows}`;
    if (resetScroll) {
      this.bodyEl.scrollTop = 0;
    } else if (prevScroll > 0) {
      this.bodyEl.scrollTop = prevScroll;
    }
  }
}
