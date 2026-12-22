import {
  ALL_PATH_TYPES,
  BUILDING_DEFINITIONS,
  ITEM_DEFINITIONS,
  PATH_DEFINITIONS,
  buildCostFor,
  canAffordTownCost,
  countBuildingsOfType,
  getItemCount,
  getTownHallLevel,
  maxAllowedBuildingsForType,
  nextBuildingCapUnlock,
  residentCapacityForCottageLevel,
  unlockTownHallLevel,
  type BuildingType,
  type PathType,
  type StorableItemId,
  type TownCost,
  type TownState,
} from '../core';
import { fmtNum } from './hud';
import {
  buildingThumbUrl,
  icon,
  itemIconFor,
  pathThumbUrl,
  thumb3dImg,
} from './icons';
import { bindScrollFade, type ScrollFadeBinding } from './scrollCue';

function esc(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Unified cost display: always `Needed / Owned` (e.g. `50 / 120` or `50/120`). */
export function formatCostRatio(need: number, have: number, spaced = false): string {
  const sep = spaced ? ' / ' : '/';
  return `${fmtNum(need)}${sep}${fmtNum(have)}`;
}

/** Unified cost tooltip: always `<Item>: Needed / Owned` (e.g. `Wood: 50 / 120`). */
export function formatCostTooltip(displayName: string, need: number, have: number): string {
  return `${displayName}: ${formatCostRatio(need, have, true)}`;
}

export function townCostChips(
  cost: TownCost,
  state: TownState,
  ignoreShort = false,
): string {
  const parts: string[] = [];
  for (const [key, qty] of Object.entries(cost.items)) {
    if (!qty || qty <= 0) continue;
    const id = key as StorableItemId;
    const def = ITEM_DEFINITIONS[id];
    const have = getItemCount(state.inventory, id);
    const isShort = !ignoreShort && have < qty;
    const qtyLabel = isShort ? formatCostRatio(qty, have, false) : fmtNum(qty);
    parts.push(
      `<span class="cost-chip ${isShort ? 'is-short' : ''}" title="${esc(formatCostTooltip(def.displayName, qty, have))}">${icon(itemIconFor(id))}${qtyLabel}</span>`,
    );
  }
  return parts.length > 0 ? parts.join('') : '<span class="cost-chip is-free">Free</span>';
}

function formatShortfallToast(cost: TownCost, state: TownState): string {
  const missing: string[] = [];
  for (const [key, qty] of Object.entries(cost.items)) {
    if (!qty || qty <= 0) continue;
    const id = key as StorableItemId;
    const have = getItemCount(state.inventory, id);
    if (qty > have) {
      missing.push(`${fmtNum(qty - have)} more ${ITEM_DEFINITIONS[id].displayName}`);
    }
  }
  return missing.length > 0 ? `Need ${missing.join(', ')}` : 'Not enough materials';
}

// ===========================================================================
// BUILD DRAWER v1.0 (Homestead / Farms & Pens / Workshops / Paths & Decor)
// ===========================================================================

export type BuildDrawerTab = 'homestead' | 'farming' | 'workshops' | 'paths';

export const TAB_BUILDINGS: Readonly<
  Record<Exclude<BuildDrawerTab, 'paths'>, readonly BuildingType[]>
> = {
  homestead: ['COTTAGE', 'WOOD_STORAGE', 'STONE_STORAGE', 'GRANARY_BARN'],
  farming: ['FARM_PLOT', 'CHICKEN_COOP', 'SHEEP_PASTURE', 'COW_PASTURE', 'PIG_PEN'],
  workshops: [
    'WINDMILL',
    'BAKERY',
    'SAWMILL',
    'LOOM',
    'STONEMASON',
    'DAIRY',
    'SMOKEHOUSE',
  ],
};

export const BUILDING_ROLE_SUMMARY: Readonly<Record<BuildingType, string>> = {
  TOWN_HALL: 'Civic Hall',
  TOWN_WELL: 'Village Water',
  COTTAGE: `+${residentCapacityForCottageLevel(1)} Resident${residentCapacityForCottageLevel(1) === 1 ? '' : 's'}`,
  WOOD_STORAGE: 'Timber & Hauler',
  STONE_STORAGE: 'Stone & Hauler',
  GRANARY_BARN: 'Wheat, +Bag & Hauler',
  FARM_PLOT: '1–6 Crop Beds',
  CHICKEN_COOP: 'Eggs & Poultry',
  SHEEP_PASTURE: 'Wool Fleece',
  COW_PASTURE: 'Milk & Cattle',
  PIG_PEN: 'Pork Ranch',
  WINDMILL: 'Flour & Feed',
  BAKERY: 'Breads & Pies',
  SMOKEHOUSE: 'Smoked Meats & Fish',
  DAIRY: 'Butter & Cheese',
  LOOM: 'Woven Cloth',
  SAWMILL: 'Milled Lumber',
  STONEMASON: 'Cut Stone',
  LOGGING_CAMP: 'Rim Timber',
  STONE_QUARRY: 'Rim Stone',
};

const TAB_LABELS: Readonly<Record<BuildDrawerTab, string>> = {
  homestead: 'Homestead',
  farming: 'Farms & Pens',
  workshops: 'Workshops',
  paths: 'Paths & Decor',
};

export interface BuildDrawerCallbacks {
  readonly onSelectBuilding: (type: BuildingType) => void;
  readonly onSelectPath: (type: PathType) => void;
  readonly onShowToast?: (message: string, tone?: 'info' | 'ok' | 'warn') => void;
  readonly onClose?: () => void;
}

export class BuildDrawer {
  public readonly el: HTMLElement;
  private readonly tabsEl: HTMLElement;
  private readonly rowEl: HTMLElement;
  private readonly rowScrollFade: ScrollFadeBinding;
  private readonly footEl: HTMLElement;
  private readonly callbacks: BuildDrawerCallbacks;
  private activeTab: BuildDrawerTab = 'homestead';
  private lastState: TownState | null = null;

  constructor(callbacks: BuildDrawerCallbacks) {
    this.callbacks = callbacks;
    this.el = document.createElement('div');
    this.el.className = 'drawer-backdrop hidden';
    this.el.innerHTML = `
      <div class="build-drawer tf-panel" role="dialog" aria-label="Build">
        <div class="drawer-head">
          <div class="drawer-title">${icon('hammer')}<span>Build</span></div>
          <div class="drawer-tabs ui-no-scrollbar" role="tablist"></div>
        </div>
        <div class="drawer-row ui-no-scrollbar"></div>
        <div class="drawer-foot hidden"></div>
      </div>
    `;
    this.tabsEl = this.el.querySelector('.drawer-tabs') as HTMLElement;
    this.rowEl = this.el.querySelector('.drawer-row') as HTMLElement;
    this.rowScrollFade = bindScrollFade(this.rowEl, 'x');
    this.footEl = this.el.querySelector('.drawer-foot') as HTMLElement;
    this.el.addEventListener('pointerdown', (e) => e.stopPropagation());
    this.el.addEventListener(
      'wheel',
      (e) => {
        e.stopPropagation();
        if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && this.rowEl.scrollWidth > this.rowEl.clientWidth) {
          this.rowEl.scrollLeft += e.deltaY;
          e.preventDefault();
        }
      },
      { passive: false },
    );
    this.el.addEventListener('click', (e) => {
      const t = e.target as HTMLElement;
      if (t === this.el) {
        this.hide();
        return;
      }
      const tab = t.closest<HTMLElement>('[data-tab]');
      if (tab) {
        const nextTab = tab.dataset.tab as BuildDrawerTab;
        const switched = nextTab !== this.activeTab;
        this.activeTab = nextTab;
        if (this.lastState) this.renderContent(this.lastState, switched);
        return;
      }
      const card = t.closest<HTMLButtonElement>('[data-btype], [data-ptype]');
      if (!card || card.disabled) return;
      if (card.dataset.unaffordable === '1') {
        const msg = card.dataset.shortfall || 'Not enough materials';
        this.callbacks.onShowToast?.(msg, 'warn');
        return;
      }
      this.hide();
      if (card.dataset.btype) this.callbacks.onSelectBuilding(card.dataset.btype as BuildingType);
      else if (card.dataset.ptype) this.callbacks.onSelectPath(card.dataset.ptype as PathType);
    });
  }

  public isOpen(): boolean {
    return !this.el.classList.contains('hidden');
  }

  public open(state: TownState, tab?: BuildDrawerTab): void {
    const switched = tab !== undefined && tab !== this.activeTab;
    if (tab !== undefined) {
      this.activeTab = tab;
    }
    this.renderContent(state, switched);
    this.el.classList.remove('hidden');
    this.el.classList.add('is-open');
    this.rowScrollFade.refresh();
  }

  public refresh(state: TownState): void {
    if (this.isOpen()) this.renderContent(state, false);
  }

  private renderContent(state: TownState, resetScroll = false): void {
    this.lastState = state;
    const thLv = getTownHallLevel(state);
    this.tabsEl.innerHTML = (Object.keys(TAB_LABELS) as BuildDrawerTab[])
      .map(
        (tab) =>
          `<button type="button" role="tab" class="drawer-tab ${tab === this.activeTab ? 'is-active' : ''}" data-tab="${tab}" aria-selected="${tab === this.activeTab}">${TAB_LABELS[tab]}</button>`,
      )
      .join('');

    let cards = '';
    if (this.activeTab === 'paths') {
      cards = ALL_PATH_TYPES.map((pt) => {
        const def = PATH_DEFINITIONS[pt];
        const reqTh = def.unlockTownHallLevel;
        const locked = thLv < reqTh;
        const afford = !locked && canAffordTownCost(state, def.cost);
        const unaffordable = !locked && !afford;
        const shortfallAttr = unaffordable
          ? ` data-unaffordable="1" data-shortfall="${esc(formatShortfallToast(def.cost, state))}"`
          : '';
        let meta: string;
        if (pt === 'COBBLE_PATH') {
          meta = '+25% walk speed · Upgrades Dirt';
        } else if (def.isRoad) {
          meta = `+${Math.round((def.speedMultiplier - 1) * 100)}% walk speed`;
        } else if (def.emitsNightLight) {
          meta = pt === 'STREET_LAMP' ? 'Bright lantern pool' : 'Warm amber night glow';
        } else if (def.category === 'FURNITURE') {
          meta = 'Decorative town bench';
        } else if (def.blocksMovement) {
          meta = 'Perimeter border';
        } else {
          meta = 'Walkable perimeter gate';
        }
        const badge = locked
          ? `<span class="build-card-badge is-locked">${icon('lock')}TH Lv.${reqTh}</span>`
          : def.emitsNightLight
            ? '<span class="build-card-badge">Glow</span>'
            : '';
        return `
          <button type="button" class="build-card ${locked ? 'is-locked' : ''} ${unaffordable ? 'is-unaffordable' : ''}" data-ptype="${pt}"${shortfallAttr} ${locked ? 'disabled' : ''}>
            ${badge}
            <span class="build-card-icon has-thumb">${thumb3dImg(pathThumbUrl(pt))}</span>
            <span class="build-card-name">${def.displayName}</span>
            <span class="build-card-meta">${meta}</span>
            <span class="build-card-cost ${locked ? 'is-dimmed' : ''}">${townCostChips(def.cost, state, locked)}</span>
          </button>`;
      }).join('');
      this.footEl.classList.add('hidden');
      this.footEl.textContent = '';
    } else {
      cards = TAB_BUILDINGS[this.activeTab]
        .map((type) => {
          const def = BUILDING_DEFINITIONS[type];
          const cost = buildCostFor(type);
          const reqTh = unlockTownHallLevel(type);
          const cur = countBuildingsOfType(state, type);
          const max = maxAllowedBuildingsForType(type, thLv);
          const locked = thLv < reqTh;
          const capped = !locked && Number.isFinite(max) && cur >= max;
          const nextCap = capped ? nextBuildingCapUnlock(type, thLv) : null;
          const afford = !locked && !capped && canAffordTownCost(state, cost);
          const unaffordable = !locked && !capped && !afford;
          const shortfallAttr = unaffordable
            ? ` data-unaffordable="1" data-shortfall="${esc(formatShortfallToast(cost, state))}"`
            : '';

          let badge: string;
          if (locked) {
            badge = `<span class="build-card-badge is-locked">${icon('lock')}TH Lv.${reqTh}</span>`;
          } else if (capped && nextCap) {
            badge = `<span class="build-card-badge is-capped-warn">${cur}/${max}</span>`;
          } else if (capped) {
            badge = `<span class="build-card-badge is-capped">Max ${cur}/${max}</span>`;
          } else {
            badge = `<span class="build-card-badge">${Number.isFinite(max) ? `${cur}/${max}` : `${cur} built`}</span>`;
          }

          let footerHtml: string;
          if (locked) {
            footerHtml = `<span class="build-card-cost is-dimmed">${townCostChips(cost, state, true)}</span>`;
          } else if (capped && nextCap) {
            footerHtml = `<span class="build-card-cap-note">+${nextCap.delta} more at TH Lv.${nextCap.thLevel}</span>`;
          } else if (capped) {
            footerHtml = `<span class="build-card-cap-note">Max built (${cur}/${max})</span>`;
          } else {
            footerHtml = `<span class="build-card-cost">${townCostChips(cost, state)}</span>`;
          }

          return `
            <button type="button" class="build-card ${locked || capped ? 'is-locked' : ''} ${unaffordable ? 'is-unaffordable' : ''}" data-btype="${type}"${shortfallAttr} ${locked || capped ? 'disabled' : ''}>
              ${badge}
              <span class="build-card-icon has-thumb">${thumb3dImg(buildingThumbUrl(type, 1))}</span>
              <span class="build-card-name">${def.displayName}</span>
              <span class="build-card-meta">${BUILDING_ROLE_SUMMARY[type]}</span>
              ${footerHtml}
            </button>`;
        })
        .join('');

      if (this.activeTab === 'homestead') {
        const campCur = countBuildingsOfType(state, 'LOGGING_CAMP');
        const campMax = maxAllowedBuildingsForType('LOGGING_CAMP', thLv);
        const quarryCur = countBuildingsOfType(state, 'STONE_QUARRY');
        const quarryMax = maxAllowedBuildingsForType('STONE_QUARRY', thLv);
        this.footEl.innerHTML = `${icon('axe')}<span>Rim Camps: Logging Camp (${campCur}/${campMax}) &amp; Stone Quarry (${quarryCur}/${quarryMax}) — tap a Forest or Cliff Rim plot on the hillside to build.</span>`;
        this.footEl.classList.remove('hidden');
      } else {
        this.footEl.classList.add('hidden');
        this.footEl.textContent = '';
      }
    }
    const prevScrollLeft = resetScroll ? 0 : this.rowEl.scrollLeft;
    const prevScrollTop = resetScroll ? 0 : this.rowEl.scrollTop;
    this.rowEl.innerHTML = cards;
    if (resetScroll) {
      this.rowEl.scrollLeft = 0;
      this.rowEl.scrollTop = 0;
    } else {
      if (prevScrollLeft > 0) this.rowEl.scrollLeft = prevScrollLeft;
      if (prevScrollTop > 0) this.rowEl.scrollTop = prevScrollTop;
    }
    this.rowScrollFade.refresh();
  }

  public hide(): void {
    const wasOpen = this.isOpen();
    this.el.classList.remove('is-open');
    this.el.classList.add('hidden');
    if (wasOpen) this.callbacks.onClose?.();
  }
}
