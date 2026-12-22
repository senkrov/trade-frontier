/**
 * Trade Frontier — Pure Deterministic Opt-In Local Notification Reminder Planner.
 * Zero Three.js / DOM / Capacitor dependencies.
 */

import {
  BUILDING_DEFINITIONS,
  buildingProductionSpeedMultiplier,
} from './constants';
import {
  expandFarmBedsForLevel,
  farmMaxWaterForLevel,
  farmWaterRefillThreshold,
} from './farming';
import {
  ITEM_DEFINITIONS,
  SEED_DEFINITIONS,
  computeBagUnitCount,
} from './items';
import {
  buildingMaxLocalUnits,
  computeWaterFetchLegPlan,
  findTownWell,
  hungerProductionMultiplier,
} from './simulation';
import type { PlacedBuilding, TownState } from './types';

export interface HomesteadReminder {
  readonly id: 1001 | 1002;
  readonly kind: 'build' | 'harvest';
  readonly triggerAtMs: number;
  readonly title: string;
  readonly body: string;
}

const REMINDER_GROUP_WINDOW_SECONDS = 120;

interface BuildCandidate {
  readonly building: PlacedBuilding;
  readonly remainingSec: number;
}

interface HarvestCandidate {
  readonly buildingId: string;
  readonly bedIndex: number;
  readonly cropName: string;
  readonly remainingSec: number;
}

/**
 * Computes up to 2 calm opt-in homestead reminders (`1001`: earliest build/upgrade completion,
 * `1002`: earliest staffed farm harvest completion) using exact simulation rates.
 */
