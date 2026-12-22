import './style.css';
import {
  ALL_SEED_IDS,
  BUILDING_DEFINITIONS,
  CELL_WORLD_SIZE,
  FULL_DAY_NIGHT_CYCLE_SECONDS,
  ITEM_DEFINITIONS,
  MAX_BATCH_TILE_OPS,
  MAX_MERCHANT_BATCHES_PER_DAY,
  MAX_TOWN_FOOD_RATIONS,
  MERCHANT_SKIP_PAGE_OFFER_ID,
  NATURE_FIND_SPECS,
  PATH_DEFINITIONS,
  PLOT_WORLD_SIZE,
  RIM_TERRACE_ELEVATION,
  SEED_DEFINITIONS,
  SUBDIVISIONS_PER_PLOT,
  ZERO_TOWN_COST,
  applyDevFinishTimers,
  applyDevGrant,
  applyElapsedTrueTime,
  assignWorkers,
  batchTileItems,
  beginBuildPreview,
  breedLivestockAnimal,
  buildCostFor,
  buildingFootprintHeight,
  buildingFootprintWidth,
  buildingMaxWorkers,
  buyLivestockAnimal,
  calculateRpgInventorySlotCap,
  canAffordTownCost,
  canBranchPathFromTile,
  canPlaceBuilding,
  cancelWorkshopRecipe,
  checkBuildingPlacementCell,
  collectBuildingItem,
  collectNatureFind,
  compostInventoryItem,
  computeHomesteadReminders,
  computeMapMicroBounds,
  confirmBuildPlacement,
  countBuildingsOfType,
  createDevPresetTownState,
  createLandingShowcaseTownState,
  demolishBuilding,
  describeBuildingUpgrade,
  describeTownAppetite,
  discardSeedItem,
  effectiveBuildingFootprintLevel,
  executeMerchantTrade,
  expandFarmBedsForLevel,
  farmMaxWaterForLevel,
  fillActiveProducersDev,
  findNearbyValidPlacement,
  fishPond,
  footprintHeightFor,
  footprintWidthFor,
  formatCountdownSeconds,
  getBuildingById,
  getItemCount,
  getPathAt,
  getResolvedPathAt,
  getSeedCount,
  getTileAt,
  getTownHallLevel,
  harvestReadyAnimal,
  isDevMayorName,
  isDirectionalChainPathType,
  isMacroPlotAlignedBuilding,
  isMovableBuildingType,
  isRequestableItemSeed,
  isRimBuildingType,
  isRotatableBuilding,
  isRpgInventoryFoodItem,
  isRpgInventoryItem,
  isSeedUnlockedForTownHall,
  isTwoByOnePathType,
  isTwoByTwoPathType,
  isValidStorableItemId,
  markJobWorkerArrived,
  maxAddableToRpgInventory,
  maxAllowedBuildingsForType,
  moveBuilding,
  pathKey,
  placeTileItem,
  plantFarmBed,
  queueWorkshopRecipe,
  refillLivestockTrough,
  refreshTravelingMerchantDev,
  removeTileItem,
  requestableItemDisplayName,
  seedWaterCost,
  sellLivestockAnimal,
  setTownHallLevelDev,
  snapRoadCoord,
  startObstacleClear,
  startPondFill,
  startTreeChop,
  stockPantryWithItem,
  unlockTownHallLevel,
  upgradeBuilding,
  uprootFarmBed,
  type BuildingType,
  type EngineActionResult,
  type MayorEntry,
  type GridCoord,
  type PathType,
  type PlacementPreviewState,
  type RequestableItemId,
  type SeedItemId,
  type StorableItemId,
  type TileBatchOperation,
  type TownActionRequest,
  type TownState,
  type TownSyncResponse,
  type VisitedTownSnapshot,
} from './core';
import {
  SoundscapeManager,
  computeAmbientSpatialContext,
  computeSpatialAttenuation,
  type SfxId,
} from './audio';
import {
  ApiClientError,
  LiveVersionChecker,
  TownSyncManager,
  cancelAndroidReminders,
  isAndroidLocalNotificationsSupported,
  requestNotificationPermission,
  scheduleAndroidReminders,
} from './net';
import {
  MAX_RENDER_DPR,
  TownRenderer,
  collectWorldActionBubbles,
} from './render';
import {
  APP_VERSION,
  BuildDrawer,
  GameHud,
  LandingOverlay,
  SeedPickerModal,
  SideInspector,
  UpgradeModal,
  createDialogueTypewriter,
  fmtNum,
  getRecentClientErrors,
  icon,
  installFeedbackErrorCapture,
  itemIconFor,
  loadUserSettings,
  saveUserSettings,
  stepDialogueTypewriter,
  type AssignWorkerBubbleTarget,
  type CollectBubbleTarget,
  type DialogueTypewriterState,
  type FloatingPip,
  type IconName,
  type PathToolMode,
  type PlantBubbleTarget,
  type SelectedWorldTarget,
  type UserSettings,
} from './ui';
import type { DevModal } from './ui/devModal';
import type { ExchangeModal, ExchangeTab } from './ui/exchangeModal';
import type { FeedbackModal } from './ui/feedbackModal';
import type { InventoryModal, InventoryTab } from './ui/inventoryModal';
import type { SettingsModal } from './ui/settingsModal';

type PopTone =
  | 'wood'
  | 'stone'
  | 'wheat'
  | 'food'
  | 'wool'
  | 'lumber'
  | 'cutstone'
  | 'worker'
  | 'upgrade'
  | 'default';

type AndroidShortcutAction = 'barter' | 'cart' | 'bag';

function parseShortcutAction(raw: unknown): AndroidShortcutAction | null {
  if (raw === 'barter' || raw === 'cart' || raw === 'bag') return raw;
  return null;
}

/**
 * 4-connected supercover Bresenham grid line stepper for smooth continuous road & fence painting
 * (`step = 2` for `2×2` roads, `step = 1` for `1×1` borders & erase strokes).
 */
function stepGridLine(
  r0: number,
  c0: number,
  r1: number,
  c1: number,
  step: 1 | 2,
): GridCoord[] {
  const sr0 = Math.floor(r0 / step);
  const sc0 = Math.floor(c0 / step);
  const sr1 = Math.floor(r1 / step);
  const sc1 = Math.floor(c1 / step);
  const out: GridCoord[] = [{ row: sr0 * step, col: sc0 * step }];
  if (sr0 === sr1 && sc0 === sc1) return out;

  let r = sr0;
  let c = sc0;
  const dr = Math.abs(sr1 - sr0);
  const dc = Math.abs(sc1 - sc0);
  const stepR = sr0 < sr1 ? 1 : -1;
  const stepC = sc0 < sc1 ? 1 : -1;
  let err = dr - dc;

  while (r !== sr1 || c !== sc1) {
    const e2 = err * 2;
    const moveR = r !== sr1 && e2 > -dc;
    const moveC = c !== sc1 && e2 < dr;
    if (moveR && moveC) {
      if (dr >= dc) {
        r += stepR;
        out.push({ row: r * step, col: c * step });
        c += stepC;
      } else {
        c += stepC;
        out.push({ row: r * step, col: c * step });
        r += stepR;
      }
      err += dr - dc;
    } else if (moveR) {
      err -= dc;
      r += stepR;
    } else if (moveC) {
      err += dr;
      c += stepC;
    } else if (r !== sr1) {
      r += stepR;
    } else {
      c += stepC;
    }
    out.push({ row: r * step, col: c * step });
  }
  return out;
}

interface WorldPopPayload {
  readonly text: string;
  readonly amountText?: string;
  readonly unitText?: string;
  readonly iconName?: IconName;
  readonly tone?: PopTone;
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

interface TransientPop {
  readonly id: string;
  readonly text: string;
  readonly html: string;
  readonly x: number;
  y: number;
  readonly z: number;
  age: number;
}

function popToneForItem(itemId: StorableItemId | SeedItemId): PopTone {
  if (itemId in SEED_DEFINITIONS) return 'wheat';
  const def = ITEM_DEFINITIONS[itemId as StorableItemId];
  if (!def) return 'default';
  if (def.depot === 'WOOD') return def.id === 'WOOD' ? 'wood' : 'lumber';
  if (def.depot === 'STONE') return def.id === 'STONE' ? 'stone' : 'cutstone';
  if (def.category === 'CROP' || def.category === 'MILL_GOOD') return 'wheat';
  if (def.category === 'TEXTILE_GOOD' || def.id === 'WOOL') return 'wool';
  return 'food';
}

function escapePopHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderChatCueGlyphHtml(
  kind: 'dots' | 'question' | 'exclaim' | 'heart' | 'music',
): string {
  switch (kind) {
    case 'question':
      return '<svg class="vchat-glyph" viewBox="0 0 16 16" aria-hidden="true"><path d="M5.6 5.6a2.5 2.5 0 1 1 3.7 2.2c-.8.45-1.3.95-1.3 1.85v.45" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><circle cx="8" cy="12.7" r="1.2" fill="currentColor"/></svg>';
    case 'exclaim':
      return '<svg class="vchat-glyph" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 3.2v6.1" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/><circle cx="8" cy="12.6" r="1.25" fill="currentColor"/></svg>';
    case 'heart':
      return '<svg class="vchat-glyph" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 13.1S3.1 9.9 3.1 6.4a2.7 2.7 0 0 1 4.9-1.55A2.7 2.7 0 0 1 12.9 6.4C12.9 9.9 8 13.1 8 13.1z" fill="currentColor"/></svg>';
    case 'music':
      return '<svg class="vchat-glyph" viewBox="0 0 16 16" aria-hidden="true"><path d="M7.2 11.4V4.5l5.1-1.1v5.8" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"/><circle cx="5.4" cy="11.7" r="1.8" fill="currentColor"/><circle cx="10.6" cy="9.6" r="1.7" fill="currentColor"/></svg>';
    case 'dots':
    default:
      return '<span class="vchat-dots" aria-hidden="true"><span></span><span></span><span></span></span>';
  }
}

function renderPopPlaqueHtml(opts: {
  readonly text: string;
  readonly amountText?: string;
  readonly unitText?: string;
  readonly iconName?: IconName;
  readonly tone?: PopTone;
}): string {
  const tone = opts.tone ?? 'default';
  const icoHtml = opts.iconName
    ? `<span class="pop-plaque-ico">${icon(opts.iconName)}</span>`
    : '';
  const bodyHtml = opts.amountText
    ? `<span class="pop-plaque-amt">${escapePopHtml(opts.amountText)}</span>${
        opts.unitText ? `<span class="pop-plaque-unit">${escapePopHtml(opts.unitText)}</span>` : ''
      }`
    : `<span class="pop-plaque-amt">${escapePopHtml(opts.text)}</span>`;
  return `<span class="world-bubble pop-plaque tone-${tone}">${icoHtml}<span class="pop-plaque-text">${bodyHtml}</span></span>`;
}

function hasSameVisualLayout(a: TownState, b: TownState): boolean {
  if (a === b) return true;
  if (a.tiles.length !== b.tiles.length) return false;
  if (a.wildTrees.length !== b.wildTrees.length) return false;
  if (a.groundObstacles.length !== b.groundObstacles.length) return false;
  if (a.ponds.length !== b.ponds.length) return false;
  if ((a.natureFinds?.length ?? 0) !== (b.natureFinds?.length ?? 0)) return false;
  if (
    (a.travelingMerchant?.visitDayNumber ?? -1) !==
      (b.travelingMerchant?.visitDayNumber ?? -1) ||
    (a.travelingMerchant?.gateSide ?? '') !== (b.travelingMerchant?.gateSide ?? '')
  ) {
    return false;
  }

  for (let i = 0; i < a.tiles.length; i += 1) {
    const ba = a.tiles[i]!.building;
    const bb = b.tiles[i]!.building;
    if (ba === bb) continue;
    if (!ba || !bb) return false;
    if (
      ba.id !== bb.id ||
      ba.type !== bb.type ||
      ba.level !== bb.level ||
      ba.microRow !== bb.microRow ||
      ba.microCol !== bb.microCol ||
      ba.rotated !== bb.rotated ||
      ba.isUnderConstruction !== bb.isUnderConstruction ||
      ba.isUpgrading !== bb.isUpgrading ||
      ba.assignedWorkers !== bb.assignedWorkers
    ) {
      return false;
    }
    const aBeds = ba.cropBeds ?? [];
    const bBeds = bb.cropBeds ?? [];
    if (aBeds.length !== bBeds.length) return false;
    for (let j = 0; j < aBeds.length; j += 1) {
      const aStage =
        aBeds[j]!.seedId && aBeds[j]!.totalSeconds > 0
          ? Math.min(2, Math.floor((aBeds[j]!.elapsedSeconds / aBeds[j]!.totalSeconds) * 3))
          : -1;
      const bStage =
        bBeds[j]!.seedId && bBeds[j]!.totalSeconds > 0
          ? Math.min(2, Math.floor((bBeds[j]!.elapsedSeconds / bBeds[j]!.totalSeconds) * 3))
          : -1;
      if (aBeds[j]!.seedId !== bBeds[j]!.seedId || aStage !== bStage) {
        return false;
      }
    }
    const aAnimals = ba.livestock?.animals ?? [];
    const bAnimals = bb.livestock?.animals ?? [];
    if (
      (ba.waterCurrent ?? -1) !== (bb.waterCurrent ?? -1) ||
      aAnimals.length !== bAnimals.length ||
      (ba.livestock?.troughFeed ?? 0) !== (bb.livestock?.troughFeed ?? 0)
    ) {
      return false;
    }
    for (let j = 0; j < aAnimals.length; j += 1) {
      if (
        aAnimals[j]!.id !== bAnimals[j]!.id ||
        aAnimals[j]!.species !== bAnimals[j]!.species ||
        aAnimals[j]!.stage !== bAnimals[j]!.stage
      ) {
        return false;
      }
    }
  }

  if (a.paths !== b.paths) {
    const aKeys = Object.keys(a.paths);
    const bKeys = Object.keys(b.paths);
    if (aKeys.length !== bKeys.length) return false;
    for (let i = 0; i < aKeys.length; i += 1) {
      const k = aKeys[i]!;
      if (a.paths[k] !== b.paths[k]) return false;
    }
  }

  if (a.pathRotations !== b.pathRotations) {
    const ar = a.pathRotations ?? {};
    const br = b.pathRotations ?? {};
    const aRotKeys = Object.keys(ar);
    const bRotKeys = Object.keys(br);
    if (aRotKeys.length !== bRotKeys.length) return false;
    for (let i = 0; i < aRotKeys.length; i += 1) {
      const k = aRotKeys[i]!;
      if (Boolean(ar[k]) !== Boolean(br[k])) return false;
    }
  }

  for (let i = 0; i < a.wildTrees.length; i += 1) {
    const ta = a.wildTrees[i]!;
    const tb = b.wildTrees[i]!;
    if (
      ta.id !== tb.id ||
      ta.stage !== tb.stage ||
      Boolean(ta.clearingJob) !== Boolean(tb.clearingJob)
    ) {
      return false;
    }
  }

  for (let i = 0; i < a.groundObstacles.length; i += 1) {
    const oa = a.groundObstacles[i]!;
    const ob = b.groundObstacles[i]!;
    if (
      oa.id !== ob.id ||
      oa.kind !== ob.kind ||
      Boolean(oa.clearingJob) !== Boolean(ob.clearingJob)
    ) {
      return false;
    }
  }

  for (let i = 0; i < a.ponds.length; i += 1) {
    const pa = a.ponds[i]!;
    const pb = b.ponds[i]!;
    if (
      pa.id !== pb.id ||
      pa.cells.length !== pb.cells.length ||
      Boolean(pa.clearingJob) !== Boolean(pb.clearingJob)
    ) {
      return false;
    }
  }

  const aFinds = a.natureFinds ?? [];
  const bFinds = b.natureFinds ?? [];
  for (let i = 0; i < aFinds.length; i += 1) {
    if (aFinds[i]!.id !== bFinds[i]!.id) return false;
  }

  return true;
}

function applyLocalOptimisticAction(
  state: TownState,
  action: TownActionRequest,
  effectiveNowMs = Date.now(),
): EngineActionResult {
  switch (action.type) {
    case 'PLACE_BUILDING':
      return confirmBuildPlacement(
        state,
        action.buildingType,
        action.microRow,
        action.microCol,
        action.rotated,
        { awaitPhysicalArrival: action.awaitPhysicalArrival },
      );
    case 'UPGRADE_BUILDING':
      return upgradeBuilding(state, action.row, action.col, {
        awaitPhysicalArrival: action.awaitPhysicalArrival,
        targetMicroRow: action.targetMicroRow,
        targetMicroCol: action.targetMicroCol,
        rotated: action.rotated,
      });
    case 'SET_WORKER':
      return assignWorkers(state, action.row, action.col, action.deltaWorkers, {
        awaitPhysicalArrival: action.awaitPhysicalArrival,
      });
    case 'COLLECT_BUILDING_ITEM':
      return collectBuildingItem(state, action.row, action.col, action.itemId, {
        ...(action.feedPantry ? { feedPantry: true } : {}),
        ...(action.quantity !== undefined ? { quantity: action.quantity } : {}),
        ...(action.allowOverfill !== undefined ? { allowOverfill: action.allowOverfill } : {}),
      });
    case 'MOVE_BUILDING':
      return moveBuilding(
        state,
        action.buildingId,
        action.newMicroRow,
        action.newMicroCol,
        action.rotated,
        {
          awaitPhysicalArrival: action.awaitPhysicalArrival,
          swapBuildingId: action.swapBuildingId,
        },
      );
    case 'DEMOLISH_BUILDING':
      return demolishBuilding(state, action.row, action.col);
    case 'PLANT_FARM_BED':
      return plantFarmBed(state, action.row, action.col, action.bedIndex, action.seedId);
    case 'UPROOT_FARM_BED':
      return uprootFarmBed(state, action.row, action.col, action.bedIndex);
    case 'COMPOST_ITEM':
      return compostInventoryItem(state, action.itemId, action.quantity);
    case 'DISCARD_SEED':
      return discardSeedItem(state, action.seedId, action.quantity);
    case 'BUY_LIVESTOCK':
      return buyLivestockAnimal(state, action.row, action.col);
    case 'SELL_LIVESTOCK':
      return sellLivestockAnimal(state, action.row, action.col, action.animalId);
    case 'REFILL_TROUGH':
      return refillLivestockTrough(state, action.row, action.col, action.quantity);
    case 'BREED_LIVESTOCK':
      return breedLivestockAnimal(state, action.row, action.col);
    case 'HARVEST_ANIMAL':
      return harvestReadyAnimal(state, action.row, action.col, action.animalId);
    case 'QUEUE_WORKSHOP':
      return queueWorkshopRecipe(state, action.row, action.col, action.recipeId);
    case 'CANCEL_WORKSHOP':
      return cancelWorkshopRecipe(
        state,
        action.row,
        action.col,
        action.queueIndex,
        action.slotId,
      );
    case 'STOCK_PANTRY':
      return stockPantryWithItem(
        state,
        action.itemId,
        action.quantity,
        action.allowOverfill !== undefined ? { allowOverfill: action.allowOverfill } : undefined,
      );
    case 'FISH_POND':
      return fishPond(state, action.pondId);
    case 'CHOP_TREE':
      return startTreeChop(state, action.treeId);
    case 'CLEAR_OBSTACLE':
      return startObstacleClear(state, action.obstacleId);
    case 'FILL_POND':
      return startPondFill(state, action.pondId);
    case 'PLACE_TILE_ITEM':
      return placeTileItem(
        state,
        action.microRow,
        action.microCol,
        action.pathType,
        action.rotated,
      );
    case 'REMOVE_TILE_ITEM':
      return removeTileItem(state, action.microRow, action.microCol);
    case 'BATCH_TILE_ITEMS':
      return batchTileItems(state, action.operations);
    case 'TRADE_WITH_MERCHANT':
      return executeMerchantTrade(state, action.offerId);
    case 'COLLECT_NATURE_FIND':
      return collectNatureFind(state, action.findId);
    case 'MARK_JOB_ARRIVED':
      return markJobWorkerArrived(state, action.kind, action.targetId);
    case 'DEV_GRANT_RESOURCES':
      if (action.mode === 'FILL_PACK') {
        return applyDevGrant(state, {
          pantryRations: MAX_TOWN_FOOD_RATIONS,
          items: {
            WOOD: 400,
            STONE: 400,
            WHEAT: 60,
            FLOUR: 30,
            ANIMAL_FEED: 40,
            BREAD: 10,
            MILLED_LUMBER: 100,
            CUT_STONE: 100,
            WOVEN_CLOTH: 30,
          },
          seeds: { SEED_WHEAT: 15, SEED_CARROT: 15, SEED_POTATO: 10, SEED_CORN: 10 },
        });
      }
      return applyDevGrant(state, {
        pantryRations: action.pantryRations,
        ...(action.itemId && action.amount
          ? { items: { [action.itemId]: action.amount } }
          : {}),
        ...(action.seedId && action.amount
          ? { seeds: { [action.seedId]: action.amount } }
          : {}),
      });
    case 'DEV_FINISH_TIMERS':
      return applyDevFinishTimers(state, action.scope);
    case 'DEV_LOAD_PRESET':
      return {
        ok: true,
        newState: createDevPresetTownState(
          action.preset,
          effectiveNowMs,
          action.worldSeed ?? state.worldSeed,
        ),
        message: `Loaded preset "${action.preset}".`,
      };
    case 'DEV_SET_TOWN_HALL_LEVEL':
      return {
        ok: true,
        newState: setTownHallLevelDev(state, action.townHallLevel),
        message: `Set Town Hall to Lv.${action.townHallLevel}.`,
      };
    case 'DEV_FILL_PRODUCERS':
      return {
        ok: true,
        newState: fillActiveProducersDev(state, action.ratio),
        message: `Filled active producer crates to ${Math.round(action.ratio * 100)}%.`,
      };
    case 'DEV_REFRESH_MERCHANT':
      return {
        ok: true,
        newState: refreshTravelingMerchantDev(state),
        message: 'Refreshed Seed Wagon offers.',
      };
  }
}

function isValidBuildingMove(
  st: TownState,
  buildingId: string,
  newMicroRow: number,
  newMicroCol: number,
  rotated: boolean,
  checkLevelOverride?: number,
): boolean {
  const b = getBuildingById(st, buildingId);
  if (!b || !isMovableBuildingType(b.type)) return false;
  const checkLevel = checkLevelOverride ?? effectiveBuildingFootprintLevel(b);
  return canPlaceBuilding(st, b.type, newMicroRow, newMicroCol, rotated, b.id, checkLevel).ok;
}

async function bootstrap(): Promise<void> {
  const root = document.getElementById('app');
  if (!root) return;

  let settings: UserSettings = loadUserSettings();
  const audio = new SoundscapeManager(settings);
  audio.attachGestureUnlock(window);
  window.addEventListener('beforeunload', () => audio.dispose());

  function sfxIdForPathItem(pathType: PathType): SfxId {
    if (
      pathType === 'COBBLE_PATH' ||
      pathType === 'STONE_WALL' ||
      pathType === 'STONE_GATE' ||
      pathType === 'STONE_ARCH_GATE' ||
      pathType === 'STREET_LAMP'
    ) {
      return 'place_cobble';
    }
    if (pathType === 'DIRT_PATH' || pathType === 'TRIMMED_HEDGE') {
      return 'place_dirt';
    }
    return 'place_wood';
  }

  function playSpatialSfx(
    id: SfxId,
    worldX: number,
    worldZ: number,
    baseVolume = 1,
    pitchMultiplier = 1,
  ): void {
    const camTarget = renderer.cameraController.target;
    const att = computeSpatialAttenuation(
      worldX,
      worldZ,
      camTarget.x,
      camTarget.z,
      renderer.cameraController.zoom,
    );
    if (att.culled || att.volume <= 0.02) return;
    audio.playSfx(id, { volume: att.volume * baseVolume, pan: att.pan, pitchMultiplier });
  }

  function playLivestockSpeciesVoice(row: number, col: number): void {
    const b = getTileAt(state, row, col)?.building;
    const sp = b ? BUILDING_DEFINITIONS[b.type].blueprint.livestockSpecies : null;
    if (sp === 'CHICKEN') audio.playSfx('animal_chicken');
    else if (sp === 'SHEEP') audio.playSfx('animal_sheep');
    else if (sp === 'COW') audio.playSfx('animal_cow');
    else if (sp === 'PIG') audio.playSfx('animal_pig');
  }

  function playActionSfx(action: TownActionRequest, prevState: TownState): void {
    switch (action.type) {
      case 'PLACE_BUILDING':
      case 'UPGRADE_BUILDING':
        audio.playSfx('place_building');
        return;
      case 'MOVE_BUILDING':
        audio.playSfx('move_building');
        return;
      case 'DEMOLISH_BUILDING':
      case 'REMOVE_TILE_ITEM':
        audio.playSfx('demolish');
        return;
      case 'SET_WORKER':
        audio.playSfx(action.deltaWorkers > 0 ? 'worker_assign' : 'worker_unassign');
        return;
      case 'PLANT_FARM_BED':
        audio.playSfx('plant_seed');
        return;
      case 'UPROOT_FARM_BED':
        audio.playSfx('place_dirt');
        return;
      case 'COMPOST_ITEM':
      case 'DISCARD_SEED':
        audio.playSfx('ui_tap');
        return;
      case 'BUY_LIVESTOCK':
        audio.playSfx('livestock_buy');
        playLivestockSpeciesVoice(action.row, action.col);
        return;
      case 'BREED_LIVESTOCK':
        audio.playSfx('livestock_breed');
        playLivestockSpeciesVoice(action.row, action.col);
        return;
      case 'REFILL_TROUGH':
        audio.playSfx('livestock_feed');
        playLivestockSpeciesVoice(action.row, action.col);
        return;
      case 'QUEUE_WORKSHOP': {
        const b = getTileAt(prevState, action.row, action.col)?.building;
        const isKitchen = b?.type === 'BAKERY' || b?.type === 'SMOKEHOUSE';
        audio.playSfx(isKitchen ? 'bakery_queue' : 'workshop_start');
        return;
      }
      case 'CANCEL_WORKSHOP':
        audio.playSfx('ui_tap');
        return;
      case 'COLLECT_BUILDING_ITEM': {
        if (action.feedPantry) {
          audio.playSfx('pantry_stock');
          return;
        }
        const b = getTileAt(prevState, action.row, action.col)?.building;
        const amt = b ? getItemCount(b.storedItems, action.itemId) : 0;
        audio.playSfx(amt >= 20 ? 'collect_big' : 'collect');
        return;
      }
      case 'STOCK_PANTRY':
        audio.playSfx('pantry_stock');
        return;
      case 'FISH_POND':
        audio.playSfx('fishing_splash');
        return;
      case 'HARVEST_ANIMAL':
        audio.playSfx('collect');
        playLivestockSpeciesVoice(action.row, action.col);
        return;
      case 'COLLECT_NATURE_FIND':
        audio.playSfx('collect');
        return;
      case 'SELL_LIVESTOCK':
        audio.playSfx('exchange_trade');
        return;
      case 'TRADE_WITH_MERCHANT': {
        if (
          action.offerId === MERCHANT_SKIP_PAGE_OFFER_ID ||
          action.offerId === 'refresh_batch'
        ) {
          audio.playSfx('wagon_page_skip');
          return;
        }
        const unclaimed =
          prevState.travelingMerchant?.offers.filter((o) => !o.claimed).length ?? 0;
        audio.playSfx(unclaimed <= 1 ? 'build_complete' : 'exchange_trade');
        return;
      }
      case 'PLACE_TILE_ITEM':
        audio.playSfx(sfxIdForPathItem(action.pathType));
        return;
      case 'BATCH_TILE_ITEMS': {
        const firstPlace = action.operations.find((op) => op.op === 'PLACE');
        if (firstPlace && firstPlace.op === 'PLACE') {
          audio.playSfx(sfxIdForPathItem(firstPlace.pathType));
        } else if (action.operations.some((op) => op.op === 'REMOVE')) {
          audio.playSfx('demolish');
        }
        return;
      }
      case 'CHOP_TREE':
      case 'CLEAR_OBSTACLE':
      case 'FILL_POND':
        audio.playSfx('ui_select');
        return;
      case 'DEV_GRANT_RESOURCES':
      case 'DEV_FILL_PRODUCERS':
        audio.playSfx('collect_big');
        return;
      case 'DEV_FINISH_TIMERS':
        audio.playSfx('build_complete');
        return;
      case 'DEV_LOAD_PRESET':
      case 'DEV_SET_TOWN_HALL_LEVEL':
        audio.playSfx('mayor_level_up');
        return;
      case 'DEV_REFRESH_MERCHANT':
        audio.playSfx('exchange_trade');
        return;
    }
  }

  root.innerHTML = `
    <div class="viewport-wrap" id="viewport-wrap">
      <canvas id="game-canvas" class="game-canvas"></canvas>
      <div id="loading-screen" class="loading-screen" role="status" aria-live="polite">
        <div class="loading-card">
          <h1 class="loading-title">Trade Frontier</h1>
          <div class="loading-bar-track" aria-hidden="true">
            <div class="loading-bar-fill" id="loading-bar-fill"></div>
          </div>
          <div class="loading-meta">
            <span class="loading-status" id="loading-status">Loading world…</span>
            <span class="loading-ver">v${APP_VERSION}</span>
          </div>
        </div>
      </div>
    </div>
  `;

  const wrap = document.getElementById('viewport-wrap') as HTMLElement;
  const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
  const loadingScreen = document.getElementById('loading-screen') as HTMLElement;
  const loadingBarFill = document.getElementById('loading-bar-fill') as HTMLElement;
  const loadingStatusEl = document.getElementById('loading-status') as HTMLElement;

  let loadingProgressPct = 8;
  const setLoadingState = (pct: number, statusText?: string): void => {
    loadingProgressPct = Math.max(loadingProgressPct, Math.min(100, Math.round(pct)));
    loadingBarFill.style.width = `${loadingProgressPct}%`;
    if (statusText !== undefined) {
      loadingStatusEl.textContent = statusText;
    }
  };
  const showLoadingScreen = (statusText: string, pct = 100): void => {
    loadingProgressPct = Math.max(0, Math.min(100, Math.round(pct)));
    loadingBarFill.style.width = `${loadingProgressPct}%`;
    loadingStatusEl.textContent = statusText;
    loadingScreen.classList.remove('hidden', 'is-fading');
  };
  const hideLoadingScreen = (): void => {
    if (loadingScreen.classList.contains('hidden')) return;
    setLoadingState(100);
    loadingScreen.classList.add('is-fading');
    setTimeout(() => {
      loadingScreen.classList.add('hidden');
      loadingScreen.classList.remove('is-fading');
    }, 220);
  };
  setLoadingState(8, 'Loading world…');

  // Suppress touch long-press artifacts on canvas while allowing full typing, selection,
  // and Android/iOS password-manager autofill callouts inside inputs and auth forms
  const preventTouchDefault = (e: Event) => {
    const target = e.target;
    if (
      target instanceof HTMLInputElement ||
      target instanceof HTMLTextAreaElement ||
      (target instanceof Element &&
        target.closest('input, textarea, .auth-input-wrap, .auth-form'))
    ) {
      return;
    }
    e.preventDefault();
  };
  wrap.addEventListener('contextmenu', preventTouchDefault);
  wrap.addEventListener('selectstart', preventTouchDefault);
  wrap.addEventListener('dragstart', preventTouchDefault);
  document.addEventListener('contextmenu', preventTouchDefault);
  window.addEventListener('gesturestart', preventTouchDefault);

  // Living Showcase Homestead backdrop rendered behind the Title Screen & Auth dialog before signing in
  let state: TownState = createLandingShowcaseTownState(Date.now());
  let showcaseDriftSec = 0;

  let visitingSnapshot: VisitedTownSnapshot | null = null;
  let homeCameraBookmark: { x: number; z: number; zoom: number } | null = null;

  // Interaction state
  let selectedTarget: SelectedWorldTarget | null = null;
  let placementPreview: PlacementPreviewState | null = null;
  let movingBuildingId: string | null = null;
  let upgradingMoveTarget: {
    readonly buildingId: string;
    readonly row: number;
    readonly col: number;
    readonly targetLevel: number;
  } | null = null;
  let previewDragGrabOffset: { readonly dRow: number; readonly dCol: number } | null = null;
  let lastWindowPointer: { x: number; y: number } | null = null;
  let activePathType: PathType | null = null;
  let activePathToolMode: PathToolMode = 'tap';
  let activePathRotated = false;
  let pathAnchorCoord: GridCoord | null = null;
  let hoveredDirectionalArrow: GridCoord | null = null;
  // Continuous paint/erase brush stroke state
  let strokeBaseState: TownState | null = null;
  let strokeOps: TileBatchOperation[] = [];
  const strokeVisitedKeys = new Set<string>();
  let lastStrokeCell: GridCoord | null = null;
  let pendingTouchStart: {
    readonly x: number;
    readonly y: number;
    readonly cell: GridCoord;
  } | null = null;
  let strokeTouchStartedAtMs = 0;
  let strokeCancelledByMultiTouch = false;
  let lastBrushSfxMs = 0;
  let visitPinBusy = false;
  let pendingShortcutAction: AndroidShortcutAction | null = null;
  const transientPops: TransientPop[] = [];
  let nextPopId = 1;

  // Track active touch pointers on capture so a 2nd finger cancels buffered touch-brush taps cleanly
  const activeTouchPointerIds = new Set<number>();
  window.addEventListener(
    'pointerdown',
    (e) => {
      if (e.pointerType === 'touch') {
        activeTouchPointerIds.add(e.pointerId);
        if (activeTouchPointerIds.size >= 2) {
          strokeCancelledByMultiTouch = true;
        }
      }
    },
    { capture: true, passive: true },
  );
  const handleTrackedTouchEnd = (e: PointerEvent) => {
    if (e.pointerType === 'touch') {
      activeTouchPointerIds.delete(e.pointerId);
      if (e.type === 'pointercancel') {
        strokeCancelledByMultiTouch = true;
      }
    }
  };
  window.addEventListener('pointerup', handleTrackedTouchEnd, { capture: true, passive: true });
  window.addEventListener('pointercancel', handleTrackedTouchEnd, { capture: true, passive: true });
  window.addEventListener('blur', () => {
    activeTouchPointerIds.clear();
    strokeCancelledByMultiTouch = true;
  });

  const syncVisualViewport = () => {
    const vv = window.visualViewport;
    const innerH = window.innerHeight;
    const vvH = vv ? Math.round(vv.height) : innerH;
    const clampedH = Math.min(innerH, vvH);
    const vvTop = vv && vvH < innerH ? Math.round(vv.offsetTop) : 0;
    document.documentElement.style.setProperty('--vvh', `${clampedH}px`);
    document.documentElement.style.setProperty('--vv-top', `${vvTop}px`);
    document.documentElement.classList.toggle(
      'is-kb-open',
      Boolean((vv && innerH - vvH > 110) || clampedH <= 280),
    );
  };
  syncVisualViewport();

  // Keep focused form inputs smoothly scrolled into view above mobile soft keyboards
  document.addEventListener('focusin', (e) => {
    const target = e.target;
    if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) {
      setTimeout(() => {
        syncVisualViewport();
        target.scrollIntoView({ block: 'center', behavior: 'smooth' });
      }, 180);
    }
  });

