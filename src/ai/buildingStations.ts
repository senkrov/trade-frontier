import {
  CELL_WORLD_SIZE,
  buildingDepotCoord,
  buildingFootprintHeight,
  buildingFootprintWidth,
  expandFarmBedsForLevel,
  farmPlotBedCountForLevel,
  findBestApproachCell,
  findBuildingPickupCoord,
  isRimBuildingType,
  isWalkableForVillager,
  livestockPenVisualScaleForLevel,
  type ApproachCandidate,
  type BuildingType,
  type GridCoord,
  type PlacedBuilding,
  type TownState,
} from '../core';
import { buildingTierForLevel } from '../render/assetRegistry';

export type StationWorkAction =
  | 'mine'
  | 'chop'
  | 'saw'
  | 'power_sawmill'
  | 'chisel'
  | 'farm'
  | 'water_crops'
  | 'harvest_crop'
  | 'tend'
  | 'feed_trough'
  | 'bake'
  | 'mill'
  | 'smoke_cook'
  | 'churn'
  | 'weave'
  | 'construct'
  | 'inspect';

interface LocalStationSpec {
  readonly lx: number;
  readonly lz: number;
  readonly lookLx: number;
  readonly lookLz: number;
  readonly action: StationWorkAction;
  readonly dwellMinSec: number;
  readonly dwellMaxSec: number;
}

export interface WorldWorkStation {
  readonly x: number;
  readonly z: number;
  readonly lookX: number;
  readonly lookZ: number;
  readonly action: StationWorkAction;
  readonly dwellMinSec: number;
  readonly dwellMaxSec: number;
}

export interface BuildingYardStations {
  /** Active gathering / crafting / shearing stations strictly inside the plot. */
  readonly sources: readonly WorldWorkStation[];
  /** Stockpile dropoff station right beside `Stock_Primary_1..4` (or cooling bread rack). */
  readonly pile: WorldWorkStation;
  /** Front porch / entrance standby spot where paused workers wait with tools stowed. */
  readonly standbyPorch: WorldWorkStation;
}

export interface BuildingSpectatorSpot {
  readonly x: number;
  readonly z: number;
  readonly lookX: number;
  readonly lookZ: number;
}

interface LocalYardSpec {
  readonly sources: readonly LocalStationSpec[];
  readonly pile: LocalStationSpec;
  readonly standbyPorch: LocalStationSpec;
}

interface PlotWorldBounds {
  readonly fw: number;
  readonly fh: number;
  readonly worldX0: number;
  readonly worldZ0: number;
  readonly worldW: number;
  readonly worldH: number;
  readonly cx: number;
  readonly cz: number;
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
}

/**
 * Exact Three.js local grassy walkway standing spots & `BedSlot_1..11` look targets for
 * open-air expanding `FARM_PLOT` tiers (`8×8` Lv.1–2: 2..3 beds, `10×10` Lv.3–5: 4..6 beds, `12×12` Lv.6–10: 7..11 beds).
 * Remember: Blender `(bx, by)` -> Three.js `(lx = bx, lz = -by)`.
 */
interface FarmBedWalkwayAnchor {
  readonly lx: number;
  readonly lz: number;
  readonly lookLx: number;
  readonly lookLz: number;
}

const FARM_BED_WALKWAYS_8X8: readonly FarmBedWalkwayAnchor[] = [
  // BedSlot_1 (SW): (-0.84, +0.92)
  { lx: -0.10, lz: 0.76, lookLx: -0.84, lookLz: 0.92 },
  // BedSlot_2 (NW): (-0.84, -0.86)
  { lx: -0.10, lz: -0.72, lookLx: -0.84, lookLz: -0.86 },
  // BedSlot_3 (NE, Lv.2): (+0.82, -0.86)
  { lx: 0.72, lz: -0.14, lookLx: 0.82, lookLz: -0.86 },
];

const FARM_BED_WALKWAYS_10X10: readonly FarmBedWalkwayAnchor[] = [
  // BedSlot_1 (SW): (-1.42, +1.34)
  { lx: -0.70, lz: 1.28, lookLx: -1.42, lookLz: 1.34 },
  // BedSlot_2 (W-Mid): (-1.42, -0.02)
  { lx: -0.70, lz: -0.02, lookLx: -1.42, lookLz: -0.02 },
  // BedSlot_3 (NW): (-1.42, -1.38)
  { lx: -0.70, lz: -1.32, lookLx: -1.42, lookLz: -1.38 },
  // BedSlot_4 (NE): (+1.42, -1.38)
  { lx: 0.70, lz: -1.32, lookLx: 1.42, lookLz: -1.38 },
  // BedSlot_5 (N-Center, Lv.4): (0.00, -1.38)
  { lx: 0.00, lz: -0.74, lookLx: 0.00, lookLz: -1.38 },
  // BedSlot_6 (E-Mid, Lv.5): (+1.42, -0.18)
  { lx: 0.70, lz: -0.18, lookLx: 1.42, lookLz: -0.18 },
];

const FARM_BED_WALKWAYS_12X12: readonly FarmBedWalkwayAnchor[] = [
  // BedSlot_1 (SW): (-1.78, +1.62)
  { lx: -0.92, lz: 1.62, lookLx: -1.78, lookLz: 1.62 },
  // BedSlot_2 (W-LowerMid): (-1.78, +0.40)
  { lx: -0.92, lz: 0.40, lookLx: -1.78, lookLz: 0.40 },
  // BedSlot_3 (W-UpperMid): (-1.78, -0.76)
  { lx: -0.92, lz: -0.76, lookLx: -1.78, lookLz: -0.76 },
  // BedSlot_4 (NW): (-1.78, -1.92)
  { lx: -0.92, lz: -1.92, lookLx: -1.78, lookLz: -1.92 },
  // BedSlot_5 (N-Center): (-0.06, -1.92)
  { lx: -0.06, lz: -1.32, lookLx: -0.06, lookLz: -1.92 },
  // BedSlot_6 (NE): (+1.64, -1.92)
  { lx: 0.80, lz: -1.92, lookLx: 1.64, lookLz: -1.92 },
  // BedSlot_7 (E-UpperMid, Lv.6): (+1.64, -0.76)
  { lx: 0.80, lz: -0.76, lookLx: 1.64, lookLz: -0.76 },
  // BedSlot_8 (Center-Upper, Lv.7): (-0.06, -0.76)
  { lx: 0.74, lz: -0.70, lookLx: -0.06, lookLz: -0.76 },
  // BedSlot_9 (Center-Lower, Lv.8): (-0.06, +0.40)
  { lx: -0.84, lz: 0.34, lookLx: -0.06, lookLz: 0.40 },
  // BedSlot_10 (E-LowerMid, Lv.9): (+1.64, +0.40)
  { lx: 0.80, lz: 0.40, lookLx: 1.64, lookLz: 0.40 },
  // BedSlot_11 (S-Center, Lv.10): (-0.06, +1.62)
  { lx: -0.84, lz: 1.56, lookLx: -0.06, lookLz: 1.62 },
];

