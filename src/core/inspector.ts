/**
 * Trade Frontier v1.0 — Pure Inspector Previews & Meadow Landing Helpers.
 * Zero Three.js / DOM imports.
 */

import {
  ALL_PATH_TYPES,
  BUILDING_DEFINITIONS,
  GROUND_OBSTACLE_SPECS,
  MAX_TOWN_HALL_LEVEL,
  PATH_DEFINITIONS,
  POND_FISHING_UNLOCK_TH_LEVEL,
  POND_MAX_FISH,
  POND_SIZE_SPECS,
  STARTING_PANTRY_RATIONS,
  SUBDIVISIONS_PER_PLOT,
  TOWN_HALL_START_COL,
  TOWN_HALL_START_ROW,
  TOWN_HALL_UPGRADE_COSTS,
  TREE_STAGE_SPECS,
  barnInventorySlotBonusForLevel,
  buildCostFor,
  getBuildingCapIncreasesAtTownHall,
  haulerCarryUnitsForBuilding,
  inferPondSize,
  isLivestockBuildingType,
  isRawProducerType,
  isStorageBuildingType,
  isWorkshopBuildingType,
  maxWorkersForBuildingLevel,
  pondFillRationCost,
  residentCapacityForBuilding,
  rimOutputPerHourForLevel,
  storageMaterialBonusForBuilding,
  townHallBaseMaterialCapsForLevel,
  upgradeCostForTypeAndLevel,
  upgradeTimeSecondsFor,
} from './constants';
import {
  computeMapMicroBounds,
  footprintHeightFor,
  footprintWidthFor,
} from './coords';
import { EXCHANGE_UNLOCK_TH_LEVEL } from './exchange';
import {
  farmMaxWaterForLevel,
  farmPlotBedCountForLevel,
  farmPlotFootprintSizeForLevel,
  farmPlotYieldPerBedForLevel,
} from './farming';
import {
  ALL_SEED_IDS,
  ITEM_DEFINITIONS,
  SEED_DEFINITIONS,
  getItemCount,
  isItemUnlockedForTownHall,
  rpgInventorySlotCapForTownHall,
} from './items';
import {
  ALL_LIVESTOCK_SPECIES,
  LIVESTOCK_SPECS,
  herdCountForPenLevel,
  livestockPenFootprintSizeForLevel,
  primaryYieldPerCycleForLevel,
} from './livestock';
import { grassSizeForLevel } from './mapGenerator';
import {
  getBuildingAtMicro,
  getGroundObstacleAtMicro,
  getPathAt,
  getPondAtMicro,
  getWildTreeAtMicro,
} from './pathfinding';
import {
  ALL_WORKSHOP_RECIPE_IDS,
  WORKSHOP_RECIPES,
  artisanBatchMultiplierForLevel,
  getRecipesForWorkshop,
  loomRefineryBatchForLevel,
  sawmillRefineryBatchForLevel,
  stonemasonRefineryBatchForLevel,
  workshopQueueCapacityForLevel,
  type WorkshopBuildingType,
} from './recipes';
import {
  buildingMaxLocalUnits,
  buildingStoredUnits,
  calculateAvailableWorkers,
  canAffordTownCost,
  findExpandedOriginForBuilding,
  getTownHallLevel,
  isBuildingStorageFull,
} from './simulation';
import type {
  BuildingType,
  GroundObstacle,
  GroundObstacleKind,
  NaturalPond,
  PlacedBuilding,
  PondSize,
  TownCost,
  TownState,
  TreeGrowthStage,
  WildTree,
} from './types';

export interface UpgradeStatDelta {
  readonly label: string;
  readonly from: string;
  readonly to: string;
}

export type UpgradeUnlockTagCategory =
  | 'building'
  | 'cap'
  | 'feature'
  | 'decor'
  | 'level';

export interface UpgradeUnlockTag {
  readonly category: UpgradeUnlockTagCategory;
  readonly label: string;
}

export type UpgradeBlockReason =
  | 'UNDER_CONSTRUCTION'
  | 'MAX_LEVEL'
  | 'TOWN_HALL_LEVEL_REQUIRED'
  | 'INSUFFICIENT_VILLAGERS'
  | 'NO_IDLE_VILLAGERS'
  | 'EXPANSION_NEEDS_SPACE'
  | 'INSUFFICIENT_RESOURCES';

export interface NextTownHallUnlocksSummary {
  readonly nextTownHallLevel: number | null;
  readonly buildings: string[];
  readonly seedsAndLivestock: string[];
  readonly recipesAndFeatures: string[];
  readonly bagSlotsDelta: string | null;
}

export interface UpgradePreview {
  readonly currentLevel: number;
  readonly targetLevel: number;
  readonly cost: TownCost | null;
  readonly durationSeconds: number;
  readonly canAfford: boolean;
  readonly blockReason: UpgradeBlockReason | null;
  readonly blockMessage: string | null;
  readonly statDeltas: readonly UpgradeStatDelta[];
  readonly unlockNote: string | null;
  readonly unlockTags?: readonly UpgradeUnlockTag[];
}

export interface CottageInspectorSummary {
  readonly residents: number;
  readonly nextLevelResidents: number | null;
}

export interface ClearingDispatchPreview {
  readonly isClearing: boolean;
  readonly availableWorkers: number;
  readonly rationCost: number;
  readonly canAffordRations: boolean;
  readonly canDispatch: boolean;
  readonly disabledReason: string | null;
}

export interface WildTreeInspectorData extends ClearingDispatchPreview {
  readonly treeId: string;
  readonly stage: TreeGrowthStage;
  readonly woodYield: number;
  readonly chopSeconds: number;
}

export interface GroundObstacleInspectorData extends ClearingDispatchPreview {
  readonly obstacleId: string;
  readonly kind: GroundObstacleKind;
  readonly yieldItem: 'WOOD' | 'STONE';
  readonly yieldAmount: number;
  readonly clearSeconds: number;
}

export interface PondInspectorData extends ClearingDispatchPreview {
  readonly pondId: string;
  readonly size: PondSize;
  readonly displayName: string;
  readonly cellCount: number;
  readonly fillDurationSeconds: number;
  readonly fishAvailable: number;
  readonly maxFish: number;
  readonly canFish: boolean;
  readonly fishDisabledReason: string | null;
}

function fmt(n: number): string {
  return Math.floor(n).toLocaleString('en-US');
}