  installFeedbackErrorCapture();
  let settingsModalRef: SettingsModal | null = null;
  const renderer = new TownRenderer({
    canvas,
    initialQuality: settings.graphicsQuality,
    onGraphicsProfileChanged: (profile) => {
      settingsModalRef?.refreshResolvedGraphicsTier(profile.tier);
    },
  });
  const getCappedDpr = () => Math.min(window.devicePixelRatio || 1, MAX_RENDER_DPR);
  const syncViewportSize = () => {
    syncVisualViewport();
    renderer.resize(window.innerWidth, window.innerHeight, getCappedDpr());
  };
  syncViewportSize();

  // Kick off bounded-concurrency boot asset preload immediately while UI & session restore wire up in parallel
  const bootAssetsPromise = renderer
    .preloadBootAssets((loaded, total) => {
      const ratio = total > 0 ? loaded / total : 1;
      setLoadingState(10 + ratio * 74, loaded >= total ? 'Opening your town…' : 'Loading world…');
    })
    .catch((err) => {
      console.warn('[Boot] Preload failed, continuing with fallbacks:', err);
    });

  function displayedState(): TownState {
    return visitingSnapshot ? visitingSnapshot.state : state;
  }

  function spawnWorldPop(payload: WorldPopPayload): void {
    transientPops.push({
      id: `pop_${nextPopId++}`,
      text: payload.text,
      html: renderPopPlaqueHtml(payload),
      x: payload.x,
      y: payload.y,
      z: payload.z,
      age: 0,
    });
  }

  function spawnItemPop(
    itemId: StorableItemId | SeedItemId,
    amount: number,
    x: number,
    y: number,
    z: number,
  ): void {
    const isSeed = itemId in SEED_DEFINITIONS;
    const label = isSeed
      ? SEED_DEFINITIONS[itemId as SeedItemId].displayName
      : ITEM_DEFINITIONS[itemId as StorableItemId].displayName;
    const amtStr = `+${fmtNum(amount)}`;
    spawnWorldPop({
      text: `${amtStr} ${label}`,
      amountText: amtStr,
      unitText: label,
      iconName: isSeed ? 'seed' : itemIconFor(itemId as StorableItemId),
      tone: popToneForItem(itemId),
      x,
      y,
      z,
    });
  }

  function revalidateActivePlacementPreview(): void {
    if (!placementPreview) return;
    if (movingBuildingId) {
      const moving = getBuildingById(state, movingBuildingId);
      if (!moving) {
        clearPlacementModes();
        return;
      }
      if (
        upgradingMoveTarget &&
        (moving.isUnderConstruction || moving.level + 1 !== upgradingMoveTarget.targetLevel)
      ) {
        clearPlacementModes();
        return;
      }
      const checkLevel = activePlacementFootprintLevel();
      const resolved = findNearbyValidPlacement(
        state,
        placementPreview.type,
        placementPreview.microRow,
        placementPreview.microCol,
        placementPreview.microRow,
        placementPreview.microCol,
        placementPreview.rotated,
        {
          movingBuildingId,
          checkLevel,
          allowSwap: Boolean(movingBuildingId && !upgradingMoveTarget),
        },
      );
      placementPreview = {
        ...placementPreview,
        microRow: resolved.microRow,
        microCol: resolved.microCol,
        isValid: resolved.isValid,
        swapBuildingId: resolved.swapBuildingId,
        swapBuildingType: resolved.swapBuildingType,
      };
      syncPlacementVisuals();
      return;
    }
    const resolved = findNearbyValidPlacement(
      state,
      placementPreview.type,
      placementPreview.microRow,
      placementPreview.microCol,
      placementPreview.microRow,
      placementPreview.microCol,
      placementPreview.rotated,
      { checkLevel: 1, allowSwap: false },
    );
    placementPreview = {
      ...placementPreview,
      microRow: resolved.microRow,
      microCol: resolved.microCol,
      isValid: resolved.isValid,
      swapBuildingId: null,
      swapBuildingType: null,
    };
    syncPlacementVisuals();
  }

  function syncDirectionalPathOverlay(): void {
    if (
      !activePathType ||
      activePathToolMode !== 'tap' ||
      !pathAnchorCoord ||
      visitingSnapshot ||
      !isDirectionalChainPathType(activePathType) ||
      !canAffordTownCost(state, PATH_DEFINITIONS[activePathType].cost)
    ) {
      renderer.setDirectionalPathOverlay(null, null, null);
      return;
    }
    renderer.setDirectionalPathOverlay(
      state,
      pathAnchorCoord,
      activePathType,
      hoveredDirectionalArrow,
    );
  }

  let lastSeenMerchantVisitDay: number | null = null;
  const announcedSocialAlertIds = new Set<string>();
  let lastUnreadSocialTab: 'mayors' | 'global' = 'mayors';

  function socialAlertIconFor(itemId: RequestableItemId): IconName {
    if (isRequestableItemSeed(itemId)) {
      return itemIconFor(SEED_DEFINITIONS[itemId].cropId);
    }
    return itemIconFor(itemId as StorableItemId);
  }

  function reconcileSocialAlertsFromSync(resp: TownSyncResponse): void {
    const modalOpen = Boolean(exchangeModal?.isOpen());
    if (resp.unreadSocialCount !== undefined) {
      hud.setUnreadSocialCount(modalOpen ? 0 : resp.unreadSocialCount);
    }
    const activity = resp.recentSocialActivity;
    if (!activity || activity.length === 0) return;

    const newlyUnread = activity.filter(
      (entry) => entry.isUnread && !announcedSocialAlertIds.has(entry.id),
    );
    for (const entry of activity) {
      if (entry.isUnread) {
        announcedSocialAlertIds.add(entry.id);
      }
    }

    if (newlyUnread.length === 0 || modalOpen || visitingSnapshot) return;

    const latest = newlyUnread[0]!;
    const itemLabel = requestableItemDisplayName(latest.itemId);
    const extraSuffix = newlyUnread.length > 1 ? ` (+${newlyUnread.length - 1} more)` : '';
    const isCare = latest.kind === 'CARE_GIFT_RECEIVED';
    const targetTab: 'mayors' | 'global' =
      !isCare && getTownHallLevel(resp.state) >= 2 ? 'global' : 'mayors';
    lastUnreadSocialTab = targetTab;

    const title = isCare
      ? `${latest.actorMayorName} sent you a gift!`
      : latest.kind === 'BARTER_PARTIAL_FILL'
        ? `${latest.actorMayorName} filled part of your barter!`
        : `${latest.actorMayorName} accepted your barter!`;
    const subtitle = `+${fmtNum(latest.quantity)} ${itemLabel} added to storage${extraSuffix}`;

    audio.playSfx('exchange_trade');
    hud.showSocialAlert({
      title,
      subtitle,
      iconName: socialAlertIconFor(latest.itemId),
      tone: isCare ? 'care' : 'barter',
      targetTab,
    });
  }

  function announceTownHallUpgradeIfIncreased(
    prevSt: TownState,
    nextSt: TownState,
  ): boolean {
    const prevTh = getTownHallLevel(prevSt);
    const nextTh = getTownHallLevel(nextSt);
    if (nextTh > prevTh) {
      audio.playSfx('mayor_level_up');
      renderer.triggerMayorLevelUpVfx();
      hud.showToast(
        `Town Hall Lv.${nextTh} complete! New buildings, land & homestead tiers unlocked!`,
        'success',
      );
      return true;
    }
    return false;
  }

  function announceDawnMerchantArrivalIfNew(nextSt: TownState): void {
    if (lastSeenMerchantVisitDay === null || landing.isVisible() || visitingSnapshot) {
      return;
    }
    const visitDay = nextSt.travelingMerchant?.visitDayNumber ?? null;
    if (visitDay !== null && visitDay > lastSeenMerchantVisitDay) {
      lastSeenMerchantVisitDay = visitDay;
      hud.showToast('The Seed Wagon rolled into town with 3 fresh pages of seed bundles!', 'success');
    }
  }

  const sync = new TownSyncManager({
    onAuthoritativeState: (resp, source) => {
      const prevState = state;
      if (strokeBaseState) {
        strokeBaseState = resp.state;
        const reapplied = strokeOps.length > 0 ? batchTileItems(resp.state, strokeOps) : null;
        state = reapplied && reapplied.ok ? reapplied.newState : resp.state;
      } else {
        state = resp.state;
      }
      if (!visitingSnapshot) {
        if (source === 'sync') {
          announceTownHallUpgradeIfIncreased(prevState, state);
          announceDawnMerchantArrivalIfNew(state);
        } else if (state.travelingMerchant) {
          lastSeenMerchantVisitDay = Math.max(
            lastSeenMerchantVisitDay ?? -1,
            state.travelingMerchant.visitDayNumber,
          );
        }
        if (source === 'action' && hasSameVisualLayout(prevState, state)) {
          // Optimistic placement/removal already rendered this exact layout — adopt authoritative
          // timers & resources silently without re-syncing 3D layers or flickering overlays!
          syncAllUi();
        } else {
          renderer.syncTownState(state);
          revalidateActivePlacementPreview();
          syncDirectionalPathOverlay();
          syncSelectionHighlight();
          syncAllUi();
        }
        reconcileSocialAlertsFromSync(resp);
      }
    },
    onRollback: (confirmedState, errorMessage) => {
      state = confirmedState;
      if (!visitingSnapshot) {
        renderer.syncTownState(state);
        revalidateActivePlacementPreview();
        syncDirectionalPathOverlay();
        syncSelectionHighlight();
        syncAllUi();
      }
      hud.showToast(errorMessage, 'error');
    },
    onConnectionChange: (status) => {
      hud.setConnectionStatus(status);
    },
    onSessionExpired: () => {
      resetClientToHome({
        resetWorldToScenic: true,
        notice: 'Your session expired — please log in again.',
      });
    },
    onRealtimeEvent: (event) => {
      switch (event.type) {
        case 'TRADE_ACCEPTED': {
          if (event.activityId) {
            announcedSocialAlertIds.add(event.activityId);
          }
          const goodLabel =
            ITEM_DEFINITIONS[event.receivedGood]?.displayName ?? event.receivedGood;
          const givenLabel = event.givenGood
            ? (ITEM_DEFINITIONS[event.givenGood]?.displayName ?? event.givenGood)
            : '';
          const targetTab: 'mayors' | 'global' =
            getTownHallLevel(state) >= 2 ? 'global' : 'mayors';
          lastUnreadSocialTab = targetTab;
          audio.playSfx('exchange_trade');
          if (!exchangeModal?.isOpen()) {
            hud.setUnreadSocialCount(hud.getUnreadSocialCount() + 1);
            if (!visitingSnapshot) {
              hud.showSocialAlert({
                title: event.wasPartialFill
                  ? `${event.buyerMayorName} filled part of your barter!`
                  : `${event.buyerMayorName} accepted your barter!`,
                subtitle:
                  event.givenQty && givenLabel
                    ? `+${fmtNum(event.receivedQty)} ${goodLabel} (for ${fmtNum(event.givenQty)} ${givenLabel})`
                    : `+${fmtNum(event.receivedQty)} ${goodLabel} added to storage`,
                iconName: itemIconFor(event.receivedGood),
                tone: 'barter',
                targetTab,
              });
            } else {
              hud.showToast(
                `${event.buyerMayorName} accepted your barter (+${fmtNum(event.receivedQty)} ${goodLabel})!`,
                'success',
              );
            }
          } else {
            hud.showToast(
              `${event.buyerMayorName} accepted your barter (+${fmtNum(event.receivedQty)} ${goodLabel})!`,
              'success',
            );
          }
          if (!sync.hasPendingMutations) {
            void sync.syncNow(true);
          }
          if (exchangeModal?.isOpen()) {
            void exchangeModal.refreshSilently();
          }
          break;
        }
        case 'NEIGHBOR_CARE_RECEIVED': {
          if (event.activityId) {
            announcedSocialAlertIds.add(event.activityId);
          }
          const giftLabel = requestableItemDisplayName(event.itemId);
          lastUnreadSocialTab = 'mayors';
          audio.playSfx('exchange_trade');
          if (!exchangeModal?.isOpen()) {
            hud.setUnreadSocialCount(hud.getUnreadSocialCount() + 1);
            if (!visitingSnapshot) {
              hud.showSocialAlert({
                title: `${event.senderMayorName} sent you a gift!`,
                subtitle: `+${fmtNum(event.quantity)} ${giftLabel} added to storage`,
                iconName: socialAlertIconFor(event.itemId),
                tone: 'care',
                targetTab: 'mayors',
              });
            } else {
              hud.showToast(
                `${event.senderMayorName} sent a care package (+${fmtNum(event.quantity)} ${giftLabel})!`,
                'success',
              );
            }
          } else {
            hud.showToast(
              `${event.senderMayorName} sent a care package (+${fmtNum(event.quantity)} ${giftLabel})!`,
              'success',
            );
          }
          if (!sync.hasPendingMutations) {
            void sync.syncNow(true);
          }
          if (exchangeModal?.isOpen()) {
            void exchangeModal.refreshSilently();
          }
          break;
        }
        case 'TOWN_UPDATED':
          if (
            event.versionSeq > sync.currentVersionSeq &&
            !sync.hasPendingMutations &&
            !visitingSnapshot
          ) {
            void sync.syncNow(true);
          }
          break;
      }
    },
  });

  function dispatchTownAction(
    action: TownActionRequest,
    opts?: {
      readonly silentSuccessToast?: boolean;
      readonly pop?: WorldPopPayload;
    },
  ): boolean {
    if (!sync.isOnlineMode) return false;
    if (visitingSnapshot) {
      hud.showToast('Read-only visit — tap Return Home to manage your town.', 'info');
      return false;
    }

    const prevState = state;
    const res = applyLocalOptimisticAction(state, action, sync.getAuthoritativeNowMs());
    if (!res.ok) {
      audio.playSfx('ui_error');
      hud.showToast(res.message, 'error');
      return false;
    }

    state = res.newState;
    playActionSfx(action, prevState);

    const forceRebuildWorld =
      action.type === 'DEV_LOAD_PRESET' || action.type === 'DEV_SET_TOWN_HALL_LEVEL';
    if (forceRebuildWorld) {
      clearPlacementModes();
      clearSelection();
      lastSeenMerchantVisitDay = state.travelingMerchant?.visitDayNumber ?? -1;
      renderer.syncTownState(state, { forceRebuild: true });
      void renderer
        .ensureStateAssetsLoaded(state, { maxWaitMs: 2_500 })
        .then(() => {
          if (!visitingSnapshot) renderer.syncTownState(state);
        })
        .catch(() => undefined);
    } else {
      if (action.type === 'DEV_REFRESH_MERCHANT') {
        lastSeenMerchantVisitDay = state.travelingMerchant?.visitDayNumber ?? -1;
      }
      renderer.syncTownState(state);
      if (action.type === 'DEV_REFRESH_MERCHANT' && state.travelingMerchant) {
        renderer.playMerchantArrivalIntro();
      }
    }

    if (action.type === 'PLANT_FARM_BED') {
      const b = getTileAt(state, action.row, action.col)?.building;
      if (b) renderer.triggerPlantSeedVfx(b.id);
    } else if (action.type === 'BUY_LIVESTOCK') {
      const b = getTileAt(state, action.row, action.col)?.building;
      if (b) renderer.triggerLivestockVfx(b.id, 'buy');
      void renderer.ensureStateAssetsLoaded(state).catch(() => undefined);
    } else if (action.type === 'REFILL_TROUGH') {
      const b = getTileAt(state, action.row, action.col)?.building;
      if (b) renderer.triggerLivestockVfx(b.id, 'feed');
    } else if (action.type === 'BREED_LIVESTOCK') {
      const b = getTileAt(state, action.row, action.col)?.building;
      if (b) renderer.triggerLivestockVfx(b.id, 'breed');
      void renderer.ensureStateAssetsLoaded(state).catch(() => undefined);
    } else if (action.type === 'PLACE_BUILDING' || action.type === 'DEV_FINISH_TIMERS') {
      void renderer.ensureStateAssetsLoaded(state).catch(() => undefined);
    } else if (action.type === 'FISH_POND') {
      renderer.triggerFishingSplashVfx(action.pondId);
    }

    const celebratedTh =
      action.type === 'DEV_FINISH_TIMERS' &&
      announceTownHallUpgradeIfIncreased(prevState, state);

    syncSelectionHighlight();
    syncAllUi();

    if (opts?.pop) {
      spawnWorldPop(opts.pop);
    }
    if (!celebratedTh && !opts?.silentSuccessToast) {
      hud.showToast(res.message, 'success');
    }

    void sync.enqueueAction(action);
    return true;
  }