/** Maps levels 1–10 onto the 5 standalone visual tiers (`Lv.1 -> 1`, `Lv.2-3 -> 2`, `Lv.4-5 -> 3`, `Lv.6-7 -> 4`, `Lv.8-10 -> 5`). */
function getLocalYardFor(type: BuildingType, level: number): LocalYardSpec {
  const tier = buildingTierForLevel(level);
  switch (type) {
    case 'FARM_PLOT': {
      // Expanding grassy multi-bed Farm Plot (`2..11` beds, `+1` every level):
      // Farmer physically patrols and tends every bed along the grassy aisles inside the plot!
      const bedCount = farmPlotBedCountForLevel(level);
      const walkways =
        level <= 2
          ? FARM_BED_WALKWAYS_8X8
          : level <= 5
            ? FARM_BED_WALKWAYS_10X10
            : FARM_BED_WALKWAYS_12X12;
      const bedSources: LocalStationSpec[] = [];
      for (let i = 0; i < bedCount; i += 1) {
        const w = walkways[i] ?? walkways[i % walkways.length]!;
        bedSources.push({
          lx: w.lx,
          lz: w.lz,
          lookLx: w.lookLx,
          lookLz: w.lookLz,
          action: 'farm',
          dwellMinSec: 4.2,
          dwellMaxSec: 6.4,
        });
      }
      if (level <= 2) {
        return {
          sources: bedSources,
          pile: { lx: 0.12, lz: 1.24, lookLx: 0.76, lookLz: 1.32, action: 'inspect', dwellMinSec: 2.4, dwellMaxSec: 3.6 },
          standbyPorch: { lx: 0.14, lz: 1.42, lookLx: 0.14, lookLz: 1.90, action: 'inspect', dwellMinSec: 3.0, dwellMaxSec: 5.0 },
        };
      }
      if (level <= 5) {
        return {
          sources: bedSources,
          pile: { lx: 0.54, lz: 1.78, lookLx: 1.36, lookLz: 1.82, action: 'inspect', dwellMinSec: 2.4, dwellMaxSec: 3.6 },
          standbyPorch: { lx: 0.24, lz: 1.88, lookLx: 0.24, lookLz: 2.40, action: 'inspect', dwellMinSec: 3.0, dwellMaxSec: 5.0 },
        };
      }
      return {
        sources: bedSources,
        pile: { lx: 0.68, lz: 2.26, lookLx: 1.56, lookLz: 2.32, action: 'inspect', dwellMinSec: 2.4, dwellMaxSec: 3.6 },
        standbyPorch: { lx: 0.18, lz: 2.32, lookLx: 0.18, lookLz: 2.86, action: 'inspect', dwellMinSec: 3.0, dwellMaxSec: 5.0 },
      };
    }

    case 'SHEEP_PASTURE':
    case 'CHICKEN_COOP':
    case 'COW_PASTURE':
    case 'PIG_PEN': {
      // Compact open-air livestock pens (`8×8` Lv.1–4, `10×10` Lv.5–10):
      // Scale coordinates proportionally to match `livestockPenVisualScaleForLevel(level)`.
      const s = livestockPenVisualScaleForLevel(level);
      if (level <= 3) {
        return {
          sources: [
            { lx: 0.26 * s, lz: 0.34 * s, lookLx: -0.18 * s, lookLz: -0.22 * s, action: 'tend', dwellMinSec: 4.5, dwellMaxSec: 6.8 },
            { lx: 0.44 * s, lz: -0.18 * s, lookLx: 0.96 * s, lookLz: -0.44 * s, action: 'tend', dwellMinSec: 4.2, dwellMaxSec: 6.2 },
          ],
          pile: { lx: 0.34 * s, lz: 1.18 * s, lookLx: 1.18 * s, lookLz: 1.19 * s, action: 'inspect', dwellMinSec: 2.4, dwellMaxSec: 3.6 },
          standbyPorch: { lx: -0.35 * s, lz: 1.08 * s, lookLx: -0.35 * s, lookLz: 1.85 * s, action: 'inspect', dwellMinSec: 3.0, dwellMaxSec: 5.0 },
        };
      }
      if (level <= 5) {
        return {
          sources: [
            { lx: 0.28 * s, lz: 0.48 * s, lookLx: -0.24 * s, lookLz: -0.28 * s, action: 'tend', dwellMinSec: 4.5, dwellMaxSec: 6.8 },
            { lx: 0.68 * s, lz: -0.24 * s, lookLx: 1.38 * s, lookLz: -0.54 * s, action: 'tend', dwellMinSec: 4.2, dwellMaxSec: 6.2 },
          ],
          pile: { lx: 0.82 * s, lz: 1.68 * s, lookLx: 1.68 * s, lookLz: 1.69 * s, action: 'inspect', dwellMinSec: 2.4, dwellMaxSec: 3.6 },
          standbyPorch: { lx: -0.35 * s, lz: 1.56 * s, lookLx: -0.35 * s, lookLz: 2.35 * s, action: 'inspect', dwellMinSec: 3.0, dwellMaxSec: 5.0 },
        };
      }
      return {
        sources: [
          { lx: 0.34 * s, lz: 0.62 * s, lookLx: -0.32 * s, lookLz: -0.34 * s, action: 'tend', dwellMinSec: 4.5, dwellMaxSec: 6.8 },
          { lx: 0.96 * s, lz: -0.32 * s, lookLx: 1.82 * s, lookLz: -0.64 * s, action: 'tend', dwellMinSec: 4.2, dwellMaxSec: 6.2 },
        ],
        pile: { lx: 1.30 * s, lz: 2.18 * s, lookLx: 2.18 * s, lookLz: 2.19 * s, action: 'inspect', dwellMinSec: 2.4, dwellMaxSec: 3.6 },
        standbyPorch: { lx: -0.35 * s, lz: 2.06 * s, lookLx: -0.35 * s, lookLz: 2.85 * s, action: 'inspect', dwellMinSec: 3.0, dwellMaxSec: 5.0 },
      };
    }

    case 'LOGGING_CAMP':
      // All tiers (T1..T5) carve out of DF1-B with chopping block at (-0.35, +0.02),
      // front-left sawbuck at (-1.00, +0.84), front-right log skid at (+1.34, +1.04),
      // and clear centered yard entrance (between T5 arch piers x = -0.74..+0.58 at z = +2.02).
      return {
        sources: [
          { lx: -0.35, lz: 0.58, lookLx: -0.35, lookLz: 0.02, action: 'chop', dwellMinSec: 4.8, dwellMaxSec: 7.0 },
          { lx: -1.00, lz: 1.40, lookLx: -1.00, lookLz: 0.84, action: 'saw', dwellMinSec: 4.5, dwellMaxSec: 6.8 },
        ],
        pile: { lx: 0.64, lz: 1.04, lookLx: 1.34, lookLz: 1.04, action: 'inspect', dwellMinSec: 2.4, dwellMaxSec: 3.6 },
        standbyPorch: { lx: -0.08, lz: 1.62, lookLx: 0.72, lookLz: 2.38, action: 'inspect', dwellMinSec: 3.0, dwellMaxSec: 5.0 },
      };

    case 'STONE_QUARRY':
      // All tiers (T1..T5) carve directly out of RM1 around the central bottomless chasm pit:
      // - Quarry_WorkStone dump/breaking pad at (-0.42, +1.20) Three.js ((-0.42, -1.20) Blender)
      // - Miner #1 stands cleanly on the sunlit front yard at (-0.42, +1.76) facing the dumped boulder
      // - Miner #2 flanks the West-Southwest side of the boulder at (-0.98, +1.48) (clear of shed z<=+0.30 & pit)
      // - Canonical split-stone skid stockpile at (+1.24, +1.42) Three.js
      return {
        sources: [
          { lx: -0.42, lz: 1.76, lookLx: -0.42, lookLz: 1.20, action: 'mine', dwellMinSec: 5.2, dwellMaxSec: 7.4 },
          { lx: -0.98, lz: 1.48, lookLx: -0.42, lookLz: 1.20, action: 'mine', dwellMinSec: 4.8, dwellMaxSec: 7.0 },
        ],
        pile: { lx: 0.56, lz: 1.48, lookLx: 1.24, lookLz: 1.42, action: 'inspect', dwellMinSec: 2.4, dwellMaxSec: 3.6 },
        standbyPorch: { lx: -0.10, lz: 1.84, lookLx: 0.72, lookLz: 2.50, action: 'inspect', dwellMinSec: 3.0, dwellMaxSec: 5.0 },
      };

    case 'BAKERY':
      if (tier === 1) {
        // Lv.1 hooded dome oven (+0.78, -0.10), canvas-tarp kneading table (-0.52, -0.22), cooling rack (-0.46, +0.92)
        return {
          sources: [
            { lx: 0.64, lz: 0.56, lookLx: 0.78, lookLz: -0.10, action: 'bake', dwellMinSec: 4.5, dwellMaxSec: 6.5 },
            { lx: -0.52, lz: 0.36, lookLx: -0.52, lookLz: -0.22, action: 'bake', dwellMinSec: 4.0, dwellMaxSec: 5.8 },
          ],
          pile: { lx: -0.40, lz: 0.44, lookLx: -0.46, lookLz: 0.92, action: 'inspect', dwellMinSec: 2.4, dwellMaxSec: 3.6 },
          standbyPorch: { lx: 0.88, lz: 0.76, lookLx: 0.88, lookLz: 1.44, action: 'inspect', dwellMinSec: 3.0, dwellMaxSec: 5.0 },
        };
      }
      if (tier === 2) {
        // Lv.2-3 hooded brick beehive oven (+0.84, -0.14) + striped baker's veranda bread counter (-0.01, +0.90)
        return {
          sources: [
            { lx: 0.84, lz: 0.46, lookLx: 0.84, lookLz: -0.14, action: 'bake', dwellMinSec: 4.5, dwellMaxSec: 6.5 },
            { lx: -0.46, lz: 0.40, lookLx: -0.46, lookLz: 0.90, action: 'bake', dwellMinSec: 4.0, dwellMaxSec: 5.8 },
          ],
          pile: { lx: 0.18, lz: 0.40, lookLx: -0.01, lookLz: 0.90, action: 'inspect', dwellMinSec: 2.4, dwellMaxSec: 3.6 },
          standbyPorch: { lx: 0.96, lz: 0.68, lookLx: 0.96, lookLz: 1.42, action: 'inspect', dwellMinSec: 3.0, dwellMaxSec: 5.0 },
        };
      }
      // Tiers 3..5: human-scale bakehouse + tiled oven-hood mouth (+0.84, -0.14) + covered front veranda cooling racks (-0.01, +0.90)
      return {
        sources: [
          { lx: 0.88, lz: 0.48, lookLx: 0.84, lookLz: -0.14, action: 'bake', dwellMinSec: 4.5, dwellMaxSec: 6.5 },
          { lx: -0.62, lz: 0.40, lookLx: -0.32, lookLz: 0.90, action: 'bake', dwellMinSec: 4.0, dwellMaxSec: 5.8 },
        ],
        pile: { lx: 0.54, lz: 0.40, lookLx: -0.01, lookLz: 0.90, action: 'inspect', dwellMinSec: 2.4, dwellMaxSec: 3.6 },
        standbyPorch: { lx: 1.02, lz: 0.68, lookLx: 1.02, lookLz: 1.42, action: 'inspect', dwellMinSec: 3.0, dwellMaxSec: 5.0 },
      };

    case 'SAWMILL': {
      // Villager-powered open timber Sawmill (`4×4u`):
      // Primary station puts the Sawyer directly at the `+X` hand-crank / capstan / pump-lever drive
      // physically powering the saw mechanism, alternating with adjusting the log carriage on `-X`!
      return {
        sources: [
          { lx: 1.06, lz: 0.52, lookLx: 1.06, lookLz: -0.02, action: 'power_sawmill', dwellMinSec: 6.2, dwellMaxSec: 8.8 },
          { lx: -0.62, lz: 0.62, lookLx: 0.00, lookLz: -0.04, action: 'saw', dwellMinSec: 3.6, dwellMaxSec: 5.2 },
        ],
        pile: { lx: 0.24, lz: 1.28, lookLx: 1.04, lookLz: 1.28, action: 'inspect', dwellMinSec: 2.4, dwellMaxSec: 3.6 },
        standbyPorch: { lx: -0.68, lz: 1.24, lookLx: -0.32, lookLz: 1.86, action: 'inspect', dwellMinSec: 3.0, dwellMaxSec: 5.0 },
      };
    }

    case 'STONEMASON': {
      // Grassy Arch-Carver Loggia & Column Yard (`stonemason_lv1..10`):
      // Audited standing clearance box `lx in [-0.80, +0.10], lz in [+0.34, +1.00]` in front of
      // the sunlit central oak banker carving bench `(-0.36, +0.04)`, NE shearlegs hoist `(+0.76, -0.24)`,
      // and SE `Stock_Primary_1..4` dressed ashlar pallet `(+1.02, +1.16)`.
      return {
        sources: [
          { lx: -0.36, lz: 0.64, lookLx: -0.36, lookLz: 0.04, action: 'chisel', dwellMinSec: 5.0, dwellMaxSec: 7.2 },
          { lx: 0.04, lz: 0.72, lookLx: 0.76, lookLz: -0.24, action: 'chisel', dwellMinSec: 4.2, dwellMaxSec: 6.2 },
        ],
        pile: { lx: 0.28, lz: 1.12, lookLx: 1.02, lookLz: 1.16, action: 'inspect', dwellMinSec: 2.4, dwellMaxSec: 3.6 },
        standbyPorch: { lx: -0.24, lz: 1.18, lookLx: -0.24, lookLz: 1.88, action: 'inspect', dwellMinSec: 3.0, dwellMaxSec: 5.0 },
      };
    }

    case 'WOOD_STORAGE':
      if (tier === 1) {
        // Locked Lv.1 full-dirt stockpile: wide centered road entry & cross-aisle between the 4 neat wood stacks
        return {
          sources: [
            { lx: 0.0, lz: 1.08, lookLx: 0.56, lookLz: 0.46, action: 'inspect', dwellMinSec: 4.0, dwellMaxSec: 6.5 },
          ],
          pile: { lx: 0.0, lz: 1.08, lookLx: -0.56, lookLz: 0.46, action: 'inspect', dwellMinSec: 3.0, dwellMaxSec: 4.5 },
          standbyPorch: { lx: 0.0, lz: 1.12, lookLx: 0.0, lookLz: 1.88, action: 'inspect', dwellMinSec: 3.0, dwellMaxSec: 5.0 },
        };
      }
      // Centered front apron (clear of ±1.25u fence/wall wings & dual racked bays at x = ±0.54, z = -0.18..-0.42)
      return {
        sources: [
          { lx: 0.0, lz: 0.96, lookLx: 0.54, lookLz: -0.32, action: 'inspect', dwellMinSec: 4.0, dwellMaxSec: 6.5 },
        ],
        pile: { lx: 0.0, lz: 0.96, lookLx: -0.54, lookLz: -0.32, action: 'inspect', dwellMinSec: 3.0, dwellMaxSec: 4.5 },
        standbyPorch: { lx: 0.0, lz: 1.08, lookLx: 0.0, lookLz: 1.88, action: 'inspect', dwellMinSec: 3.0, dwellMaxSec: 5.0 },
      };

    case 'STONE_STORAGE':
      if (tier === 1) {
        // Locked Lv.1 full-dirt pebble-bordered stockpile: wide centered road entry & cross-aisle between the 4 split-stone stacks
        return {
          sources: [
            { lx: 0.0, lz: 1.08, lookLx: 0.56, lookLz: 0.46, action: 'inspect', dwellMinSec: 4.0, dwellMaxSec: 6.5 },
          ],
          pile: { lx: 0.0, lz: 1.08, lookLx: -0.56, lookLz: 0.46, action: 'inspect', dwellMinSec: 3.0, dwellMaxSec: 4.5 },
          standbyPorch: { lx: 0.0, lz: 1.12, lookLx: 0.0, lookLz: 1.88, action: 'inspect', dwellMinSec: 3.0, dwellMaxSec: 5.0 },
        };
      }
      return {
        sources: [
          { lx: 0.0, lz: 0.96, lookLx: 0.54, lookLz: -0.32, action: 'inspect', dwellMinSec: 4.0, dwellMaxSec: 6.5 },
        ],
        pile: { lx: 0.0, lz: 0.96, lookLx: -0.54, lookLz: -0.32, action: 'inspect', dwellMinSec: 3.0, dwellMaxSec: 4.5 },
        standbyPorch: { lx: 0.0, lz: 1.08, lookLx: 0.0, lookLz: 1.88, action: 'inspect', dwellMinSec: 3.0, dwellMaxSec: 5.0 },
      };

    case 'WINDMILL': {
      // Human-scale Smock Windmill + East Grain-Hopper Millhouse Wing + Shingled SE Flour-Loading Canopy (`+1.20, +1.45`):
      // Every station `(lx, lz)` stays clear of stone plinths/sacks/sails and strictly inside `±0.86u` across T1..T5.
      if (tier === 1) {
        return {
          sources: [
            { lx: 0.58, lz: 0.28, lookLx: 0.88, lookLz: -0.32, action: 'mill', dwellMinSec: 4.5, dwellMaxSec: 6.6 },
            { lx: 0.24, lz: 0.28, lookLx: -0.34, lookLz: 0.06, action: 'mill', dwellMinSec: 4.2, dwellMaxSec: 6.0 },
          ],
          pile: { lx: 0.78, lz: 0.82, lookLx: 1.20, lookLz: 1.45, action: 'inspect', dwellMinSec: 2.4, dwellMaxSec: 3.6 },
          standbyPorch: { lx: -0.55, lz: 0.85, lookLx: -0.20, lookLz: 1.56, action: 'inspect', dwellMinSec: 3.0, dwellMaxSec: 5.0 },
        };
      }
      if (tier === 2) {
        return {
          sources: [
            { lx: 0.60, lz: 0.34, lookLx: 0.96, lookLz: -0.18, action: 'mill', dwellMinSec: 4.5, dwellMaxSec: 6.6 },
            { lx: 0.42, lz: 0.34, lookLx: -0.32, lookLz: 0.10, action: 'mill', dwellMinSec: 4.2, dwellMaxSec: 6.0 },
          ],
          pile: { lx: 0.84, lz: 0.82, lookLx: 1.20, lookLz: 1.45, action: 'inspect', dwellMinSec: 2.4, dwellMaxSec: 3.6 },
          standbyPorch: { lx: 0.84, lz: 0.40, lookLx: 1.16, lookLz: 1.20, action: 'inspect', dwellMinSec: 3.0, dwellMaxSec: 5.0 },
        };
      }
      return {
        sources: [
          { lx: 0.76, lz: 0.40, lookLx: 1.04, lookLz: -0.12, action: 'mill', dwellMinSec: 4.6, dwellMaxSec: 6.8 },
          { lx: 0.42, lz: 0.40, lookLx: -0.32, lookLz: 0.14, action: 'mill', dwellMinSec: 4.2, dwellMaxSec: 6.2 },
        ],
        pile: { lx: 0.84, lz: 0.44, lookLx: 1.20, lookLz: 1.45, action: 'inspect', dwellMinSec: 2.4, dwellMaxSec: 3.6 },
        standbyPorch: { lx: 0.56, lz: 0.40, lookLx: 0.96, lookLz: 1.32, action: 'inspect', dwellMinSec: 3.0, dwellMaxSec: 5.0 },
      };
    }

    case 'SMOKEHOUSE': {
      // Bark Tipi Smoker (`T1`) -> Human-scale Brick & Timber Smokehouse (`-X`) + Covered Butcher's Curing Porch (`+X`):
      // Every station `(lx, lz)` stays clear of meat hooks/counters and strictly inside `±0.88u` across T1..T5.
      if (tier === 1) {
        return {
          sources: [
            { lx: -0.26, lz: -0.65, lookLx: -0.66, lookLz: 0.06, action: 'smoke_cook', dwellMinSec: 4.5, dwellMaxSec: 6.6 },
            { lx: 0.10, lz: 0.04, lookLx: 0.68, lookLz: 0.04, action: 'smoke_cook', dwellMinSec: 4.2, dwellMaxSec: 6.0 },
          ],
          pile: { lx: -0.12, lz: 0.76, lookLx: 0.68, lookLz: 0.83, action: 'inspect', dwellMinSec: 2.4, dwellMaxSec: 3.6 },
          standbyPorch: { lx: -0.52, lz: 0.82, lookLx: -0.16, lookLz: 1.42, action: 'inspect', dwellMinSec: 3.0, dwellMaxSec: 5.0 },
        };
      }
      if (tier === 2) {
        return {
          sources: [
            { lx: 0.50, lz: 0.14, lookLx: 0.64, lookLz: -0.36, action: 'smoke_cook', dwellMinSec: 4.5, dwellMaxSec: 6.6 },
            { lx: -0.48, lz: 0.64, lookLx: -0.58, lookLz: -0.08, action: 'smoke_cook', dwellMinSec: 4.2, dwellMaxSec: 6.0 },
          ],
          pile: { lx: 0.52, lz: 0.38, lookLx: 0.70, lookLz: 0.87, action: 'inspect', dwellMinSec: 2.4, dwellMaxSec: 3.6 },
          standbyPorch: { lx: -0.56, lz: 0.78, lookLx: -0.18, lookLz: 1.44, action: 'inspect', dwellMinSec: 3.0, dwellMaxSec: 5.0 },
        };
      }
      return {
        sources: [
          { lx: 0.52, lz: 0.14, lookLx: 0.66, lookLz: -0.36, action: 'smoke_cook', dwellMinSec: 4.6, dwellMaxSec: 6.8 },
          { lx: -0.44, lz: 0.66, lookLx: -0.58, lookLz: -0.08, action: 'smoke_cook', dwellMinSec: 4.2, dwellMaxSec: 6.2 },
        ],
        pile: { lx: 0.52, lz: 0.38, lookLx: 0.70, lookLz: 0.87, action: 'inspect', dwellMinSec: 2.4, dwellMaxSec: 3.6 },
        standbyPorch: { lx: -0.56, lz: 0.80, lookLx: -0.18, lookLz: 1.44, action: 'inspect', dwellMinSec: 3.0, dwellMaxSec: 5.0 },
      };
    }

    case 'DAIRY': {
      // Canvas Spring-Canopy (`T1`) -> Human-scale Whitewashed Stone Springhouse (`-X`) + Covered Cheese Veranda (`+X`):
      // Every station `(lx, lz)` stays clear of cheese racks/counters and strictly inside `±1.15u` across T1..T5.
      if (tier === 1) {
        return {
          sources: [
            { lx: -0.66, lz: 0.36, lookLx: -0.58, lookLz: -0.24, action: 'churn', dwellMinSec: 4.5, dwellMaxSec: 6.6 },
            { lx: 0.46, lz: 0.34, lookLx: 0.46, lookLz: -0.28, action: 'churn', dwellMinSec: 4.2, dwellMaxSec: 6.0 },
          ],
          pile: { lx: -0.66, lz: 0.78, lookLx: 0.18, lookLz: 0.88, action: 'inspect', dwellMinSec: 2.4, dwellMaxSec: 3.6 },
          standbyPorch: { lx: -0.78, lz: 0.92, lookLx: -0.32, lookLz: 1.46, action: 'inspect', dwellMinSec: 3.0, dwellMaxSec: 5.0 },
        };
      }
      if (tier === 2) {
        return {
          sources: [
            { lx: -0.62, lz: 0.32, lookLx: -0.62, lookLz: -0.18, action: 'churn', dwellMinSec: 4.5, dwellMaxSec: 6.6 },
            { lx: 0.60, lz: 0.40, lookLx: 0.68, lookLz: -0.16, action: 'churn', dwellMinSec: 4.2, dwellMaxSec: 6.0 },
          ],
          pile: { lx: 0.44, lz: 0.40, lookLx: 0.52, lookLz: 0.88, action: 'inspect', dwellMinSec: 2.4, dwellMaxSec: 3.6 },
          standbyPorch: { lx: -0.82, lz: 0.36, lookLx: -0.82, lookLz: 1.10, action: 'inspect', dwellMinSec: 3.0, dwellMaxSec: 5.0 },
        };
      }
      return {
        sources: [
          { lx: -0.56, lz: 0.34, lookLx: -0.56, lookLz: -0.18, action: 'churn', dwellMinSec: 4.6, dwellMaxSec: 6.8 },
          { lx: 0.72, lz: 0.40, lookLx: 0.76, lookLz: -0.16, action: 'churn', dwellMinSec: 4.2, dwellMaxSec: 6.2 },
        ],
        pile: { lx: 0.46, lz: 0.40, lookLx: 0.52, lookLz: 0.88, action: 'inspect', dwellMinSec: 2.4, dwellMaxSec: 3.6 },
        standbyPorch: { lx: -0.84, lz: 0.34, lookLx: -0.84, lookLz: 1.10, action: 'inspect', dwellMinSec: 3.0, dwellMaxSec: 5.0 },
      };
    }

    case 'LOOM': {
      // 4-Pole Canvas Awning (`T1`) -> Weaver's Cottage (`-X`) + Covered East Weaving Veranda (`+X`):
      // Every station `(lx, lz)` stands flush on the low veranda deck clear of loom/cloth bolts inside `±1.15u`.
      if (tier === 1) {
        return {
          sources: [
            { lx: -0.32, lz: 0.78, lookLx: -0.24, lookLz: 0.06, action: 'weave', dwellMinSec: 4.6, dwellMaxSec: 6.8 },
            { lx: 0.18, lz: -0.90, lookLx: 0.42, lookLz: -0.22, action: 'weave', dwellMinSec: 4.2, dwellMaxSec: 6.0 },
          ],
          pile: { lx: -0.18, lz: 0.90, lookLx: 0.65, lookLz: 0.89, action: 'inspect', dwellMinSec: 2.4, dwellMaxSec: 3.6 },
          standbyPorch: { lx: -0.54, lz: 1.02, lookLx: -0.10, lookLz: 1.66, action: 'inspect', dwellMinSec: 3.0, dwellMaxSec: 5.0 },
        };
      }
      if (tier === 2) {
        return {
          sources: [
            { lx: 0.10, lz: 0.40, lookLx: 0.24, lookLz: -0.22, action: 'weave', dwellMinSec: 4.6, dwellMaxSec: 6.8 },
            { lx: 0.68, lz: 0.40, lookLx: 1.04, lookLz: 0.14, action: 'weave', dwellMinSec: 4.2, dwellMaxSec: 6.0 },
          ],
          pile: { lx: 0.38, lz: 0.50, lookLx: 0.75, lookLz: 0.97, action: 'inspect', dwellMinSec: 2.4, dwellMaxSec: 3.6 },
          standbyPorch: { lx: -0.10, lz: 1.00, lookLx: 0.24, lookLz: 1.66, action: 'inspect', dwellMinSec: 3.0, dwellMaxSec: 5.0 },
        };
      }
      return {
        sources: [
          { lx: 0.14, lz: 0.42, lookLx: 0.26, lookLz: -0.22, action: 'weave', dwellMinSec: 4.6, dwellMaxSec: 6.8 },
          { lx: 0.70, lz: 0.40, lookLx: 1.06, lookLz: 0.14, action: 'weave', dwellMinSec: 4.2, dwellMaxSec: 6.2 },
        ],
        pile: { lx: 0.40, lz: 0.50, lookLx: 0.75, lookLz: 0.97, action: 'inspect', dwellMinSec: 2.4, dwellMaxSec: 3.6 },
        standbyPorch: { lx: -0.10, lz: 1.00, lookLx: 0.24, lookLz: 1.66, action: 'inspect', dwellMinSec: 3.0, dwellMaxSec: 5.0 },
      };
    }

    case 'GRANARY_BARN':
      if (tier === 1) {
        // Lv.1 canvas-sheltered duckboard granary: unobstructed central aisle between West & East duckboards
        return {
          sources: [
            { lx: 0.0, lz: 0.24, lookLx: 0.90, lookLz: 0.00, action: 'inspect', dwellMinSec: 4.0, dwellMaxSec: 6.5 },
          ],
          pile: { lx: 0.0, lz: 0.36, lookLx: -0.90, lookLz: 0.00, action: 'inspect', dwellMinSec: 3.0, dwellMaxSec: 4.5 },
          standbyPorch: { lx: 0.0, lz: 1.04, lookLx: 0.0, lookLz: 1.50, action: 'inspect', dwellMinSec: 3.0, dwellMaxSec: 5.0 },
        };
      }
      // Tiers 2..5 human-scale Gambrel Barn: unobstructed 0.82u+ center aisle straight to double barn doors (-0.26) & side porches
      return {
        sources: [
          { lx: 0.0, lz: 0.34, lookLx: 0.0, lookLz: -0.26, action: 'inspect', dwellMinSec: 4.0, dwellMaxSec: 6.5 },
          { lx: 0.0, lz: 0.56, lookLx: 0.91, lookLz: 0.49, action: 'inspect', dwellMinSec: 4.0, dwellMaxSec: 6.2 },
        ],
        pile: { lx: 0.0, lz: 0.56, lookLx: -0.91, lookLz: 0.49, action: 'inspect', dwellMinSec: 3.0, dwellMaxSec: 4.5 },
        standbyPorch: { lx: 0.0, lz: 1.08, lookLx: 0.0, lookLz: 1.50, action: 'inspect', dwellMinSec: 3.0, dwellMaxSec: 5.0 },
      };

    case 'TOWN_HALL':
      if (tier === 1) {
        // Lv.1 Founder's Canvas Pavilion: stepping-stone clearing clear of tent, tripod campfire & split-log benches
        return {
          sources: [
            { lx: -0.26, lz: 1.18, lookLx: 0.96, lookLz: 1.12, action: 'inspect', dwellMinSec: 4.5, dwellMaxSec: 6.5 },
            { lx: -0.32, lz: 1.72, lookLx: 0.24, lookLz: 2.45, action: 'inspect', dwellMinSec: 4.5, dwellMaxSec: 6.8 },
          ],
          pile: { lx: -0.26, lz: 1.18, lookLx: -0.31, lookLz: 0.02, action: 'inspect', dwellMinSec: 3.0, dwellMaxSec: 4.5 },
          standbyPorch: { lx: -0.32, lz: 1.72, lookLx: -0.32, lookLz: 2.45, action: 'inspect', dwellMinSec: 4.0, dwellMaxSec: 6.0 },
        };
      }
      // Tiers 2..5 (Pioneer Log Meeting Lodge -> Village/Guild/Clocktower Halls): front civic plaza apron ahead of porch steps
      return {
        sources: [
          { lx: 0.0, lz: 1.94, lookLx: 0.0, lookLz: 2.75, action: 'inspect', dwellMinSec: 4.5, dwellMaxSec: 6.5 },
          { lx: 0.64, lz: 1.88, lookLx: 0.96, lookLz: 2.65, action: 'inspect', dwellMinSec: 4.5, dwellMaxSec: 6.8 },
        ],
        pile: { lx: 0.0, lz: 1.94, lookLx: 0.0, lookLz: 2.75, action: 'inspect', dwellMinSec: 3.0, dwellMaxSec: 4.5 },
        standbyPorch: { lx: 0.0, lz: 1.94, lookLx: 0.0, lookLz: 2.75, action: 'inspect', dwellMinSec: 4.0, dwellMaxSec: 6.0 },
      };

    case 'TOWN_WELL':
      // +X windlass cranking quadrant (+0.20u outside r=0.562u stone curb capstones, facing North into crank sweep)
      return {
        sources: [
          { lx: 0.66, lz: 0.38, lookLx: 0.65, lookLz: 0.00, action: 'inspect', dwellMinSec: 3.0, dwellMaxSec: 4.5 },
        ],
        pile: { lx: 0.56, lz: 0.56, lookLx: 0.0, lookLz: 0.0, action: 'inspect', dwellMinSec: 2.4, dwellMaxSec: 3.6 },
        standbyPorch: { lx: 0.62, lz: 0.54, lookLx: 0.65, lookLz: 0.92, action: 'inspect', dwellMinSec: 3.0, dwellMaxSec: 5.0 },
      };

    case 'COTTAGE':
    default:
      if (tier === 1) {
        // Lv.1 Settler Tent-Hut: center front dirt walk clear of campfire alcove (-0.82, +0.80) & sitting log
        return {
          sources: [
            { lx: 0.12, lz: 1.08, lookLx: 0.12, lookLz: 1.85, action: 'inspect', dwellMinSec: 4.0, dwellMaxSec: 6.0 },
          ],
          pile: { lx: 0.12, lz: 1.08, lookLx: 0.12, lookLz: 1.85, action: 'inspect', dwellMinSec: 3.0, dwellMaxSec: 4.5 },
          standbyPorch: { lx: 0.12, lz: 1.08, lookLx: 0.12, lookLz: 1.85, action: 'inspect', dwellMinSec: 4.0, dwellMaxSec: 6.0 },
        };
      }
      // Tiers 2-5 cabins & cottages: front dirt/cobblestone entry walk aligned directly ahead of left-bay porch steps
      return {
        sources: [
          { lx: -0.40, lz: 1.18, lookLx: -0.40, lookLz: 1.85, action: 'inspect', dwellMinSec: 4.0, dwellMaxSec: 6.0 },
        ],
        pile: { lx: -0.40, lz: 1.18, lookLx: -0.40, lookLz: 1.85, action: 'inspect', dwellMinSec: 3.0, dwellMaxSec: 4.5 },
        standbyPorch: { lx: -0.40, lz: 1.18, lookLx: -0.40, lookLz: 1.85, action: 'inspect', dwellMinSec: 4.0, dwellMaxSec: 6.0 },
      };
  }
}