export function computeHomesteadReminders(
  state: TownState,
  nowMs: number,
  minLeadSec = 15,
): HomesteadReminder[] {
  if (!Number.isFinite(nowMs)) return [];
  const leadSec = Number.isFinite(minLeadSec) ? Math.max(0, minLeadSec) : 15;
  const reminders: HomesteadReminder[] = [];

  // Slot 1001: Construction & Upgrade completions
  const buildCandidates: BuildCandidate[] = [];
  for (const tile of state.tiles) {
    const b = tile.building;
    if (!b || !b.isUnderConstruction || b.constructionSecondsRemaining <= 0) {
      continue;
    }
    if (b.constructionSecondsRemaining < leadSec) continue;
    buildCandidates.push({
      building: b,
      remainingSec: b.constructionSecondsRemaining,
    });
  }

  if (buildCandidates.length > 0) {
    buildCandidates.sort(
      (a, b) =>
        a.remainingSec - b.remainingSec ||
        a.building.id.localeCompare(b.building.id),
    );
    const earliest = buildCandidates[0]!;
    let moreCount = 0;
    for (let i = 1; i < buildCandidates.length; i += 1) {
      if (
        buildCandidates[i]!.remainingSec - earliest.remainingSec <=
        REMINDER_GROUP_WINDOW_SECONDS
      ) {
        moreCount += 1;
      }
    }

    const def = BUILDING_DEFINITIONS[earliest.building.type];
    const isUpgrade = earliest.building.isUpgrading;
    const targetLv = isUpgrade
      ? earliest.building.level + 1
      : earliest.building.level;
    const suffix = moreCount > 0 ? ` (+${moreCount} more soon)` : '';
    const title = isUpgrade ? 'Upgrade Complete' : 'Construction Complete';
    const body = isUpgrade
      ? `${def.displayName} Lv.${targetLv} is ready!${suffix}`
      : `${def.displayName} construction finished!${suffix}`;

    reminders.push({
      id: 1001,
      kind: 'build',
      triggerAtMs: Math.round(nowMs + earliest.remainingSec * 1000),
      title,
      body,
    });
  }

  // Slot 1002: Staffed Farm Plot crop harvests (accounting for active `waterTrip` walk time & appetite pace)
  const hungerMult = hungerProductionMultiplier(state);
  const well = findTownWell(state);
  const harvestCandidates: HarvestCandidate[] = [];

  for (const tile of state.tiles) {
    const b = tile.building;
    if (
      !b ||
      b.type !== 'FARM_PLOT' ||
      b.isUnderConstruction ||
      b.assignedWorkers <= 0
    ) {
      continue;
    }

    const beds = expandFarmBedsForLevel(b.cropBeds, b.level);
    const speedMult = buildingProductionSpeedMultiplier(b);
    const maxLocalUnits = buildingMaxLocalUnits(b);
    const curUnits = computeBagUnitCount(b.storedItems);
    const waterMax = farmMaxWaterForLevel(b.level);
    const threshold = farmWaterRefillThreshold(b.level);
    const waterCur = Math.min(waterMax, Math.max(0, b.waterCurrent ?? waterMax));

    let waterTripRemSec = 0;
    if (b.waterTrip != null) {
      const curLegRem = Math.max(
        0,
        b.waterTrip.legTotalSeconds - b.waterTrip.legElapsedSeconds,
      );
      if (b.waterTrip.phase === 'TO_WELL') {
        const returnLegSec = well
          ? computeWaterFetchLegPlan(state, b, well, true).durationSeconds
          : b.waterTrip.legTotalSeconds;
        waterTripRemSec = curLegRem + returnLegSec;
      } else {
        waterTripRemSec = curLegRem;
      }
    }

    for (const bed of beds) {
      if (!bed.seedId || bed.totalSeconds <= 0) continue;
      const seedDef = SEED_DEFINITIONS[bed.seedId];
      const cropDef = ITEM_DEFINITIONS[seedDef.cropId];
      if (curUnits >= maxLocalUnits) continue;

      const remainingCropSec = Math.max(0, bed.totalSeconds - bed.elapsedSeconds);
      let remainingRealSec: number;

      if (b.assignedWorkers === 1) {
        const tendRate = hungerMult;
        if (tendRate <= 0) continue;
        remainingRealSec = waterTripRemSec + remainingCropSec / tendRate;
      } else if (b.waterTrip != null && waterTripRemSec > 0) {
        // Worker #0 tends crops at 1.0 * hungerMult while Worker #1 finishes fetching water
        const waterTripCropAdvance = waterTripRemSec * hungerMult;
        if (remainingCropSec <= waterTripCropAdvance) {
          remainingRealSec = remainingCropSec / hungerMult;
        } else {
          const afterTripWater = Math.min(
            waterMax,
            waterCur + b.waterTrip.waterAmount,
          );
          const resumesFullTeam =
            afterTripWater > threshold || afterTripWater >= waterMax || !well;
          const postTripRate = (resumesFullTeam ? speedMult : 1.0) * hungerMult;
          remainingRealSec =
            waterTripRemSec +
            (remainingCropSec - waterTripCropAdvance) / postTripRate;
        }
      } else {
        const effectiveRate = speedMult * hungerMult;
        if (effectiveRate <= 0) continue;
        remainingRealSec = remainingCropSec / effectiveRate;
      }

      if (remainingRealSec < leadSec) continue;

      harvestCandidates.push({
        buildingId: b.id,
        bedIndex: bed.bedIndex,
        cropName: cropDef.displayName,
        remainingSec: remainingRealSec,
      });
    }
  }

  if (harvestCandidates.length > 0) {
    harvestCandidates.sort(
      (a, b) =>
        a.remainingSec - b.remainingSec ||
        a.buildingId.localeCompare(b.buildingId) ||
        a.bedIndex - b.bedIndex,
    );
    const earliest = harvestCandidates[0]!;
    let groupedCount = 1;
    for (let i = 1; i < harvestCandidates.length; i += 1) {
      if (
        harvestCandidates[i]!.remainingSec - earliest.remainingSec <=
        REMINDER_GROUP_WINDOW_SECONDS
      ) {
        groupedCount += 1;
      }
    }

    const body =
      groupedCount === 1
        ? `Your ${earliest.cropName} harvest is ready to gather!`
        : `${groupedCount} crop beds are ready to harvest!`;

    reminders.push({
      id: 1002,
      kind: 'harvest',
      triggerAtMs: Math.round(nowMs + earliest.remainingSec * 1000),
      title: 'Crops Ready to Harvest',
      body,
    });
  }

  return reminders;
}