  function handleCollectBubble(target: CollectBubbleTarget): void {
    if (visitingSnapshot || !sync.isOnlineMode || placementPreview || activePathType) return;
    const b = getBuildingById(state, target.buildingId);
    if (!b) return;

    const entries = Object.entries(b.storedItems)
      .filter(([k, v]) => isValidStorableItemId(k) && typeof v === 'number' && v > 0)
      .map(([k, v]) => ({
        itemId: k as StorableItemId,
        qty: Math.floor(v!),
      }))
      .sort((a, c) => {
        if (a.itemId === target.resourceType) return -1;
        if (c.itemId === target.resourceType) return 1;
        return c.qty - a.qty;
      });
    if (entries.length === 0) return;

    let collectedCount = 0;
    let firstCollectedItem: StorableItemId | null = null;
    for (let i = 0; i < entries.length; i += 1) {
      const { itemId } = entries[i]!;
      const dryRun = collectBuildingItem(state, b.row, b.col, itemId);
      if (!dryRun.ok) continue;

      const prevAmt = getItemCount(state.inventory, itemId);
      const ok = dispatchTownAction(
        {
          type: 'COLLECT_BUILDING_ITEM',
          row: b.row,
          col: b.col,
          itemId,
        },
        { silentSuccessToast: true },
      );
      if (ok) {
        if (!firstCollectedItem) firstCollectedItem = itemId;
        const gained = Math.max(1, getItemCount(state.inventory, itemId) - prevAmt);
        spawnItemPop(
          itemId,
          gained,
          target.worldX + collectedCount * 0.32,
          target.worldY,
          target.worldZ,
        );
        collectedCount += 1;
      }
    }

    if (collectedCount > 0 && firstCollectedItem) {
      renderer.triggerBuildingCollectPulse(b.id, firstCollectedItem);
      return;
    }

    // RPG Bag or Material cap is completely full — open SideInspector & guide the player!
    const blockedItem = entries[0]!.itemId;
    audio.playSfx('ui_error');
    selectTarget({ kind: 'building', buildingId: b.id, row: b.row, col: b.col });
    if (
      isRpgInventoryItem(blockedItem) &&
      maxAddableToRpgInventory(
        state.seedPouch,
        state.inventory,
        getTownHallLevel(state),
        { kind: 'item', itemId: blockedItem },
        { explicitSlotCap: calculateRpgInventorySlotCap(state) },
      ) <= 0
    ) {
      hud.showToast(
        isRpgInventoryFoodItem(blockedItem)
          ? 'Inventory Bag is full — feed cooked dishes or free a bag slot!'
          : 'Inventory Bag is full — free a bag slot or build a Granary & Barn!',
        'warn',
      );
    } else {
      const def = ITEM_DEFINITIONS[blockedItem];
      hud.showToast(
        `${def.displayName} storage is full — build or upgrade storage yards!`,
        'warn',
      );
    }
  }

  function adjustBuildingWorker(
    row: number,
    col: number,
    delta: 1 | -1,
    popPos?: { readonly x: number; readonly y: number; readonly z: number },
  ): void {
    if (visitingSnapshot || !sync.isOnlineMode) return;
    const tile = getTileAt(state, row, col);
    const b = tile?.building;
    let pop: WorldPopPayload | undefined;
    if (delta === 1 && b) {
      const wx = popPos?.x ?? (b.microCol + buildingFootprintWidth(b) * 0.5) * CELL_WORLD_SIZE;
      const wz = popPos?.z ?? (b.microRow + buildingFootprintHeight(b) * 0.5) * CELL_WORLD_SIZE;
      const wy = popPos?.y ?? (tile?.terrain === 'GRASS' ? 2.45 : 3.25);
      pop = {
        text: '+1 Worker',
        amountText: '+1',
        unitText: 'Worker',
        iconName: 'villager',
        tone: 'worker',
        x: wx,
        y: wy,
        z: wz,
      };
    }
    dispatchTownAction(
      {
        type: 'SET_WORKER',
        row,
        col,
        deltaWorkers: delta,
        ...(delta === 1 ? { awaitPhysicalArrival: true } : {}),
      },
      {
        silentSuccessToast: true,
        ...(pop ? { pop } : {}),
      },
    );
  }

  function handleAssignWorkerBubble(target: AssignWorkerBubbleTarget): void {
    if (visitingSnapshot || !sync.isOnlineMode || placementPreview || activePathType) return;
    const b = getBuildingById(state, target.buildingId);
    if (!b || b.assignedWorkers >= buildingMaxWorkers(b)) return;
    adjustBuildingWorker(target.row, target.col, 1, {
      x: target.worldX,
      y: target.worldY,
      z: target.worldZ,
    });
  }

  function enterVisitingSnapshot(snap: VisitedTownSnapshot): void {
    clearPlacementModes();
    clearSelection();
    buildDrawer.hide();
    hideAllSecondaryModals();

    if (!visitingSnapshot) {
      const t = renderer.cameraController.target;
      homeCameraBookmark = { x: t.x, z: t.z, zoom: renderer.cameraController.zoom };
    }
    visitingSnapshot = snap;
    renderer.setMayorDisplayName(snap.owner.mayorName);
    renderer.setReadOnly(true);
    renderer.syncTownState(snap.state, { forceRebuild: true });
    renderer.applyCameraPreset('hero', false);
    hud.setVisitingOwner(snap.owner, snap.canSendCareToday ?? true);
    hud.setVisitingOffers(snap.owner, snap.activeOffers ?? [], state);
    syncAllUi();
    hud.showToast(`Visiting ${snap.owner.mayorName} • TH${snap.owner.townHallLevel}`, 'info');
  }

  function exitVisitingMode(triggerSync = true): void {
    if (!visitingSnapshot) return;
    visitingSnapshot = null;
    renderer.setMayorDisplayName(sync.account?.mayorName);
    renderer.setReadOnly(false);
    renderer.syncTownState(state, { forceRebuild: true });
    if (homeCameraBookmark) {
      renderer.cameraController.setViewWorld(
        homeCameraBookmark.x,
        0,
        homeCameraBookmark.z,
        homeCameraBookmark.zoom,
        false,
      );
      homeCameraBookmark = null;
    }
    hud.setVisitingOwner(null);
    hud.setVisitingOffers(null, [], state);
    syncAllUi();
    if (triggerSync && sync.isOnlineMode) {
      void sync.syncNow(true);
    }
  }

  function enterLiveTown(nextState: TownState, initialSync?: TownSyncResponse): void {
    state = nextState;
    showcaseDriftSec = 0;
    lastSeenMerchantVisitDay = nextState.travelingMerchant?.visitDayNumber ?? -1;
    hud.setDevToolsVisible(isDevMayorName(sync.account?.mayorName));
    hud.setConnectionStatus('ONLINE');
    hud.setMayorName(sync.account?.mayorName);
    renderer.setMayorDisplayName(sync.account?.mayorName);
    renderer.setReadOnly(false);
    renderer.syncTownState(state, { forceRebuild: true });
    renderer.applyCameraPreset('hero', true);
    void renderer.ensureStateAssetsLoaded(state, { maxWaitMs: 3_000 }).catch(() => undefined);
    syncAllUi();
    landing.hide();
    hud.show();
    if (state.travelingMerchant) {
      renderer.playMerchantArrivalIntro();
    }
    syncModalSuppression();
    if (initialSync) {
      reconcileSocialAlertsFromSync(initialSync);
    }
    void cancelAndroidReminders();
    flushPendingShortcutAction();
  }

  // Part 2 Villager Mini-Card & Smooth Camera Follow state
  let inspectedVillagerId: string | null = null;
  let followedVillagerId: string | null = null;
  let inspectedVillagerQuote = '';
  let villagerUiRefreshAccum = 0;

  function closeVillagerInspection(cancelFollowToo = true): void {
    inspectedVillagerId = null;
    inspectedVillagerQuote = '';
    hud.hideVillagerCard();
    if (cancelFollowToo && followedVillagerId !== null) {
      followedVillagerId = null;
      renderer.cameraController.cancelFollow(false);
    }
  }

  function openVillagerMiniCard(
    villagerId: string,
    opts: {
      readonly focusCamera?: boolean;
      readonly startFollow?: boolean;
      readonly alreadyGreeted?: boolean;
    } = {},
  ): void {
    if (visitingSnapshot || !sync.isOnlineMode || isAnyFullModalOpen()) return;
    clearPlacementModes();
    clearSelection();
    buildDrawer.hide();
    hud.closeFoodPopover();

    if (!opts.alreadyGreeted) {
      const greeted = renderer.triggerVillagerTapGreetingById(villagerId, 4.6);
      if (greeted) {
        playSpatialSfx(
          'villager_greet',
          greeted.worldX,
          greeted.worldZ,
          0.48,
          greeted.pitchMultiplier,
        );
      }
    }
    const summary = renderer.getVillagerLiveSummary(villagerId);
    if (!summary) return;

    const dlg = renderer.getActiveVillagerDialogue();
    inspectedVillagerId = villagerId;
    inspectedVillagerQuote = dlg && dlg.villagerId === villagerId ? dlg.text : '';

    if (opts.startFollow) {
      followedVillagerId = villagerId;
      renderer.cameraController.setFollowTarget(
        summary.worldX,
        summary.worldY + 0.6,
        summary.worldZ,
        11.2,
      );
    } else if (opts.focusCamera) {
      if (followedVillagerId !== null && followedVillagerId !== villagerId) {
        followedVillagerId = null;
        renderer.cameraController.cancelFollow(false);
      }
      renderer.cameraController.setViewWorld(
        summary.worldX,
        summary.worldY + 0.6,
        summary.worldZ,
        Math.max(renderer.cameraController.zoom, 10.6),
        false,
      );
    } else if (followedVillagerId !== null && followedVillagerId !== villagerId) {
      followedVillagerId = null;
      renderer.cameraController.cancelFollow(false);
    }

    hud.showVillagerCard(summary, inspectedVillagerQuote, followedVillagerId === villagerId);
  }

  renderer.cameraController.onFollowCanceled = () => {
    if (!followedVillagerId) return;
    followedVillagerId = null;
    if (inspectedVillagerId) {
      const sum = renderer.getVillagerLiveSummary(inspectedVillagerId);
      if (sum) {
        hud.updateVillagerCard(sum, null, false);
      }
    }
  };

  // Mount Modular UI Components
  const hud = new GameHud({
    onOpenBuild: () => {
      if (visitingSnapshot || !sync.isOnlineMode) return;
      if (buildDrawer.isOpen()) {
        buildDrawer.hide();
        return;
      }
      clearPlacementModes();
      clearSelection();
      closeVillagerInspection(true);
      clearHoverFeedback();
      hideAllSecondaryModals();
      hud.closeFoodPopover();
      audio.playSfx('ui_open');
      buildDrawer.open(state);
      hud.setBuildDrawerOpen(true);
    },
    onOpenCart: () => openTravelingCart(),
    onOpenInventory: (tab) => openInventory(tab ?? 'all'),
    onInspectTownHall: () => {
      if (visitingSnapshot || !sync.isOnlineMode) return;
      const thTile = state.tiles.find((t) => t.building?.type === 'TOWN_HALL');
      const th = thTile?.building;
      if (!th || !thTile) return;
      clearPlacementModes();
      const fw = buildingFootprintWidth(th);
      const fh = buildingFootprintHeight(th);
      const cx = (th.microCol + fw * 0.5) * CELL_WORLD_SIZE;
      const cz = (th.microRow + fh * 0.5) * CELL_WORLD_SIZE;
      renderer.cameraController.setViewWorld(cx, 0.5, cz, undefined, false);
      selectTarget({ kind: 'building', buildingId: th.id, row: thTile.row, col: thTile.col });
    },
    onGuideAction: (action) => {
      if (visitingSnapshot || !sync.isOnlineMode) return;
      renderer.clearVillagerTapGreeting();
      if (action.kind === 'open_build') {
        clearPlacementModes();
        clearSelection();
        clearHoverFeedback();
        hideAllSecondaryModals();
        hud.closeFoodPopover();
        audio.playSfx('ui_open');
        buildDrawer.open(state, action.tab);
        hud.setBuildDrawerOpen(true);
        return;
      }
      if (action.kind === 'open_cart') {
        openTravelingCart();
        return;
      }
      if (action.kind === 'focus_rim_plot') {
        clearPlacementModes();
        hideAllSecondaryModals();
        hud.closeFoodPopover();
        const cx = (action.col + 0.5) * PLOT_WORLD_SIZE;
        const cz = (action.row + 0.5) * PLOT_WORLD_SIZE;
        renderer.cameraController.setViewWorld(
          cx,
          RIM_TERRACE_ELEVATION + 0.5,
          cz,
          undefined,
          false,
        );
        selectTarget({
          kind: 'rim_plot',
          row: action.row,
          col: action.col,
          terrain: action.terrain,
        });
        return;
      }
      const b = getBuildingById(state, action.buildingId);
      if (!b) return;
      clearPlacementModes();
      hideAllSecondaryModals();
      const fw = buildingFootprintWidth(b);
      const fh = buildingFootprintHeight(b);
      const cx = (b.microCol + fw * 0.5) * CELL_WORLD_SIZE;
      const cz = (b.microRow + fh * 0.5) * CELL_WORLD_SIZE;
      renderer.cameraController.setViewWorld(cx, 0.5, cz, undefined, false);
      if (action.openSeedPicker && b.type === 'FARM_PLOT' && b.assignedWorkers > 0) {
        clearSelection();
        audio.playSfx('ui_open');
        seedPickerModal.open({
          buildingId: b.id,
          row: action.row,
          col: action.col,
          bedIndex: action.bedIndex ?? 0,
        });
      } else {
        selectTarget({ kind: 'building', buildingId: b.id, row: action.row, col: action.col });
      }
    },
    onOpenExchange: (initialTab) =>
      openExchange(
        initialTab ??
          (hud.getUnreadSocialCount() > 0 ? lastUnreadSocialTab : 'mayors'),
      ),
    onOpenDev: () => openDevModal(),
    onOpenSettings: () => openSettings(),
    onFoodPopoverOpen: () => {
      audio.playSfx('ui_tap');
      clearSelection();
      clearHoverFeedback();
      buildDrawer.hide();
    },
    onQuickStockPantry: (itemId, quantity) => {
      if (visitingSnapshot || !sync.isOnlineMode) return;
      dispatchTownAction({ type: 'STOCK_PANTRY', itemId, quantity });
    },
    onFeedFromBuilding: (row, col, itemId) => {
      if (visitingSnapshot || !sync.isOnlineMode) return;
      const tile = getTileAt(state, row, col);
      const b = tile?.building;
      const ok = dispatchTownAction(
        {
          type: 'COLLECT_BUILDING_ITEM',
          row,
          col,
          itemId,
          feedPantry: true,
          quantity: 1,
        },
        { silentSuccessToast: true },
      );
      if (ok && b) {
        const appetite = describeTownAppetite(state.pantryRations);
        const wx = (b.microCol + buildingFootprintWidth(b) * 0.5) * CELL_WORLD_SIZE;
        const wz = (b.microRow + buildingFootprintHeight(b) * 0.5) * CELL_WORLD_SIZE;
        spawnWorldPop({
          text: appetite.label,
          amountText: 'Fed',
          unitText: appetite.label,
          iconName: 'food',
          tone: 'food',
          x: wx,
          y: 2.0,
          z: wz,
        });
        renderer.triggerBuildingCollectPulse(b.id, itemId);
      }
    },
    onFocusBuilding: (buildingId, row, col) => {
      if (visitingSnapshot || !sync.isOnlineMode) return;
      const b = getBuildingById(state, buildingId);
      if (!b) return;
      clearPlacementModes();
      const fw = buildingFootprintWidth(b);
      const fh = buildingFootprintHeight(b);
      const cx = (b.microCol + fw * 0.5) * CELL_WORLD_SIZE;
      const cz = (b.microRow + fh * 0.5) * CELL_WORLD_SIZE;
      renderer.cameraController.setViewWorld(cx, 0.5, cz, undefined, false);
      selectTarget({ kind: 'building', buildingId: b.id, row, col });
    },
    onAdjustWorker: (row, col, delta) => {
      adjustBuildingWorker(row, col, delta);
    },
    getResidentSummaries: () => renderer.getAllVillagerLiveSummaries(),
    onSelectResident: (villagerId) => {
      audio.playSfx('ui_select');
      openVillagerMiniCard(villagerId, { focusCamera: true });
    },
    onVillagerCardTalk: (villagerId) => {
      const greeted = renderer.triggerVillagerTapGreetingById(villagerId, 5.2);
      if (!greeted) return;
      playSpatialSfx(
        'villager_greet',
        greeted.worldX,
        greeted.worldZ,
        0.52,
        greeted.pitchMultiplier,
      );
      const dlg = renderer.getActiveVillagerDialogue();
      if (dlg && dlg.villagerId === villagerId) {
        inspectedVillagerQuote = dlg.text;
      }
      const sum = renderer.getVillagerLiveSummary(villagerId);
      if (sum) {
        hud.updateVillagerCard(sum, inspectedVillagerQuote, followedVillagerId === villagerId);
      }
    },
    onVillagerCardToggleFollow: (villagerId) => {
      audio.playSfx('ui_tap');
      if (followedVillagerId === villagerId) {
        followedVillagerId = null;
        renderer.cameraController.cancelFollow(false);
      } else {
        const pos = renderer.getVillagerWorldPosition(villagerId);
        if (pos) {
          followedVillagerId = villagerId;
          renderer.cameraController.setFollowTarget(pos.x, pos.y + 0.6, pos.z, 11.2);
        }
      }
      const sum = renderer.getVillagerLiveSummary(villagerId);
      if (sum) {
        hud.updateVillagerCard(sum, null, followedVillagerId === villagerId);
      }
    },
    onVillagerCardClose: () => {
      audio.playSfx('ui_close');
      closeVillagerInspection(true);
    },
    onConfirmPlacement: () => handleConfirmPlacement(),
    onRotatePlacement: () => handleRotatePlacement(),
    onCancelPlacement: () => clearPlacementModes(),
    onChangePathToolMode: (mode) => setPathToolMode(mode),
    onRotatePathMode: () => handleRotatePathMode(),
    onFinishPathMode: () => clearPlacementModes(),
    onCollectBubble: (target) => handleCollectBubble(target),
    onAssignWorkerBubble: (target) => handleAssignWorkerBubble(target),
    onPlantBubble: (target: PlantBubbleTarget) => {
      if (visitingSnapshot || !sync.isOnlineMode || placementPreview || activePathType) return;
      const b = getBuildingById(state, target.buildingId);
      if (!b || b.type !== 'FARM_PLOT' || b.assignedWorkers <= 0) return;
      clearPlacementModes();
      clearSelection();
      clearHoverFeedback();
      hideAllSecondaryModals();
      hud.closeFoodPopover();
      audio.playSfx('ui_open');
      seedPickerModal.open({
        buildingId: b.id,
        row: b.row,
        col: b.col,
        bedIndex: target.bedIndex,
        openedDirect: true,
      });
    },
    onSelectBubble: (target) => {
      if (visitingSnapshot || !sync.isOnlineMode || placementPreview || activePathType) return;
      if ('merchant' in target) {
        if (!state.travelingMerchant) return;
        selectTarget({ kind: 'merchant' });
        return;
      }
      const b = getBuildingById(state, target.buildingId);
      if (!b) return;
      selectTarget({ kind: 'building', buildingId: b.id, row: b.row, col: b.col });
    },
    onRetryReconnect: () => {
      void sync.syncNow(true);
    },
    onReturnHomeFromVisit: () => exitVisitingMode(true),
    onToggleVisitPin: () => {
      if (!visitingSnapshot || !sync.isOnlineMode || visitPinBusy) return;
      const owner = visitingSnapshot.owner;
      const nextPinned = !owner.isPinned;
      visitPinBusy = true;
      void sync.api
        .setMayorPin({ accountId: owner.id, pinned: nextPinned })
        .then((res) => {
          if (!visitingSnapshot || visitingSnapshot.owner.id !== owner.id) return;
          visitingSnapshot = {
            ...visitingSnapshot,
            owner: { ...visitingSnapshot.owner, isPinned: res.isPinned },
          };
          hud.setVisitingOwner(
            visitingSnapshot.owner,
            visitingSnapshot.canSendCareToday ?? true,
          );
          audio.playSfx('ui_tap');
          hud.showToast(
            res.isPinned
              ? `Pinned ${visitingSnapshot.owner.mayorName}!`
              : `Unpinned ${visitingSnapshot.owner.mayorName}.`,
            'info',
          );
        })
        .catch((err) => {
          audio.playSfx('ui_error');
          hud.showToast(
            err instanceof Error ? err.message : 'Could not update pin right now.',
            'error',
          );
        })
        .finally(() => {
          visitPinBusy = false;
        });
    },
    onSendVisitingCare: (owner) => {
      if (!sync.isOnlineMode) return;
      exitVisitingMode(false);
      audio.playSfx('ui_open');
      void ensureExchangeModal().then((modal) => {
        syncModalSuppression();
        void modal.openCareForMayor(owner.id, owner.lookingFor?.itemId ?? null);
      });
    },
    onAcceptVisitingOffer: async (offerId) => {
      if (!visitingSnapshot || !sync.isOnlineMode) return;
      const ownerId = visitingSnapshot.owner.id;
      try {
        const resp = await sync.api.acceptExchangeOffer(offerId);
        sync.reconcileExternalTownSync(resp.town);
        if (visitingSnapshot && visitingSnapshot.owner.id === ownerId) {
          const remaining = resp.wasPartialFill
            ? (visitingSnapshot.activeOffers ?? []).map((o) => (o.id === offerId ? resp.offer : o))
            : (visitingSnapshot.activeOffers ?? []).filter((o) => o.id !== offerId);
          visitingSnapshot = {
            ...visitingSnapshot,
            activeOffers: remaining,
          };
          hud.setVisitingOffers(visitingSnapshot.owner, remaining, state);
        }
        const offerName =
          ITEM_DEFINITIONS[resp.offer.offerGood]?.displayName ?? resp.offer.offerGood;
        const tradedQty = resp.filledOfferQty ?? resp.offer.offerQty;
        audio.playSfx('exchange_trade');
        hud.showToast(`Traded for +${fmtNum(tradedQty)} ${offerName}!`, 'success');
      } catch (err) {
        if (
          err instanceof ApiClientError &&
          err.status === 409 &&
          (err.code === 'OFFER_ALREADY_SETTLED' || err.code === 'OFFER_EXPIRED')
        ) {
          if (visitingSnapshot && visitingSnapshot.owner.id === ownerId) {
            const remaining = (visitingSnapshot.activeOffers ?? []).filter((o) => o.id !== offerId);
            visitingSnapshot = {
              ...visitingSnapshot,
              activeOffers: remaining,
            };
            hud.setVisitingOffers(visitingSnapshot.owner, remaining, state);
          }
          audio.playSfx('ui_error');
          hud.showToast(err.message || 'That barter offer is no longer available.', 'warn');
          return;
        }
        audio.playSfx('ui_error');
        hud.showToast(
          err instanceof Error ? err.message : 'Could not complete barter trade.',
          'error',
        );
      }
    },
  });

  // Code-split secondary modals loaded lazily on first open to keep the initial JS bundle lean
  let exchangeModal: ExchangeModal | null = null;
  let exchangeModalLoad: Promise<ExchangeModal> | null = null;
  let inventoryModal: InventoryModal | null = null;
  let inventoryModalLoad: Promise<InventoryModal> | null = null;
  let settingsModal: SettingsModal | null = null;
  let settingsModalLoad: Promise<SettingsModal> | null = null;
  let feedbackModal: FeedbackModal | null = null;
  let feedbackModalLoad: Promise<FeedbackModal> | null = null;
  let devModal: DevModal | null = null;
  let devModalLoad: Promise<DevModal> | null = null;
  let modalOpenSeq = 0;

  function mountLazyModal(el: HTMLElement): void {
    if (hud.toastEl.parentElement === wrap) {
      wrap.insertBefore(el, hud.toastEl);
    } else {
      wrap.append(el);
    }
  }

  function isAnyFullModalOpen(): boolean {
    return Boolean(
      settingsModal?.isOpen() ||
        exchangeModal?.isOpen() ||
        inventoryModal?.isOpen() ||
        feedbackModal?.isOpen() ||
        devModal?.isOpen(),
    );
  }

  function hideAllSecondaryModals(): void {
    modalOpenSeq += 1;
    seedPickerModal.hide(true);
    upgradeModal.hide(true);
    settingsModal?.hide();
    exchangeModal?.hide();
    inventoryModal?.hide();
    feedbackModal?.hide();
    devModal?.hide();
  }