export function isWestRimExtractorBuilding(
  building: Pick<PlacedBuilding, 'type' | 'row' | 'col'>,
): boolean {
  return (
    (building.type === 'LOGGING_CAMP' || building.type === 'STONE_QUARRY') &&
    building.col === 1 &&
    building.row > 1
  );
}

export function effectiveBuildingRotated(
  building: Pick<PlacedBuilding, 'type' | 'row' | 'col' | 'rotated'>,
): boolean {
  return Boolean(building.rotated || isWestRimExtractorBuilding(building));
}

function computePlotWorldBounds(
  building: PlacedBuilding,
  margin = 0.32,
): PlotWorldBounds {
  const fw = buildingFootprintWidth(building);
  const fh = buildingFootprintHeight(building);
  const worldX0 = building.microCol * CELL_WORLD_SIZE;
  const worldZ0 = building.microRow * CELL_WORLD_SIZE;
  const worldW = fw * CELL_WORLD_SIZE;
  const worldH = fh * CELL_WORLD_SIZE;
  const cx = worldX0 + worldW * 0.5;
  const cz = worldZ0 + worldH * 0.5;
  const effMarginX = Math.min(margin, worldW * 0.5);
  const effMarginZ = Math.min(margin, worldH * 0.5);
  return {
    fw,
    fh,
    worldX0,
    worldZ0,
    worldW,
    worldH,
    cx,
    cz,
    minX: worldX0 + effMarginX,
    maxX: worldX0 + worldW - effMarginX,
    minZ: worldZ0 + effMarginZ,
    maxZ: worldZ0 + worldH - effMarginZ,
  };
}

