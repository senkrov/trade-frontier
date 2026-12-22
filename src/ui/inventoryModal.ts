import {
  ALL_SEED_IDS,
  ITEM_DEFINITIONS,
  MAX_TOWN_FOOD_RATIONS,
  RPG_INVENTORY_MAX_SLOTS,
  SEED_DEFINITIONS,
  SEED_POUCH_MAX_PER_VARIETY,
  buildRpgInventorySlots,
  calculateRpgInventorySlotCap,
  countUsedRpgInventorySlots,
  describeMealNourishmentForTown,
  describeTownAppetite,
  effectiveMealAppetiteGain,
  formatDurationCompact,
  getSeedCount,
  getTownHallLevel,
  isTownHungry,
  rpgInventorySlotCapForTownHall,
  unlockTownHallLevelForRpgSlotIndex,
  type RpgInventoryFilledSlot,
  type SeedItemId,
  type StorableItemId,
  type TownState,
} from '../core';
import { fmtNum } from './hud';
import { icon, itemIconFor } from './icons';

export type InventoryFilterTab = 'all' | 'seeds' | 'ingredients' | 'meals';
export type InventoryTab = InventoryFilterTab | 'food' | (string & {});
export type InventoryTabId = InventoryTab;

export interface InventoryModalCallbacks {
  readonly getState: () => TownState;
  readonly onStockPantry: (itemId: StorableItemId, quantity: number) => void;
  readonly onCompostItem: (itemId: StorableItemId, quantity: number) => void;
  readonly onDiscardSeed?: (seedId: SeedItemId, quantity: number) => void;
  readonly onOpenCart?: () => void;
  readonly onClose?: () => void;
}

type ArmedDiscardState =
  | { readonly kind: 'item'; readonly itemId: StorableItemId; readonly slotIndex: number }
  | { readonly kind: 'seed'; readonly seedId: SeedItemId; readonly slotIndex: number };