  async function ensureInventoryModal(): Promise<InventoryModal> {
    if (inventoryModal) return inventoryModal;
    if (!inventoryModalLoad) {
      inventoryModalLoad = import('./ui/inventoryModal')
        .then(({ InventoryModal: InventoryModalCtor }) => {
          const inst = new InventoryModalCtor({
            getState: () => state,
            onStockPantry: (itemId, quantity) => {
              dispatchTownAction({ type: 'STOCK_PANTRY', itemId, quantity });
            },
            onCompostItem: (itemId, quantity) => {
              dispatchTownAction({ type: 'COMPOST_ITEM', itemId, quantity });
            },
            onDiscardSeed: (seedId, quantity) => {
              dispatchTownAction({ type: 'DISCARD_SEED', seedId, quantity });
            },
            onOpenCart: () => openTravelingCart(),
            onClose: () => {
              audio.playSfx('ui_close');
              syncModalSuppression();
            },
          });
          inventoryModal = inst;
          mountLazyModal(inst.el);
          return inst;
        })
        .catch((err) => {
          inventoryModalLoad = null;
          throw err;
        });
    }
    return inventoryModalLoad;
  }

  async function ensureExchangeModal(): Promise<ExchangeModal> {
    if (exchangeModal) return exchangeModal;
    if (!exchangeModalLoad) {
      exchangeModalLoad = import('./ui/exchangeModal')
        .then(({ ExchangeModal: ExchangeModalCtor }) => {
          const inst = new ExchangeModalCtor({
            api: sync.api,
            getState: () => state,
            getAccount: () => sync.account,
            onTownReconciled: (town) => sync.reconcileExternalTownSync(town),
            onVisitMayor: async (mayor: MayorEntry) => {
              try {
                const snap = await sync.api.visitMayorTown(mayor.accountId);
                enterVisitingSnapshot(snap);
              } catch (err) {
                hud.showToast(
                  err instanceof Error ? err.message : 'Could not load mayor town.',
                  'error',
                );
              }
            },
            onToast: (msg, tone = 'info') => {
              if (tone === 'success') {
                audio.playSfx('exchange_trade');
              } else if (tone === 'error') {
                audio.playSfx('ui_error');
              }
              hud.showToast(msg, tone);
            },
            onSocialAlertsViewed: () => {
              hud.setUnreadSocialCount(0);
              hud.dismissSocialAlert();
            },
            onPlayConfirmSfx: () => {
              audio.playSfx('collect');
            },
            onClose: () => {
              audio.playSfx('ui_close');
              syncModalSuppression();
            },
          });
          exchangeModal = inst;
          mountLazyModal(inst.el);
          return inst;
        })
        .catch((err) => {
          exchangeModalLoad = null;
          throw err;
        });
    }
    return exchangeModalLoad;
  }

  const landing = new LandingOverlay({
    onSignIn: async (mayorName, password) => {
      const auth = await sync.api.login({ mayorName, password, includeTown: false });
      const town = await sync.completeAuthSession(auth);
      enterLiveTown(town.state, town);
    },
    onRegister: async (mayorName, password) => {
      const auth = await sync.api.register({ mayorName, password });
      sync.applyAuthResponse(auth);
      enterLiveTown(auth.town.state, auth.town);
      hud.showToast(`Welcome, ${auth.account.mayorName}!`, 'success');
    },
    onCheckMayorName: (mayorName) => sync.api.checkMayorName(mayorName),
    onLogout: async () => {
      await handleLogout();
    },
    onRetryConnect: async () => {
      await attemptRestoreSessionOnBoot();
    },
    onSettings: () => openSettings(),
    onUiSound: (kind) => {
      if (kind === 'open') audio.playSfx('ui_open');
      else if (kind === 'close') audio.playSfx('ui_close');
      else if (kind === 'error') audio.playSfx('ui_error');
      else audio.playSfx('ui_tap');
    },
  });

  function beginMoveBuildingMode(buildingId: string): void {
    if (visitingSnapshot || !sync.isOnlineMode) return;
    const b = getBuildingById(state, buildingId);
    if (!b || !isMovableBuildingType(b.type)) return;
    clearPlacementModes();
    clearSelection();
    movingBuildingId = b.id;
    upgradingMoveTarget = null;
    placementPreview = {
      type: b.type,
      microRow: b.microRow,
      microCol: b.microCol,
      rotated: b.rotated,
      isValid: true,
      cost: ZERO_TOWN_COST,
      swapBuildingId: null,
      swapBuildingType: null,
      upgradeTargetLevel: null,
    };
    syncPlacementVisuals();
    if (lastWindowPointer) {
      snapPlacementPreviewToClient(lastWindowPointer.x, lastWindowPointer.y, true);
    }
  }

  function beginRelocateForUpgradeMode(buildingId: string): void {
    if (visitingSnapshot || !sync.isOnlineMode) return;
    const b = getBuildingById(state, buildingId);
    if (!b || b.isUnderConstruction || !isMovableBuildingType(b.type)) return;
    const def = BUILDING_DEFINITIONS[b.type];
    const targetLevel = b.level + 1;
    if (targetLevel > def.maxLevel) return;
    const preview = describeBuildingUpgrade(state, b);
    clearPlacementModes();
    clearSelection();
    movingBuildingId = b.id;
    upgradingMoveTarget = {
      buildingId: b.id,
      row: b.row,
      col: b.col,
      targetLevel,
    };
    const isValid = isValidBuildingMove(
      state,
      b.id,
      b.microRow,
      b.microCol,
      b.rotated,
      targetLevel,
    );
    placementPreview = {
      type: b.type,
      microRow: b.microRow,
      microCol: b.microCol,
      rotated: b.rotated,
      isValid,
      cost: preview.cost ?? ZERO_TOWN_COST,
      swapBuildingId: null,
      swapBuildingType: null,
      upgradeTargetLevel: targetLevel,
    };
    audio.playSfx('ui_select');
    syncPlacementVisuals();
    if (lastWindowPointer) {
      snapPlacementPreviewToClient(lastWindowPointer.x, lastWindowPointer.y, true);
    }
    hud.showToast(
      `Place ${def.displayName} in an open spot to begin upgrading to Lv.${targetLevel}.`,
      'info',
    );
  }

  function startOrRelocateUpgrade(row: number, col: number): void {
    if (visitingSnapshot || !sync.isOnlineMode) return;
    const b = getTileAt(state, row, col)?.building;
    if (!b) return;
    const preview = describeBuildingUpgrade(state, b);
    if (
      preview.blockReason === 'EXPANSION_NEEDS_SPACE' &&
      preview.canAfford &&
      isMovableBuildingType(b.type)
    ) {
      beginRelocateForUpgradeMode(b.id);
      return;
    }
    const ok = dispatchTownAction({
      type: 'UPGRADE_BUILDING',
      row,
      col,
      awaitPhysicalArrival: true,
    });
    if (ok) {
      clearSelection();
      if (lastHoverClient) hoverDirty = true;
    }
  }

  const inspector = new SideInspector({
    onChopTree: (treeId) => {
      if (dispatchTownAction({ type: 'CHOP_TREE', treeId })) {
        clearSelection();
        if (lastHoverClient) hoverDirty = true;
      }
    },
    onClearObstacle: (obstacleId) => {
      if (dispatchTownAction({ type: 'CLEAR_OBSTACLE', obstacleId })) {
        clearSelection();
        if (lastHoverClient) hoverDirty = true;
      }
    },
    onFillPond: (pondId) => {
      if (dispatchTownAction({ type: 'FILL_POND', pondId })) {
        clearSelection();
        if (lastHoverClient) hoverDirty = true;
      }
    },
    onFishPond: (pondId) => {
      const pond = state.ponds.find((p) => p.id === pondId);
      const prevFish = getItemCount(state.inventory, 'FISH');
      const ok = dispatchTownAction(
        { type: 'FISH_POND', pondId },
        { silentSuccessToast: true },
      );
      if (ok && pond) {
        const gained = Math.max(1, getItemCount(state.inventory, 'FISH') - prevFish);
        const cell = pond.cells[Math.floor(pond.cells.length / 2)] ?? pond.cells[0];
        if (cell) {
          spawnItemPop(
            'FISH',
            gained,
            (cell.col + 0.5) * CELL_WORLD_SIZE,
            0.75,
            (cell.row + 0.5) * CELL_WORLD_SIZE,
          );
        }
        clearSelection();
        if (lastHoverClient) hoverDirty = true;
      }
    },
    onBuildOnRimPlot: (type, row, col) => {
      const ok = dispatchTownAction({
        type: 'PLACE_BUILDING',
        buildingType: type,
        microRow: row * SUBDIVISIONS_PER_PLOT,
        microCol: col * SUBDIVISIONS_PER_PLOT,
        awaitPhysicalArrival: true,
      });
      if (ok) {
        clearPlacementModes();
        clearSelection();
      }
    },
    onCollectBuildingItem: (row, col, itemId, feedPantry) => {
      const tile = getTileAt(state, row, col);
      const b = tile?.building;
      const prevAmt = getItemCount(state.inventory, itemId);
      const ok = dispatchTownAction(
        {
          type: 'COLLECT_BUILDING_ITEM',
          row,
          col,
          itemId,
          ...(feedPantry ? { feedPantry: true, quantity: 1 } : {}),
        },
        { silentSuccessToast: true },
      );
      if (ok && b) {
        const wx = (b.microCol + buildingFootprintWidth(b) * 0.5) * CELL_WORLD_SIZE;
        const wz = (b.microRow + buildingFootprintHeight(b) * 0.5) * CELL_WORLD_SIZE;
        if (feedPantry) {
          const appetite = describeTownAppetite(state.pantryRations);
          spawnWorldPop({
            text: appetite.label,
            amountText: 'Fed',
            unitText: appetite.label,
            iconName: 'food',
            tone: 'food',
            x: wx,
            y: 2.0,
            z: wz,
          });
        } else {
          const gained = Math.max(1, getItemCount(state.inventory, itemId) - prevAmt);
          spawnItemPop(itemId, gained, wx, 2.0, wz);
        }
        renderer.triggerBuildingCollectPulse(b.id, itemId);
      }
    },
    onCollectAllFromBuilding: (row, col, items, feedPantry) => {
      if (visitingSnapshot || !sync.isOnlineMode || items.length === 0) return;
      const tile = getTileAt(state, row, col);
      const b = tile?.building;
      if (!b) return;
      let collectedTypes = 0;
      let collectedUnits = 0;
      const wx = (b.microCol + buildingFootprintWidth(b) * 0.5) * CELL_WORLD_SIZE;
      const wz = (b.microRow + buildingFootprintHeight(b) * 0.5) * CELL_WORLD_SIZE;
      for (let i = 0; i < items.length; i += 1) {
        const itemId = items[i]!;
        const prevAmt = getItemCount(state.inventory, itemId);
        const prevRations = state.pantryRations;
        const ok = dispatchTownAction(
          {
            type: 'COLLECT_BUILDING_ITEM',
            row,
            col,
            itemId,
            ...(feedPantry ? { feedPantry: true } : {}),
          },
          { silentSuccessToast: true },
        );
        if (ok) {
          collectedTypes += 1;
          if (feedPantry) {
            const gainedRations = Math.max(0, state.pantryRations - prevRations);
            if (gainedRations > 0) {
              const appetite = describeTownAppetite(state.pantryRations);
              spawnWorldPop({
                text: appetite.label,
                amountText: 'Fed',
                unitText: appetite.label,
                iconName: 'food',
                tone: 'food',
                x: wx + (i - 0.5) * 0.35,
                y: 2.0 + i * 0.18,
                z: wz,
              });
            }
          } else {
            const gained = Math.max(1, getItemCount(state.inventory, itemId) - prevAmt);
            collectedUnits += gained;
            spawnItemPop(itemId, gained, wx + (i - 0.5) * 0.35, 2.0 + i * 0.18, wz);
          }
        }
      }
      if (collectedTypes > 0) {
        renderer.triggerBuildingCollectPulse(b.id, items[0]);
        if (feedPantry) {
          const appetite = describeTownAppetite(state.pantryRations);
          hud.showToast(
            `Fed ${BUILDING_DEFINITIONS[b.type].displayName} meals to town (${appetite.label})!`,
            'success',
          );
        } else {
          hud.showToast(
            `Collected ${collectedUnits} item${collectedUnits === 1 ? '' : 's'} from ${BUILDING_DEFINITIONS[b.type].displayName}.`,
            'success',
          );
        }
      }
    },
    onAdjustWorker: (row, col, delta) => {
      adjustBuildingWorker(row, col, delta);
    },
    onUpgradeBuilding: (row, col) => {
      startOrRelocateUpgrade(row, col);
    },
    onOpenUpgrade: (buildingId, row, col) => {
      if (visitingSnapshot || !sync.isOnlineMode) return;
      clearSelection();
      audio.playSfx('ui_open');
      upgradeModal.open({ buildingId, row, col });
    },
    onMoveBuilding: (buildingId) => {
      beginMoveBuildingMode(buildingId);
    },
    onDemolishBuilding: (row, col) => {
      const ok = dispatchTownAction({ type: 'DEMOLISH_BUILDING', row, col });
      if (ok) {
        clearSelection();
        if (lastHoverClient) hoverDirty = true;
      }
    },
    onPlantFarmBed: (row, col, bedIndex, seedId) => {
      const ok = dispatchTownAction({ type: 'PLANT_FARM_BED', row, col, bedIndex, seedId });
      if (ok) {
        maybeAutoExitFarmPlotAfterPlanting(row, col);
      }
    },
    onOpenSeedPicker: (buildingId, row, col, bedIndex) => {
      if (visitingSnapshot || !sync.isOnlineMode) return;
      clearSelection();
      audio.playSfx('ui_open');
      seedPickerModal.open({ buildingId, row, col, bedIndex });
    },
    onUprootFarmBed: (row, col, bedIndex) => {
      dispatchTownAction({ type: 'UPROOT_FARM_BED', row, col, bedIndex });
    },
    onPlantAllEmptyBeds: (row, col, seedId) => {
      const planted = plantAllEmptyBedsForPlot(row, col, seedId);
      if (planted > 0) {
        maybeAutoExitFarmPlotAfterPlanting(row, col);
      }
    },
    onBuyLivestock: (row, col) => {
      dispatchTownAction({ type: 'BUY_LIVESTOCK', row, col });
    },
    onSellLivestock: (row, col, animalId) => {
      dispatchTownAction({ type: 'SELL_LIVESTOCK', row, col, animalId });
    },
    onRefillTrough: (row, col, quantity) => {
      dispatchTownAction({ type: 'REFILL_TROUGH', row, col, quantity });
    },
    onBreedLivestock: (row, col) => {
      dispatchTownAction({ type: 'BREED_LIVESTOCK', row, col });
    },
    onHarvestAnimal: (row, col, animalId) => {
      dispatchTownAction({ type: 'HARVEST_ANIMAL', row, col, animalId });
    },
    onQueueWorkshop: (row, col, recipeId) => {
      dispatchTownAction({ type: 'QUEUE_WORKSHOP', row, col, recipeId });
    },
    onCancelWorkshop: (row, col, queueIndex, slotId) => {
      dispatchTownAction({
        type: 'CANCEL_WORKSHOP',
        row,
        col,
        queueIndex,
        ...(slotId ? { slotId } : {}),
      });
    },
    onRemovePath: (microRow, microCol) => {
      const ok = dispatchTownAction({ type: 'REMOVE_TILE_ITEM', microRow, microCol });
      if (ok) {
        clearSelection();
        if (lastHoverClient) hoverDirty = true;
      }
    },
    onTradeWithMerchant: (offerId) => {
      const prevBatchSerial = state.travelingMerchant?.batchSerial ?? 0;
      const prevAnchor = renderer.getMerchantWorldAnchor();
      const offer = state.travelingMerchant?.offers.find((o) => o.id === offerId);
      const prevAmt = offer
        ? offer.receiveIsSeed
          ? getSeedCount(state.seedPouch, offer.receiveItem as SeedItemId)
          : getItemCount(state.inventory, offer.receiveItem as StorableItemId)
        : 0;
      const ok = dispatchTownAction(
        { type: 'TRADE_WITH_MERCHANT', offerId },
        { silentSuccessToast: true },
      );
      if (ok && (offerId === MERCHANT_SKIP_PAGE_OFFER_ID || offerId === 'refresh_batch')) {
        if (state.travelingMerchant) {
          hud.showToast(
            `Skipped to Page ${state.travelingMerchant.batchSerial + 1} of ${MAX_MERCHANT_BATCHES_PER_DAY}.`,
            'info',
          );
        }
      } else if (ok && offer) {
        const nextAmt = offer.receiveIsSeed
          ? getSeedCount(state.seedPouch, offer.receiveItem as SeedItemId)
          : getItemCount(state.inventory, offer.receiveItem as StorableItemId);
        const gained = Math.max(1, nextAmt - prevAmt);
        const anchor = renderer.getMerchantWorldAnchor() ?? prevAnchor;
        if (anchor) {
          spawnItemPop(offer.receiveItem, gained, anchor.x, anchor.y, anchor.z);
        }
        renderer.triggerMerchantTradePulse();
        if (!state.travelingMerchant) {
          clearSelection();
          hud.showToast(
            `All ${MAX_MERCHANT_BATCHES_PER_DAY} Seed Wagon pages completed — fresh pages arrive at Dawn!`,
            'success',
          );
        } else if (state.travelingMerchant.batchSerial > prevBatchSerial) {
          hud.showToast(
            `Page complete — showing Page ${state.travelingMerchant.batchSerial + 1} of ${MAX_MERCHANT_BATCHES_PER_DAY}!`,
            'success',
          );
        }
      }
    },
    onOpenCart: () => openTravelingCart(),
    onClose: () => clearSelection(),
  });

  const buildDrawer = new BuildDrawer({
    onSelectBuilding: (type) => {
      if (isRimBuildingType(type)) return;
      const cursorSpot = lastWindowPointer
        ? computeSnappedPlacementCoord(type, false, lastWindowPointer.x, lastWindowPointer.y)
        : null;
      const bounds = computeMapMicroBounds(state);
      const useCursor =
        cursorSpot !== null &&
        cursorSpot.row >= bounds.minMicroRow &&
        cursorSpot.row <= bounds.maxMicroRow &&
        cursorSpot.col >= bounds.minMicroCol &&
        cursorSpot.col <= bounds.maxMicroCol;
      const defaultSpot = useCursor ? cursorSpot : findDefaultBuildSpot(state, type);
      enterBuildPreview(type, defaultSpot.row, defaultSpot.col);
    },
    onSelectPath: (pathType) => {
      const def = PATH_DEFINITIONS[pathType];
      if (!canAffordTownCost(state, def.cost)) {
        audio.playSfx('ui_error');
        hud.showToast(`Not enough resources for ${def.displayName}.`, 'warn');
        return;
      }
      audio.playSfx('ui_select');
      clearPlacementModes();
      clearSelection();
      activePathType = pathType;
      activePathToolMode = 'tap';
      activePathRotated = false;
      pathAnchorCoord = null;
      hoveredDirectionalArrow = null;
      hud.setPathModeBar(pathType, activePathToolMode);
      syncPlacementTerritoryGrid();
      syncDirectionalPathOverlay();
    },
    onShowToast: (msg, tone = 'info') => {
      if (tone === 'warn') audio.playSfx('ui_error');
      hud.showToast(msg, tone);
    },
    onClose: () => {
      audio.playSfx('ui_close');
      hud.setBuildDrawerOpen(false);
    },
  });

  function maybeAutoExitFarmPlotAfterPlanting(row: number, col: number): void {
    const b = getTileAt(state, row, col)?.building;
    const remainingEmpty =
      b && b.type === 'FARM_PLOT'
        ? expandFarmBedsForLevel(b.cropBeds, b.level).filter((bed) => !bed.seedId).length
        : 0;
    const thLv = getTownHallLevel(state);
    const hasUnlockedSeeds = ALL_SEED_IDS.some(
      (sid) => isSeedUnlockedForTownHall(sid, thLv) && getSeedCount(state.seedPouch, sid) > 0,
    );
    if (remainingEmpty === 0 || !hasUnlockedSeeds) {
      clearSelection();
    }
  }

  function plantAllEmptyBedsForPlot(row: number, col: number, seedId: SeedItemId): number {
    if (visitingSnapshot || !sync.isOnlineMode) return 0;
    const b = getTileAt(state, row, col)?.building;
    if (!b || b.type !== 'FARM_PLOT') return 0;
    const beds = expandFarmBedsForLevel(b.cropBeds, b.level);
    const emptyIndices = beds.filter((bed) => !bed.seedId).map((bed) => bed.bedIndex);
    const available = getSeedCount(state.seedPouch, seedId);
    const count = Math.min(emptyIndices.length, available);
    if (count <= 0) return 0;
    const waterNeeded = seedWaterCost(seedId);
    let planted = 0;
    for (let i = 0; i < count; i += 1) {
      const farmNow = getTileAt(state, row, col)?.building;
      if (!farmNow || farmNow.type !== 'FARM_PLOT') break;
      const waterMax = farmMaxWaterForLevel(farmNow.level);
      const waterCur = Math.min(waterMax, farmNow.waterCurrent ?? waterMax);
      if (waterCur < waterNeeded) {
        if (planted === 0) {
          dispatchTownAction({
            type: 'PLANT_FARM_BED',
            row,
            col,
            bedIndex: emptyIndices[i]!,
            seedId,
          });
        }
        break;
      }
      const ok = dispatchTownAction(
        { type: 'PLANT_FARM_BED', row, col, bedIndex: emptyIndices[i]!, seedId },
        { silentSuccessToast: true },
      );
      if (ok) planted += 1;
      else break;
    }
    if (planted > 0) {
      const cropName = ITEM_DEFINITIONS[SEED_DEFINITIONS[seedId].cropId].displayName;
      hud.showToast(`Planted ${cropName} in ${planted} bed${planted === 1 ? '' : 's'}!`, 'success');
    }
    return planted;
  }

  const seedPickerModal = new SeedPickerModal({
    getState: () => state,
    onSelectSeed: (row, col, bedIndex, seedId, plantAllEmpty) => {
      const plantedOk = plantAllEmpty
        ? plantAllEmptyBedsForPlot(row, col, seedId) > 0
        : dispatchTownAction({ type: 'PLANT_FARM_BED', row, col, bedIndex, seedId });
      if (!plantedOk) return false;
      maybeAutoExitFarmPlotAfterPlanting(row, col);
      return true;
    },
    onAssignFarmer: (row, col) => {
      adjustBuildingWorker(row, col, 1);
    },
    onOpenCart: () => openTravelingCart(),
    onClose: () => {
      audio.playSfx('ui_close');
    },
  });

  const upgradeModal = new UpgradeModal({
    getState: () => state,
    onConfirmUpgrade: (row, col) => {
      startOrRelocateUpgrade(row, col);
    },
    onMoveBuilding: (buildingId) => {
      beginMoveBuildingMode(buildingId);
    },
    onAskNeighborsFor: (itemId) => {
      if (visitingSnapshot || !sync.isOnlineMode) return;
      audio.playSfx('ui_open');
      void ensureExchangeModal().then((modal) => {
        syncModalSuppression();
        void modal.pinAndOpenLookingFor(itemId);
      });
    },
    onClose: () => {
      audio.playSfx('ui_close');
    },
  });

  async function ensureSettingsModal(): Promise<SettingsModal> {
    if (settingsModal) return settingsModal;
    if (!settingsModalLoad) {
      settingsModalLoad = import('./ui/settingsModal')
        .then(({ SettingsModal: SettingsModalCtor }) => {
          const inst = new SettingsModalCtor({
            onUpdateSettings: (next) => {
              const qualityChanged = settings.graphicsQuality !== next.graphicsQuality;
              const soundTurnedOn = !settings.soundEnabled && next.soundEnabled;
              settings = next;
              saveUserSettings(settings);
              audio.applySettings(settings);
              if (qualityChanged) {
                const nextProfile = renderer.setGraphicsQuality(settings.graphicsQuality);
                renderer.resize(window.innerWidth, window.innerHeight, getCappedDpr());
                inst.refreshResolvedGraphicsTier(nextProfile.tier);
              }
              if (soundTurnedOn || next.soundEnabled) {
                audio.playSfx('ui_tap');
              }
            },
            onToggleNotifications: async (nextEnabled) => {
              if (nextEnabled) {
                const granted = await requestNotificationPermission();
                if (!granted) {
                  hud.showToast(
                    'Allow notifications in Android Settings to enable reminders.',
                    'warn',
                  );
                  settings = { ...settings, notificationsEnabled: false };
                  saveUserSettings(settings);
                  return false;
                }
                settings = { ...settings, notificationsEnabled: true };
                saveUserSettings(settings);
                hud.showToast('Homestead reminders enabled.', 'success');
                return true;
              }
              settings = { ...settings, notificationsEnabled: false };
              saveUserSettings(settings);
              await cancelAndroidReminders();
              return false;
            },
            onOpenFeedback: () => openFeedback(),
            onLogout: () => {
              audio.playSfx('ui_tap');
              void handleLogout();
            },
            onDeleteTown: (confirmName) => handleDeleteTown(confirmName),
            onClose: () => {
              audio.playSfx('ui_close');
              syncModalSuppression();
            },
          });
          settingsModal = inst;
          settingsModalRef = inst;
          mountLazyModal(inst.el);
          return inst;
        })
        .catch((err) => {
          settingsModalLoad = null;
          throw err;
        });
    }
    return settingsModalLoad;
  }