function toWorldStation(
  building: PlacedBuilding,
  s: LocalStationSpec,
  bounds: {
    readonly cx: number;
    readonly cz: number;
    readonly minX: number;
    readonly maxX: number;
    readonly minZ: number;
    readonly maxZ: number;
  },
): WorldWorkStation {
  // Three.js rotation.y = +PI/2 maps (lx, lz) -> (+lz, -lx)
  const rot = effectiveBuildingRotated(building);
  const rx = rot ? s.lz : s.lx;
  const rz = rot ? -s.lx : s.lz;
  const rLookX = rot ? s.lookLz : s.lookLx;
  const rLookZ = rot ? -s.lookLx : s.lookLz;

  return {
    x: Math.max(bounds.minX, Math.min(bounds.maxX, bounds.cx + rx)),
    z: Math.max(bounds.minZ, Math.min(bounds.maxZ, bounds.cz + rz)),
    lookX: bounds.cx + rLookX,
    lookZ: bounds.cz + rLookZ,
    action: s.action,
    dwellMinSec: s.dwellMinSec,
    dwellMaxSec: s.dwellMaxSec,
  };
}

/**
 * Computes geometry-verified world-space yard stations (`sources`, `pile`, `standbyPorch`)
 * strictly inside `building`'s plot bounds across all 5 Phase-3 tiers and both rotations.
 */