function buildStatDeltas(
  type: BuildingType,
  curLv: number,
  nextLv: number,
): UpgradeStatDelta[] {
  const deltas: UpgradeStatDelta[] = [];
  if (type === 'TOWN_HALL') {
    const g1 = grassSizeForLevel(curLv);
    const g2 = grassSizeForLevel(nextLv);
    if (g2 > g1) deltas.push({ label: 'Meadow Size', from: `${g1}×${g1}`, to: `${g2}×${g2}` });
    const c1 = townHallBaseMaterialCapsForLevel(curLv);
    const c2 = townHallBaseMaterialCapsForLevel(nextLv);
    deltas.push({
      label: 'Wood / Stone Cap',
      from: `${fmt(c1.WOOD)} / ${fmt(c1.STONE)}`,
      to: `${fmt(c2.WOOD)} / ${fmt(c2.STONE)}`,
    });
    deltas.push({
      label: 'Wheat Cap',
      from: fmt(c1.WHEAT),
      to: fmt(c2.WHEAT),
    });
    if (nextLv >= 2 && c2.MILLED_LUMBER > (curLv >= 2 ? c1.MILLED_LUMBER : 0)) {
      deltas.push({
        label: 'Lumber Cap',
        from: curLv >= 2 ? fmt(c1.MILLED_LUMBER) : '0',
        to: fmt(c2.MILLED_LUMBER),
      });
    }
    if (nextLv >= 3 && c2.WOOL > (curLv >= 3 ? c1.WOOL : 0)) {
      deltas.push({
        label: 'Wool Cap',
        from: curLv >= 3 ? fmt(c1.WOOL) : '0',
        to: fmt(c2.WOOL),
      });
    }
    if (nextLv >= 4) {
      deltas.push({
        label: 'Cut Stone / Cloth Cap',
        from: curLv >= 4 ? `${fmt(c1.CUT_STONE)} / ${fmt(c1.WOVEN_CLOTH)}` : '0 / 0',
        to: `${fmt(c2.CUT_STONE)} / ${fmt(c2.WOVEN_CLOTH)}`,
      });
    }
    const s1 = rpgInventorySlotCapForTownHall(curLv);
    const s2 = rpgInventorySlotCapForTownHall(nextLv);
    if (s2 > s1) {
      deltas.push({
        label: 'Inventory Bag',
        from: `${s1} Slots`,
        to: `${s2} Slots`,
      });
    }
    return deltas;
  }

  if (type === 'COTTAGE') {
    deltas.push({
      label: 'Residents',
      from: `${residentCapacityForBuilding('COTTAGE', curLv)}`,
      to: `${residentCapacityForBuilding('COTTAGE', nextLv)}`,
    });
    return deltas;
  }

  if (type === 'FARM_PLOT') {
    const b1 = farmPlotBedCountForLevel(curLv);
    const b2 = farmPlotBedCountForLevel(nextLv);
    if (b2 > b1) deltas.push({ label: 'Crop Beds', from: `${b1}`, to: `${b2}` });
    const f1 = farmPlotFootprintSizeForLevel(curLv);
    const f2 = farmPlotFootprintSizeForLevel(nextLv);
    if (f2 > f1) deltas.push({ label: 'Field Size', from: `${f1}×${f1}`, to: `${f2}×${f2}` });
    const wat1 = farmMaxWaterForLevel(curLv);
    const wat2 = farmMaxWaterForLevel(nextLv);
    if (wat2 > wat1) deltas.push({ label: 'Water Supply', from: `${wat1}`, to: `${wat2}` });
    const y1 = farmPlotYieldPerBedForLevel(curLv, 'SEED_WHEAT');
    const y2 = farmPlotYieldPerBedForLevel(nextLv, 'SEED_WHEAT');
    if (y2 > y1) deltas.push({ label: 'Yield / Bed', from: `${y1}`, to: `${y2}` });
    const w1 = maxWorkersForBuildingLevel(type, curLv);
    const w2 = maxWorkersForBuildingLevel(type, nextLv);
    if (w2 > w1) deltas.push({ label: 'Workers', from: `${w1}`, to: `${w2} (+50% speed)` });
    return deltas;
  }

  if (isRawProducerType(type)) {
    deltas.push({
      label: 'Output / hr',
      from: `${fmt(rimOutputPerHourForLevel(curLv))}/h`,
      to: `${fmt(rimOutputPerHourForLevel(nextLv))}/h`,
    });
    const w1 = maxWorkersForBuildingLevel(type, curLv);
    const w2 = maxWorkersForBuildingLevel(type, nextLv);
    if (w2 > w1) deltas.push({ label: 'Workers', from: `${w1}`, to: `${w2} (+50% speed)` });
    return deltas;
  }

  if (isStorageBuildingType(type)) {
    const b1 = storageMaterialBonusForBuilding(type, curLv);
    const b2 = storageMaterialBonusForBuilding(type, nextLv);
    if (type === 'WOOD_STORAGE') {
      deltas.push({
        label: 'Wood Cap',
        from: `+${fmt(b1.WOOD ?? 0)}`,
        to: `+${fmt(b2.WOOD ?? 0)}`,
      });
      deltas.push({
        label: 'Lumber Cap',
        from: `+${fmt(b1.MILLED_LUMBER ?? 0)}`,
        to: `+${fmt(b2.MILLED_LUMBER ?? 0)}`,
      });
    } else if (type === 'STONE_STORAGE') {
      deltas.push({
        label: 'Stone Cap',
        from: `+${fmt(b1.STONE ?? 0)}`,
        to: `+${fmt(b2.STONE ?? 0)}`,
      });
      deltas.push({
        label: 'Cut Stone Cap',
        from: `+${fmt(b1.CUT_STONE ?? 0)}`,
        to: `+${fmt(b2.CUT_STONE ?? 0)}`,
      });
    } else {
      deltas.push({
        label: 'Wheat Cap',
        from: `+${fmt(b1.WHEAT ?? 0)}`,
        to: `+${fmt(b2.WHEAT ?? 0)}`,
      });
      deltas.push({
        label: 'Wool / Cloth Cap',
        from: `+${fmt(b1.WOOL ?? 0)} / +${fmt(b1.WOVEN_CLOTH ?? 0)}`,
        to: `+${fmt(b2.WOOL ?? 0)} / +${fmt(b2.WOVEN_CLOTH ?? 0)}`,
      });
      const bag1 = barnInventorySlotBonusForLevel(curLv);
      const bag2 = barnInventorySlotBonusForLevel(nextLv);
      if (bag2 > bag1) {
        deltas.push({
          label: 'Bag Slots',
          from: `+${bag1}`,
          to: `+${bag2}`,
        });
      }
    }
    deltas.push({
      label: 'Hauler Carry',
      from: `${fmt(haulerCarryUnitsForBuilding(type, curLv))}`,
      to: `${fmt(haulerCarryUnitsForBuilding(type, nextLv))}`,
    });
    return deltas;
  }

  if (isLivestockBuildingType(type)) {
    const species = BUILDING_DEFINITIONS[type].blueprint.livestockSpecies!;
    const spec = LIVESTOCK_SPECS[species];
    const h1 = herdCountForPenLevel(curLv);
    const h2 = herdCountForPenLevel(nextLv);
    if (h2 > h1) deltas.push({ label: 'Herd Size', from: `${h1}`, to: `${h2}` });
    const f1 = livestockPenFootprintSizeForLevel(curLv);
    const f2 = livestockPenFootprintSizeForLevel(nextLv);
    if (f2 > f1) deltas.push({ label: 'Pen Size', from: `${f1}×${f1}`, to: `${f2}×${f2}` });
    const cyclesHr = 3600 / spec.cycleSeconds;
    const r1 = Math.round(primaryYieldPerCycleForLevel(species, curLv) * cyclesHr);
    const r2 = Math.round(primaryYieldPerCycleForLevel(species, nextLv) * cyclesHr);
    if (r2 > r1) {
      deltas.push({
        label: `${ITEM_DEFINITIONS[spec.primaryYieldItem].displayName} / hr`,
        from: `${r1}/h`,
        to: `${r2}/h`,
      });
    }
    return deltas;
  }

  if (isWorkshopBuildingType(type)) {
    const q1 = workshopQueueCapacityForLevel(curLv);
    const q2 = workshopQueueCapacityForLevel(nextLv);
    if (q2 > q1) deltas.push({ label: 'Queue Slots', from: `${q1}`, to: `${q2}` });
    if (type === 'SAWMILL') {
      deltas.push({
        label: 'Lumber / 3m',
        from: `${sawmillRefineryBatchForLevel(curLv) * 3}`,
        to: `${sawmillRefineryBatchForLevel(nextLv) * 3}`,
      });
    } else if (type === 'STONEMASON') {
      deltas.push({
        label: 'Cut Stone / 3m',
        from: `${stonemasonRefineryBatchForLevel(curLv) * 3}`,
        to: `${stonemasonRefineryBatchForLevel(nextLv) * 3}`,
      });
    } else if (type === 'LOOM') {
      deltas.push({
        label: 'Cloth / 5m',
        from: `${loomRefineryBatchForLevel(curLv)}`,
        to: `${loomRefineryBatchForLevel(nextLv)}`,
      });
    } else {
      const m1 = artisanBatchMultiplierForLevel(curLv);
      const m2 = artisanBatchMultiplierForLevel(nextLv);
      if (m2 > m1) deltas.push({ label: 'Craft Batch', from: `${m1}×`, to: `${m2}×` });
    }
    return deltas;
  }

  return deltas;
}