  async function ensureFeedbackModal(): Promise<FeedbackModal> {
    if (feedbackModal) return feedbackModal;
    if (!feedbackModalLoad) {
      feedbackModalLoad = import('./ui/feedbackModal')
        .then(({ FeedbackModal: FeedbackModalCtor }) => {
          const inst = new FeedbackModalCtor({
            onCaptureScreen: () => renderer.captureScreenCanvas(),
            onSubmit: async ({ category, message, screenshot }) => {
              const platform =
                typeof navigator !== 'undefined'
                  ? (navigator.platform || 'web')
                  : 'web';
              const userAgent =
                typeof navigator !== 'undefined' ? navigator.userAgent : '';
              await sync.api.submitFeedback({
                category,
                message,
                screenshot,
                clientInfo: {
                  appVersion: APP_VERSION,
                  platform,
                  userAgent,
                  viewport: `${window.innerWidth}x${window.innerHeight}`,
                  dpr: window.devicePixelRatio || 1,
                  qualityMode: settings.graphicsQuality,
                  activeQuality: renderer.graphicsProfile.tier,
                  visitingMayor: visitingSnapshot?.owner.mayorName ?? null,
                  recentErrors: getRecentClientErrors(),
                },
              });
              audio.playSfx('ui_tap');
              hud.showToast(
                screenshot
                  ? 'Thanks! Your feedback & screenshot were sent.'
                  : 'Thanks! Your feedback was sent.',
                'success',
              );
            },
            onClose: () => {
              audio.playSfx('ui_close');
              syncModalSuppression();
            },
          });
          feedbackModal = inst;
          mountLazyModal(inst.el);
          return inst;
        })
        .catch((err) => {
          feedbackModalLoad = null;
          throw err;
        });
    }
    return feedbackModalLoad;
  }

  async function ensureDevModal(): Promise<DevModal> {
    if (devModal) return devModal;
    if (!devModalLoad) {
      devModalLoad = import('./ui/devModal')
        .then(({ DevModal: DevModalCtor }) => {
          const canRunDev = () =>
            !visitingSnapshot &&
            sync.isOnlineMode &&
            isDevMayorName(sync.account?.mayorName);
          const inst = new DevModalCtor({
            onGrantResources: (opts) => {
              if (!canRunDev()) return;
              dispatchTownAction({
                type: 'DEV_GRANT_RESOURCES',
                mode: opts.mode,
                pantryRations: opts.pantryRations,
                itemId: opts.itemId,
                seedId: opts.seedId,
                amount: opts.amount,
              });
            },
            onFinishTimers: (scope) => {
              if (!canRunDev()) return;
              dispatchTownAction({
                type: 'DEV_FINISH_TIMERS',
                scope,
              });
            },
            onLoadPreset: (preset) => {
              if (!canRunDev()) return;
              dispatchTownAction({
                type: 'DEV_LOAD_PRESET',
                preset,
              });
            },
            onSetTownHallLevel: (level) => {
              if (!canRunDev()) return;
              dispatchTownAction({
                type: 'DEV_SET_TOWN_HALL_LEVEL',
                townHallLevel: level,
              });
            },
            onFillProducers: (ratio) => {
              if (!canRunDev()) return;
              dispatchTownAction({
                type: 'DEV_FILL_PRODUCERS',
                ratio,
              });
            },
            onRefreshMerchant: () => {
              if (!canRunDev()) return;
              dispatchTownAction({
                type: 'DEV_REFRESH_MERCHANT',
              });
            },
            onClose: () => {
              audio.playSfx('ui_close');
              syncModalSuppression();
            },
          });
          devModal = inst;
          mountLazyModal(inst.el);
          return inst;
        })
        .catch((err) => {
          devModalLoad = null;
          throw err;
        });
    }
    return devModalLoad;
  }

  wrap.append(
    hud.el,
    inspector.el,
    landing.el,
    buildDrawer.el,
    seedPickerModal.el,
    upgradeModal.el,
    hud.toastEl,
  );

  // Subtle wooden tap feedback on secondary tabs, step buttons & toggles
  wrap.addEventListener('click', (e) => {
    const target = e.target as HTMLElement | null;
    if (!target) return;
    if (
      target.closest(
        '.insp-tab, .drawer-tab, .ex-tab, .auth-tab, .mini-step-btn, .mini-max-btn, .seg-btn',
      )
    ) {
      audio.playSfx('ui_tap');
    }
  });

  window.addEventListener('beforeunload', () => {
    hud.dispose();
    inspector.dispose();
    feedbackModal?.dispose();
  });

  function syncModalSuppression(): void {
    const anyFullModalOpen = isAnyFullModalOpen();
    landing.setModalSuppressed(anyFullModalOpen);
    hud.setModalSuppressed(anyFullModalOpen);
    if (anyFullModalOpen) {
      hud.closeFoodPopover();
      buildDrawer.hide();
      clearSelection();
      clearHoverFeedback();
    }
  }

  function resetClientToHome(opts?: {
    readonly notice?: string;
    readonly resetWorldToScenic?: boolean;
    readonly toast?: {
      readonly text: string;
      readonly tone?: 'info' | 'success' | 'error' | 'warn';
    };
  }): void {
    exitVisitingMode(false);
    clearPlacementModes();
    clearSelection();
    clearHoverFeedback();
    hideAllSecondaryModals();
    buildDrawer.hide();
    feedbackModal?.resetDraft();
    transientPops.length = 0;
    lastSeenMerchantVisitDay = null;
    announcedSocialAlertIds.clear();
    lastUnreadSocialTab = 'mayors';
    pendingShortcutAction = null;
    void cancelAndroidReminders();
    hud.updateFloatingPips([]);
    hud.setUnreadSocialCount(0);
    hud.dismissSocialAlert();
    hud.setDevToolsVisible(false);
    hud.hide();
    if (opts?.resetWorldToScenic !== false) {
      state = createLandingShowcaseTownState(Date.now());
      showcaseDriftSec = 0;
      renderer.setReadOnly(false);
      renderer.syncTownState(state, { forceRebuild: true });
      renderer.applyCameraPreset('hero', true);
      void renderer.ensureStateAssetsLoaded(state, { maxWaitMs: 2_500 }).catch(() => undefined);
    }
    if (opts?.notice) {
      landing.setState({
        mode: 'auth',
        defaultTab: 'signin',
        notice: opts.notice,
      });
    } else {
      landing.setState({ mode: 'title' });
    }
    landing.show();
    syncModalSuppression();
    if (opts?.toast) {
      hud.showToast(opts.toast.text, opts.toast.tone ?? 'info');
    }
  }

  async function handleLogout(): Promise<void> {
    await sync.logout();
    resetClientToHome({ resetWorldToScenic: true });
  }

  async function handleDeleteTown(confirmName: string): Promise<void> {
    await sync.deleteAccount(confirmName);
    audio.playSfx('demolish');
    resetClientToHome({
      resetWorldToScenic: true,
      toast: {
        text: 'Your town has been permanently deleted.',
        tone: 'success',
      },
    });
  }

  async function attemptRestoreSessionOnBoot(): Promise<void> {
    const stored = sync.getStoredSessionSummary();
    if (!stored) {
      landing.setState({ mode: 'title' });
      landing.show();
      return;
    }

    landing.setState({ mode: 'checking' });
    landing.show();
    try {
      const town = await sync.tryRestoreStoredSession();
      if (!town) {
        landing.setState({ mode: 'title' });
        landing.show();
        return;
      }
      // Auto-enter live town immediately (no Continue card, no Welcome Back modal)
      enterLiveTown(town.state, town);
    } catch (err) {
      const msg =
        err instanceof ApiClientError
          ? err.message
          : 'Unable to connect to Trade Frontier server.';
      landing.setState({
        mode: 'offline_retry',
        account: stored.account,
        errorMessage: msg,
      });
      landing.show();
    }
  }

  function openInventory(tab: InventoryTab = 'all'): void {
    if (visitingSnapshot || !sync.isOnlineMode) return;
    clearPlacementModes();
    clearSelection();
    buildDrawer.hide();
    hideAllSecondaryModals();
    hud.closeFoodPopover();
    const seq = modalOpenSeq;
    audio.playSfx('ui_open');
    void ensureInventoryModal()
      .then((modal) => {
        if (seq !== modalOpenSeq || visitingSnapshot || !sync.isOnlineMode) return;
        modal.open(tab);
        syncModalSuppression();
      })
      .catch(() => {
        hud.showToast('Could not open Inventory. Please try again.', 'error');
      });
  }

  function openTravelingCart(): void {
    if (visitingSnapshot || !sync.isOnlineMode) return;
    clearPlacementModes();
    buildDrawer.hide();
    hideAllSecondaryModals();
    hud.closeFoodPopover();
    if (!state.travelingMerchant) {
      const cyclePos =
        ((state.worldClockSeconds % FULL_DAY_NIGHT_CYCLE_SECONDS) +
          FULL_DAY_NIGHT_CYCLE_SECONDS) %
        FULL_DAY_NIGHT_CYCLE_SECONDS;
      const remNightSec = Math.max(1, Math.ceil(FULL_DAY_NIGHT_CYCLE_SECONDS - cyclePos));
      audio.playSfx('ui_tap');
      hud.showToast(
        `Seed Wagon returns at Dawn (in ${formatCountdownSeconds(remNightSec > 0 ? Math.max(1, Math.round(remNightSec)) : 0)}).`,
        'info',
      );
      return;
    }
    const anchor = renderer.getMerchantWorldAnchor();
    if (anchor) {
      renderer.cameraController.setViewWorld(anchor.x, 0.5, anchor.z, undefined, false);
    }
    selectTarget({ kind: 'merchant' });
  }

  function openExchange(tab: ExchangeTab = 'mayors'): void {
    if (visitingSnapshot || !sync.isOnlineMode) return;
    clearPlacementModes();
    clearSelection();
    buildDrawer.hide();
    hideAllSecondaryModals();
    hud.closeFoodPopover();
    const seq = modalOpenSeq;
    audio.playSfx('ui_open');
    void ensureExchangeModal()
      .then((modal) => {
        if (seq !== modalOpenSeq || visitingSnapshot || !sync.isOnlineMode) return;
        void modal.open(tab);
        syncModalSuppression();
      })
      .catch(() => {
        hud.showToast('Could not open Exchange. Please try again.', 'error');
      });
  }

  function openSettings(): void {
    hideAllSecondaryModals();
    buildDrawer.hide();
    hud.closeFoodPopover();
    clearSelection();
    const seq = modalOpenSeq;
    audio.playSfx('ui_open');
    void ensureSettingsModal()
      .then((modal) => {
        if (seq !== modalOpenSeq) return;
        modal.open({
          settings,
          account: sync.account,
          resolvedGraphicsTier: renderer.graphicsProfile.tier,
          notificationsSupported: isAndroidLocalNotificationsSupported(),
        });
        syncModalSuppression();
      })
      .catch(() => {
        hud.showToast('Could not open Settings. Please try again.', 'error');
      });
  }

  function openFeedback(): void {
    if (!sync.isOnlineMode) return;
    clearPlacementModes();
    clearSelection();
    hideAllSecondaryModals();
    buildDrawer.hide();
    hud.closeFoodPopover();
    const seq = modalOpenSeq;
    audio.playSfx('ui_open');
    void ensureFeedbackModal()
      .then((modal) => {
        if (seq !== modalOpenSeq || !sync.isOnlineMode) return;
        modal.open();
        syncModalSuppression();
      })
      .catch(() => {
        hud.showToast('Could not open Feedback. Please try again.', 'error');
      });
  }

  function openDevModal(): void {
    if (visitingSnapshot || !sync.isOnlineMode || !isDevMayorName(sync.account?.mayorName)) {
      return;
    }
    clearPlacementModes();
    clearSelection();
    hideAllSecondaryModals();
    buildDrawer.hide();
    hud.closeFoodPopover();
    const seq = modalOpenSeq;
    audio.playSfx('ui_open');
    void ensureDevModal()
      .then((modal) => {
        if (seq !== modalOpenSeq || visitingSnapshot || !sync.isOnlineMode) return;
        modal.open(state);
        syncModalSuppression();
      })
      .catch(() => {
        hud.showToast('Could not open Dev Tools. Please try again.', 'error');
      });
  }

  function syncDesktopInspectorPosition(force = false): void {
    if (!selectedTarget || !inspector.isOpen || landing.isVisible() || visitingSnapshot) {
      if (force) inspector.updateDesktopAnchor(null, { force: true });
      return;
    }
    if (!inspector.isDesktopFloatingMode()) {
      inspector.updateDesktopAnchor(null);
      return;
    }
    const anchor = renderer.getSelectionScreenAnchor(state, selectedTarget);
    const bottomSafeClear = Math.max(108, window.innerHeight - hud.getBottomDockTop() + 18);
    inspector.updateDesktopAnchor(anchor, { force, bottomSafeClear });
  }

  function clearSelection(): void {
    seedPickerModal.hide(true);
    upgradeModal.hide(true);
    selectedTarget = null;
    renderer.setSelectionHighlight(null);
    inspector.hide();
    hud.setInspectorOpen(false);
  }

  function selectTarget(target: SelectedWorldTarget): void {
    if (visitingSnapshot || !sync.isOnlineMode) return;
    if (isAnyFullModalOpen()) {
      return;
    }
    closeVillagerInspection(true);
    buildDrawer.hide();
    hud.closeFoodPopover();
    audio.playSfx('ui_select');
    selectedTarget = target;
    renderer.setSelectionHighlight(target, true);
    syncAllUi();
    syncDesktopInspectorPosition(true);
  }

  function syncPlacementTerritoryGrid(): void {
    if (visitingSnapshot) {
      renderer.setPlacementTerritoryGrid(false, false);
      return;
    }
    if (placementPreview) {
      renderer.setPlacementTerritoryGrid(true, false);
      return;
    }
    if (activePathType) {
      renderer.setPlacementTerritoryGrid(
        true,
        activePathToolMode === 'erase' || !isTwoByTwoPathType(activePathType),
      );
      return;
    }
    renderer.setPlacementTerritoryGrid(false, false);
  }

  function applyBrushCell(row: number, col: number): void {
    if (!activePathType || !strokeBaseState) return;
    if (strokeOps.length >= MAX_BATCH_TILE_OPS) {
      const savedLast = lastStrokeCell;
      const savedVisited = new Set(strokeVisitedKeys);
      commitOrCancelActiveBrushStroke(false);
      if (!activePathType) return;
      strokeBaseState = state;
      lastStrokeCell = savedLast;
      for (const k of savedVisited) {
        strokeVisitedKeys.add(k);
      }
    }

    if (activePathToolMode === 'paint') {
      const isRoad2x2 = isTwoByTwoPathType(activePathType);
      const snapped = isRoad2x2 ? snapRoadCoord(row, col) : { row, col };
      const key = pathKey(snapped.row, snapped.col);
      if (strokeVisitedKeys.has(key)) return;
      strokeVisitedKeys.add(key);

      const rotated = isTwoByOnePathType(activePathType) ? activePathRotated : undefined;
      const res = placeTileItem(state, snapped.row, snapped.col, activePathType, rotated);
      if (!res.ok) return;
      state = res.newState;
      strokeOps.push({
        op: 'PLACE',
        microRow: snapped.row,
        microCol: snapped.col,
        pathType: activePathType,
        ...(rotated !== undefined ? { rotated } : {}),
      });
      renderer.syncTownState(state);
      hud.updateState(state);
      const nowMs = performance.now();
      if (nowMs - lastBrushSfxMs >= 65) {
        lastBrushSfxMs = nowMs;
        audio.playSfx(sfxIdForPathItem(activePathType));
      }
      return;
    }

    if (activePathToolMode === 'erase') {
      const existing = getResolvedPathAt(state, row, col);
      if (!existing) return;
      const key = pathKey(existing.anchorRow, existing.anchorCol);
      if (strokeVisitedKeys.has(key)) return;
      strokeVisitedKeys.add(key);

      const res = removeTileItem(state, existing.anchorRow, existing.anchorCol);
      if (!res.ok) return;
      state = res.newState;
      strokeOps.push({
        op: 'REMOVE',
        microRow: existing.anchorRow,
        microCol: existing.anchorCol,
      });
      renderer.syncTownState(state);
      hud.updateState(state);
      const nowMs = performance.now();
      if (nowMs - lastBrushSfxMs >= 65) {
        lastBrushSfxMs = nowMs;
        audio.playSfx('demolish');
      }
    }
  }

  function applyBrushStrokeTo(cell: GridCoord): void {
    if (!activePathType) return;
    const isRoadPaint = activePathToolMode === 'paint' && isTwoByTwoPathType(activePathType);
    const step: 1 | 2 = isRoadPaint ? 2 : 1;
    const target = isRoadPaint ? snapRoadCoord(cell.row, cell.col) : cell;
    if (!lastStrokeCell) {
      lastStrokeCell = target;
      applyBrushCell(target.row, target.col);
      return;
    }
    const cells = stepGridLine(
      lastStrokeCell.row,
      lastStrokeCell.col,
      target.row,
      target.col,
      step,
    );
    for (let i = 0; i < cells.length; i += 1) {
      if (!activePathType) break;
      const c = cells[i]!;
      applyBrushCell(c.row, c.col);
    }
    lastStrokeCell = target;
  }

  function commitOrCancelActiveBrushStroke(cancelOnly: boolean): void {
    const base = strokeBaseState;
    const ops = strokeOps;
    strokeBaseState = null;
    strokeOps = [];
    strokeVisitedKeys.clear();
    lastStrokeCell = null;
    pendingTouchStart = null;
    strokeTouchStartedAtMs = 0;
    strokeCancelledByMultiTouch = false;

    if (!base) return;
    if (cancelOnly || ops.length === 0) {
      if (state !== base) {
        state = base;
        renderer.syncTownState(state);
        hud.updateState(state);
      }
      return;
    }

    // Restore pre-stroke state and commit 1 atomic server-synced batch mutation
    state = base;
    const ok = dispatchTownAction(
      { type: 'BATCH_TILE_ITEMS', operations: ops },
      { silentSuccessToast: ops.length <= 1 },
    );
    if (ok && activePathType && activePathToolMode === 'paint') {
      const def = PATH_DEFINITIONS[activePathType];
      if (!canAffordTownCost(state, def.cost)) {
        hud.showToast(`Out of resources for more ${def.displayName}s.`, 'info');
        clearPlacementModes();
      }
    }
    if (lastHoverClient) hoverDirty = true;
  }

  function setPathToolMode(mode: PathToolMode): void {
    if (!activePathType) return;
    const nextMode: PathToolMode =
      !isDirectionalChainPathType(activePathType) && mode === 'paint' ? 'tap' : mode;
    if (activePathToolMode === nextMode) return;
    commitOrCancelActiveBrushStroke(true);
    activePathToolMode = nextMode;
    audio.playSfx('ui_tap');
    if (nextMode !== 'tap') {
      pathAnchorCoord = null;
      hoveredDirectionalArrow = null;
      renderer.setDirectionalPathOverlay(null, null, null);
    }
    hud.setPathModeBar(activePathType, activePathToolMode);
    syncPlacementTerritoryGrid();
    syncDirectionalPathOverlay();
    if (activePathToolMode === 'paint' || activePathToolMode === 'erase') {
      setCanvasCursor('crosshair');
    }
    if (lastHoverClient) hoverDirty = true;
  }

  function clearPlacementModes(): void {
    commitOrCancelActiveBrushStroke(true);
    placementPreview = null;
    movingBuildingId = null;
    upgradingMoveTarget = null;
    previewDragGrabOffset = null;
    activePathType = null;
    activePathToolMode = 'tap';
    activePathRotated = false;
    pathAnchorCoord = null;
    hoveredDirectionalArrow = null;
    renderer.setPlacementPreview(null);
    renderer.setPathCursor(null);
    renderer.setPathHoverGhost(null, 0, 0, null);
    renderer.setDirectionalPathOverlay(null, null, null);
    syncPlacementTerritoryGrid();
    hud.setPlacementPreviewBar(null);
    hud.setPathModeBar(null);
    if (currentCanvasCursor === 'crosshair') {
      setCanvasCursor('grab');
    }
  }

  function handleRotatePathMode(): void {
    if (!activePathType || !isTwoByOnePathType(activePathType)) return;
    audio.playSfx('ui_tap');
    activePathRotated = !activePathRotated;
    if (lastHoverClient) hoverDirty = true;
  }

  function movePlacementPreviewTo(
    rawRow: number,
    rawCol: number,
    opts?: {
      readonly exactRow?: number;
      readonly exactCol?: number;
      readonly cursorRow?: number;
      readonly cursorCol?: number;
    },
  ): void {
    if (!placementPreview) return;
    const checkLevel = activePlacementFootprintLevel();
    const resolved = findNearbyValidPlacement(
      state,
      placementPreview.type,
      rawRow,
      rawCol,
      opts?.exactRow ?? rawRow,
      opts?.exactCol ?? rawCol,
      placementPreview.rotated,
      {
        movingBuildingId,
        checkLevel,
        cursorMicroRow: opts?.cursorRow,
        cursorMicroCol: opts?.cursorCol,
        allowSwap: Boolean(movingBuildingId && !upgradingMoveTarget),
      },
    );
    if (
      resolved.microRow === placementPreview.microRow &&
      resolved.microCol === placementPreview.microCol &&
      resolved.isValid === placementPreview.isValid &&
      (resolved.swapBuildingId ?? null) === (placementPreview.swapBuildingId ?? null)
    ) {
      return;
    }

    placementPreview = {
      ...placementPreview,
      microRow: resolved.microRow,
      microCol: resolved.microCol,
      isValid: resolved.isValid,
      swapBuildingId: resolved.swapBuildingId,
      swapBuildingType: resolved.swapBuildingType,
    };
    syncPlacementVisuals();
  }

  function findDefaultBuildSpot(st: TownState, type: BuildingType): GridCoord {
    if (isMacroPlotAlignedBuilding(type)) {
      const targetTerrain = type === 'LOGGING_CAMP' ? 'FOREST' : 'ROCK';
      const emptyRim = st.tiles.find(
        (t) => t.terrain === targetTerrain && t.building === null,
      );
      if (emptyRim) {
        return {
          row: emptyRim.row * SUBDIVISIONS_PER_PLOT,
          col: emptyRim.col * SUBDIVISIONS_PER_PLOT,
        };
      }
      return { row: SUBDIVISIONS_PER_PLOT, col: SUBDIVISIONS_PER_PLOT * 2 };
    }

    const camT = renderer.cameraController.target;
    const baseR = Math.round(camT.z / CELL_WORLD_SIZE);
    const baseC = Math.round(camT.x / CELL_WORLD_SIZE);
    const bounds = computeMapMicroBounds(st);

    for (let rad = 0; rad <= 28; rad += rad > 6 ? 2 : 1) {
      const step = rad > 6 ? 2 : 1;
      for (let dr = -rad; dr <= rad; dr += step) {
        for (let dc = -rad; dc <= rad; dc += step) {
          if (Math.max(Math.abs(dr), Math.abs(dc)) !== rad) continue;
          const r = baseR + dr;
          const c = baseC + dc;
          if (
            r < bounds.grassMinMicroRow ||
            c < bounds.grassMinMicroCol ||
            r > bounds.grassMaxMicroRow ||
            c > bounds.grassMaxMicroCol
          ) {
            continue;
          }
          if (canPlaceBuilding(st, type, r, c, false).ok) {
            return { row: r, col: c };
          }
        }
      }
    }
    return {
      row: Math.max(bounds.grassMinMicroRow, Math.min(bounds.grassMaxMicroRow - 6, baseR)),
      col: Math.max(bounds.grassMinMicroCol, Math.min(bounds.grassMaxMicroCol - 6, baseC)),
    };
  }

  function activePlacementFootprintLevel(): number {
    if (upgradingMoveTarget) return upgradingMoveTarget.targetLevel;
    if (!movingBuildingId) return 1;
    const moving = getBuildingById(state, movingBuildingId);
    return moving ? effectiveBuildingFootprintLevel(moving) : 1;
  }

  function computeSnappedPlacementCoord(
    type: BuildingType,
    rotated: boolean,
    clientX: number,
    clientY: number,
    level = 1,
  ): {
    readonly row: number;
    readonly col: number;
    readonly exactRow: number;
    readonly exactCol: number;
    readonly cursorRow: number;
    readonly cursorCol: number;
  } | null {
    const isRim = isMacroPlotAlignedBuilding(type);
    const planeY = isRim ? RIM_TERRACE_ELEVATION : 0;
    const hit = renderer.cameraController.screenToPlaneXZ(clientX, clientY, planeY);
    if (!hit) return null;
    const cursorRow = hit.z / CELL_WORLD_SIZE;
    const cursorCol = hit.x / CELL_WORLD_SIZE;
    if (isRim) {
      const row = Math.floor(hit.z / PLOT_WORLD_SIZE) * SUBDIVISIONS_PER_PLOT;
      const col = Math.floor(hit.x / PLOT_WORLD_SIZE) * SUBDIVISIONS_PER_PLOT;
      return { row, col, exactRow: row, exactCol: col, cursorRow, cursorCol };
    }
    const fw = footprintWidthFor(type, rotated, level);
    const fh = footprintHeightFor(type, rotated, level);
    const exactRow = cursorRow - fh * 0.5;
    const exactCol = cursorCol - fw * 0.5;
    return {
      row: Math.round(exactRow),
      col: Math.round(exactCol),
      exactRow,
      exactCol,
      cursorRow,
      cursorCol,
    };
  }