export function getBuildingYardStations(
  building: PlacedBuilding,
): BuildingYardStations {
  const bounds = computePlotWorldBounds(building, 0.32);
  const localYard = getLocalYardFor(building.type, building.level);
  return {
    sources: localYard.sources.map((s) => toWorldStation(building, s, bounds)),
    pile: toWorldStation(building, localYard.pile, bounds),
    standbyPorch: toWorldStation(building, localYard.standbyPorch, bounds),
  };
}

/**
 * Computes geometry-verified world-space interior work stations strictly inside
 * `building`'s plot bounds (accounting for `building.rotated` and clamping inside
 * `[microCol * CELL_WORLD_SIZE + 0.32, (microCol + fw) * CELL_WORLD_SIZE - 0.32] × [microRow * CELL_WORLD_SIZE + 0.32, (microRow + fh) * CELL_WORLD_SIZE - 0.32]`).
 */
export function getBuildingInteriorStations(
  building: PlacedBuilding,
): readonly WorldWorkStation[] {
  const yard = getBuildingYardStations(building);
  if (building.type === 'TOWN_HALL' || building.type === 'COTTAGE') {
    return [yard.standbyPorch];
  }
  return [...yard.sources, yard.pile];
}

/**
 * Computes context-aware world-space Farm Plot stations directly beside each
 * planted crop bed (`BedSlot_1..6`), choosing `'water_crops'`, `'farm'`, or
 * `'harvest_crop'` from the bed's real growth progress and prioritizing ripe
 * (`harvest_crop`) and young (`water_crops`) planted beds first.
 *
 * Falls back gracefully to `getBuildingYardStations(building).sources` when no
 * beds are planted. Every returned station lies strictly inside `building`'s
 * plot with at least `0.28u` margin.
 */