export function describeNextTownHallUnlocks(
  currentThLevel: number,
): NextTownHallUnlocksSummary {
  const curTh = Math.max(1, Math.floor(currentThLevel));
  if (curTh >= MAX_TOWN_HALL_LEVEL) {
    return {
      nextTownHallLevel: null,
      buildings: [],
      seedsAndLivestock: [],
      recipesAndFeatures: [],
      bagSlotsDelta: null,
    };
  }

  const nextTh = curTh + 1;
  const buildings: string[] = [];
  const caps = getBuildingCapIncreasesAtTownHall(nextTh);
  for (const c of caps) {
    if (c.isNewUnlock) {
      buildings.push(BUILDING_DEFINITIONS[c.type].displayName);
    }
  }
  for (const p of ALL_PATH_TYPES) {
    if (PATH_DEFINITIONS[p].unlockTownHallLevel === nextTh) {
      buildings.push(PATH_DEFINITIONS[p].displayName);
    }
  }
  for (const c of caps) {
    if (!c.isNewUnlock) {
      buildings.push(`+${c.delta} ${BUILDING_DEFINITIONS[c.type].displayName}`);
    }
  }

  const seedsAndLivestock: string[] = [];
  for (const sid of ALL_SEED_IDS) {
    const sdef = SEED_DEFINITIONS[sid];
    if (sdef.unlockTownHallLevel === nextTh) {
      seedsAndLivestock.push(
        `${sdef.displayName} (${ITEM_DEFINITIONS[sdef.cropId].displayName})`,
      );
    }
  }
  for (const sp of ALL_LIVESTOCK_SPECIES) {
    const lspec = LIVESTOCK_SPECS[sp];
    if (lspec.unlockTownHallLevel === nextTh) {
      seedsAndLivestock.push(lspec.displayName);
    }
  }

  const recipesAndFeatures: string[] = [];
  if (nextTh === EXCHANGE_UNLOCK_TH_LEVEL) {
    recipesAndFeatures.push('Barter Exchange');
  }
  if (nextTh === POND_FISHING_UNLOCK_TH_LEVEL) {
    recipesAndFeatures.push('Pond Fishing');
  }
  const seenRecipeOutputs = new Set<string>();
  for (const rid of ALL_WORKSHOP_RECIPE_IDS) {
    const r = WORKSHOP_RECIPES[rid];
    if (r.unlockTownHallLevel === nextTh) {
      const outName = ITEM_DEFINITIONS[r.outputItem].displayName;
      if (!seenRecipeOutputs.has(outName)) {
        seenRecipeOutputs.add(outName);
        recipesAndFeatures.push(outName);
      }
    }
  }
  const g1 = grassSizeForLevel(curTh);
  const g2 = grassSizeForLevel(nextTh);
  if (g2 > g1) {
    recipesAndFeatures.push(`${g2}×${g2} Frontier Meadow`);
  }
  recipesAndFeatures.push(`Max Building Level Lv.${nextTh}`);

  const prevSlots = rpgInventorySlotCapForTownHall(curTh);
  const nextSlots = rpgInventorySlotCapForTownHall(nextTh);
  const slotGain = nextSlots - prevSlots;
  const bagSlotsDelta =
    slotGain > 0
      ? `+${slotGain} Bag Slot${slotGain === 1 ? '' : 's'} (${prevSlots} → ${nextSlots})`
      : null;

  return {
    nextTownHallLevel: nextTh,
    buildings,
    seedsAndLivestock,
    recipesAndFeatures,
    bagSlotsDelta,
  };
}

export function describeBuildingUpgrade(
  state: TownState,
  building: PlacedBuilding,
): UpgradePreview {
  const def = BUILDING_DEFINITIONS[building.type];
  const curLv = building.level;
  const targetLv = Math.min(def.maxLevel, curLv + 1);
  if (curLv >= def.maxLevel) {
    return {
      currentLevel: curLv,
      targetLevel: curLv,
      cost: null,
      durationSeconds: 0,
      canAfford: false,
      blockReason: 'MAX_LEVEL',
      blockMessage: 'Maximum level reached.',
      statDeltas: [],
      unlockNote: null,
    };
  }

  const cost = upgradeCostForTypeAndLevel(building.type, curLv);
  const durationSeconds = upgradeTimeSecondsFor(building.type, targetLv);
  const canAfford = cost ? canAffordTownCost(state, cost) : false;
  const thLevel = getTownHallLevel(state);

  let blockReason: UpgradeBlockReason | null = null;
  let blockMessage: string | null = null;

  if (building.isUnderConstruction) {
    blockReason = 'UNDER_CONSTRUCTION';
    blockMessage = 'Already under construction.';
  } else if (building.type !== 'TOWN_HALL' && targetLv > thLevel) {
    blockReason = 'TOWN_HALL_LEVEL_REQUIRED';
    blockMessage = `Requires Town Hall Lv.${targetLv}.`;
  } else if (building.assignedWorkers === 0 && calculateAvailableWorkers(state) < 1) {
    blockReason = 'NO_IDLE_VILLAGERS';
    blockMessage = 'Need 1 idle villager as Builder.';
  } else if (!canAfford) {
    blockReason = 'INSUFFICIENT_RESOURCES';
    blockMessage = 'Insufficient materials.';
  } else {
    const curW = footprintWidthFor(building.type, building.rotated, curLv);
    const curH = footprintHeightFor(building.type, building.rotated, curLv);
    const nextW = footprintWidthFor(building.type, building.rotated, targetLv);
    const nextH = footprintHeightFor(building.type, building.rotated, targetLv);
    if (
      (nextW > curW || nextH > curH) &&
      !findExpandedOriginForBuilding(state, building, targetLv)
    ) {
      blockReason = 'EXPANSION_NEEDS_SPACE';
      blockMessage = `${def.displayName} expands to ${nextW}×${nextH} at Lv.${targetLv} — not enough room below (down, down-left & down-right). Place it in an open spot to begin upgrading.`;
    }
  }

  let unlockTags: UpgradeUnlockTag[] | undefined;
  let unlockNote: string | null = null;
  if (building.type === 'TOWN_HALL' && targetLv <= MAX_TOWN_HALL_LEVEL) {
    const nextUnlocks = describeNextTownHallUnlocks(curLv);
    const tags: UpgradeUnlockTag[] = [];
    const caps = getBuildingCapIncreasesAtTownHall(targetLv);
    for (const c of caps) {
      if (c.isNewUnlock) {
        tags.push({
          category: 'building',
          label: BUILDING_DEFINITIONS[c.type].displayName,
        });
      }
    }
    if (targetLv === EXCHANGE_UNLOCK_TH_LEVEL) {
      tags.push({ category: 'feature', label: 'Barter Exchange' });
    }
    if (targetLv === POND_FISHING_UNLOCK_TH_LEVEL) {
      tags.push({ category: 'feature', label: 'Pond Fishing' });
    }
    if (nextUnlocks.bagSlotsDelta) {
      tags.push({ category: 'feature', label: nextUnlocks.bagSlotsDelta });
    }
    for (const sl of nextUnlocks.seedsAndLivestock) {
      tags.push({ category: 'feature', label: sl });
    }
    for (const p of ALL_PATH_TYPES) {
      if (PATH_DEFINITIONS[p].unlockTownHallLevel === targetLv) {
        tags.push({ category: 'decor', label: PATH_DEFINITIONS[p].displayName });
      }
    }
    for (const c of caps) {
      if (!c.isNewUnlock) {
        tags.push({
          category: 'cap',
          label: `+${c.delta} ${BUILDING_DEFINITIONS[c.type].displayName}`,
        });
      }
    }
    unlockTags = tags.slice(0, 8);
    const g = grassSizeForLevel(targetLv);
    unlockNote = `Expands frontier meadow to ${g}×${g} & raises max building level to Lv.${targetLv}.`;
  }

  return {
    currentLevel: curLv,
    targetLevel: targetLv,
    cost,
    durationSeconds,
    canAfford,
    blockReason,
    blockMessage,
    statDeltas: buildStatDeltas(building.type, curLv, targetLv),
    unlockNote,
    ...(unlockTags ? { unlockTags } : {}),
  };
}