  function snapPlacementPreviewToClient(
    clientX: number,
    clientY: number,
    onlyIfInsideBounds = false,
  ): boolean {
    if (!placementPreview || landing.isVisible() || visitingSnapshot) return false;
    const snapped = computeSnappedPlacementCoord(
      placementPreview.type,
      placementPreview.rotated,
      clientX,
      clientY,
      activePlacementFootprintLevel(),
    );
    if (!snapped) return false;
    if (onlyIfInsideBounds) {
      const bounds = computeMapMicroBounds(state);
      if (
        snapped.row < bounds.minMicroRow ||
        snapped.row > bounds.maxMicroRow ||
        snapped.col < bounds.minMicroCol ||
        snapped.col > bounds.maxMicroCol
      ) {
        return false;
      }
    }
    movePlacementPreviewTo(snapped.row, snapped.col, {
      exactRow: snapped.exactRow,
      exactCol: snapped.exactCol,
      cursorRow: snapped.cursorRow,
      cursorCol: snapped.cursorCol,
    });
    return true;
  }

  function enterBuildPreview(type: BuildingType, microRow: number, microCol: number): void {
    clearPlacementModes();
    renderer.clearVillagerCursorHover();
    const def = BUILDING_DEFINITIONS[type];
    const thLevel = getTownHallLevel(state);
    const reqTh = unlockTownHallLevel(type);
    if (thLevel < reqTh) {
      audio.playSfx('ui_error');
      hud.showToast(`${def.displayName} unlocks at Town Hall Lv.${reqTh}.`, 'warn');
      return;
    }
    const built = countBuildingsOfType(state, type);
    const cap = maxAllowedBuildingsForType(type, thLevel);
    if (built >= cap) {
      audio.playSfx('ui_error');
      hud.showToast(`${def.displayName} limit reached (${built}/${cap} at TH${thLevel}).`, 'warn');
      return;
    }
    if (!canAffordTownCost(state, buildCostFor(type))) {
      audio.playSfx('ui_error');
      hud.showToast(`Not enough materials for ${def.displayName}.`, 'warn');
      return;
    }
    audio.playSfx('ui_select');
    placementPreview = beginBuildPreview(state, type, microRow, microCol, false);
    movingBuildingId = null;
    upgradingMoveTarget = null;
    syncPlacementVisuals();
    if (lastWindowPointer) {
      snapPlacementPreviewToClient(lastWindowPointer.x, lastWindowPointer.y, true);
    }
  }

  function syncPlacementVisuals(): void {
    syncPlacementTerritoryGrid();
    if (!placementPreview) {
      renderer.setPlacementPreview(null);
      hud.setPlacementPreviewBar(null);
      return;
    }
    const level = activePlacementFootprintLevel();
    const elev = isMacroPlotAlignedBuilding(placementPreview.type)
      ? RIM_TERRACE_ELEVATION
      : 0;
    let refundsRoads = false;
    if (placementPreview.isValid && !placementPreview.swapBuildingId) {
      const fw = footprintWidthFor(placementPreview.type, placementPreview.rotated, level);
      const fh = footprintHeightFor(placementPreview.type, placementPreview.rotated, level);
      outer: for (let r = placementPreview.microRow; r < placementPreview.microRow + fh; r += 1) {
        for (let c = placementPreview.microCol; c < placementPreview.microCol + fw; c += 1) {
          if (
            checkBuildingPlacementCell(
              state,
              placementPreview.type,
              r,
              c,
              movingBuildingId ?? undefined,
            ) === 'REFUND_ROAD'
          ) {
            refundsRoads = true;
            break outer;
          }
        }
      }
    }
    const movingBuilding = movingBuildingId ? getBuildingById(state, movingBuildingId) : null;
    const useConstructionScaffold = Boolean(
      upgradingMoveTarget || movingBuilding?.isUnderConstruction,
    );
    const swapTargetName = placementPreview.swapBuildingType
      ? BUILDING_DEFINITIONS[placementPreview.swapBuildingType].displayName
      : null;
    renderer.setPlacementPreview(
      placementPreview,
      level,
      elev,
      movingBuildingId,
      useConstructionScaffold,
    );
    hud.setPlacementPreviewBar(placementPreview, {
      isMoving: movingBuildingId !== null && !upgradingMoveTarget,
      willRefundRoad: refundsRoads,
      swapTargetName,
      upgradeTargetLevel: upgradingMoveTarget?.targetLevel ?? null,
    });
  }

  function handleRotatePlacement(): void {
    if (!placementPreview || !isRotatableBuilding(placementPreview.type)) return;
    audio.playSfx('ui_tap');
    const nextRot = !placementPreview.rotated;
    const checkLevel = activePlacementFootprintLevel();
    const resolved = findNearbyValidPlacement(
      state,
      placementPreview.type,
      placementPreview.microRow,
      placementPreview.microCol,
      placementPreview.microRow,
      placementPreview.microCol,
      nextRot,
      {
        movingBuildingId,
        checkLevel,
        allowSwap: Boolean(movingBuildingId && !upgradingMoveTarget),
      },
    );
    placementPreview = {
      ...placementPreview,
      microRow: resolved.microRow,
      microCol: resolved.microCol,
      rotated: nextRot,
      isValid: resolved.isValid,
      swapBuildingId: resolved.swapBuildingId,
      swapBuildingType: resolved.swapBuildingType,
    };
    syncPlacementVisuals();
  }

  function handleConfirmPlacement(): void {
    if (!placementPreview) return;
    if (upgradingMoveTarget) {
      const b = getBuildingById(state, upgradingMoveTarget.buildingId);
      if (!b) {
        clearPlacementModes();
        return;
      }
      const ok = dispatchTownAction({
        type: 'UPGRADE_BUILDING',
        row: b.row,
        col: b.col,
        targetMicroRow: placementPreview.microRow,
        targetMicroCol: placementPreview.microCol,
        rotated: placementPreview.rotated,
        awaitPhysicalArrival: true,
      });
      if (ok) {
        clearPlacementModes();
        clearSelection();
        if (lastHoverClient) hoverDirty = true;
      }
      return;
    }

    if (movingBuildingId) {
      const ok = dispatchTownAction({
        type: 'MOVE_BUILDING',
        buildingId: movingBuildingId,
        newMicroRow: placementPreview.microRow,
        newMicroCol: placementPreview.microCol,
        rotated: placementPreview.rotated,
        ...(placementPreview.swapBuildingId
          ? { swapBuildingId: placementPreview.swapBuildingId }
          : {}),
        awaitPhysicalArrival: true,
      });
      if (ok) {
        clearPlacementModes();
        clearSelection();
        if (lastHoverClient) hoverDirty = true;
      }
      return;
    }

    const ok = dispatchTownAction({
      type: 'PLACE_BUILDING',
      buildingType: placementPreview.type,
      microRow: placementPreview.microRow,
      microCol: placementPreview.microCol,
      rotated: placementPreview.rotated,
      awaitPhysicalArrival: true,
    });
    if (ok) {
      clearPlacementModes();
      clearSelection();
      if (lastHoverClient) hoverDirty = true;
    }
  }

  function syncSelectionHighlight(): void {
    if (!selectedTarget || visitingSnapshot) {
      renderer.setSelectionHighlight(null);
      return;
    }
    renderer.setSelectionHighlight(selectedTarget, false);
  }

  function syncAllUi(): void {
    hud.updateState(state);
    devModal?.refresh(state);
    if (inventoryModal?.isOpen()) {
      inventoryModal.refresh();
    }
    if (seedPickerModal.isOpen()) {
      seedPickerModal.refresh();
    }
    if (upgradeModal.isOpen()) {
      upgradeModal.refresh();
    }
    if (selectedTarget && !landing.isVisible() && !visitingSnapshot) {
      const stillValid = inspector.render(state, selectedTarget, {
        mayorName: sync.account?.mayorName,
        accountCreatedAt: sync.account?.createdAt,
        serverNowMs: sync.getAuthoritativeNowMs(),
      });
      if (!stillValid) {
        clearSelection();
      } else {
        hud.setInspectorOpen(!inspector.isDesktopFloatingMode());
      }
    } else {
      hud.setInspectorOpen(false);
    }
  }

  // Wire live villager physical-arrival & spatial work-foley callbacks (synced authoritatively via MARK_JOB_ARRIVED!)
  renderer.setVillagerCallbacks({
    onClearingWorkerArrived: (targetId) => {
      if (visitingSnapshot || !sync.isOnlineMode) return;
      const pending =
        state.wildTrees.some((t) => t.id === targetId && t.clearingJob?.workerArrived === false) ||
        state.groundObstacles.some(
          (o) => o.id === targetId && o.clearingJob?.workerArrived === false,
        ) ||
        state.ponds.some((p) => p.id === targetId && p.clearingJob?.workerArrived === false);
      if (!pending) return;
      dispatchTownAction(
        { type: 'MARK_JOB_ARRIVED', kind: 'CLEARING', targetId },
        { silentSuccessToast: true },
      );
    },
    onBuilderArrived: (buildingId) => {
      if (visitingSnapshot || !sync.isOnlineMode) return;
      const b = getBuildingById(state, buildingId);
      if (!b || !b.isUnderConstruction || b.builderArrived !== false) return;
      dispatchTownAction(
        { type: 'MARK_JOB_ARRIVED', kind: 'BUILDER', targetId: buildingId },
        { silentSuccessToast: true },
      );
    },
    onBuildingWorkerArrived: (buildingId) => {
      if (visitingSnapshot || !sync.isOnlineMode) return;
      const b = getBuildingById(state, buildingId);
      if (!b || b.assignedWorkers <= 0 || b.workerArrived !== false) return;
      dispatchTownAction(
        { type: 'MARK_JOB_ARRIVED', kind: 'WORKER', targetId: buildingId },
        { silentSuccessToast: true },
      );
    },
    onWorkImpact: (kind, x, _y, z) => {
      if (landing.isVisible()) return;
      const camTarget = renderer.cameraController.target;
      audio.playWorldFoley(
        kind,
        x,
        z,
        camTarget.x,
        camTarget.z,
        renderer.cameraController.zoom,
      );
    },
  });

  renderer.setWorldEventCallbacks({
    onTreeFelled: (x, z) => {
      if (!landing.isVisible()) playSpatialSfx('tree_fall', x, z, 0.92);
    },
    onObstacleCleared: (kind, x, z) => {
      if (landing.isVisible()) return;
      const isRock = kind === 'FIELD_STONE' || kind === 'MOSSY_BOULDER';
      playSpatialSfx(isRock ? 'boulder_crumble' : 'tree_fall', x, z, 0.85);
    },
    onBuildingCompleted: (x, z, info) => {
      if (landing.isVisible() || visitingSnapshot) return;
      const isThUpgrade = info?.buildingType === 'TOWN_HALL' && info.isUpgrade;
      if (!isThUpgrade) {
        playSpatialSfx('build_complete', x, z, 0.95);
      }
      if (info?.isUpgrade) {
        const def = BUILDING_DEFINITIONS[info.buildingType];
        spawnWorldPop({
          text: `Lv.${info.newLevel}!`,
          amountText: `Lv.${info.newLevel}!`,
          unitText: def?.displayName,
          iconName: 'upgrade',
          tone: 'upgrade',
          x: info.x,
          y: info.y + 0.35,
          z: info.z,
        });
      }
    },
    onMerchantArriving: (x, z) => {
      if (landing.isVisible() || visitingSnapshot) return;
      const camTarget = renderer.cameraController.target;
      const dx = x - camTarget.x;
      const dz = z - camTarget.z;
      const dist = Math.hypot(dx, dz);
      const pan = Math.max(-0.55, Math.min(0.55, (dx - dz) * 0.05));
      const volume = Math.max(0.46, Math.min(0.92, 0.46 + 0.46 * (1 - Math.min(1, dist / 30))));
      audio.playSfx('wagon_arrive', { volume, pan });
    },
    onMerchantDeparting: (x, z) => {
      if (landing.isVisible() || visitingSnapshot) return;
      const camTarget = renderer.cameraController.target;
      const dx = x - camTarget.x;
      const dz = z - camTarget.z;
      const dist = Math.hypot(dx, dz);
      const pan = Math.max(-0.55, Math.min(0.55, (dx - dz) * 0.05));
      const volume = Math.max(0.44, Math.min(0.90, 0.44 + 0.46 * (1 - Math.min(1, dist / 30))));
      audio.playSfx('wagon_depart', { volume, pan });
    },
  });

  // Continuous path paint & erase brush drags (active only in Paint or Erase path tool mode)
  renderer.cameraController.onBrushDragStart = (clientX, clientY, pointerType) => {
    if (
      !activePathType ||
      (activePathToolMode !== 'paint' && activePathToolMode !== 'erase') ||
      visitingSnapshot ||
      !sync.isOnlineMode ||
      landing.isVisible() ||
      isAnyFullModalOpen() ||
      buildDrawer.isOpen()
    ) {
      return false;
    }
    const picked = renderer.pickPlacementMicroCoord(clientX, clientY);
    const cell: GridCoord | null = picked
      ? { row: picked.microRow, col: picked.microCol }
      : null;
    strokeBaseState = state;
    strokeOps = [];
    strokeVisitedKeys.clear();
    lastStrokeCell = null;
    pendingTouchStart = null;
    strokeTouchStartedAtMs = 0;
    strokeCancelledByMultiTouch = false;

    if (pointerType === 'touch') {
      strokeTouchStartedAtMs = performance.now();
      if (cell) {
        pendingTouchStart = { x: clientX, y: clientY, cell };
      }
      return true;
    }

    if (cell) {
      applyBrushStrokeTo(cell);
    }
    return true;
  };

  renderer.cameraController.onBrushDragMove = (clientX, clientY) => {
    if (!activePathType || !strokeBaseState || strokeCancelledByMultiTouch) return;
    if (pendingTouchStart) {
      const dist = Math.hypot(clientX - pendingTouchStart.x, clientY - pendingTouchStart.y);
      if (dist < 13) return;
      const startCell = pendingTouchStart.cell;
      pendingTouchStart = null;
      applyBrushStrokeTo(startCell);
    }
    const picked = renderer.pickPlacementMicroCoord(clientX, clientY);
    if (!picked) return;
    applyBrushStrokeTo({ row: picked.microRow, col: picked.microCol });
    if (activePathToolMode === 'erase') {
      renderer.setPathHoverGhost(
        state,
        picked.microRow,
        picked.microCol,
        activePathType,
        false,
        false,
        true,
      );
    }
  };

  renderer.cameraController.onBrushDragEnd = () => {
    const pending = pendingTouchStart;
    pendingTouchStart = null;
    const rollbackMultiTouchJitter =
      strokeCancelledByMultiTouch &&
      (strokeOps.length <= 1 ||
        (strokeTouchStartedAtMs > 0 &&
          performance.now() - strokeTouchStartedAtMs < 200 &&
          strokeOps.length <= 2));
    if (pending && !strokeCancelledByMultiTouch && strokeBaseState) {
      applyBrushStrokeTo(pending.cell);
    }
    commitOrCancelActiveBrushStroke(rollbackMultiTouchJitter);
  };

  // Smooth single-finger touch dragging of building ghost preview (desktop uses live cursor follow)
  renderer.cameraController.onPreviewDragStart = (clientX, clientY, pointerType) => {
    if (pointerType !== 'touch') return false;
    if (!placementPreview || landing.isVisible() || visitingSnapshot) return false;
    const isRim = isMacroPlotAlignedBuilding(placementPreview.type);
    const planeY = isRim ? RIM_TERRACE_ELEVATION : 0;
    const hit = renderer.cameraController.screenToPlaneXZ(clientX, clientY, planeY);
    if (!hit) return false;

    const level = activePlacementFootprintLevel();
    const fw = footprintWidthFor(placementPreview.type, placementPreview.rotated, level);
    const fh = footprintHeightFor(placementPreview.type, placementPreview.rotated, level);
    const pad = 1.65;
    const minWX = placementPreview.microCol * CELL_WORLD_SIZE - pad;
    const maxWX = (placementPreview.microCol + fw) * CELL_WORLD_SIZE + pad;
    const minWZ = placementPreview.microRow * CELL_WORLD_SIZE - pad;
    const maxWZ = (placementPreview.microRow + fh) * CELL_WORLD_SIZE + pad;
    const insideGhost =
      hit.x >= minWX && hit.x <= maxWX && hit.z >= minWZ && hit.z <= maxWZ;

    if (!insideGhost) return false;
    previewDragGrabOffset = {
      dRow: hit.z / CELL_WORLD_SIZE - placementPreview.microRow,
      dCol: hit.x / CELL_WORLD_SIZE - placementPreview.microCol,
    };
    return true;
  };

  renderer.cameraController.onPreviewDragMove = (clientX, clientY) => {
    if (!placementPreview || landing.isVisible() || visitingSnapshot) return;
    const isRim = isMacroPlotAlignedBuilding(placementPreview.type);
    const planeY = isRim ? RIM_TERRACE_ELEVATION : 0;
    const hit = renderer.cameraController.screenToPlaneXZ(clientX, clientY, planeY);
    if (!hit) return;

    const cursorRow = hit.z / CELL_WORLD_SIZE;
    const cursorCol = hit.x / CELL_WORLD_SIZE;
    let exactRow: number;
    let exactCol: number;
    let targetRow: number;
    let targetCol: number;
    if (isRim) {
      targetRow = Math.floor(hit.z / PLOT_WORLD_SIZE) * SUBDIVISIONS_PER_PLOT;
      targetCol = Math.floor(hit.x / PLOT_WORLD_SIZE) * SUBDIVISIONS_PER_PLOT;
      exactRow = targetRow;
      exactCol = targetCol;
    } else if (previewDragGrabOffset) {
      exactRow = cursorRow - previewDragGrabOffset.dRow;
      exactCol = cursorCol - previewDragGrabOffset.dCol;
      targetRow = Math.round(exactRow);
      targetCol = Math.round(exactCol);
    } else {
      const level = activePlacementFootprintLevel();
      const fw = footprintWidthFor(placementPreview.type, placementPreview.rotated, level);
      const fh = footprintHeightFor(placementPreview.type, placementPreview.rotated, level);
      exactRow = cursorRow - fh * 0.5;
      exactCol = cursorCol - fw * 0.5;
      targetRow = Math.round(exactRow);
      targetCol = Math.round(exactCol);
    }

    movePlacementPreviewTo(targetRow, targetCol, {
      exactRow,
      exactCol,
      cursorRow,
      cursorCol,
    });
  };

  renderer.cameraController.onPreviewDragEnd = () => {
    previewDragGrabOffset = null;
  };

  renderer.cameraController.onTap = (clientX, clientY, pointerType) => {
    if (
      landing.isVisible() ||
      visitingSnapshot ||
      !sync.isOnlineMode ||
      isAnyFullModalOpen()
    ) {
      return;
    }

    if (placementPreview) {
      if (pointerType !== 'touch') {
        // Desktop cursor-attached placement: snap cleanly to click point,
        // confirm immediately when GREEN, cancel when RED (except relocate-for-upgrade which stays active until placed in a valid spot or cancelled)!
        const didSnap = snapPlacementPreviewToClient(clientX, clientY);
        if (!didSnap || !placementPreview.isValid) {
          if (upgradingMoveTarget) {
            const targetLv = upgradingMoveTarget.targetLevel;
            const fw = footprintWidthFor(
              placementPreview.type,
              placementPreview.rotated,
              targetLv,
            );
            const fh = footprintHeightFor(
              placementPreview.type,
              placementPreview.rotated,
              targetLv,
            );
            audio.playSfx('ui_error');
            hud.showToast(
              `Place Lv.${targetLv} ${BUILDING_DEFINITIONS[placementPreview.type].displayName} (${fw}×${fh}) in an open spot to begin upgrading.`,
              'warn',
            );
            return;
          }
          audio.playSfx('ui_tap');
          clearPlacementModes();
          return;
        }
        handleConfirmPlacement();
        return;
      }

      // Touch (no hover cursor): tapping terrain positions the ghost before tapping Place
      const didSnap = snapPlacementPreviewToClient(clientX, clientY);
      if (didSnap) return;
      const picked = renderer.pickPlacementMicroCoord(
        clientX,
        clientY,
        placementPreview.type,
      );
      if (!picked) return;
      const level = activePlacementFootprintLevel();
      const fw = footprintWidthFor(placementPreview.type, placementPreview.rotated, level);
      const fh = footprintHeightFor(placementPreview.type, placementPreview.rotated, level);
      const targetRow = isMacroPlotAlignedBuilding(placementPreview.type)
        ? picked.microRow
        : picked.microRow - Math.floor(fh / 2);
      const targetCol = isMacroPlotAlignedBuilding(placementPreview.type)
        ? picked.microCol
        : picked.microCol - Math.floor(fw / 2);

      movePlacementPreviewTo(targetRow, targetCol, {
        cursorRow: picked.microRow,
        cursorCol: picked.microCol,
      });
      return;
    }

    if (activePathType) {
      if (activePathToolMode === 'erase') {
        const picked = renderer.pickPlacementMicroCoord(clientX, clientY);
        if (!picked) return;
        const existing = getResolvedPathAt(state, picked.microRow, picked.microCol);
        if (!existing) return;
        const ok = dispatchTownAction(
          {
            type: 'REMOVE_TILE_ITEM',
            microRow: existing.anchorRow,
            microCol: existing.anchorCol,
          },
          { silentSuccessToast: true },
        );
        if (ok && lastHoverClient) hoverDirty = true;
        return;
      }

      const chainable = isDirectionalChainPathType(activePathType);
      const def = PATH_DEFINITIONS[activePathType];

      // Priority 1: Direct tap on one of the <= 4 directional extension arrows
      if (chainable && pathAnchorCoord) {
        const arrow = renderer.pickDirectionalArrowAtClientPoint(clientX, clientY, pointerType);
        if (arrow) {
          const ok = dispatchTownAction(
            {
              type: 'PLACE_TILE_ITEM',
              microRow: arrow.row,
              microCol: arrow.col,
              pathType: activePathType,
            },
            { silentSuccessToast: true },
          );
          if (ok) {
            pathAnchorCoord = { row: arrow.row, col: arrow.col };
            hoveredDirectionalArrow = null;
            renderer.setPathHoverGhost(null, 0, 0, null);
            if (!canAffordTownCost(state, def.cost)) {
              hud.showToast(`Out of resources for more ${def.displayName}s.`, 'info');
              clearPlacementModes();
            } else {
              syncDirectionalPathOverlay();
            }
            if (lastHoverClient) hoverDirty = true;
          }
          return;
        }
      }

      // Priority 2: Ground cell tap (branch off existing tile, upgrade Dirt->Cobble, or place on open grass)
      const picked = renderer.pickPlacementMicroCoord(clientX, clientY);
      if (!picked) return;
      const isRoad2x2 = isTwoByTwoPathType(activePathType);
      const targetCoord = isRoad2x2
        ? snapRoadCoord(picked.microRow, picked.microCol)
        : { row: picked.microRow, col: picked.microCol };
      const resolvedExisting = getResolvedPathAt(state, picked.microRow, picked.microCol);
      const existing = resolvedExisting?.type;

      if (canBranchPathFromTile(activePathType, existing)) {
        pathAnchorCoord = resolvedExisting
          ? { row: resolvedExisting.anchorRow, col: resolvedExisting.anchorCol }
          : targetCoord;
        hoveredDirectionalArrow = null;
        renderer.setPathHoverGhost(null, 0, 0, null);
        syncDirectionalPathOverlay();
        if (lastHoverClient) hoverDirty = true;
        return;
      }

      const ok = dispatchTownAction(
        {
          type: 'PLACE_TILE_ITEM',
          microRow: targetCoord.row,
          microCol: targetCoord.col,
          pathType: activePathType,
          rotated: isTwoByOnePathType(activePathType) ? activePathRotated : undefined,
        },
        { silentSuccessToast: chainable },
      );
      if (ok) {
        if (chainable) {
          pathAnchorCoord = { row: targetCoord.row, col: targetCoord.col };
        }
        hoveredDirectionalArrow = null;
        renderer.setPathHoverGhost(null, 0, 0, null);
        if (!canAffordTownCost(state, def.cost)) {
          hud.showToast(`Out of resources for more ${def.displayName}s.`, 'info');
          clearPlacementModes();
        } else {
          syncDirectionalPathOverlay();
        }
        if (lastHoverClient) hoverDirty = true;
      }
      return;
    }

    if (seedPickerModal.isOpen()) {
      seedPickerModal.hide();
      return;
    }

    if (upgradeModal.isOpen()) {
      upgradeModal.hide();
      return;
    }

    if (selectedTarget && inspector.isOpen) {
      audio.playSfx('ui_close');
      clearSelection();
      return;
    }

    // On open grass or walkable road (checked before the 30px near-miss touch building magnet),
    // tapping directly on a villager greets them immediately without a nearby building's magnet stealing the tap.
    const directPick = renderer.pickWorldAtClientPoint(clientX, clientY, 'mouse');
    const directIsOpenOrRoad =
      !directPick ||
      directPick.kind === 'grass' ||
      (directPick.kind === 'path' &&
        (() => {
          const pk = getPathAt(state, directPick.microRow, directPick.microCol);
          return (
            pk === 'DIRT_PATH' ||
            pk === 'COBBLE_PATH' ||
            pk === 'WOOD_GATE' ||
            pk === 'STONE_GATE' ||
            pk === 'STONE_ARCH_GATE'
          );
        })());
    if (directIsOpenOrRoad && !visitingSnapshot && sync.isOnlineMode) {
      const greetRadiusPx =
        directPick?.kind === 'path' ? 28 : pointerType === 'touch' ? 34 : 30;
      const greeted = renderer.tryTapGreetVillager(clientX, clientY, greetRadiusPx);
      if (greeted) {
        if (greeted.isTourGuide) {
          hud.expandTourGuideCard();
        }
        playSpatialSfx(
          'villager_greet',
          greeted.worldX,
          greeted.worldZ,
          0.52,
          greeted.pitchMultiplier,
        );
        openVillagerMiniCard(greeted.villagerId, { alreadyGreeted: true });
        return;
      }
    }

    const pick =
      pointerType === 'mouse'
        ? directPick
        : renderer.pickWorldAtClientPoint(clientX, clientY, pointerType);
    if (!pick || pick.kind === 'grass') {
      renderer.clearVillagerTapGreeting();
      closeVillagerInspection(true);
      clearSelection();
      return;
    }
    renderer.clearVillagerTapGreeting();
    closeVillagerInspection(true);
    if (pick.kind === 'nature_find') {
      const find = (state.natureFinds ?? []).find((f) => f.id === pick.findId);
      if (!find) return;
      const spec = NATURE_FIND_SPECS[find.kind];
      const worldPos = renderer.getNatureFindWorldPos(find.id);
      const prevAmt = spec.isSeed
        ? getSeedCount(state.seedPouch, spec.yieldItem as SeedItemId)
        : getItemCount(state.inventory, spec.yieldItem as StorableItemId);
      const ok = dispatchTownAction(
        { type: 'COLLECT_NATURE_FIND', findId: find.id },
        { silentSuccessToast: true },
      );
      if (ok) {
        const nextAmt = spec.isSeed
          ? getSeedCount(state.seedPouch, spec.yieldItem as SeedItemId)
          : getItemCount(state.inventory, spec.yieldItem as StorableItemId);
        const gained = Math.max(1, nextAmt - prevAmt);
        const fx = worldPos?.x ?? (find.microCol + 0.5) * CELL_WORLD_SIZE;
        const fy = worldPos?.y ?? 0;
        const fz = worldPos?.z ?? (find.microRow + 0.5) * CELL_WORLD_SIZE;
        spawnItemPop(spec.yieldItem, gained, fx, fy + 0.55, fz);
        renderer.triggerNatureFindCollectBurst(fx, fy, fz, spec.yieldItem);
        hoverDirty = true;
      }
      return;
    }
    switch (pick.kind) {
      case 'building':
      case 'tree':
      case 'obstacle':
      case 'pond':
      case 'rim_plot':
      case 'path':
      case 'merchant':
        selectTarget(pick);
        return;
      default:
        clearSelection();
        return;
    }
  };