export function getDynamicFarmStations(
  building: PlacedBuilding,
): readonly WorldWorkStation[] {
  const bounds = computePlotWorldBounds(building, 0.32);
  const beds = expandFarmBedsForLevel(building.cropBeds, building.level);
  const walkways =
    bounds.fw <= 8
      ? FARM_BED_WALKWAYS_8X8
      : bounds.fw <= 10
        ? FARM_BED_WALKWAYS_10X10
        : FARM_BED_WALKWAYS_12X12;

  interface PrioritizedBedStation {
    readonly priorityRank: number;
    readonly sortMetric: number;
    readonly bedIndex: number;
    readonly station: WorldWorkStation;
  }

  const planted: PrioritizedBedStation[] = [];
  for (const bed of beds) {
    if (!bed.seedId) continue;
    const anchor =
      walkways[bed.bedIndex] ?? walkways[bed.bedIndex % walkways.length]!;
    const rawProgress =
      bed.totalSeconds > 0 ? bed.elapsedSeconds / bed.totalSeconds : 0;
    const p = Math.max(0, Math.min(1, rawProgress));

    let action: StationWorkAction;
    let priorityRank: number;
    let sortMetric: number;
    let dwellMinSec: number;
    let dwellMaxSec: number;

    if (p >= 0.82) {
      action = 'harvest_crop';
      priorityRank = 0;
      sortMetric = -p; // Riper beds first
      dwellMinSec = 4.2;
      dwellMaxSec = 6.2;
    } else if (p < 0.36) {
      action = 'water_crops';
      priorityRank = 1;
      sortMetric = p; // Youngest sprouts first
      dwellMinSec = 4.0;
      dwellMaxSec = 6.0;
    } else {
      action = 'farm';
      priorityRank = 2;
      sortMetric = -p;
      dwellMinSec = 4.5;
      dwellMaxSec = 6.8;
    }

    planted.push({
      priorityRank,
      sortMetric,
      bedIndex: bed.bedIndex,
      station: toWorldStation(
        building,
        {
          lx: anchor.lx,
          lz: anchor.lz,
          lookLx: anchor.lookLx,
          lookLz: anchor.lookLz,
          action,
          dwellMinSec,
          dwellMaxSec,
        },
        bounds,
      ),
    });
  }

  if (planted.length === 0) {
    return getBuildingYardStations(building).sources;
  }

  planted.sort(
    (a, b) =>
      a.priorityRank - b.priorityRank ||
      a.sortMetric - b.sortMetric ||
      a.bedIndex - b.bedIndex,
  );
  return planted.map((entry) => entry.station);
}

/**
 * Computes footprint- and species-accurate world-space Livestock Pen stations across
 * `8×8` (`Lv.1–3`), `10×10` (`Lv.4–5`), and `12×12` (`Lv.6–10`) pens. Includes a dedicated
 * `'feed_trough'` station aligned directly with each species' 3D `Trough_Feed_1..3` mesh
 * (`CHICKEN_COOP` West grain feeder, `COW_PASTURE` North fodder bunk, `PIG_PEN` West-SW slop
 * trough, `SHEEP_PASTURE` NW hay-ring / V-manger) whenever `(building.livestock?.troughFeed ?? 0) > 0`,
 * paired with 2 sunny open-paddock `'tend'` stations.
 *
 * Every returned station lies strictly inside `building`'s plot with `>= 0.30u` margin.
 */
export function getDynamicLivestockStations(
  building: PlacedBuilding,
): readonly WorldWorkStation[] {
  const bounds = computePlotWorldBounds(building, 0.34);

  let troughCoords: {
    readonly lx: number;
    readonly lz: number;
    readonly lookLx: number;
    readonly lookLz: number;
  };
  let paddockSpecs: readonly [LocalStationSpec, LocalStationSpec];

  const tier = buildingTierForLevel(building.level);
  if (building.level <= 3) {
    switch (building.type) {
      case 'CHICKEN_COOP':
        troughCoords = { lx: -0.72, lz: 0.22, lookLx: -1.29, lookLz: 0.22 };
        break;
      case 'COW_PASTURE':
        troughCoords = { lx: 0.14, lz: -0.68, lookLx: 0.14, lookLz: -1.31 };
        break;
      case 'PIG_PEN':
        troughCoords = { lx: -0.68, lz: 0.57, lookLx: -1.27, lookLz: 0.57 };
        break;
      case 'SHEEP_PASTURE':
      default:
        troughCoords =
          tier === 1
            ? { lx: -0.46, lz: 0.08, lookLx: -0.83, lookLz: -0.59 }
            : { lx: -0.56, lz: -0.04, lookLx: -0.64, lookLz: -0.71 };
        break;
    }
    paddockSpecs = [
      {
        lx: 0.26,
        lz: 0.34,
        lookLx: -0.18,
        lookLz: -0.22,
        action: 'tend',
        dwellMinSec: 4.5,
        dwellMaxSec: 6.8,
      },
      {
        lx: 0.44,
        lz: -0.18,
        lookLx: 0.96,
        lookLz: -0.44,
        action: 'tend',
        dwellMinSec: 4.2,
        dwellMaxSec: 6.2,
      },
    ];
  } else if (building.level <= 5) {
    switch (building.type) {
      case 'CHICKEN_COOP':
        troughCoords = { lx: -1.20, lz: 0.22, lookLx: -1.79, lookLz: 0.22 };
        break;
      case 'COW_PASTURE':
        troughCoords = { lx: 0.22, lz: -1.14, lookLx: 0.22, lookLz: -1.81 };
        break;
      case 'PIG_PEN':
        troughCoords = { lx: -1.16, lz: 0.73, lookLx: -1.77, lookLz: 0.73 };
        break;
      case 'SHEEP_PASTURE':
      default:
        troughCoords = { lx: -0.90, lz: -0.46, lookLx: -0.93, lookLz: -1.13 };
        break;
    }
    paddockSpecs = [
      {
        lx: 0.28,
        lz: 0.48,
        lookLx: -0.24,
        lookLz: -0.28,
        action: 'tend',
        dwellMinSec: 4.5,
        dwellMaxSec: 6.8,
      },
      {
        lx: 0.68,
        lz: -0.24,
        lookLx: 1.38,
        lookLz: -0.54,
        action: 'tend',
        dwellMinSec: 4.2,
        dwellMaxSec: 6.2,
      },
    ];
  } else {
    switch (building.type) {
      case 'CHICKEN_COOP':
        troughCoords = { lx: -1.70, lz: 0.22, lookLx: -2.29, lookLz: 0.22 };
        break;
      case 'COW_PASTURE':
        troughCoords = { lx: 0.28, lz: -1.62, lookLx: 0.28, lookLz: -2.31 };
        break;
      case 'PIG_PEN':
        troughCoords = { lx: -1.64, lz: 0.89, lookLx: -2.27, lookLz: 0.89 };
        break;
      case 'SHEEP_PASTURE':
      default:
        troughCoords =
          tier === 4
            ? { lx: -1.18, lz: -0.86, lookLx: -1.21, lookLz: -1.57 }
            : { lx: -0.98, lz: -0.80, lookLx: -1.01, lookLz: -1.52 };
        break;
    }
    paddockSpecs = [
      {
        lx: 0.34,
        lz: 0.62,
        lookLx: -0.32,
        lookLz: -0.34,
        action: 'tend',
        dwellMinSec: 4.5,
        dwellMaxSec: 6.8,
      },
      {
        lx: 0.96,
        lz: -0.32,
        lookLx: 1.82,
        lookLz: -0.64,
        action: 'tend',
        dwellMinSec: 4.2,
        dwellMaxSec: 6.2,
      },
    ];
  }

  const s = livestockPenVisualScaleForLevel(building.level);
  const scaledTrough: LocalStationSpec = {
    lx: troughCoords.lx * s,
    lz: troughCoords.lz * s,
    lookLx: troughCoords.lookLx * s,
    lookLz: troughCoords.lookLz * s,
    action: 'feed_trough',
    dwellMinSec: 4.0,
    dwellMaxSec: 6.0,
  };
  const scaledPaddock: readonly LocalStationSpec[] = paddockSpecs.map((p) => ({
    ...p,
    lx: p.lx * s,
    lz: p.lz * s,
    lookLx: p.lookLx * s,
    lookLz: p.lookLz * s,
  }));
  const localList: readonly LocalStationSpec[] = [scaledTrough, scaledPaddock[0]!, scaledPaddock[1]!];

  return localList.map((spec) => toWorldStation(building, spec, bounds));
}

/**
 * Computes up to 4 walkable perimeter `'construct'` stations (`front-south`, `east`,
 * `west`, `front-corner`) standing `0.32–0.42u` outside `building`'s scaffold edge
 * with `lookX, lookZ` aimed inward at the scaffold timber frame.
 *
 * Always returns at least 1 valid fallback station even for boxed-in plots or rim extractors.
 */