function clampShortUpgradeLabel(raw: string): string {
  if (raw.length <= 32) return raw;
  return `${raw.slice(0, 31).trimEnd()}…`;
}

/**
 * Produces one short, scannable `+stat` upgrade summary (`<= 32` chars, zero `wt` weight
 * math, zero `XP` numbers) for the unified Building Menu's Upgrade footer.
 */
export function shortUpgradeBenefitLabel(
  state: TownState,
  b: PlacedBuilding,
  preview: UpgradePreview | null,
): string {
  const def = BUILDING_DEFINITIONS[b.type];
  if (b.level >= def.maxLevel) {
    return 'Max Level';
  }
  const resolved = preview ?? describeBuildingUpgrade(state, b);
  if (
    resolved.blockReason === 'MAX_LEVEL' ||
    resolved.targetLevel <= resolved.currentLevel
  ) {
    return 'Max Level';
  }

  const curLv = resolved.currentLevel;
  const targetLv = resolved.targetLevel;

  if (b.type === 'TOWN_HALL') {
    const g1 = grassSizeForLevel(curLv);
    const g2 = grassSizeForLevel(targetLv);
    if (g2 > g1) {
      return clampShortUpgradeLabel(`${g1}×${g1} → ${g2}×${g2} Land · +Storage`);
    }
    return '+Land · +Storage';
  }

  if (b.type === 'COTTAGE') {
    const resRow = resolved.statDeltas.find((d) => d.label === 'Residents');
    const parsedDelta = resRow
      ? Number.parseInt(resRow.to, 10) - Number.parseInt(resRow.from, 10)
      : Number.NaN;
    const resDelta = Number.isFinite(parsedDelta)
      ? parsedDelta
      : residentCapacityForBuilding('COTTAGE', targetLv) -
        residentCapacityForBuilding('COTTAGE', curLv);
    if (resDelta > 0) {
      const noun = resDelta === 1 ? 'Villager' : 'Villagers';
      return clampShortUpgradeLabel(`+${resDelta} ${noun}`);
    }
    return '+1 Villager';
  }

  if (b.type === 'FARM_PLOT') {
    const b1 = farmPlotBedCountForLevel(curLv);
    const b2 = farmPlotBedCountForLevel(targetLv);
    const bedDelta = b2 - b1;
    const f1 = farmPlotFootprintSizeForLevel(curLv);
    const f2 = farmPlotFootprintSizeForLevel(targetLv);
    if (f2 > f1 && bedDelta > 0) {
      const noun = bedDelta === 1 ? 'Bed' : 'Beds';
      return clampShortUpgradeLabel(`${f2}×${f2} Plot · +${bedDelta} ${noun}`);
    }
    if (
      maxWorkersForBuildingLevel('FARM_PLOT', targetLv) >
      maxWorkersForBuildingLevel('FARM_PLOT', curLv)
    ) {
      return clampShortUpgradeLabel('+1 Farmer · +50% Speed');
    }
    if (bedDelta > 0) {
      const noun = bedDelta === 1 ? 'Bed' : 'Beds';
      return clampShortUpgradeLabel(`+${bedDelta} Crop ${noun}`);
    }
    return 'Faster Harvests';
  }

  if (isLivestockBuildingType(b.type)) {
    const h1 = herdCountForPenLevel(curLv);
    const h2 = herdCountForPenLevel(targetLv);
    const herdDelta = h2 - h1;
    const f1 = livestockPenFootprintSizeForLevel(curLv);
    const f2 = livestockPenFootprintSizeForLevel(targetLv);
    if (f2 > f1 && herdDelta > 0) {
      return clampShortUpgradeLabel(`${f2}×${f2} Pen · +${herdDelta} Herd`);
    }
    if (herdDelta > 0) {
      return clampShortUpgradeLabel(`+${herdDelta} Herd · +Yield`);
    }
    return '+Yield / Cycle';
  }

  if (isRawProducerType(b.type)) {
    if (
      maxWorkersForBuildingLevel(b.type, targetLv) >
      maxWorkersForBuildingLevel(b.type, curLv)
    ) {
      return clampShortUpgradeLabel('+1 Worker · +50% Speed');
    }
    const itemLabel = b.type === 'LOGGING_CAMP' ? 'Wood' : 'Stone';
    const deltaHr = Math.max(
      0,
      rimOutputPerHourForLevel(targetLv) - rimOutputPerHourForLevel(curLv),
    );
    return clampShortUpgradeLabel(`+${fmt(deltaHr)} ${itemLabel}/hr`);
  }

  if (isStorageBuildingType(b.type)) {
    if (b.type === 'GRANARY_BARN') {
      const slotDelta =
        barnInventorySlotBonusForLevel(targetLv) -
        barnInventorySlotBonusForLevel(curLv);
      if (slotDelta > 0) {
        return clampShortUpgradeLabel(`+${slotDelta} Bag Slot${slotDelta === 1 ? '' : 's'} · +Caps`);
      }
      return '+Material Caps · +Hauler';
    }
    return '+Material Caps · +Hauler';
  }

  if (isWorkshopBuildingType(b.type)) {
    const qDelta = Math.max(
      0,
      workshopQueueCapacityForLevel(targetLv) - workshopQueueCapacityForLevel(curLv),
    );
    const unlockedRecipe = getRecipesForWorkshop(b.type as WorkshopBuildingType).find(
      (r) => r.unlockBuildingLevel === targetLv,
    );
    if (unlockedRecipe) {
      const recipeLabel =
        unlockedRecipe.id === 'AGE_CHEESE'
          ? ITEM_DEFINITIONS.CHEESE.displayName
          : unlockedRecipe.displayName;
      if (qDelta > 0) {
        const withQueue = `+${qDelta} Queue · ${recipeLabel}`;
        if (withQueue.length <= 32) {
          return withQueue;
        }
      }
      return clampShortUpgradeLabel(`Unlocks ${recipeLabel}`);
    }
    if (qDelta > 0) {
      const noun = qDelta === 1 ? 'Slot' : 'Slots';
      return clampShortUpgradeLabel(`+${qDelta} Queue ${noun}`);
    }
    return '+Batch Output';
  }

  return '+Upgrade Bonus';
}

export function describeCottageInspector(
  building: PlacedBuilding,
): CottageInspectorSummary {
  const maxLv = BUILDING_DEFINITIONS.COTTAGE.maxLevel;
  const hasNext = building.level < maxLv;
  return {
    residents: residentCapacityForBuilding('COTTAGE', building.level),
    nextLevelResidents: hasNext
      ? residentCapacityForBuilding('COTTAGE', building.level + 1)
      : null,
  };
}