  let lastHoverClient: { x: number; y: number } | null = null;
  let hoverDirty = false;
  let lastWorldHoverHasTarget = false;
  let currentCanvasCursor: 'grab' | 'pointer' | 'crosshair' | 'grabbing' = 'grab';

  function setCanvasCursor(mode: 'grab' | 'pointer' | 'crosshair' | 'grabbing'): void {
    if (currentCanvasCursor === mode) return;
    currentCanvasCursor = mode;
    canvas.classList.toggle('cursor-pointer', mode === 'pointer');
    canvas.classList.toggle('cursor-crosshair', mode === 'crosshair');
    canvas.classList.toggle('cursor-grabbing', mode === 'grabbing');
  }

  let lastHoveredVillagerAttr = '';
  function setHoveredVillagerAttr(villagerId: string | null): void {
    const next = villagerId ?? '';
    if (next === lastHoveredVillagerAttr) return;
    lastHoveredVillagerAttr = next;
    if (next) {
      canvas.dataset.hoveredVillager = next;
    } else {
      delete canvas.dataset.hoveredVillager;
    }
  }

  function clearHoverFeedback(resetCursor = true): void {
    lastWorldHoverHasTarget = false;
    setHoveredVillagerAttr(null);
    renderer.clearVillagerCursorHover();
    renderer.setHoverHighlight(null);
    renderer.setPathCursor(null);
    renderer.setPathHoverGhost(null, 0, 0, null);
    if (hoveredDirectionalArrow) {
      hoveredDirectionalArrow = null;
      renderer.setDirectionalHoveredArrow(null);
    }
    if (resetCursor) setCanvasCursor('grab');
  }

  function refreshHoverFeedback(): void {
    hoverDirty = false;
    if (
      !lastHoverClient ||
      landing.isVisible() ||
      !sync.isOnlineMode ||
      isAnyFullModalOpen() ||
      buildDrawer.isOpen() ||
      seedPickerModal.isOpen() ||
      upgradeModal.isOpen() ||
      hud.isFoodPopoverOpen()
    ) {
      clearHoverFeedback(!renderer.cameraController.isActivelyDragging);
      return;
    }

    if (renderer.cameraController.isActivelyDragging) {
      clearHoverFeedback(false);
      setCanvasCursor(strokeBaseState ? 'crosshair' : 'grabbing');
      return;
    }

    if (renderer.cameraController.isWheelPanning) {
      if (placementPreview && !visitingSnapshot) {
        renderer.clearVillagerCursorHover();
        snapPlacementPreviewToClient(lastHoverClient.x, lastHoverClient.y);
        setCanvasCursor(placementPreview.isValid ? 'pointer' : 'crosshair');
        return;
      }
      clearHoverFeedback(false);
      return;
    }

    const { x, y } = lastHoverClient;

    if (activePathType && !visitingSnapshot) {
      lastWorldHoverHasTarget = false;
      renderer.clearVillagerCursorHover();
      renderer.setHoverHighlight(null);
      renderer.setPathCursor(null);

      if (activePathToolMode === 'erase') {
        if (hoveredDirectionalArrow) {
          hoveredDirectionalArrow = null;
          renderer.setDirectionalHoveredArrow(null);
        }
        const picked = renderer.pickPlacementMicroCoord(x, y);
        if (!picked) {
          renderer.setPathHoverGhost(null, 0, 0, null);
          setCanvasCursor('crosshair');
          return;
        }
        renderer.setPathHoverGhost(
          state,
          picked.microRow,
          picked.microCol,
          activePathType,
          false,
          false,
          true,
        );
        setCanvasCursor('crosshair');
        return;
      }

      const chainable = isDirectionalChainPathType(activePathType);
      const arrow =
        activePathToolMode === 'tap' && chainable && pathAnchorCoord
          ? renderer.pickDirectionalArrowAtClientPoint(x, y, 'mouse')
          : null;
      if (arrow) {
        hoveredDirectionalArrow = arrow;
        renderer.setDirectionalHoveredArrow(arrow);
        renderer.setPathHoverGhost(
          state,
          arrow.row,
          arrow.col,
          activePathType,
          false,
          activePathRotated,
          false,
        );
        setCanvasCursor('pointer');
        return;
      }

      if (hoveredDirectionalArrow) {
        hoveredDirectionalArrow = null;
        renderer.setDirectionalHoveredArrow(null);
      }

      const picked = renderer.pickPlacementMicroCoord(x, y);
      if (!picked) {
        renderer.setPathHoverGhost(null, 0, 0, null);
        setCanvasCursor('crosshair');
        return;
      }
      const existing = getPathAt(state, picked.microRow, picked.microCol);
      const isBranch =
        activePathToolMode === 'tap' && canBranchPathFromTile(activePathType, existing);
      renderer.setPathHoverGhost(
        state,
        picked.microRow,
        picked.microCol,
        activePathType,
        isBranch,
        activePathRotated,
        false,
      );
      setCanvasCursor(isBranch ? 'pointer' : 'crosshair');
      return;
    }

    renderer.setPathCursor(null);
    renderer.setPathHoverGhost(null, 0, 0, null);

    if (placementPreview && !visitingSnapshot) {
      lastWorldHoverHasTarget = false;
      setHoveredVillagerAttr(null);
      renderer.clearVillagerCursorHover();
      renderer.setHoverHighlight(null);
      snapPlacementPreviewToClient(x, y);
      setCanvasCursor(placementPreview.isValid ? 'pointer' : 'crosshair');
      return;
    }

    const readOnly = visitingSnapshot !== null;
    const hoveredVillagerId = renderer.updateVillagerCursorHover(x, y);
    const pick = renderer.pickWorldAtClientPoint(x, y, 'mouse');
    if (!pick || pick.kind === 'grass') {
      lastWorldHoverHasTarget = false;
      setHoveredVillagerAttr(hoveredVillagerId);
      renderer.setHoverHighlight(null);
      setCanvasCursor(hoveredVillagerId !== null ? 'pointer' : 'grab');
      return;
    }

    setHoveredVillagerAttr(null);
    lastWorldHoverHasTarget = !readOnly;
    renderer.setHoverHighlight(pick);
    setCanvasCursor(!readOnly || hoveredVillagerId !== null ? 'pointer' : 'grab');
  }

  renderer.cameraController.onPointerHover = (clientX, clientY) => {
    lastHoverClient = { x: clientX, y: clientY };
    lastWindowPointer = { x: clientX, y: clientY };
    if (
      placementPreview &&
      !visitingSnapshot &&
      !landing.isVisible() &&
      sync.isOnlineMode &&
      !isAnyFullModalOpen() &&
      !buildDrawer.isOpen() &&
      !renderer.cameraController.isActivelyDragging
    ) {
      snapPlacementPreviewToClient(clientX, clientY);
      setCanvasCursor(placementPreview.isValid ? 'pointer' : 'crosshair');
    }
    hoverDirty = true;
  };

  window.addEventListener(
    'pointermove',
    (e) => {
      if (e.pointerType === 'touch') return;
      lastWindowPointer = { x: e.clientX, y: e.clientY };
    },
    { passive: true },
  );

  renderer.cameraController.onPointerLeave = () => {
    lastHoverClient = null;
    hoverDirty = false;
    clearHoverFeedback();
  };

  renderer.cameraController.onDragStateChange = (dragging) => {
    if (dragging) {
      clearHoverFeedback(false);
      setCanvasCursor(strokeBaseState ? 'crosshair' : 'grabbing');
    } else {
      setCanvasCursor(
        activePathType && (activePathToolMode === 'paint' || activePathToolMode === 'erase')
          ? 'crosshair'
          : 'grab',
      );
      if (lastHoverClient) hoverDirty = true;
    }
  };

  renderer.cameraController.onWheelPanStateChange = (panning) => {
    if (panning) {
      clearHoverFeedback(false);
    } else if (lastHoverClient) {
      hoverDirty = true;
    }
  };

  // Boot orchestration: wait for boot assets + stored session restore together under the brief loading screen
  // so returning players land straight in their town with zero wilderness flash and a hard timeout failsafe.
  async function finishBootAndEnter(): Promise<void> {
    const stored = sync.getStoredSessionSummary();
    const prepareLivingShowcase = async (): Promise<void> => {
      setLoadingState(82, 'Preparing frontier village…');
      await renderer
        .ensureStateAssetsLoaded(state, { maxWaitMs: 2_500 })
        .catch(() => undefined);
      renderer.syncTownState(displayedState(), { forceRebuild: true });
      for (let i = 0; i < 6; i += 1) {
        renderer.wildlife.update(0.2, i * 0.2);
        renderer.pondWater.update(0.2);
      }
      showcaseDriftSec = 0;
      renderer.applyCameraPreset('hero', true);
      hud.hide();
    };

    try {
      if (!stored) {
        await bootAssetsPromise;
        await prepareLivingShowcase();
        landing.setState({ mode: 'title' });
        landing.show();
        return;
      }

      const restorePromise = sync.tryRestoreStoredSession().then(
        (town) => ({ ok: true as const, town }),
        (err) => ({ ok: false as const, err }),
      );
      const [, restoreOutcome] = await Promise.all([bootAssetsPromise, restorePromise]);

      if (!restoreOutcome.ok) {
        await prepareLivingShowcase();
        const msg =
          restoreOutcome.err instanceof ApiClientError
            ? restoreOutcome.err.message
            : 'Unable to connect to Trade Frontier server.';
        landing.setState({
          mode: 'offline_retry',
          account: stored.account,
          errorMessage: msg,
        });
        landing.show();
        return;
      }

      if (!restoreOutcome.town) {
        await prepareLivingShowcase();
        landing.setState({ mode: 'title' });
        landing.show();
        return;
      }

      setLoadingState(90, 'Opening your town…');
      await renderer
        .ensureStateAssetsLoaded(restoreOutcome.town.state, { maxWaitMs: 3_500 })
        .catch(() => undefined);
      enterLiveTown(restoreOutcome.town.state);
    } finally {
      hideLoadingScreen();
      void renderer.streamHigherTierAssetsInBackground();
    }
  }

  hud.hide();
  void finishBootAndEnter();

  window.addEventListener('resize', () => {
    syncViewportSize();
    if (!inspector.isDesktopFloatingMode()) {
      inspector.clearDesktopPosition();
    }
    if (selectedTarget && inspector.isOpen) {
      hud.setInspectorOpen(!inspector.isDesktopFloatingMode());
      syncDesktopInspectorPosition(true);
    }
  });
  window.visualViewport?.addEventListener('resize', syncVisualViewport);
  window.visualViewport?.addEventListener('scroll', syncVisualViewport);
  window.addEventListener('orientationchange', () => {
    setTimeout(() => syncViewportSize(), 80);
  });
  // Simplified Desktop Keyboard Actions:
  // - `B`: toggle Build Drawer open / closed
  // - `Escape`: close topmost open overlay/view, or open Settings if already on the clean town view
  const isEditableFocus = (target: EventTarget | null): boolean => {
    const el = target as HTMLElement | null;
    if (!el) return false;
    const tag = el.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
  };

  function toggleBuildDrawerShortcut(): void {
    if (visitingSnapshot || !sync.isOnlineMode) return;
    if (buildDrawer.isOpen()) {
      buildDrawer.hide();
      return;
    }
    clearPlacementModes();
    clearSelection();
    clearHoverFeedback();
    hideAllSecondaryModals();
    hud.closeFoodPopover();
    audio.playSfx('ui_open');
    buildDrawer.open(state);
    hud.setBuildDrawerOpen(true);
  }