function esc(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function normalizeTab(tab?: InventoryTab): InventoryFilterTab {
  if (tab === 'seeds') return 'seeds';
  if (tab === 'ingredients') return 'ingredients';
  if (tab === 'meals' || tab === 'food') return 'meals';
  return 'all';
}

function matchesFilter(
  slot: RpgInventoryFilledSlot,
  filter: InventoryFilterTab,
): boolean {
  if (filter === 'all') return true;
  if (filter === 'seeds') return slot.kind === 'seed';
  if (filter === 'ingredients') return slot.kind === 'ingredient';
  return slot.kind === 'food';
}

function ingredientCategoryLabel(itemId: StorableItemId): string {
  const def = ITEM_DEFINITIONS[itemId];
  if (itemId === 'FLOUR') return 'Milled Ingredient';
  if (itemId === 'FISH') return 'Fresh Catch';
  if (def.category === 'CROP') return 'Farm Crop';
  if (def.category === 'ANIMAL_GOOD' || def.category === 'DAIRY_GOOD') return 'Homestead Produce';
  return 'Cooking Ingredient';
}

export class InventoryModal {
  public readonly el: HTMLElement;
  private readonly summaryEl: HTMLElement;
  private readonly filtersEl: HTMLElement;
  private readonly bodyEl: HTMLElement;
  private readonly callbacks: InventoryModalCallbacks;
  private activeFilter: InventoryFilterTab = 'all';
  private selectedSlotIndex = 0;
  private discardArmed: ArmedDiscardState | null = null;
  private lastSummaryHtml = '';
  private lastFiltersHtml = '';
  private lastBodyHtml = '';

  constructor(callbacks: InventoryModalCallbacks) {
    this.callbacks = callbacks;
    this.el = document.createElement('div');
    this.el.className = 'modal-backdrop hidden';
    this.el.id = 'modal-inventory';
    this.el.innerHTML = `
      <div class="modal-card modal-rpg-inventory" role="dialog" aria-label="Inventory">
        <div class="modal-header rpg-inv-header">
          <div class="rpg-inv-title-row">
            <h2 class="modal-title">${icon('bag')}<span>Inventory</span></h2>
            <div class="rpg-inv-header-meta" id="inv-summary"></div>
          </div>
          <div class="rpg-filter-bar" id="inv-filters" role="tablist" aria-label="Inventory Category"></div>
        </div>
        <div class="modal-body rpg-inv-body ui-no-scrollbar"></div>
      </div>
    `;

    this.summaryEl = this.el.querySelector('#inv-summary') as HTMLElement;
    this.filtersEl = this.el.querySelector('#inv-filters') as HTMLElement;
    this.bodyEl = this.el.querySelector('.rpg-inv-body') as HTMLElement;

    this.el.addEventListener('pointerdown', (e) => e.stopPropagation());
    this.el.addEventListener('wheel', (e) => e.stopPropagation(), { passive: true });
    this.el.addEventListener('click', (e) => this.handleClick(e));
  }

  public isOpen(): boolean {
    return !this.el.classList.contains('hidden');
  }

  public open(tab?: InventoryTab): void {
    this.discardArmed = null;
    this.activeFilter = normalizeTab(tab);
    const state = this.callbacks.getState();
    const thLv = getTownHallLevel(state);
    const capSlots = calculateRpgInventorySlotCap(state);
    const slots = buildRpgInventorySlots(state.seedPouch, state.inventory, thLv, capSlots);
    const firstMatchIdx = slots.findIndex(
      (s) =>
        (s.kind === 'seed' || s.kind === 'ingredient' || s.kind === 'food') &&
        matchesFilter(s, this.activeFilter),
    );
    this.selectedSlotIndex = firstMatchIdx >= 0 ? firstMatchIdx : 0;
    this.lastSummaryHtml = '';
    this.lastFiltersHtml = '';
    this.lastBodyHtml = '';
    this.render(true);
    this.el.classList.remove('hidden');
  }

  public refresh(): void {
    if (!this.isOpen()) return;
    this.render(false);
  }

  public hide(silent = false): void {
    if (this.el.classList.contains('hidden')) return;
    this.discardArmed = null;
    this.el.classList.add('hidden');
    if (!silent) this.callbacks.onClose?.();
  }

  private handleClick(e: MouseEvent): void {
    const t = e.target as HTMLElement;
    if (t === this.el) {
      this.hide();
      return;
    }

    const filterBtn = t.closest<HTMLButtonElement>('button[data-inv-filter]');
    if (filterBtn && filterBtn.dataset.invFilter) {
      const nextFilter = normalizeTab(filterBtn.dataset.invFilter);
      if (nextFilter !== this.activeFilter) {
        this.activeFilter = nextFilter;
        this.discardArmed = null;
        this.lastFiltersHtml = '';
        this.lastBodyHtml = '';
        this.render(true);
      }
      return;
    }

    const slotBtn = t.closest<HTMLButtonElement>('button[data-rpg-slot]');
    if (slotBtn && slotBtn.dataset.rpgSlot !== undefined) {
      const nextIdx = Number(slotBtn.dataset.rpgSlot);
      if (Number.isInteger(nextIdx) && nextIdx >= 0 && nextIdx !== this.selectedSlotIndex) {
        this.selectedSlotIndex = nextIdx;
        this.discardArmed = null;
        this.lastBodyHtml = '';
        this.render();
      }
      return;
    }

    const dataActBtn = t.closest<HTMLButtonElement>('[data-act]');
    if (dataActBtn && !dataActBtn.disabled) {
      const act = dataActBtn.dataset.act;
      if (act === 'discard-cancel' || act === 'compost-cancel') {
        this.discardArmed = null;
        this.lastBodyHtml = '';
        this.render();
        return;
      }
      if (act === 'compost-item') {
        const itemId = dataActBtn.dataset.item as StorableItemId | undefined;
        if (!itemId) return;
        const isArmed =
          this.discardArmed?.kind === 'item' &&
          this.discardArmed.itemId === itemId &&
          this.discardArmed.slotIndex === this.selectedSlotIndex;
        if (!isArmed || dataActBtn.dataset.qty === undefined) {
          this.discardArmed = {
            kind: 'item',
            itemId,
            slotIndex: this.selectedSlotIndex,
          };
          this.lastBodyHtml = '';
          this.render();
          return;
        }
        const qty = Math.max(1, Number(dataActBtn.dataset.qty));
        this.discardArmed = null;
        this.callbacks.onCompostItem(itemId, qty);
        return;
      }
      if (act === 'discard-seed') {
        const seedId = dataActBtn.dataset.seed as SeedItemId | undefined;
        if (!seedId) return;
        const isArmed =
          this.discardArmed?.kind === 'seed' &&
          this.discardArmed.seedId === seedId &&
          this.discardArmed.slotIndex === this.selectedSlotIndex;
        if (!isArmed || dataActBtn.dataset.qty === undefined) {
          this.discardArmed = {
            kind: 'seed',
            seedId,
            slotIndex: this.selectedSlotIndex,
          };
          this.lastBodyHtml = '';
          this.render();
          return;
        }
        const qty = Math.max(1, Number(dataActBtn.dataset.qty));
        this.discardArmed = null;
        this.callbacks.onDiscardSeed?.(seedId, qty);
        return;
      }
    }

    const actBtn = t.closest<HTMLButtonElement>('[data-invact]');
    if (!actBtn || actBtn.disabled) return;
    const act = actBtn.dataset.invact;
    if (act === 'stock') {
      const itemId = actBtn.dataset.item as StorableItemId | undefined;
      const qty = Math.max(1, Number(actBtn.dataset.qty ?? '1'));
      if (itemId) {
        this.discardArmed = null;
        this.callbacks.onStockPantry(itemId, qty);
      }
    } else if (act === 'open-cart') {
      this.hide(true);
      this.callbacks.onOpenCart?.();
    }
  }

  private render(resetScroll = false): void {
    const state = this.callbacks.getState();
    const thLv = getTownHallLevel(state);
    const baseCapSlots = rpgInventorySlotCapForTownHall(thLv);
    const capSlots = calculateRpgInventorySlotCap(state);
    const barnBonusSlots = Math.max(0, capSlots - baseCapSlots);
    const slots = buildRpgInventorySlots(state.seedPouch, state.inventory, thLv, capSlots);

    // Seeds live in a decoupled Seed Pouch (`0` RPG Bag slots, cap 999 per variety).
    const seedPouchSlots: RpgInventoryFilledSlot[] = [];
    for (const seedId of ALL_SEED_IDS) {
      const qty = getSeedCount(state.seedPouch, seedId);
      if (qty > 0) {
        seedPouchSlots.push({
          slotIndex: 1000 + seedPouchSlots.length,
          kind: 'seed',
          seedId,
          quantity: qty,
          maxStack: SEED_POUCH_MAX_PER_VARIETY,
        });
      }
    }

    const filledIndexed: { readonly index: number; readonly slot: RpgInventoryFilledSlot }[] = [];
    const seedCount = seedPouchSlots.length;
    let ingredientCount = 0;
    let mealCount = 0;
    for (let i = 0; i < slots.length; i += 1) {
      const s = slots[i]!;
      if (s.kind === 'ingredient' || s.kind === 'food') {
        filledIndexed.push({ index: i, slot: s });
        if (s.kind === 'ingredient') ingredientCount += 1;
        else mealCount += 1;
      }
    }

    const matchingIndexed =
      this.activeFilter === 'seeds'
        ? seedPouchSlots.map((slot) => ({ index: slot.slotIndex, slot }))
        : filledIndexed.filter((entry) => matchesFilter(entry.slot, this.activeFilter));
    const usedSlots = countUsedRpgInventorySlots(state.seedPouch, state.inventory);

    const selectedEntry =
      matchingIndexed.find((entry) => entry.index === this.selectedSlotIndex) ??
      matchingIndexed[0] ??
      null;
    if (selectedEntry) {
      this.selectedSlotIndex = selectedEntry.index;
    } else {
      this.selectedSlotIndex = 0;
      this.discardArmed = null;
    }
    const selectedSlot = selectedEntry?.slot ?? null;

    if (this.discardArmed) {
      const stillMatches =
        selectedSlot !== null &&
        this.discardArmed.slotIndex === this.selectedSlotIndex &&
        ((this.discardArmed.kind === 'item' &&
          (selectedSlot.kind === 'food' || selectedSlot.kind === 'ingredient') &&
          selectedSlot.itemId === this.discardArmed.itemId) ||
          (this.discardArmed.kind === 'seed' &&
            selectedSlot.kind === 'seed' &&
            selectedSlot.seedId === this.discardArmed.seedId));
      if (!stillMatches) {
        this.discardArmed = null;
      }
    }

    const barnBonusHtml =
      barnBonusSlots > 0
        ? `<span class="rpg-barn-bonus-pill" title="Extra bag slots from your Granary &amp; Barn">+${barnBonusSlots} Barn</span>`
        : '';
    const summaryHtml =
      this.activeFilter === 'seeds'
        ? `<span class="rpg-barn-bonus-pill" title="Seeds never take up RPG Bag slots">Seed Pouch · 0 Bag Slots</span>`
        : `${barnBonusHtml}<span class="rpg-slots-pill ${usedSlots >= capSlots ? 'is-full' : ''}">${usedSlots} / ${capSlots} Slots</span>`;
    if (summaryHtml !== this.lastSummaryHtml) {
      this.lastSummaryHtml = summaryHtml;
      this.summaryEl.innerHTML = summaryHtml;
    }

    const filterTabs: readonly {
      readonly id: InventoryFilterTab;
      readonly label: string;
      readonly count: number;
    }[] = [
      { id: 'all', label: 'All', count: filledIndexed.length },
      { id: 'seeds', label: 'Seeds', count: seedCount },
      { id: 'ingredients', label: 'Ingredients', count: ingredientCount },
      { id: 'meals', label: 'Meals', count: mealCount },
    ];
    const filtersHtml = filterTabs
      .map(
        (tab) => `
          <button
            type="button"
            role="tab"
            class="rpg-filter-pill ${this.activeFilter === tab.id ? 'is-active' : ''}"
            data-inv-filter="${tab.id}"
            aria-selected="${this.activeFilter === tab.id}"
          >
            <span>${tab.label}</span>
            <span class="rpg-filter-count">${tab.count}</span>
          </button>`,
      )
      .join('');
    if (filtersHtml !== this.lastFiltersHtml) {
      this.lastFiltersHtml = filtersHtml;
      this.filtersEl.innerHTML = filtersHtml;
    }

    const gridCells: string[] = [];
    const renderFilledCell = (i: number, slot: RpgInventoryFilledSlot): string => {
      const isSel = i === this.selectedSlotIndex;
      if (slot.kind === 'seed') {
        const sDef = SEED_DEFINITIONS[slot.seedId];
        return `
          <button type="button" class="rpg-slot is-filled is-seed ${isSel ? 'is-selected' : ''}" data-rpg-slot="${i}" aria-pressed="${isSel}" title="${esc(sDef.displayName)} (×${slot.quantity})">
            <span class="rpg-slot-kind is-seed" aria-hidden="true">${icon('seed')}</span>
            <span class="rpg-slot-ico">${icon(itemIconFor(sDef.cropId))}</span>
            <span class="rpg-slot-qty">${slot.quantity}</span>
          </button>`;
      }
      if (slot.kind === 'food') {
        const def = ITEM_DEFINITIONS[slot.itemId];
        return `
          <button type="button" class="rpg-slot is-filled is-food ${isSel ? 'is-selected' : ''}" data-rpg-slot="${i}" aria-pressed="${isSel}" title="${esc(def.displayName)} (×${slot.quantity})">
            <span class="rpg-slot-kind is-food" aria-hidden="true"></span>
            <span class="rpg-slot-ico">${icon(itemIconFor(slot.itemId))}</span>
            <span class="rpg-slot-qty">${slot.quantity}</span>
          </button>`;
      }
      const def = ITEM_DEFINITIONS[slot.itemId];
      return `
        <button type="button" class="rpg-slot is-filled is-ingredient ${isSel ? 'is-selected' : ''}" data-rpg-slot="${i}" aria-pressed="${isSel}" title="${esc(def.displayName)} (×${slot.quantity})">
          <span class="rpg-slot-kind is-ingredient" aria-hidden="true"></span>
          <span class="rpg-slot-ico">${icon(itemIconFor(slot.itemId))}</span>
          <span class="rpg-slot-qty">${slot.quantity}</span>
        </button>`;
    };

    if (this.activeFilter === 'all') {
      const totalCells = Math.max(RPG_INVENTORY_MAX_SLOTS, slots.length);
      for (let i = 0; i < totalCells; i += 1) {
        const slot = slots[i];
        if (slot && (slot.kind === 'seed' || slot.kind === 'ingredient' || slot.kind === 'food')) {
          gridCells.push(renderFilledCell(i, slot));
        } else if ((slot && slot.kind === 'empty') || (!slot && i < capSlots)) {
          gridCells.push(
            `<div class="rpg-slot is-empty" data-rpg-slot="${i}" aria-label="Empty slot"></div>`,
          );
        } else {
          const reqTh =
            slot && slot.kind === 'locked'
              ? slot.unlockTownHallLevel
              : unlockTownHallLevelForRpgSlotIndex(i);
          gridCells.push(`
            <div class="rpg-slot is-locked" data-rpg-slot="${i}" title="Unlocks at Town Hall Lv.${reqTh} (or build Granary &amp; Barn)" aria-label="Locked until Town Hall Level ${reqTh}">
              <span class="rpg-slot-lock">${icon('lock')}</span>
              <span class="rpg-slot-req">TH${reqTh}</span>
            </div>`);
        }
      }
    } else {
      for (const entry of matchingIndexed) {
        gridCells.push(renderFilledCell(entry.index, entry.slot));
      }
      // Pad nicely to at least 15 slots (3 rows of 5) so layout stays visually steady
      const padTotal = Math.max(15, Math.ceil(matchingIndexed.length / 5) * 5);
      for (let i = matchingIndexed.length; i < padTotal; i += 1) {
        gridCells.push(`<div class="rpg-slot is-empty is-filter-pad" aria-hidden="true"></div>`);
      }
    }

    const hungryRecoveryBanner =
      isTownHungry(state) && usedSlots >= capSlots
        ? `<div class="rpg-recovery-banner" role="alert">Bag is full while Town is Starving — tap any stack and <strong>Discard</strong> to free room for meals.</div>`
        : '';

    const detailHtml = this.renderDetailPane(state, selectedSlot);
    const bodyHtml = `
      ${hungryRecoveryBanner}
      <div class="rpg-inv-split">
        <div class="rpg-grid-scroll ui-no-scrollbar">
          <div class="rpg-grid" role="grid" aria-label="Inventory Slots">${gridCells.join('')}</div>
        </div>
        <div class="rpg-detail">${detailHtml}</div>
      </div>
    `;
    if (bodyHtml !== this.lastBodyHtml) {
      const prevScroll = resetScroll
        ? 0
        : this.bodyEl.querySelector<HTMLElement>('.rpg-grid-scroll')?.scrollTop ?? 0;
      this.lastBodyHtml = bodyHtml;
      this.bodyEl.innerHTML = bodyHtml;
      const gridScroll = this.bodyEl.querySelector<HTMLElement>('.rpg-grid-scroll');
      if (gridScroll && prevScroll > 0 && !resetScroll) {
        gridScroll.scrollTop = prevScroll;
      }
    } else if (resetScroll) {
      const gridScroll = this.bodyEl.querySelector<HTMLElement>('.rpg-grid-scroll');
      if (gridScroll) gridScroll.scrollTop = 0;
    }
  }

  private renderDetailPane(state: TownState, slot: RpgInventoryFilledSlot | null): string {
    if (!slot) {
      const emptyLabel =
        this.activeFilter === 'seeds'
          ? 'No seeds in satchel'
          : this.activeFilter === 'ingredients'
            ? 'No ingredients in satchel'
            : this.activeFilter === 'meals'
              ? 'No cooked meals in satchel'
              : 'Satchel is empty';
      const emptySub =
        this.activeFilter === 'seeds'
          ? 'Trade resources at the Seed Wagon or gather Wild Grain for fresh seeds.'
          : this.activeFilter === 'ingredients'
            ? 'Mill Wheat into Flour, harvest specialty crops, fish ponds, or tend livestock.'
            : this.activeFilter === 'meals'
              ? 'Bake Bread in your Bakery or cook dishes at the Dairy &amp; Smokehouse.'
              : 'Seeds, flour, cooking ingredients, and cooked meals live here.';
      const cartBtn =
        state.travelingMerchant && (this.activeFilter === 'all' || this.activeFilter === 'seeds')
          ? `<button type="button" class="insp-btn insp-btn-primary rpg-action-btn" data-invact="open-cart">${icon('cart')}<span>Seed Wagon</span></button>`
          : '';
      return `
        <div class="rpg-detail-empty">
          <span class="rpg-empty-ico">${icon('bag')}</span>
          <strong class="rpg-empty-title">${emptyLabel}</strong>
          <p class="rpg-empty-sub">${emptySub}</p>
          ${cartBtn}
        </div>`;
    }

    if (slot.kind === 'food') {
      const def = ITEM_DEFINITIONS[slot.itemId];
      const appetite = describeTownAppetite(state.pantryRations);
      const tierSlug = appetite.tier.toLowerCase();
      const meal = describeMealNourishmentForTown(state, slot.itemId);
      const foodCur = Math.max(0, Math.min(MAX_TOWN_FOOD_RATIONS, state.pantryRations));
      const pantryFull = appetite.isFull;
      const missingFood = Math.max(0, MAX_TOWN_FOOD_RATIONS - foodCur);
      const foodPct = Math.max(0, Math.min(100, Math.round(appetite.meterRatio * 100)));
      const effectiveGain = effectiveMealAppetiteGain(state, slot.itemId);
      const neededDishes =
        effectiveGain > 0 ? Math.max(1, Math.ceil(missingFood / effectiveGain)) : 1;
      const clampedStackQty = pantryFull ? 0 : Math.min(slot.quantity, neededDishes);
      const stackLabel = pantryFull
        ? 'Town Satisfied'
        : clampedStackQty < slot.quantity
          ? `Feed Until Satisfied (×${fmtNum(clampedStackQty)})`
          : `Feed Stack (×${fmtNum(clampedStackQty)})`;

      const isArmed =
        this.discardArmed?.kind === 'item' &&
        this.discardArmed.itemId === slot.itemId &&
        this.discardArmed.slotIndex === this.selectedSlotIndex;

      const discardHtml = isArmed
        ? `
          <div class="rpg-discard-confirm">
            <button type="button" class="insp-btn insp-btn-danger rpg-discard-act" data-act="compost-item" data-item="${slot.itemId}" data-qty="1">Discard 1</button>
            ${
              slot.quantity > 1
                ? `<button type="button" class="insp-btn insp-btn-danger rpg-discard-act" data-act="compost-item" data-item="${slot.itemId}" data-qty="${slot.quantity}">Discard All (${slot.quantity})</button>`
                : ''
            }
            <button type="button" class="insp-btn insp-btn-ghost rpg-discard-cancel" data-act="discard-cancel">Cancel</button>
          </div>`
        : `<button type="button" class="insp-btn insp-btn-ghost is-danger rpg-discard-btn" data-act="compost-item" data-item="${slot.itemId}">${icon('trash')}<span>Discard</span></button>`;

      return `
        <div class="rpg-detail-card">
          <div class="rpg-detail-head">
            <span class="rpg-detail-ico is-food">${icon(itemIconFor(slot.itemId))}</span>
            <div class="rpg-detail-titles">
              <strong class="rpg-detail-name">${esc(def.displayName)}</strong>
              <span class="rpg-detail-stack">Cooked Meal · Stack ${slot.quantity} / ${slot.maxStack}</span>
            </div>
          </div>

          <div class="rpg-detail-meta">
            <span class="rpg-rations-pill">${icon('food')}${meal.label}</span>
            <div class="rpg-pantry-meter">
              <div class="rpg-pantry-meter-top">
                <span>Town Food: <strong class="appetite-tier-badge is-${tierSlug}">${appetite.label}</strong></span>
              </div>
              <div class="rpg-pantry-bar is-${tierSlug}" role="img" aria-label="Town Food: ${appetite.label}">
                <span style="width:${foodPct}%"></span>
              </div>
            </div>
          </div>

          <div class="rpg-detail-actions">
            <button type="button" class="insp-btn insp-btn-confirm rpg-action-btn" data-invact="stock" data-item="${slot.itemId}" data-qty="1" ${pantryFull ? 'disabled' : ''} title="${pantryFull ? 'Everyone in town is already Satisfied' : `Feed 1 ${esc(def.displayName)} (${meal.label})`}">
              ${pantryFull ? 'Town Satisfied' : 'Feed 1 to Town'}
            </button>
            ${
              slot.quantity > 1
                ? `<button type="button" class="insp-btn insp-btn-confirm rpg-action-btn is-stack" data-invact="stock" data-item="${slot.itemId}" data-qty="${Math.max(1, clampedStackQty)}" ${pantryFull ? 'disabled' : ''} title="${pantryFull ? 'Everyone in town is already Satisfied' : esc(stackLabel)}">
                     ${esc(stackLabel)}
                   </button>`
                : ''
            }
            ${discardHtml}
          </div>
        </div>`;
    }

    if (slot.kind === 'ingredient') {
      const def = ITEM_DEFINITIONS[slot.itemId];
      const catLabel = ingredientCategoryLabel(slot.itemId);
      const usageText = def.usageHint ?? 'Used in Homestead Kitchens & Workshops';
      const isArmed =
        this.discardArmed?.kind === 'item' &&
        this.discardArmed.itemId === slot.itemId &&
        this.discardArmed.slotIndex === this.selectedSlotIndex;

      const discardHtml = isArmed
        ? `
          <div class="rpg-discard-confirm">
            <button type="button" class="insp-btn insp-btn-danger rpg-discard-act" data-act="compost-item" data-item="${slot.itemId}" data-qty="1">Discard 1</button>
            ${
              slot.quantity > 1
                ? `<button type="button" class="insp-btn insp-btn-danger rpg-discard-act" data-act="compost-item" data-item="${slot.itemId}" data-qty="${slot.quantity}">Discard All (${slot.quantity})</button>`
                : ''
            }
            <button type="button" class="insp-btn insp-btn-ghost rpg-discard-cancel" data-act="discard-cancel">Cancel</button>
          </div>`
        : `<button type="button" class="insp-btn insp-btn-ghost is-danger rpg-discard-btn" data-act="compost-item" data-item="${slot.itemId}">${icon('trash')}<span>Discard</span></button>`;

      return `
        <div class="rpg-detail-card">
          <div class="rpg-detail-head">
            <span class="rpg-detail-ico is-ingredient">${icon(itemIconFor(slot.itemId))}</span>
            <div class="rpg-detail-titles">
              <strong class="rpg-detail-name">${esc(def.displayName)}</strong>
              <span class="rpg-detail-stack">${esc(catLabel)} · Stack ${slot.quantity} / ${slot.maxStack}</span>
            </div>
          </div>

          <div class="rpg-ingredient-summary">
            <span class="rpg-ingredient-usage">${esc(usageText)}</span>
          </div>

          <div class="rpg-detail-actions">
            ${discardHtml}
          </div>
        </div>`;
    }

    const sDef = SEED_DEFINITIONS[slot.seedId];
    const cropDef = ITEM_DEFINITIONS[sDef.cropId];
    const isArmed =
      this.discardArmed?.kind === 'seed' &&
      this.discardArmed.seedId === slot.seedId &&
      this.discardArmed.slotIndex === this.selectedSlotIndex;

    const discardHtml = isArmed
      ? `
        <div class="rpg-discard-confirm">
          <button type="button" class="insp-btn insp-btn-danger rpg-discard-act" data-act="discard-seed" data-seed="${slot.seedId}" data-qty="1">Discard 1</button>
          ${
            slot.quantity > 1
              ? `<button type="button" class="insp-btn insp-btn-danger rpg-discard-act" data-act="discard-seed" data-seed="${slot.seedId}" data-qty="${slot.quantity}">Discard All (${slot.quantity})</button>`
              : ''
          }
          <button type="button" class="insp-btn insp-btn-ghost rpg-discard-cancel" data-act="discard-cancel">Cancel</button>
        </div>`
      : `<button type="button" class="insp-btn insp-btn-ghost is-danger rpg-discard-btn" data-act="discard-seed" data-seed="${slot.seedId}">${icon('trash')}<span>Discard</span></button>`;

    const cartBtn = state.travelingMerchant
      ? `<button type="button" class="insp-btn insp-btn-ghost rpg-action-btn" data-invact="open-cart">${icon('cart')}<span>Visit Cart</span></button>`
      : '';

    return `
      <div class="rpg-detail-card">
        <div class="rpg-detail-head">
          <span class="rpg-detail-ico is-seed">${icon(itemIconFor(sDef.cropId))}</span>
          <div class="rpg-detail-titles">
            <strong class="rpg-detail-name">${esc(sDef.displayName)}</strong>
            <span class="rpg-detail-stack">Seed Pouch · Stack ${slot.quantity} / ${slot.maxStack}</span>
          </div>
        </div>

        <div class="rpg-seed-summary">
          ${icon('seed')}<span>Grows <strong>${esc(cropDef.displayName)}</strong> · ${formatDurationCompact(sDef.growSeconds)}</span>
        </div>

        <div class="rpg-detail-actions">
          ${cartBtn}
          ${discardHtml}
        </div>
      </div>`;
  }
}