function buildClearingDispatchPreview(
  state: TownState,
  isClearing: boolean,
  rationCost: number,
): ClearingDispatchPreview {
  const availableWorkers = calculateAvailableWorkers(state);
  const canAffordRations = true;
  const canDispatch = !isClearing && availableWorkers > 0;
  let disabledReason: string | null = null;
  if (isClearing) disabledReason = 'Clearing in progress';
  else if (availableWorkers <= 0) disabledReason = 'No idle villagers';
  return {
    isClearing,
    availableWorkers,
    rationCost,
    canAffordRations,
    canDispatch,
    disabledReason,
  };
}

export function describeWildTreeClearing(
  state: TownState,
  tree: WildTree,
): WildTreeInspectorData {
  const spec = TREE_STAGE_SPECS[tree.stage];
  return {
    treeId: tree.id,
    stage: tree.stage,
    woodYield: spec.woodYield,
    chopSeconds: spec.chopSeconds,
    ...buildClearingDispatchPreview(
      state,
      tree.clearingJob !== null,
      spec.pantryRationCost,
    ),
  };
}

export function describeGroundObstacleClearing(
  state: TownState,
  obstacle: GroundObstacle,
): GroundObstacleInspectorData {
  const spec = GROUND_OBSTACLE_SPECS[obstacle.kind];
  return {
    obstacleId: obstacle.id,
    kind: obstacle.kind,
    yieldItem: spec.yieldItem,
    yieldAmount: spec.yieldAmount,
    clearSeconds: spec.clearSeconds,
    ...buildClearingDispatchPreview(
      state,
      obstacle.clearingJob !== null,
      spec.pantryRationCost,
    ),
  };
}

export function describePondClearing(
  state: TownState,
  pond: NaturalPond,
): PondInspectorData {
  const size = inferPondSize(pond);
  const spec = POND_SIZE_SPECS[size];
  const rationCost = pondFillRationCost(pond);
  const fishAvailable = pond.fishAvailable ?? POND_MAX_FISH;
  const thLevel = getTownHallLevel(state);
  const fishUnlocked =
    thLevel >= POND_FISHING_UNLOCK_TH_LEVEL && isItemUnlockedForTownHall('FISH', thLevel);
  const cd = pond.fishingCooldownRemainingSeconds ?? 0;

  let fishDisabledReason: string | null = null;
  if (pond.clearingJob !== null) fishDisabledReason = 'Pond is being filled in';
  else if (!fishUnlocked) {
    fishDisabledReason = `Unlocks at Town Hall Lv.${POND_FISHING_UNLOCK_TH_LEVEL}`;
  } else if (fishAvailable <= 0) fishDisabledReason = 'Fish regenerating…';
  else if (cd > 0) fishDisabledReason = `Resetting (${Math.ceil(cd)}s)`;

  return {
    pondId: pond.id,
    size,
    displayName: spec.displayName,
    cellCount: pond.cells.length,
    fillDurationSeconds: pond.fillDurationSeconds,
    fishAvailable,
    maxFish: POND_MAX_FISH,
    canFish: fishDisabledReason === null,
    fishDisabledReason,
    ...buildClearingDispatchPreview(state, pond.clearingJob !== null, rationCost),
  };
}

export function buildingStorageFillRatio(building: PlacedBuilding): number {
  const cap = buildingMaxLocalUnits(building);
  if (cap <= 0) return 0;
  if (isBuildingStorageFull(building)) return 1;
  return Math.max(0, Math.min(1, buildingStoredUnits(building) / cap));
}

export type Th1GuideAction =
  | { readonly kind: 'open_build'; readonly tab: 'homestead' | 'farming' | 'workshops' }
  | {
      readonly kind: 'focus_rim_plot';
      readonly row: number;
      readonly col: number;
      readonly terrain: 'FOREST' | 'ROCK';
    }
  | {
      readonly kind: 'focus_building';
      readonly buildingId: string;
      readonly row: number;
      readonly col: number;
      readonly openSeedPicker?: boolean;
      readonly bedIndex?: number;
    }
  | { readonly kind: 'open_cart' };

function findNearestEmptyRimPlotAction(
  state: TownState,
  terrain: 'FOREST' | 'ROCK',
  refRow: number,
  refCol: number,
): Th1GuideAction {
  let best: { readonly row: number; readonly col: number; readonly distSq: number } | null = null;
  for (const t of state.tiles) {
    if (t.terrain !== terrain || t.building) continue;
    const dr = t.row - refRow;
    const dc = t.col - refCol;
    const distSq = dr * dr + dc * dc;
    if (
      !best ||
      distSq < best.distSq ||
      (distSq === best.distSq && (t.row < best.row || (t.row === best.row && t.col < best.col)))
    ) {
      best = { row: t.row, col: t.col, distSq };
    }
  }
  if (best) {
    return { kind: 'focus_rim_plot', row: best.row, col: best.col, terrain };
  }
  return { kind: 'open_build', tab: 'homestead' };
}

export interface Th1HomesteadGuideStep {
  readonly stepNumber: 1 | 2 | 3 | 4 | 5 | 6 | 7;
  readonly totalSteps: 7;
  readonly title: string;
  readonly subtitle: string;
  readonly dialogue: string;
  readonly ctaLabel: string;
  readonly action: Th1GuideAction;
}

/**
 * Pure deterministic `TH1`-only Frontier Guide tour (retires permanently once `Town Hall` reaches `Lv.2+`).
 * Guides the Mayor through every `TH1` building, crop, camp, cottage, workshop, food loop, and TH2 stockpile
 * in any order without artificial hard locks.
 */