  /** Closes the topmost active overlay/mode/popover/selection. Returns true if something was closed. */
  function dismissTopmostOverlay(): boolean {
    if (seedPickerModal.isOpen()) {
      seedPickerModal.hide();
      return true;
    }
    if (upgradeModal.isOpen()) {
      upgradeModal.hide();
      return true;
    }
    if (devModal?.isOpen()) {
      devModal.hide();
      return true;
    }
    if (feedbackModal?.isOpen()) {
      if (!feedbackModal.isBusy()) feedbackModal.hide();
      return true;
    }
    if (settingsModal?.isOpen()) {
      if (!settingsModal.isBusy()) settingsModal.hide();
      return true;
    }
    if (inventoryModal?.isOpen()) {
      inventoryModal.hide();
      return true;
    }
    if (exchangeModal?.isOpen()) {
      exchangeModal.hide();
      return true;
    }
    if (buildDrawer.isOpen()) {
      buildDrawer.hide();
      return true;
    }
    if (placementPreview || activePathType) {
      audio.playSfx('ui_tap');
      clearPlacementModes();
      return true;
    }
    if (hud.isFoodPopoverOpen()) {
      audio.playSfx('ui_close');
      hud.closeFoodPopover();
      return true;
    }
    if (selectedTarget) {
      audio.playSfx('ui_close');
      clearSelection();
      return true;
    }
    return false;
  }

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (e.repeat) return;
      if (dismissTopmostOverlay()) {
        e.preventDefault();
        return;
      }
      if (landing.handleEscape()) {
        e.preventDefault();
        return;
      }
      if (visitingSnapshot !== null) {
        e.preventDefault();
        exitVisitingMode(true);
        return;
      }
      if (!landing.isVisible() && sync.isOnlineMode) {
        e.preventDefault();
        openSettings();
      }
      return;
    }

    if (
      e.repeat ||
      isEditableFocus(e.target) ||
      e.ctrlKey ||
      e.metaKey ||
      e.altKey ||
      landing.isVisible() ||
      !sync.isOnlineMode ||
      visitingSnapshot ||
      isAnyFullModalOpen()
    ) {
      return;
    }

    if (e.code === 'KeyB' || e.key === 'b' || e.key === 'B') {
      e.preventDefault();
      toggleBuildDrawerShortcut();
    } else if (e.code === 'KeyR' || e.key === 'r' || e.key === 'R') {
      if (placementPreview) {
        e.preventDefault();
        handleRotatePlacement();
      } else if (activePathType) {
        e.preventDefault();
        handleRotatePathMode();
      }
    } else if (e.code === 'KeyI' || e.key === 'i' || e.key === 'I') {
      e.preventDefault();
      openInventory('all');
    } else if (e.code === 'KeyM' || e.key === 'm' || e.key === 'M') {
      e.preventDefault();
      openTravelingCart();
    }
  });

  // Android hardware / gesture Back button bridge (invoked by MainActivity OnBackPressedCallback)
  let lastBackExitPromptMs = 0;
  (window as unknown as { __tfHandleAndroidBack?: () => boolean }).__tfHandleAndroidBack =
    (): boolean => {
      if (dismissTopmostOverlay()) {
        lastBackExitPromptMs = 0;
        return true;
      }
      if (visitingSnapshot !== null) {
        lastBackExitPromptMs = 0;
        exitVisitingMode(true);
        return true;
      }
      if (!landing.isVisible() && sync.isOnlineMode) {
        const now = performance.now();
        if (now - lastBackExitPromptMs < 2200) {
          lastBackExitPromptMs = 0;
          return false;
        }
        lastBackExitPromptMs = now;
        hud.showToast('Press Back again to exit', 'info');
        return true;
      }
      return false;
    };

  // Automatic web version check on tab reopen: detects newly deployed builds on tf.senkrov.com
  // and reloads cleanly after any queued action finishes committing.
  const versionChecker = new LiveVersionChecker({
    onUpdateDetected: async () => {
      showLoadingScreen('New update available — reloading…', 100);
      await sync.waitForIdleQueue(2_000);
      window.location.reload();
    },
  });

  // Android App Shortcuts Router (`barter` | `cart` | `bag`)
  function consumeInitialWindowShortcut(): void {
    const win = window as unknown as { __tfPendingShortcut?: unknown };
    const action = parseShortcutAction(win.__tfPendingShortcut);
    if (action) {
      delete win.__tfPendingShortcut;
      pendingShortcutAction = action;
    }
  }

  function executeShortcutAction(action: AndroidShortcutAction): void {
    if (!sync.isOnlineMode || landing.isVisible()) {
      pendingShortcutAction = action;
      return;
    }
    if (visitingSnapshot) {
      exitVisitingMode(false);
    }
    if (action === 'barter') {
      openExchange(getTownHallLevel(state) >= 2 ? 'global' : 'mayors');
    } else if (action === 'cart') {
      openTravelingCart();
    } else if (action === 'bag') {
      openInventory('all');
    }
  }

  function flushPendingShortcutAction(): void {
    const action = pendingShortcutAction;
    if (!action || !sync.isOnlineMode || landing.isVisible()) return;
    pendingShortcutAction = null;
    executeShortcutAction(action);
  }

  consumeInitialWindowShortcut();
  window.addEventListener('tradefrontier:shortcut', (e) => {
    const detail = (e as CustomEvent<{ readonly action?: unknown }>).detail;
    const win = window as unknown as { __tfPendingShortcut?: unknown };
    const action = parseShortcutAction(detail?.action ?? win.__tfPendingShortcut);
    if (win.__tfPendingShortcut !== undefined) {
      delete win.__tfPendingShortcut;
    }
    if (!action) return;
    executeShortcutAction(action);
  });

  // Authoritative foreground catch-up, opt-in Android reminders & multi-device sync listeners
  const scheduleRemindersOnPause = () => {
    if (!isAndroidLocalNotificationsSupported()) return;
    if (!sync.isOnlineMode || !settings.notificationsEnabled) return;
    const reminders = computeHomesteadReminders(state, Date.now());
    void scheduleAndroidReminders(reminders);
  };

  let lastResumeCatchUpMs = 0;
  const syncOnForeground = (reason: 'resume' | 'focus' | 'online' = 'resume') => {
    if (reason === 'resume') {
      void cancelAndroidReminders();
    }
    void versionChecker.checkForUpdate(reason);
    renderer.qualityController.notifyTransientLoad();
    if (visitingSnapshot || !sync.isOnlineMode) return;
    sync.ensureRealtimeConnected();
    const nowMs = Date.now();
    if (nowMs - lastResumeCatchUpMs < 250) return;
    lastResumeCatchUpMs = nowMs;
    void sync.syncNow(false);
  };

  window.addEventListener('pageshow', (e) => {
    if (e.persisted) syncOnForeground('resume');
  });
  window.addEventListener('focus', () => syncOnForeground('focus'));
  window.addEventListener('online', () => {
    void versionChecker.checkForUpdate('online');
    if (sync.isOnlineMode) {
      sync.ensureRealtimeConnected();
      void sync.syncNow(true);
    }
  });
  window.addEventListener('tradefrontier:pause', () => scheduleRemindersOnPause());
  window.addEventListener('tradefrontier:resume', () => syncOnForeground('resume'));
  document.addEventListener('resume', () => syncOnForeground('resume'));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      versionChecker.notifyHidden();
      scheduleRemindersOnPause();
    } else if (document.visibilityState === 'visible') {
      syncOnForeground('resume');
    }
  });

  // Main real-time loop: 1Hz server-calibrated simulation tick + HD native / Eco 60fps 3D render & world bubbles
  let lastTimestamp = performance.now();
  let simAccumSec = 0;
  let renderAccumSec = 0;
  let activeDialogueTypewriter: DialogueTypewriterState | null = null;
  const prefersReducedMotion = (): boolean =>
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const tick = (now: number) => {
    const dt = Math.min(0.1, Math.max(0.001, (now - lastTimestamp) / 1000));
    lastTimestamp = now;

    // Advance local core simulation smoothly using authoritative server clock offset when signed in
    simAccumSec += dt;
    if (simAccumSec >= 1.0) {
      simAccumSec -= 1.0;
      if (sync.isOnlineMode && !strokeBaseState) {
        const prevTickState = state;
        const authNowMs = sync.getAuthoritativeNowMs();
        const pausedWaterFarmIds =
          (
            renderer as unknown as {
              getDistractedWaterFarmIds?: () => ReadonlySet<string>;
            }
          ).getDistractedWaterFarmIds?.() ??
          (
            renderer.villagers as unknown as {
              getDistractedWaterFarmIds?: () => ReadonlySet<string>;
            }
          ).getDistractedWaterFarmIds?.();
        const tickRes = applyElapsedTrueTime(state, authNowMs, {
          clockSource: 'Server Clock',
          isNtpSynced: true,
          simulateVirtualHaulers: true,
          autoCompleteArrivedClearing: false,
          pausedHaulerStorageIds: renderer.getDistractedHaulerStorageIds(),
          ...(pausedWaterFarmIds ? { pausedWaterFarmIds } : {}),
        });
        if (!tickRes.ok) {
          requestAnimationFrame(tick);
          return;
        }
        state = tickRes.newState;
        if (!visitingSnapshot) {
          const layoutChanged = !hasSameVisualLayout(prevTickState, state);
          renderer.syncTownState(state);
          if (
            placementPreview &&
            (layoutChanged ||
              canAffordTownCost(prevTickState, placementPreview.cost) !==
                canAffordTownCost(state, placementPreview.cost))
          ) {
            revalidateActivePlacementPreview();
          }
          if (
            activePathType &&
            (layoutChanged ||
              canAffordTownCost(prevTickState, PATH_DEFINITIONS[activePathType].cost) !==
                canAffordTownCost(state, PATH_DEFINITIONS[activePathType].cost))
          ) {
            syncDirectionalPathOverlay();
          }
          if (
            tickRes.ok &&
            tickRes.haulerDropoffs &&
            tickRes.haulerDropoffs.length > 0 &&
            !tickRes.offlineReport
          ) {
            for (const drop of tickRes.haulerDropoffs) {
              const sb = getBuildingById(state, drop.storageId);
              if (!sb) continue;
              const wx = (sb.microCol + buildingFootprintWidth(sb) * 0.5) * CELL_WORLD_SIZE;
              const wz = (sb.microRow + buildingFootprintHeight(sb) * 0.5) * CELL_WORLD_SIZE;
              const entries = Object.entries(drop.items).filter(
                ([, qty]) => (qty ?? 0) > 0,
              ) as [StorableItemId, number][];
              if (entries.length > 0) {
                const [firstItem, firstQty] = entries[0]!;
                spawnItemPop(firstItem, firstQty, wx, 2.0, wz);
                renderer.triggerBuildingCollectPulse(sb.id, firstItem);
                playSpatialSfx('collect', wx, wz, 0.62);
              }
            }
          }
          announceTownHallUpgradeIfIncreased(prevTickState, state);
          announceDawnMerchantArrivalIfNew(state);
          syncAllUi();
          if (layoutChanged && lastHoverClient && !renderer.cameraController.isWheelPanning) {
            hoverDirty = true;
          }
        }
      }
    }

    // Drift-free refresh-rate-aware Eco 60 FPS frame-pacing guard:
    // - Never drops vsyncs on native 60Hz displays (2.8ms jitter tolerance + phase remainder carry)
    // - Cleanly halves 120Hz ProMotion / S26 Ultra panels to a steady 60 FPS in Eco mode
    renderAccumSec += dt;
    let renderDt: number;
    const maxFps = renderer.graphicsProfile.maxFps;
    if (maxFps > 0) {
      const targetInterval = 1 / maxFps;
      if (renderAccumSec + 0.0028 < targetInterval) {
        requestAnimationFrame(tick);
        return;
      }
      renderDt = Math.min(0.1, renderAccumSec);
      renderAccumSec = Math.min(
        targetInterval * 0.5,
        Math.max(0, renderAccumSec - targetInterval),
      );
    } else {
      renderDt = Math.min(0.1, renderAccumSec);
      renderAccumSec = 0;
    }

    const viewSt = displayedState();
    const canHoverVillagers =
      !landing.isVisible() &&
      sync.isOnlineMode &&
      !isAnyFullModalOpen() &&
      !buildDrawer.isOpen() &&
      !seedPickerModal.isOpen() &&
      !upgradeModal.isOpen() &&
      !hud.isFoodPopoverOpen() &&
      placementPreview === null &&
      activePathType === null &&
      !renderer.cameraController.isActivelyDragging &&
      !renderer.cameraController.isWheelPanning;

    if (
      hoverDirty ||
      (lastHoverClient &&
        placementPreview !== null &&
        renderer.cameraController.isWheelPanning)
    ) {
      refreshHoverFeedback();
    } else if (canHoverVillagers) {
      const hoveredVillagerId = lastHoverClient
        ? renderer.updateVillagerCursorHover(lastHoverClient.x, lastHoverClient.y)
        : (renderer.clearVillagerCursorHover(), null);
      setCanvasCursor(
        hoveredVillagerId !== null || lastWorldHoverHasTarget ? 'pointer' : 'grab',
      );
    } else if (!canHoverVillagers) {
      renderer.clearVillagerCursorHover();
    }

    // Gentle cinematic camera drift & sunlit breathing clock over the Living Showcase Homestead
    let renderClockSeconds = viewSt.worldClockSeconds;
    if (landing.isVisible() && !sync.isOnlineMode) {
      if (!prefersReducedMotion() && !isAnyFullModalOpen()) {
        showcaseDriftSec += renderDt;
        const heroSpec = renderer.cameraController.getPresetSpec('hero');
        const orbitX = heroSpec.targetX + Math.sin(showcaseDriftSec * 0.14) * 2.4;
        const orbitZ = heroSpec.targetZ + Math.sin(showcaseDriftSec * 0.28) * 1.35;
        const baseZoom = landing.getMode() === 'title' ? 11.8 : 10.6;
        const driftZoom = baseZoom + Math.sin(showcaseDriftSec * 0.11) * 0.3;
        renderer.cameraController.setViewWorld(
          orbitX,
          heroSpec.targetY,
          orbitZ,
          driftZoom,
          false,
        );
      }
      // Subtle warm golden-daytime light breath (stays strictly within sunlit morning/afternoon)
      renderClockSeconds =
        viewSt.worldClockSeconds + Math.sin(showcaseDriftSec * 0.04) * 90;
    }

    // Smooth 60fps zero-GC camera follow target tracking (auto-cancels cleanly on manual pan/pinch/modal)
    if (followedVillagerId) {
      if (isAnyFullModalOpen() || landing.isVisible() || visitingSnapshot) {
        closeVillagerInspection(true);
      } else {
        const followPos = renderer.getVillagerWorldPosition(followedVillagerId);
        if (followPos) {
          renderer.cameraController.setFollowTarget(followPos.x, followPos.y + 0.6, followPos.z);
        } else {
          followedVillagerId = null;
          renderer.cameraController.cancelFollow(false);
        }
      }
    }

    const clockSnap = renderer.renderFrame(renderDt, renderClockSeconds, viewSt.dayNumber);

    // Refresh open Villager Mini-Card and Residents Popover tab at ~3Hz
    villagerUiRefreshAccum += renderDt;
    if (villagerUiRefreshAccum >= 0.32) {
      villagerUiRefreshAccum = 0;
      if (inspectedVillagerId) {
        if (isAnyFullModalOpen() || landing.isVisible() || visitingSnapshot) {
          closeVillagerInspection(true);
        } else {
          const sum = renderer.getVillagerLiveSummary(inspectedVillagerId);
          if (sum) {
            hud.updateVillagerCard(sum, null, followedVillagerId === inspectedVillagerId);
          } else {
            closeVillagerInspection(true);
          }
        }
      }
      if (hud.isVillagersPopoverOpen()) {
        hud.refreshLiveVillagerUi();
      }
    }
    const hoverGreetPos = renderer.consumeVillagerGreetAudioPos();
    if (hoverGreetPos && !visitingSnapshot && sync.isOnlineMode) {
      playSpatialSfx(
        'villager_greet',
        hoverGreetPos.worldX,
        hoverGreetPos.worldZ,
        0.44,
        hoverGreetPos.pitchMultiplier,
      );
    }
    syncDesktopInspectorPosition(false);
    const camTarget = renderer.cameraController.target;
    audio.setSpatialContext(
      computeAmbientSpatialContext(
        camTarget.x,
        camTarget.z,
        renderer.cameraController.zoom,
        viewSt.ponds,
        computeMapMicroBounds(viewSt),
      ),
    );
    audio.update(
      renderDt,
      clockSnap.phase,
      renderer.cameraController.zoom,
      viewSt.ponds.length > 0,
    );

    // Project jitter-free unified 2-tone world statuses, villager dialogue & transient +X pops
    if (!landing.isVisible() && sync.isOnlineMode) {
      const pips: FloatingPip[] = [];
      const suppressActionBadges =
        visitingSnapshot !== null || placementPreview !== null || activePathType !== null;
      const bottomSafeY = Math.max(120, hud.getBottomDockTop() - 8);

      if (!suppressActionBadges) {
        const selectedBuildingId =
          selectedTarget?.kind === 'building' ? selectedTarget.buildingId : null;
        const actionBubbles = collectWorldActionBubbles(viewSt, now, false, {
          selectedBuildingId,
          rooftopHeights: renderer.getBuildingRooftopHeights(),
        });

        const inspectorSafeLeft =
          inspector.occludedRightEdge > 0 ? inspector.occludedRightEdge + 14 : 0;
        const topSafeRects = hud.getTopSafeRects();
        const topLeftSafeX = topSafeRects.topLeft ? topSafeRects.topLeft.right + 10 : 0;
        const topLeftSafeY = topSafeRects.topLeft ? topSafeRects.topLeft.bottom + 8 : 0;
        const topRightSafeX = topSafeRects.topRight
          ? topSafeRects.topRight.left - 10
          : window.innerWidth;
        const topRightSafeY = topSafeRects.topRight ? topSafeRects.topRight.bottom + 8 : 0;
        const topRightDevX = topSafeRects.topRightDev
          ? topSafeRects.topRightDev.left - 10
          : window.innerWidth;
        const topRightDevY = topSafeRects.topRightDev ? topSafeRects.topRightDev.bottom + 8 : 0;
        const heroBlend = Math.max(
          0,
          Math.min(1, (renderer.cameraController.zoom - 17) / 4),
        );
        const isInsideSafeViewport = (px: number, py: number): boolean => {
          if (px < inspectorSafeLeft || py > bottomSafeY) return false;
          if (topLeftSafeX > 0 && px < topLeftSafeX && py < topLeftSafeY) return false;
          if (topRightSafeY > 0 && px > topRightSafeX && py < topRightSafeY) return false;
          if (topRightDevY > 0 && px > topRightDevX && py < topRightDevY) return false;
          if (px < 22 || px > window.innerWidth - 22 || py < 24) return false;
          return true;
        };

        interface ProjectedActionPip {
          readonly priority: number;
          readonly pip: Omit<FloatingPip, 'x' | 'y' | 'zIndex'>;
          x: number;
          y: number;
        }
        const projected: ProjectedActionPip[] = [];

        for (const wb of actionBubbles) {
          if (
            wb.buildingId &&
            (wb.buildingId === movingBuildingId ||
              wb.buildingId === placementPreview?.swapBuildingId)
          ) {
            continue;
          }
          const p = renderer.cameraController.projectWorldToScreen(
            wb.worldX,
            wb.worldY,
            wb.worldZ,
          );
          if (!p.visible) continue;
          let projY = p.y;
          // Continuous close-zoom rooftop blend (zoom 17..21) — zero snap across 20x!
          if (heroBlend > 0 && projY < 34) {
            const baseP = renderer.cameraController.projectWorldToScreen(
              wb.worldX,
              0.25,
              wb.worldZ,
            );
            if (baseP.visible && baseP.y >= 54 && baseP.y <= bottomSafeY + 72) {
              const footBlend =
                Math.max(0, Math.min(1, (baseP.y - 54) / 18)) *
                Math.max(0, Math.min(1, (bottomSafeY + 72 - baseP.y) / 24));
              projY = projY + (34 - projY) * (heroBlend * footBlend);
            }
          }
          if (!isInsideSafeViewport(p.x, projY)) continue;

          const selectTargetObj = {
            buildingId: wb.buildingId,
            row: wb.row,
            col: wb.col,
          };

          if (wb.kind === 'constructing') {
            const builderArrived = wb.workerArrived !== false;
            const rawRem = wb.remainingSeconds ?? 0;
            const rem = rawRem > 0 ? Math.max(1, Math.round(rawRem)) : 0;
            const ratio = builderArrived ? Math.max(0, Math.min(1, wb.progressRatio ?? 0)) : 0;
            const label = wb.isUpgrade ? 'Upgrading' : 'Building';
            const timeLabel = builderArrived ? formatCountdownSeconds(rem) : 'En route';
            projected.push({
              priority: 1,
              x: p.x,
              y: projY,
              pip: {
                id: wb.id,
                text: '',
                kind: 'constructing',
                selectTarget: selectTargetObj,
                labelText: timeLabel,
                progressRatio: ratio,
                ariaLabel: builderArrived
                  ? `${label}, ${timeLabel} left`
                  : `${label}, builder en route`,
                title: builderArrived
                  ? `${label} — ${timeLabel} remaining`
                  : `${label} — Builder en route`,
                html: builderArrived
                  ? `<button type="button" class="world-bubble construct-bubble tone-timer"><span class="construct-bubble-top"><svg class="construct-ring" viewBox="0 0 20 20" aria-hidden="true"><circle class="construct-ring-bg" cx="10" cy="10" r="7.5"/><circle class="construct-ring-fg" cx="10" cy="10" r="7.5"/></svg><span class="construct-time" data-pip-label></span></span><span class="world-prog-track" aria-hidden="true"><span class="world-prog-fill"></span></span></button>`
                  : `<button type="button" class="world-bubble construct-bubble tone-timer is-enroute"><span class="construct-bubble-top">${icon('villager')}<span class="construct-time" data-pip-label></span></span><span class="world-prog-track" aria-hidden="true"><span class="world-prog-fill"></span></span></button>`,
              },
            });
          } else if (wb.kind === 'collect' && wb.resourceType) {
            const resType = wb.resourceType;
            const amt = Math.max(1, wb.storedAmount ?? 1);
            const tier = wb.collectTier ?? (wb.isFull ? 'full' : 'ready');
            const itemLabel = ITEM_DEFINITIONS[resType].displayName;
            const pctLabel = wb.isFull
              ? '100% Full'
              : `${Math.round((wb.fillRatio ?? 0.5) * 100)}%`;
            projected.push({
              priority: 2,
              x: p.x,
              y: projY,
              pip: {
                id: wb.id,
                text: '',
                kind: 'collect',
                labelText: fmtNum(amt),
                ariaLabel: `Collect ${fmtNum(amt)} ${itemLabel} (${pctLabel})`,
                title: `Collect +${fmtNum(amt)} ${itemLabel} (${pctLabel})`,
                collectTarget: {
                  buildingId: wb.buildingId,
                  row: wb.row,
                  col: wb.col,
                  resourceType: resType,
                  amount: amt,
                  collectTier: tier,
                  isFull: Boolean(wb.isFull),
                  worldX: wb.worldX,
                  worldY: wb.worldY,
                  worldZ: wb.worldZ,
                },
                html: `<button type="button" class="world-bubble world-2tone-bubble collect-bubble tone-${tier}"><span class="w2t-icon">${icon(itemIconFor(resType))}</span><span class="w2t-right"><span class="w2t-pill" data-pip-label></span></span></button>`,
              },
            });
          } else if (wb.kind === 'paused') {
            const reason = wb.pauseReason ?? (wb.isSlowHungry ? 'hungry_slow' : 'hungry_stopped');
            let html: string;
            if (reason === 'food_cap') {
              html = `<button type="button" class="world-bubble world-2tone-bubble paused-bubble tone-urgent" aria-label="Storage full" title="Paused — Storage full"><span class="w2t-icon">${icon('bag')}</span><span class="w2t-right"><span class="w2t-pill">CAP</span></span></button>`;
            } else if (reason === 'hungry_slow') {
              html = `<button type="button" class="world-bubble world-2tone-bubble paused-bubble tone-urgent" aria-label="Farm Plot Wheat at 50% emergency speed" title="0 Town Food — Farm Plot Wheat at 50% emergency speed"><span class="w2t-icon">${icon('hungry')}</span><span class="w2t-right"><span class="w2t-pill">50%</span></span></button>`;
            } else {
              html = `<button type="button" class="world-bubble world-2tone-bubble paused-bubble tone-hungry" aria-label="Paused, 0 Town Food" title="Paused — 0 Town Food (feed cooked dishes in Inventory)"><span class="w2t-icon">${icon('hungry')}</span><span class="w2t-right"><span class="w2t-pill">0</span></span></button>`;
            }
            projected.push({
              priority: 3,
              x: p.x,
              y: projY,
              pip: {
                id: wb.id,
                text: '',
                kind: 'paused',
                selectTarget: selectTargetObj,
                html,
              },
            });
          } else if (wb.kind === 'unassigned') {
            const actionable = Boolean(wb.hasIdleWorkers);
            projected.push({
              priority: 4,
              x: p.x,
              y: projY,
              pip: {
                id: wb.id,
                text: '',
                kind: 'unassigned',
                assignWorkerTarget: actionable
                  ? {
                      buildingId: wb.buildingId,
                      row: wb.row,
                      col: wb.col,
                      worldX: wb.worldX,
                      worldY: wb.worldY,
                      worldZ: wb.worldZ,
                    }
                  : undefined,
                selectTarget: actionable ? undefined : selectTargetObj,
                html: `<button type="button" class="world-bubble world-2tone-bubble unassigned-bubble tone-worker ${actionable ? 'is-actionable' : 'is-muted'}" aria-label="${actionable ? 'Needs worker, tap to assign' : 'Unstaffed'}" title="${actionable ? 'Needs worker — tap to assign' : 'Unstaffed (no idle villagers)'}"><span class="w2t-icon">${icon('villager')}</span>${actionable ? '<span class="w2t-right"><span class="w2t-pill">+</span></span>' : ''}</button>`,
              },
            });
          } else if (wb.kind === 'plantable') {
            const openBeds = Math.max(1, wb.openBeds ?? 1);
            projected.push({
              priority: 4,
              x: p.x,
              y: projY,
              pip: {
                id: wb.id,
                text: '',
                kind: 'plantable',
                labelText: `+${openBeds}`,
                ariaLabel: `Plant seeds (${openBeds} empty bed${openBeds === 1 ? '' : 's'})`,
                title: `${openBeds} empty crop bed${openBeds === 1 ? '' : 's'} — tap to plant seeds`,
                plantTarget: {
                  buildingId: wb.buildingId,
                  row: wb.row,
                  col: wb.col,
                  bedIndex: wb.firstEmptyBedIndex ?? 0,
                },
                html: `<button type="button" class="world-bubble world-2tone-bubble sprout-bubble tone-sprout"><span class="w2t-icon">${icon('seed')}</span><span class="w2t-right"><span class="w2t-pill" data-pip-label></span></span></button>`,
              },
            });
          }
        }

        // Project floating progress bars above EVERY active tree-chopping, obstacle-clearing & pond-filling job
        const clearingTargets = renderer.getClearingProgressTargets(viewSt);
        for (const ct of clearingTargets) {
          const p = renderer.projectWorldToScreen(ct.worldX, ct.worldY, ct.worldZ);
          if (!p.visible) continue;
          if (!isInsideSafeViewport(p.x, p.y)) continue;

          const toneClass = ct.kind === 'POND' ? 'tone-pond' : 'tone-amber';
          const icoName = !ct.workerArrived
            ? 'villager'
            : ct.kind === 'POND'
              ? 'shovel'
              : ct.kind === 'OBSTACLE'
                ? 'hammer'
                : 'axe';
          const rawClearRem = ct.remainingSeconds;
          const clearRem = rawClearRem > 0 ? Math.max(1, Math.round(rawClearRem)) : 0;
          const timeText = ct.workerArrived
            ? formatCountdownSeconds(clearRem)
            : 'En route';
          const ratio = ct.workerArrived ? Math.max(0, Math.min(1, ct.progress)) : 0;
          projected.push({
            priority: 1,
            x: p.x,
            y: p.y,
            pip: {
              id: `clearing_${ct.kind.toLowerCase()}_${ct.id}`,
              text: '',
              kind: 'clearing',
              labelText: timeText,
              progressRatio: ratio,
              ariaLabel: ct.workerArrived ? `${ct.label}, ${timeText} remaining` : `${ct.label}, villager en route`,
              html: `<div class="world-bubble clearing-pill tone-timer ${toneClass} ${ct.workerArrived ? '' : 'is-enroute'}"><span class="clearing-pill-top">${icon(icoName)}<span class="clearing-pill-time" data-pip-label></span></span><span class="world-prog-track" aria-hidden="true"><span class="world-prog-fill"></span></span></div>`,
            },
          });
        }

        // Single calm world bubble over the Seed Wagon once parked & unclaimed barters remain
        if (
          viewSt.travelingMerchant &&
          selectedTarget?.kind !== 'merchant' &&
          renderer.isMerchantParked()
        ) {
          const unclaimed = viewSt.travelingMerchant.offers.filter((o) => !o.claimed).length;
          const mAnchor = unclaimed > 0 ? renderer.getMerchantWorldAnchor() : null;
          if (mAnchor) {
            const mp = renderer.projectWorldToScreen(mAnchor.x, mAnchor.y, mAnchor.z);
            if (mp.visible && isInsideSafeViewport(mp.x, mp.y)) {
              projected.push({
                priority: 1,
                x: mp.x,
                y: mp.y,
                pip: {
                  id: `merchant_${viewSt.travelingMerchant.visitDayNumber}`,
                  text: '',
                  kind: 'merchant',
                  selectTarget: { merchant: true },
                  labelText: String(unclaimed),
                  ariaLabel: `Seed Wagon, ${unclaimed} seed bundles available`,
                  title: `Seed Wagon — ${unclaimed} seed bundle${unclaimed === 1 ? '' : 's'} available`,
                  html: `<button type="button" class="world-bubble world-2tone-bubble merchant-bubble tone-ready"><span class="w2t-icon">${icon('cart')}</span><span class="w2t-right"><span class="w2t-pill merchant-bubble-count" data-pip-label></span></span></button>`,
                },
              });
            }
          }
        }

        // Prevent close-zoom clutter with a smooth C^1 quadratic separation curve (zero snap!)
        const minSep = 34;
        const accepted: ProjectedActionPip[] = [];
        projected.sort(
          (a, b) => a.priority - b.priority || a.y - b.y || a.pip.id.localeCompare(b.pip.id),
        );
        for (const cand of projected) {
          let eclipsed = false;
          for (const prev of accepted) {
            const dx = cand.x - prev.x;
            const dy = cand.y - prev.y;
            const distSq = dx * dx + dy * dy;
            if (cand.priority === 4 && distSq < 26 * 26) {
              eclipsed = true;
              break;
            }
            if (distSq < minSep * minSep) {
              const dist = Math.sqrt(distSq);
              const t = 1 - dist / minSep;
              cand.y = Math.max(26, cand.y - 14 * t * t);
            }
          }
          if (!eclipsed && isInsideSafeViewport(cand.x, cand.y)) {
            accepted.push(cand);
          }
        }

        // Sort front-to-back by projected Y so foreground buildings paint naturally above back rows
        accepted.sort((a, b) => a.y - b.y || a.pip.id.localeCompare(b.pip.id));
        for (let idx = 0; idx < accepted.length; idx += 1) {
          const item = accepted[idx]!;
          pips.push({
            ...item.pip,
            x: item.x,
            y: item.y,
            zIndex: 10 + idx,
          });
        }
      }

      // Step top-left Frontier Guide dialogue typewriter smoothly on the render clock
      hud.stepTourGuideTypewriter(renderDt, prefersReducedMotion());

      // Contextual cursor-reactive villager speech dialogue card (floats above world badges)
      let showedDialogue = false;
      let activeDialogueVillagerId: string | null = null;
      if (!isAnyFullModalOpen() && !buildDrawer.isOpen() && !placementPreview && !activePathType) {
        const dialogue = renderer.getActiveVillagerDialogue();
        if (dialogue && !(inspectedVillagerId === dialogue.villagerId && hud.isVillagerCardOpen())) {
          activeDialogueVillagerId = dialogue.villagerId;
          const dialogueKey = `${dialogue.villagerId}|${dialogue.lineIndex}|${dialogue.mood}|${dialogue.speakerName}|${dialogue.speakerTitle}|${dialogue.traitLabel}|${dialogue.text}`;
          const instant = prefersReducedMotion();
          if (!activeDialogueTypewriter || activeDialogueTypewriter.key !== dialogueKey) {
            activeDialogueTypewriter = createDialogueTypewriter(dialogueKey, dialogue.text, instant);
          } else {
            stepDialogueTypewriter(activeDialogueTypewriter, renderDt, instant);
          }
          showedDialogue = true;
          const dp = renderer.cameraController.projectWorldToScreen(
            dialogue.worldX,
            dialogue.worldY,
            dialogue.worldZ,
          );
          if (
            dp.visible &&
            dp.x >= 28 &&
            dp.x <= window.innerWidth - 28 &&
            dp.y >= 32 &&
            dp.y <= bottomSafeY + 12
          ) {
            const clampedX = Math.max(128, Math.min(window.innerWidth - 128, dp.x));
            const speakerHeaderHtml = dialogue.speakerName
              ? `<span class="vdlg-identity"><span class="vdlg-name">${escapePopHtml(dialogue.speakerName)}</span><span class="vdlg-dot" aria-hidden="true">·</span><span class="vdlg-title">${escapePopHtml(dialogue.speakerTitle)}</span></span>`
              : `<span class="vdlg-identity"><span class="vdlg-title">${escapePopHtml(dialogue.speakerTitle)}</span></span>`;
            const traitPillHtml = dialogue.traitLabel
              ? `<span class="vdlg-trait">${escapePopHtml(dialogue.traitLabel)}</span>`
              : '';
            const intentLineHtml = dialogue.intentLabel
              ? `<span class="vdlg-intent">${escapePopHtml(dialogue.intentLabel)}</span>`
              : '';
            pips.push({
              id: `villager_chat_${dialogue.villagerId}`,
              text: `${dialogue.speakerName ? `${dialogue.speakerName} · ` : ''}${dialogue.speakerTitle}: ${dialogue.text}`,
              kind: 'dialogue',
              x: clampedX,
              y: Math.max(46, dp.y),
              zIndex: 45,
              html: `<div class="world-bubble villager-dialogue-bubble mood-${escapePopHtml(dialogue.mood)}"><span class="vdlg-role">${speakerHeaderHtml}${traitPillHtml}</span><span class="vdlg-text"><span class="vdlg-typed" data-vdlg-typed></span><span class="vdlg-untyped" data-vdlg-untyped></span></span>${intentLineHtml}</div>`,
              typewriterText: {
                typed: activeDialogueTypewriter.typed,
                untyped: activeDialogueTypewriter.untyped,
              },
            });
          }
        }

        // Subtle text-free ambient chat bubbles showing villager-on-villager conversations
        const chatCues = renderer.getActiveVillagerChatCues();
        for (let i = 0; i < chatCues.length; i += 1) {
          const cue = chatCues[i]!;
          if (
            activeDialogueVillagerId &&
            (cue.villagerId === activeDialogueVillagerId ||
              cue.partnerId === activeDialogueVillagerId)
          ) {
            continue;
          }
          const cp = renderer.cameraController.projectWorldToScreen(
            cue.worldX,
            cue.worldY,
            cue.worldZ,
          );
          if (
            !cp.visible ||
            cp.x < 24 ||
            cp.x > window.innerWidth - 24 ||
            cp.y < 28 ||
            cp.y > bottomSafeY + 6
          ) {
            continue;
          }
          pips.push({
            id: `villager_cue_${cue.villagerId}`,
            text: '',
            kind: 'chat_cue',
            x: cp.x,
            y: cp.y,
            zIndex: 18,
            html: `<div class="world-bubble villager-chat-cue cue-${cue.kind}" data-cue-turn="${escapePopHtml(cue.turnKey)}" aria-hidden="true">${renderChatCueGlyphHtml(cue.kind)}</div>`,
          });
        }
      }
      if (!showedDialogue) {
        activeDialogueTypewriter = null;
      }

      for (let i = transientPops.length - 1; i >= 0; i -= 1) {
        const pop = transientPops[i]!;
        pop.age += renderDt;
        pop.y += renderDt * 0.65;
        if (pop.age >= 2.1) {
          transientPops.splice(i, 1);
          continue;
        }
        const p = renderer.cameraController.projectWorldToScreen(pop.x, pop.y, pop.z);
        if (p.visible) {
          pips.push({
            id: pop.id,
            text: pop.text,
            html: pop.html,
            kind: 'pop',
            x: p.x,
            y: p.y,
            zIndex: 40,
          });
        }
      }

      hud.updateFloatingPips(pips);
    }

    requestAnimationFrame(tick);
  };

  requestAnimationFrame(tick);
}

void bootstrap();