export function getConstructionPerimeterStations(
  state: TownState,
  building: PlacedBuilding,
): readonly WorldWorkStation[] {
  const bounds = computePlotWorldBounds(building, 0.35);
  const minR = building.microRow;
  const maxR = minR + bounds.fh - 1;
  const minC = building.microCol;
  const maxC = minC + bounds.fw - 1;
  const midR = minR + Math.floor(bounds.fh / 2);
  const midC = minC + Math.floor(bounds.fw / 2);

  const x0 = bounds.worldX0;
  const x1 = bounds.worldX0 + bounds.worldW;
  const z0 = bounds.worldZ0;
  const z1 = bounds.worldZ0 + bounds.worldH;

  interface PerimeterCandidate {
    readonly mr: number;
    readonly mc: number;
    readonly x: number;
    readonly z: number;
  }

  const makeStation = (x: number, z: number): WorldWorkStation => {
    const nearX = Math.max(bounds.minX, Math.min(bounds.maxX, x));
    const nearZ = Math.max(bounds.minZ, Math.min(bounds.maxZ, z));
    return {
      x,
      z,
      lookX: nearX * 0.6 + bounds.cx * 0.4,
      lookZ: nearZ * 0.6 + bounds.cz * 0.4,
      action: 'construct',
      dwellMinSec: 3.6,
      dwellMaxSec: 5.6,
    };
  };

  const selected: WorldWorkStation[] = [];
  const minSeparation = 0.82;

  const tryAcceptCandidate = (cand: PerimeterCandidate): boolean => {
    if (!isWalkableForVillager(state, cand.mr, cand.mc)) return false;
    for (const existing of selected) {
      if (Math.hypot(existing.x - cand.x, existing.z - cand.z) < minSeparation) {
        return false;
      }
    }
    selected.push(makeStation(cand.x, cand.z));
    return true;
  };

  const sideOffset = 0.36;
  const cornerOffset = 0.26; // hypot(0.26, 0.26) ≈ 0.368u inside [0.32, 0.42]

  const frontSouthGroup: PerimeterCandidate[] = [
    midC,
    Math.min(maxC, midC + 1),
    Math.max(minC, midC - 1),
    Math.min(maxC, minC + 1),
  ].map((mc) => ({
    mr: maxR + 1,
    mc,
    x: (mc + 0.5) * CELL_WORLD_SIZE,
    z: z1 + sideOffset,
  }));

  const eastGroup: PerimeterCandidate[] = [
    midR,
    Math.min(maxR, midR + 1),
    Math.max(minR, midR - 1),
    Math.min(maxR, minR + 1),
  ].map((mr) => ({
    mr,
    mc: maxC + 1,
    x: x1 + sideOffset,
    z: (mr + 0.5) * CELL_WORLD_SIZE,
  }));

  const westGroup: PerimeterCandidate[] = [
    midR,
    Math.min(maxR, midR + 1),
    Math.max(minR, midR - 1),
    Math.max(minR, maxR - 1),
  ].map((mr) => ({
    mr,
    mc: minC - 1,
    x: x0 - sideOffset,
    z: (mr + 0.5) * CELL_WORLD_SIZE,
  }));

  const northGroup: PerimeterCandidate[] = [
    midC,
    Math.min(maxC, midC + 1),
    Math.max(minC, midC - 1),
    Math.min(maxC, minC + 1),
  ].map((mc) => ({
    mr: minR - 1,
    mc,
    x: (mc + 0.5) * CELL_WORLD_SIZE,
    z: z0 - sideOffset,
  }));

  const frontCornerGroup: PerimeterCandidate[] = [
    { mr: maxR + 1, mc: maxC + 1, x: x1 + cornerOffset, z: z1 + cornerOffset },
    { mr: maxR + 1, mc: minC - 1, x: x0 - cornerOffset, z: z1 + cornerOffset },
    {
      mr: maxR + 1,
      mc: maxC,
      x: (maxC + 0.5) * CELL_WORLD_SIZE,
      z: z1 + 0.38,
    },
    {
      mr: maxR,
      mc: maxC + 1,
      x: x1 + 0.38,
      z: (maxR + 0.5) * CELL_WORLD_SIZE,
    },
  ];

  // 1. Pick up to 1 walkable station from each of the 4 cardinal scaffold sides (S, E, N, W),
  //    falling back to front corners if any cardinal side is blocked.
  for (const group of [
    frontSouthGroup,
    eastGroup,
    northGroup,
    westGroup,
    frontCornerGroup,
  ]) {
    if (selected.length >= 4) break;
    for (const cand of group) {
      if (tryAcceptCandidate(cand)) break;
    }
  }

  // 2. If some sides are blocked (or on NE/NW hillside rim extractors), fill up to 4
  //    well-spaced walkable perimeter stations around North, South, East, and West edges.
  if (selected.length < 4) {
    const sweep: PerimeterCandidate[] = [];
    for (let mc = minC; mc <= maxC; mc += 1) {
      sweep.push({
        mr: minR - 1,
        mc,
        x: (mc + 0.5) * CELL_WORLD_SIZE,
        z: z0 - sideOffset,
      });
    }
    for (let mc = minC; mc <= maxC; mc += 1) {
      sweep.push({
        mr: maxR + 1,
        mc,
        x: (mc + 0.5) * CELL_WORLD_SIZE,
        z: z1 + sideOffset,
      });
    }
    for (let mr = minR; mr <= maxR; mr += 1) {
      sweep.push({
        mr,
        mc: maxC + 1,
        x: x1 + sideOffset,
        z: (mr + 0.5) * CELL_WORLD_SIZE,
      });
      sweep.push({
        mr,
        mc: minC - 1,
        x: x0 - sideOffset,
        z: (mr + 0.5) * CELL_WORLD_SIZE,
      });
    }
    for (const cand of sweep) {
      if (selected.length >= 4) break;
      tryAcceptCandidate(cand);
    }
  }

  if (selected.length > 0) {
    return selected;
  }

  // 3. Guaranteed >= 1 fallback (safe open rim plot apron or nearest walkable pickup cell)
  if (isRimBuildingType(building.type)) {
    const yardPorch = getBuildingYardStations(building).standbyPorch;
    return [
      {
        x: yardPorch.x,
        z: yardPorch.z,
        lookX: bounds.cx,
        lookZ: bounds.cz,
        action: 'construct',
        dwellMinSec: 3.6,
        dwellMaxSec: 5.6,
      },
    ];
  }

  const pickup = findBuildingPickupCoord(state, building);
  if (isWalkableForVillager(state, pickup.row, pickup.col)) {
    return [
      makeStation(
        (pickup.col + 0.5) * CELL_WORLD_SIZE,
        (pickup.row + 0.5) * CELL_WORLD_SIZE,
      ),
    ];
  }

  const yardPorch = getBuildingYardStations(building).standbyPorch;
  return [
    {
      x: yardPorch.x,
      z: yardPorch.z,
      lookX: bounds.cx,
      lookZ: bounds.cz,
      action: 'construct',
      dwellMinSec: 3.6,
      dwellMaxSec: 5.6,
    },
  ];
}

/**
 * Picks the optimal unobstructed construction/upgrade work spot around ANY side
 * (North, South, East, West, or open corner) of `building` closest by true A* path cost
 * to a builder approaching from `(fromX, fromZ)`.
 *
 * Ensures builders never walk around to the far side of a scaffold when an unobstructed
 * edge is right in front of them, while gracefully routing around fences/walls/ponds/buildings.
 */
export function findNearestConstructionApproachStation(
  state: TownState,
  building: PlacedBuilding,
  fromX: number,
  fromZ: number,
): WorldWorkStation {
  const bounds = computePlotWorldBounds(building, 0.35);
  const minR = building.microRow;
  const maxR = minR + bounds.fh - 1;
  const minC = building.microCol;
  const maxC = minC + bounds.fw - 1;

  const x0 = bounds.worldX0;
  const x1 = bounds.worldX0 + bounds.worldW;
  const z0 = bounds.worldZ0;
  const z1 = bounds.worldZ0 + bounds.worldH;
  const sideOffset = 0.36;
  const cornerOffset = 0.26;

  const makeStation = (x: number, z: number): WorldWorkStation => {
    const nearX = Math.max(bounds.minX, Math.min(bounds.maxX, x));
    const nearZ = Math.max(bounds.minZ, Math.min(bounds.maxZ, z));
    return {
      x,
      z,
      lookX: nearX * 0.6 + bounds.cx * 0.4,
      lookZ: nearZ * 0.6 + bounds.cz * 0.4,
      action: 'construct',
      dwellMinSec: 3.6,
      dwellMaxSec: 5.6,
    };
  };

  const candidates: ApproachCandidate[] = [];
  const stationByCell = new Map<string, WorldWorkStation>();
  const register = (
    mr: number,
    mc: number,
    wx: number,
    wz: number,
    tieBreakPenalty = 0,
  ): void => {
    if (!isWalkableForVillager(state, mr, mc)) return;
    const key = `${mr}_${mc}`;
    if (stationByCell.has(key)) return;
    stationByCell.set(key, makeStation(wx, wz));
    candidates.push({ row: mr, col: mc, tieBreakPenalty });
  };

  // All walkable edge cells around North, South, West & East sides
  for (let mc = minC; mc <= maxC; mc += 1) {
    const cx = (mc + 0.5) * CELL_WORLD_SIZE;
    register(minR - 1, mc, cx, z0 - sideOffset, 0);
    register(maxR + 1, mc, cx, z1 + sideOffset, 0);
  }
  for (let mr = minR; mr <= maxR; mr += 1) {
    const cz = (mr + 0.5) * CELL_WORLD_SIZE;
    register(mr, minC - 1, x0 - sideOffset, cz, 0);
    register(mr, maxC + 1, x1 + sideOffset, cz, 0);
  }
  // Corners as soft fallback when flat edges are obstructed
  register(minR - 1, minC - 1, x0 - cornerOffset, z0 - cornerOffset, 0.35);
  register(minR - 1, maxC + 1, x1 + cornerOffset, z0 - cornerOffset, 0.35);
  register(maxR + 1, minC - 1, x0 - cornerOffset, z1 + cornerOffset, 0.35);
  register(maxR + 1, maxC + 1, x1 + cornerOffset, z1 + cornerOffset, 0.35);

  if (candidates.length > 0) {
    const fromCell: GridCoord = {
      row: Math.floor(fromZ / CELL_WORLD_SIZE),
      col: Math.floor(fromX / CELL_WORLD_SIZE),
    };
    const bestCell = findBestApproachCell(
      state,
      fromCell,
      candidates,
      minR + (bounds.fh - 1) * 0.5,
      minC + (bounds.fw - 1) * 0.5,
    );
    if (bestCell) {
      const matched = stationByCell.get(`${bestCell.row}_${bestCell.col}`);
      if (matched) return matched;
    }
  }

  // Fallback for boxed-in or rim buildings
  const fallbackList = getConstructionPerimeterStations(state, building);
  let best = fallbackList[0]!;
  let bestDist = Math.hypot(best.x - fromX, best.z - fromZ);
  for (let i = 1; i < fallbackList.length; i += 1) {
    const st = fallbackList[i]!;
    const d = Math.hypot(st.x - fromX, st.z - fromZ);
    if (d < bestDist) {
      bestDist = d;
      best = st;
    }
  }
  return best;
}