export function computeTh1HomesteadGuide(state: TownState): Th1HomesteadGuideStep | null {
  if (getTownHallLevel(state) >= 2) {
    return null;
  }

  let townHallTile: { readonly building: PlacedBuilding; readonly row: number; readonly col: number } | null = null;
  const cottages: { readonly building: PlacedBuilding; readonly row: number; readonly col: number }[] = [];
  const farmPlots: { readonly building: PlacedBuilding; readonly row: number; readonly col: number }[] = [];
  const loggingCamps: { readonly building: PlacedBuilding; readonly row: number; readonly col: number }[] = [];
  const stoneQuarries: { readonly building: PlacedBuilding; readonly row: number; readonly col: number }[] = [];
  let windmill: { readonly building: PlacedBuilding; readonly row: number; readonly col: number } | null = null;
  let bakery: { readonly building: PlacedBuilding; readonly row: number; readonly col: number } | null = null;
  let firstStaffedWorkplace: { readonly building: PlacedBuilding; readonly row: number; readonly col: number } | null = null;

  for (const t of state.tiles) {
    const b = t.building;
    if (!b) continue;
    const entry = { building: b, row: t.row, col: t.col };
    if (b.type === 'TOWN_HALL') townHallTile = entry;
    else if (b.type === 'COTTAGE') cottages.push(entry);
    else if (b.type === 'FARM_PLOT') farmPlots.push(entry);
    else if (b.type === 'LOGGING_CAMP') loggingCamps.push(entry);
    else if (b.type === 'STONE_QUARRY') stoneQuarries.push(entry);
    else if (b.type === 'WINDMILL' && !windmill) windmill = entry;
    else if (b.type === 'BAKERY' && !bakery) bakery = entry;
    if (b.assignedWorkers > 0 && !firstStaffedWorkplace) {
      firstStaffedWorkplace = entry;
    }
  }

  const availableWorkers = calculateAvailableWorkers(state);

  // Step 1/7: Build 1st Thatch Cottage + Farm Plot, Assign Farmer & Plant Wheat Seeds
  if (cottages.length === 0) {
    return {
      stepNumber: 1,
      totalSteps: 7,
      title: 'Build a Cottage',
      subtitle: 'Build → Homestead (20 Wood · 5 Stone · 10 Wheat)',
      dialogue:
        'Welcome to the meadow, Mayor! Let’s thatch our first Cottage so another settler can pitch in alongside us.',
      ctaLabel: 'Build Cottage',
      action: { kind: 'open_build', tab: 'homestead' },
    };
  }
  if (cottages.every((c) => c.building.isUnderConstruction)) {
    const firstCottage = cottages[0]!;
    return {
      stepNumber: 1,
      totalSteps: 7,
      title: 'Finishing Cottage…',
      subtitle: 'A new villager will move in once built',
      dialogue:
        'Timber is going up fast! As soon as that roof is thatched, we’ll have a third pair of hands.',
      ctaLabel: 'View Cottage',
      action: {
        kind: 'focus_building',
        buildingId: firstCottage.building.id,
        row: firstCottage.row,
        col: firstCottage.col,
      },
    };
  }

  if (farmPlots.length === 0) {
    return {
      stepNumber: 1,
      totalSteps: 7,
      title: 'Build a Farm Plot',
      subtitle: 'Build → Farms & Pens (15 Wood · 5 Stone)',
      dialogue:
        'Now let’s till a Farm Plot in the meadow — we’ll need fresh Wheat for Cottages, Flour, and Town Hall Lv.2.',
      ctaLabel: 'Build Farm',
      action: { kind: 'open_build', tab: 'farming' },
    };
  }

  const operationalFarms = farmPlots.filter((f) => !f.building.isUnderConstruction);
  if (operationalFarms.length === 0) {
    const firstFarm = farmPlots[0]!;
    return {
      stepNumber: 1,
      totalSteps: 7,
      title: 'Finishing Farm Plot…',
      subtitle: 'Assign a Farmer & sow Wheat Seeds once ready',
      dialogue:
        'Almost tilled! Once the furrows are set, we’ll assign a Farmer and get our starter Wheat Seeds in the soil.',
      ctaLabel: 'View Farm',
      action: {
        kind: 'focus_building',
        buildingId: firstFarm.building.id,
        row: firstFarm.row,
        col: firstFarm.col,
      },
    };
  }

  const unstaffedFarm = operationalFarms.find((f) => f.building.assignedWorkers === 0);
  if (unstaffedFarm) {
    return {
      stepNumber: 1,
      totalSteps: 7,
      title: 'Assign a Farmer',
      subtitle: 'Tap Farm Plot → Assign Farmer',
      dialogue:
        'Rich frontier soil! Assign a Farmer to the Farm Plot so they can sow and tend our Wheat beds.',
      ctaLabel: 'Assign Farmer',
      action: {
        kind: 'focus_building',
        buildingId: unstaffedFarm.building.id,
        row: unstaffedFarm.row,
        col: unstaffedFarm.col,
      },
    };
  }

  const anyBedPlantedOrHarvested =
    operationalFarms.some(
      (f) =>
        (f.building.cropBeds ?? []).some((bed) => bed.seedId !== null) ||
        buildingStoredUnits(f.building) > 0,
    ) ||
    cottages.length >= 2 ||
    getItemCount(state.inventory, 'WHEAT') > 18;
  const ownedSeedsTotal = ALL_SEED_IDS.reduce(
    (acc, sid) => acc + (state.seedPouch[sid] ?? 0),
    0,
  );
  if (!anyBedPlantedOrHarvested && ownedSeedsTotal > 0) {
    const targetFarm = operationalFarms[0]!;
    const emptyBed = (targetFarm.building.cropBeds ?? []).find((bed) => !bed.seedId);
    return {
      stepNumber: 1,
      totalSteps: 7,
      title: 'Plant Wheat Seeds',
      subtitle: 'Tap an empty bed → pick Wheat Seeds',
      dialogue:
        'Our Farmer is waiting by the beds! Plant our starter Wheat Seeds so our first golden harvest gets underway.',
      ctaLabel: 'Plant Seeds',
      action: {
        kind: 'focus_building',
        buildingId: targetFarm.building.id,
        row: targetFarm.row,
        col: targetFarm.col,
        openSeedPicker: true,
        bedIndex: emptyBed?.bedIndex ?? 0,
      },
    };
  }

  // Step 2/7: Build & staff BOTH Rim Camps (Logging Camp + Stone Quarry)
  const refRow = townHallTile?.row ?? TOWN_HALL_START_ROW;
  const refCol = townHallTile?.col ?? TOWN_HALL_START_COL;
  if (loggingCamps.length === 0) {
    return {
      stepNumber: 2,
      totalSteps: 7,
      title: 'Build a Logging Camp',
      subtitle: 'Tap an upper Forest ridge plot (25 Wood · 10 Stone)',
      dialogue:
        'Great start on the farm! Next, place a Logging Camp up on a Forest ridge plot so steady Wood rolls in.',
      ctaLabel: 'Build Camp',
      action: findNearestEmptyRimPlotAction(state, 'FOREST', refRow, refCol),
    };
  }
  if (stoneQuarries.length === 0) {
    return {
      stepNumber: 2,
      totalSteps: 7,
      title: 'Build a Stone Quarry',
      subtitle: 'Tap a Rocky Cliff plot (20 Wood · 20 Stone)',
      dialogue:
        'Timber is sorted — now set up a Stone Quarry on a Rocky Cliff plot so Stone builds up right alongside our Wood.',
      ctaLabel: 'Build Quarry',
      action: findNearestEmptyRimPlotAction(state, 'ROCK', refRow, refCol),
    };
  }
  const allCamps = [...loggingCamps, ...stoneQuarries];
  const constructingCamp = allCamps.find((c) => c.building.isUnderConstruction);
  if (constructingCamp) {
    const campName = BUILDING_DEFINITIONS[constructingCamp.building.type].displayName;
    return {
      stepNumber: 2,
      totalSteps: 7,
      title: `Finishing ${campName}…`,
      subtitle: 'Assign a worker once construction finishes',
      dialogue: `${campName} timber is going up nicely — once it finishes, send a villager up to start gathering!`,
      ctaLabel: `View ${campName}`,
      action: {
        kind: 'focus_building',
        buildingId: constructingCamp.building.id,
        row: constructingCamp.row,
        col: constructingCamp.col,
      },
    };
  }
  const unstaffedCamp = allCamps.find(
    (c) => !c.building.isUnderConstruction && c.building.assignedWorkers === 0,
  );
  if (unstaffedCamp && availableWorkers > 0) {
    const campName = BUILDING_DEFINITIONS[unstaffedCamp.building.type].displayName;
    return {
      stepNumber: 2,
      totalSteps: 7,
      title: `Staff ${campName}`,
      subtitle: 'Assign a worker to gather steady materials',
      dialogue: `Your ${campName} is built and quiet — send an idle villager up to start hauling materials!`,
      ctaLabel: `View ${campName}`,
      action: {
        kind: 'focus_building',
        buildingId: unstaffedCamp.building.id,
        row: unstaffedCamp.row,
        col: unstaffedCamp.col,
      },
    };
  }

  // Step 3/7: Harvest Wheat & expand housing to all 3 TH1 Cottages (5 total villagers!)
  const buildingCottage = cottages.find((c) => c.building.isUnderConstruction);
  if (cottages.length < 3) {
    const nextNum = cottages.length + 1;
    const wheatOwned = getItemCount(state.inventory, 'WHEAT');
    const readyFarm = operationalFarms.find((f) => buildingStoredUnits(f.building) > 0);
    const canAffordNextCottage = canAffordTownCost(state, buildCostFor('COTTAGE'));
    if (buildingCottage && (!canAffordNextCottage || availableWorkers < 1)) {
      return {
        stepNumber: 3,
        totalSteps: 7,
        title: `Finishing Cottage ${cottages.length}/3…`,
        subtitle: 'A new villager arrives once built',
        dialogue:
          'Timber is going up nicely — as soon as that thatch roof finishes, another settler will join the village!',
        ctaLabel: 'View Cottage',
        action: {
          kind: 'focus_building',
          buildingId: buildingCottage.building.id,
          row: buildingCottage.row,
          col: buildingCottage.col,
        },
      };
    }
    if (wheatOwned < 10 && readyFarm) {
      return {
        stepNumber: 3,
        totalSteps: 7,
        title: 'Harvest Wheat for Thatch',
        subtitle: `Collect Wheat for Cottage ${nextNum}/3 (needs 10 Wheat)`,
        dialogue:
          'Fresh Wheat is ready at the Farm Plot! Collect it so we can thatch another Cottage and bring our village up to 5 hands.',
        ctaLabel: 'View Farm',
        action: {
          kind: 'focus_building',
          buildingId: readyFarm.building.id,
          row: readyFarm.row,
          col: readyFarm.col,
        },
      };
    }
    if (wheatOwned < 10 && operationalFarms.length > 0) {
      const targetFarm = operationalFarms[0]!;
      return {
        stepNumber: 3,
        totalSteps: 7,
        title: `Grow Wheat for Cottage ${nextNum}/3`,
        subtitle: `Have ${wheatOwned}/10 Wheat — harvest Farm Plot when ripe`,
        dialogue:
          'Our Wheat is ripening in the meadow! Once harvested, we’ll have the 10 Wheat needed to thatch our next Cottage.',
        ctaLabel: 'View Farm',
        action: {
          kind: 'focus_building',
          buildingId: targetFarm.building.id,
          row: targetFarm.row,
          col: targetFarm.col,
        },
      };
    }
    if (canAffordNextCottage && availableWorkers < 1 && firstStaffedWorkplace) {
      return {
        stepNumber: 3,
        totalSteps: 7,
        title: 'Free 1 Idle Builder',
        subtitle: `Unassign 1 worker briefly to build Cottage ${nextNum}/3`,
        dialogue:
          'All our villagers are busy working! Unassign 1 worker for 15s so an idle Builder can thatch our next Cottage.',
        ctaLabel: 'Free Worker',
        action: {
          kind: 'focus_building',
          buildingId: firstStaffedWorkplace.building.id,
          row: firstStaffedWorkplace.row,
          col: firstStaffedWorkplace.col,
        },
      };
    }
    return {
      stepNumber: 3,
      totalSteps: 7,
      title: `Build Cottage (${cottages.length}/3)`,
      subtitle: 'Each Cottage needs 20 Wood · 5 Stone · 10 Wheat',
      dialogue:
        cottages.length === 1
          ? 'With 3 Cottages plus our starter pair, all 5 starter buildings can run at once! Harvest Wheat and build Cottages 2 and 3.'
          : 'One last starter Cottage to go! Thatch Cottage #3 so we have 5 villagers ready for the Windmill and Bakery.',
      ctaLabel: 'Build Cottage',
      action: { kind: 'open_build', tab: 'homestead' },
    };
  }
  if (buildingCottage) {
    return {
      stepNumber: 3,
      totalSteps: 7,
      title: 'Finishing Cottage 3/3…',
      subtitle: 'Your 5th villager arrives shortly',
      dialogue:
        'That third roof is nearly done — once they move in, all 5 villagers can staff every starter building together!',
      ctaLabel: 'View Cottage',
      action: {
        kind: 'focus_building',
        buildingId: buildingCottage.building.id,
        row: buildingCottage.row,
        col: buildingCottage.col,
      },
    };
  }

  // Step 4/7: Build & staff Windmill and mill Flour
  if (!windmill) {
    return {
      stepNumber: 4,
      totalSteps: 7,
      title: 'Build a Windmill',
      subtitle: 'Build → Workshops (25 Wood · 15 Stone)',
      dialogue:
        'All 5 hands are here! Let’s raise a Windmill to grind our harvested Wheat into fine Flour.',
      ctaLabel: 'Build Windmill',
      action: { kind: 'open_build', tab: 'workshops' },
    };
  }
  if (windmill.building.isUnderConstruction) {
    return {
      stepNumber: 4,
      totalSteps: 7,
      title: 'Finishing Windmill…',
      subtitle: 'Assign a Miller & queue Flour once built',
      dialogue:
        'Those sails are catching the breeze already! We’ll get a Miller on the stones as soon as construction wraps.',
      ctaLabel: 'View Windmill',
      action: {
        kind: 'focus_building',
        buildingId: windmill.building.id,
        row: windmill.row,
        col: windmill.col,
      },
    };
  }
  if (windmill.building.assignedWorkers === 0 && availableWorkers > 0) {
    return {
      stepNumber: 4,
      totalSteps: 7,
      title: 'Assign a Miller',
      subtitle: 'Tap Windmill → Assign Miller',
      dialogue:
        'Send a Miller into the Windmill so we can keep Flour turning for our ovens.',
      ctaLabel: 'View Windmill',
      action: {
        kind: 'focus_building',
        buildingId: windmill.building.id,
        row: windmill.row,
        col: windmill.col,
      },
    };
  }
  const bakeryAlreadyActive =
    Boolean(bakery?.building.craftQueue?.length) ||
    Boolean(bakery && buildingStoredUnits(bakery.building) > 0) ||
    getItemCount(state.inventory, 'BREAD') !== 2 ||
    (state.nextCraftSlotSerial ?? 1) >= 3 ||
    state.pantryRations > STARTING_PANTRY_RATIONS;
  const windmillActive =
    (windmill.building.craftQueue?.length ?? 0) > 0 ||
    buildingStoredUnits(windmill.building) > 0 ||
    getItemCount(state.inventory, 'FLOUR') > 6 ||
    bakeryAlreadyActive ||
    Boolean(townHallTile?.building.isUnderConstruction);
  if (!windmillActive) {
    return {
      stepNumber: 4,
      totalSteps: 7,
      title: 'Mill Wheat into Flour',
      subtitle: 'Tap Windmill → Queue Mill Flour',
      dialogue:
        'Open the Windmill and queue a batch of Flour — 2 Wheat mills cleanly into 1 sack of Flour.',
      ctaLabel: 'Open Windmill',
      action: {
        kind: 'focus_building',
        buildingId: windmill.building.id,
        row: windmill.row,
        col: windmill.col,
      },
    };
  }

  // Step 5/7: Build & staff Bakery, bake Country Bread & feed Town Food
  if (!bakery) {
    return {
      stepNumber: 5,
      totalSteps: 7,
      title: 'Build a Bakery',
      subtitle: 'Build → Workshops (20 Wood · 15 Stone)',
      dialogue:
        'Workers burn Town Food while they gather! Build a Bakery so we can bake Flour into hearty Country Bread.',
      ctaLabel: 'Build Bakery',
      action: { kind: 'open_build', tab: 'workshops' },
    };
  }
  if (bakery.building.isUnderConstruction) {
    return {
      stepNumber: 5,
      totalSteps: 7,
      title: 'Finishing Bakery…',
      subtitle: 'Assign a Baker & bake Country Bread once built',
      dialogue:
        'The hearth stones are setting nicely! Once it opens, our Baker works for zero food upkeep.',
      ctaLabel: 'View Bakery',
      action: {
        kind: 'focus_building',
        buildingId: bakery.building.id,
        row: bakery.row,
        col: bakery.col,
      },
    };
  }
  const bakeryActiveOrFed =
    (bakery.building.craftQueue?.length ?? 0) > 0 ||
    getItemCount(state.inventory, 'BREAD') !== 2 ||
    (state.nextCraftSlotSerial ?? 1) >= 3 ||
    state.pantryRations > STARTING_PANTRY_RATIONS ||
    Boolean(townHallTile?.building.isUnderConstruction);
  const th2Affordable =
    townHallTile !== null && canAffordTownCost(state, TOWN_HALL_UPGRADE_COSTS[2]!);
  if (
    bakery.building.assignedWorkers === 0 &&
    availableWorkers > 0 &&
    !bakeryActiveOrFed &&
    !th2Affordable
  ) {
    return {
      stepNumber: 5,
      totalSteps: 7,
      title: 'Assign a Baker',
      subtitle: 'Tap Bakery → Assign Baker',
      dialogue:
        'Assign our 5th villager to the Bakery! Bakers consume zero upkeep and keep the whole town fed.',
      ctaLabel: 'View Bakery',
      action: {
        kind: 'focus_building',
        buildingId: bakery.building.id,
        row: bakery.row,
        col: bakery.col,
      },
    };
  }
  if (getItemCount(bakery.building.storedItems, 'BREAD') > 0) {
    return {
      stepNumber: 5,
      totalSteps: 7,
      title: 'Feed Town with Bread',
      subtitle: 'Tap the Bread bubble or Feed in Bakery',
      dialogue:
        'Fresh Country Bread is warm out of the oven! Tap the floating Bread bubble to feed the town straight away.',
      ctaLabel: 'Open Bakery',
      action: {
        kind: 'focus_building',
        buildingId: bakery.building.id,
        row: bakery.row,
        col: bakery.col,
      },
    };
  }
  if (!bakeryActiveOrFed) {
    return {
      stepNumber: 5,
      totalSteps: 7,
      title: 'Bake Country Bread',
      subtitle: 'Tap Bakery → Queue Country Bread',
      dialogue:
        'Queue a loaf of Country Bread in the Bakery — feeding your town keeps everyone Satisfied and working at full pace!',
      ctaLabel: 'Open Bakery',
      action: {
        kind: 'focus_building',
        buildingId: bakery.building.id,
        row: bakery.row,
        col: bakery.col,
      },
    };
  }

  // Step 6/7: Barter with the daytime Seed Wagon
  const merchant = state.travelingMerchant;
  const hasUnclaimedStarterCart =
    merchant !== null &&
    merchant !== undefined &&
    merchant.batchSerial === 0 &&
    merchant.offers.every((o) => !o.claimed);
  if (hasUnclaimedStarterCart && !townHallTile?.building.isUnderConstruction) {
    return {
      stepNumber: 6,
      totalSteps: 7,
      title: 'Visit Seed Wagon',
      subtitle: 'Trade surplus resources for Seed Bundles at the south gate',
      dialogue:
        'The Seed Wagon arrived at the south gate! Trade surplus resources for extra Wheat Seeds before dusk.',
      ctaLabel: 'Open Seed Wagon',
      action: { kind: 'open_cart' },
    };
  }

  // Step 7/7: Stockpile 360 Wood · 260 Stone · 90 Wheat & Upgrade Town Hall to Lv.2
  if (townHallTile) {
    if (townHallTile.building.isUnderConstruction) {
      return {
        stepNumber: 7,
        totalSteps: 7,
        title: 'Upgrading to TH Lv.2…',
        subtitle: 'Unlocks Sawmill, Corn & Barter Exchange!',
        dialogue:
          'We’re raising Town Hall Lv.2! Sawmill, Corn Seeds, and the Barter Exchange unlock the moment it’s finished.',
        ctaLabel: 'View Town Hall',
        action: {
          kind: 'focus_building',
          buildingId: townHallTile.building.id,
          row: townHallTile.row,
          col: townHallTile.col,
        },
      };
    }

    const th2Cost = TOWN_HALL_UPGRADE_COSTS[2]!;
    if (!canAffordTownCost(state, th2Cost)) {
      const remWood = Math.max(0, (th2Cost.items.WOOD ?? 0) - getItemCount(state.inventory, 'WOOD'));
      const remStone = Math.max(0, (th2Cost.items.STONE ?? 0) - getItemCount(state.inventory, 'STONE'));
      const remWheat = Math.max(0, (th2Cost.items.WHEAT ?? 0) - getItemCount(state.inventory, 'WHEAT'));
      const needs: string[] = [];
      if (remWood > 0) needs.push(`${fmt(remWood)} Wood`);
      if (remStone > 0) needs.push(`${fmt(remStone)} Stone`);
      if (remWheat > 0) needs.push(`${fmt(remWheat)} Wheat`);
      return {
        stepNumber: 7,
        totalSteps: 7,
        title: 'Stockpile for TH Lv.2',
        subtitle: needs.length > 0 ? `Still need ${needs.join(' · ')}` : '360 Wood · 260 Stone · 90 Wheat',
        dialogue:
          'Every starter building is rolling! Keep your camps, farm, and bakery humming until Town Hall holds 360 Wood, 260 Stone, and 90 Wheat.',
        ctaLabel: 'Inspect Town Hall',
        action: {
          kind: 'focus_building',
          buildingId: townHallTile.building.id,
          row: townHallTile.row,
          col: townHallTile.col,
        },
      };
    }

    if (availableWorkers < 1) {
      const focusTarget = firstStaffedWorkplace ?? townHallTile;
      return {
        stepNumber: 7,
        totalSteps: 7,
        title: 'Free 1 Idle Builder',
        subtitle: 'Unassign 1 worker to raise Town Hall Lv.2',
        dialogue:
          'Our stockpiles are full and ready! Unassign one worker for a moment so a Builder can raise Town Hall Lv.2.',
        ctaLabel: 'Free Worker',
        action: {
          kind: 'focus_building',
          buildingId: focusTarget.building.id,
          row: focusTarget.row,
          col: focusTarget.col,
        },
      };
    }

    return {
      stepNumber: 7,
      totalSteps: 7,
      title: 'Upgrade Town Hall to Lv.2',
      subtitle: 'Tap Town Hall → Upgrade header button',
      dialogue:
        'Everything is stocked and a Builder is standing by! Open Town Hall and start the upgrade to Lv.2.',
      ctaLabel: 'Upgrade Town Hall',
      action: {
        kind: 'focus_building',
        buildingId: townHallTile.building.id,
        row: townHallTile.row,
        col: townHallTile.col,
      },
    };
  }

  return null;
}

export function isOpenMeadowCell(
  state: TownState,
  microRow: number,
  microCol: number,
  clearance = 2,
): boolean {
  const bounds = computeMapMicroBounds(state);
  for (let dr = -clearance; dr <= clearance; dr += 1) {
    for (let dc = -clearance; dc <= clearance; dc += 1) {
      const r = microRow + dr;
      const c = microCol + dc;
      if (
        r < bounds.grassMinMicroRow ||
        c < bounds.grassMinMicroCol ||
        r > bounds.grassMaxMicroRow ||
        c > bounds.grassMaxMicroCol
      ) {
        return false;
      }
      const tile = state.tiles.find(
        (t) =>
          t.row === Math.floor(r / SUBDIVISIONS_PER_PLOT) &&
          t.col === Math.floor(c / SUBDIVISIONS_PER_PLOT),
      );
      if (!tile || tile.terrain !== 'GRASS') return false;
      if (getBuildingAtMicro(state, r, c)) return false;
      if (getWildTreeAtMicro(state, r, c)) return false;
      if (getGroundObstacleAtMicro(state, r, c)) return false;
      if (getPondAtMicro(state, r, c)) return false;
      if (getPathAt(state, r, c)) return false;
    }
  }
  return true;
}