/**
 * Finds a clean walkable spectator vantage point `1–2` micro-cells outside the
 * front or side of `building`, staying clear of the hauler doorway pickup cell
 * and active construction perimeter stations while facing the building's yard/scaffold.
 */
export function getBuildingSpectatorSpot(
  state: TownState,
  building: PlacedBuilding,
): BuildingSpectatorSpot | null {
  const bounds = computePlotWorldBounds(building, 0.32);
  const minR = building.microRow;
  const maxR = minR + bounds.fh - 1;
  const minC = building.microCol;
  const maxC = minC + bounds.fw - 1;
  const midR = minR + Math.floor(bounds.fh / 2);
  const midC = minC + Math.floor(bounds.fw / 2);

  const pickup = findBuildingPickupCoord(state, building);
  const depot = buildingDepotCoord(building);
  const perimeterStations = getConstructionPerimeterStations(state, building);

  let lookX = bounds.cx;
  let lookZ = bounds.cz;
  if (!building.isUnderConstruction && !building.isUpgrading) {
    const yard = getBuildingYardStations(building);
    const focus = yard.sources[0] ?? yard.standbyPorch;
    lookX = bounds.cx * 0.5 + focus.x * 0.5;
    lookZ = bounds.cz * 0.5 + focus.z * 0.5;
  }

  const chebyshevRingOutside = (r: number, c: number): number => {
    const dr = r < minR ? minR - r : r > maxR ? r - maxR : 0;
    const dc = c < minC ? minC - c : c > maxC ? c - maxC : 0;
    return Math.max(dr, dc);
  };

  const isClearOfPickupAndBuilders = (
    r: number,
    c: number,
    strictClearance: boolean,
  ): boolean => {
    if (r === pickup.row && c === pickup.col) return false;
    if (r === depot.row && c === depot.col) return false;
    const ring = chebyshevRingOutside(r, c);
    if (ring < 1 || ring > 2) return false;
    if (!isWalkableForVillager(state, r, c)) return false;

    if (strictClearance) {
      if (Math.abs(r - pickup.row) + Math.abs(c - pickup.col) <= 1) {
        return false;
      }
      const wx = (c + 0.5) * CELL_WORLD_SIZE;
      const wz = (r + 0.5) * CELL_WORLD_SIZE;
      for (const pst of perimeterStations) {
        if (Math.hypot(wx - pst.x, wz - pst.z) < 0.65) {
          return false;
        }
      }
    }
    return true;
  };

  const rot = effectiveBuildingRotated(building);
  const curated: GridCoord[] = rot
    ? [
        // Rotated SE-facing front (`maxC + 2`) & visible flanks
        { row: minR + 1, col: maxC + 2 },
        { row: maxR - 1, col: maxC + 2 },
        { row: maxR + 1, col: maxC + 2 },
        { row: midR - 2, col: maxC + 2 },
        { row: midR + 2, col: maxC + 2 },
        { row: maxR + 2, col: maxC - 1 },
        { row: maxR + 2, col: midC },
        { row: maxR + 2, col: minC + 1 },
        { row: minR - 2, col: maxC - 1 },
        { row: minR - 2, col: midC },
      ]
    : [
        // Default SW-facing front (`maxR + 2`) & visible flanks
        { row: maxR + 2, col: minC + 1 },
        { row: maxR + 2, col: maxC - 1 },
        { row: maxR + 2, col: maxC + 1 },
        { row: maxR + 2, col: midC - 2 },
        { row: maxR + 2, col: midC + 2 },
        { row: maxR - 1, col: maxC + 2 },
        { row: midR, col: maxC + 2 },
        { row: minR + 1, col: maxC + 2 },
        { row: maxR - 1, col: minC - 2 },
        { row: midR, col: minC - 2 },
      ];

  for (const cand of curated) {
    if (isClearOfPickupAndBuilders(cand.row, cand.col, true)) {
      return {
        x: (cand.col + 0.5) * CELL_WORLD_SIZE,
        z: (cand.row + 0.5) * CELL_WORLD_SIZE,
        lookX,
        lookZ,
      };
    }
  }

  // Sweep full ring 2 then ring 1 around front & sides with strict pickup/builder clearance
  const ringCandidates: GridCoord[] = [];
  for (const d of [2, 1]) {
    for (let c = minC - d; c <= maxC + d; c += 1) {
      ringCandidates.push({ row: maxR + d, col: c });
    }
    for (let r = minR - d + 1; r <= maxR + d - 1; r += 1) {
      ringCandidates.push({ row: r, col: maxC + d });
      ringCandidates.push({ row: r, col: minC - d });
    }
    for (let c = minC - d; c <= maxC + d; c += 1) {
      ringCandidates.push({ row: minR - d, col: c });
    }
  }

  for (const cand of ringCandidates) {
    if (isClearOfPickupAndBuilders(cand.row, cand.col, true)) {
      return {
        x: (cand.col + 0.5) * CELL_WORLD_SIZE,
        z: (cand.row + 0.5) * CELL_WORLD_SIZE,
        lookX,
        lookZ,
      };
    }
  }

  // Tight-alley fallback: any walkable cell 1–2 micro-cells outside that never blocks `pickup`
  let bestFallback: GridCoord | null = null;
  let bestClearScore = Number.NEGATIVE_INFINITY;
  for (const cand of ringCandidates) {
    if (!isClearOfPickupAndBuilders(cand.row, cand.col, false)) continue;
    const wx = (cand.col + 0.5) * CELL_WORLD_SIZE;
    const wz = (cand.row + 0.5) * CELL_WORLD_SIZE;
    const pickupDist = Math.hypot(
      cand.row - pickup.row,
      cand.col - pickup.col,
    );
    let minBuilderDist = 4.0;
    for (const pst of perimeterStations) {
      const d = Math.hypot(wx - pst.x, wz - pst.z);
      if (d < minBuilderDist) minBuilderDist = d;
    }
    const score = minBuilderDist * 2.0 + pickupDist;
    if (score > bestClearScore) {
      bestClearScore = score;
      bestFallback = cand;
    }
  }

  if (!bestFallback) {
    return null;
  }

  return {
    x: (bestFallback.col + 0.5) * CELL_WORLD_SIZE,
    z: (bestFallback.row + 0.5) * CELL_WORLD_SIZE,
    lookX,
    lookZ,
  };
}

/**
 * Computes the world-space Farm Water Barrel (`prop_water_barrel`) position at the SE entrance
 * of `farm`, alongside a clear inward standing pour spot (`~0.44u` inward) transformed for
 * `farm.rotated`.
 */
export function getFarmWaterBarrelWorldAnchor(farm: PlacedBuilding): {
  readonly barrelX: number;
  readonly barrelZ: number;
  readonly standX: number;
  readonly standZ: number;
} {
  const lv = Math.max(1, Math.floor(farm.level));
  let blx: number;
  let blz: number;
  let slx: number;
  let slz: number;
  if (lv <= 2) {
    blx = 1.48;
    blz = 0.42;
    slx = 1.04;
    slz = 0.38;
  } else if (lv <= 5) {
    blx = 1.88;
    blz = 0.96;
    slx = 1.44;
    slz = 0.88;
  } else {
    blx = 2.34;
    blz = 1.48;
    slx = 1.90;
    slz = 1.38;
  }

  const fw = buildingFootprintWidth(farm);
  const fh = buildingFootprintHeight(farm);
  const cx = (farm.microCol + fw * 0.5) * CELL_WORLD_SIZE;
  const cz = (farm.microRow + fh * 0.5) * CELL_WORLD_SIZE;
  const rot = effectiveBuildingRotated(farm);

  return {
    barrelX: cx + (rot ? blz : blx),
    barrelZ: cz + (rot ? -blx : blz),
    standX: cx + (rot ? slz : slx),
    standZ: cz + (rot ? -slx : slz),
  };
}

/** Returns `true` iff world point `(x, z)` lies strictly within `building`'s plot bounds. */
export function isWorldPointInsideBuildingPlot(
  building: PlacedBuilding,
  x: number,
  z: number,
  margin = 0.2,
): boolean {
  const fw = buildingFootprintWidth(building);
  const fh = buildingFootprintHeight(building);
  const worldX0 = building.microCol * CELL_WORLD_SIZE;
  const worldZ0 = building.microRow * CELL_WORLD_SIZE;
  const worldW = fw * CELL_WORLD_SIZE;
  const worldH = fh * CELL_WORLD_SIZE;
  return (
    x >= worldX0 + margin &&
    x <= worldX0 + worldW - margin &&
    z >= worldZ0 + margin &&
    z <= worldZ0 + worldH - margin
  );
}
