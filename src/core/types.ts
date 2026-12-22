import type { FarmBedState } from './farming';
import type {
  ItemBag,
  SeedItemId,
  SeedPouch,
  StorableItemId,
  StorageDepotFamily,
} from './items';
import type { LivestockPenState, LivestockSpecies } from './livestock';
import type { WorkshopRecipeId } from './recipes';

export type TerrainType = 'GRASS' | 'FOREST' | 'ROCK';

export type MapSector =
  | 'CENTER_TOWN'
  | 'NORTHWEST_FOREST'
  | 'NORTHEAST_FOREST'
  | 'OUTSKIRTS';

export type BuildingCategory =
  | 'CIVIC'
  | 'HOUSING'
  | 'AGRICULTURE'
  | 'RAW_PRODUCER'
  | 'LIVESTOCK'
  | 'STORAGE'
  | 'WORKSHOP';

export type BuildingType =
  | 'TOWN_HALL'
  | 'TOWN_WELL'
  | 'COTTAGE'
  | 'FARM_PLOT'
  | 'LOGGING_CAMP'
  | 'STONE_QUARRY'
  | 'WOOD_STORAGE'
  | 'STONE_STORAGE'
  | 'GRANARY_BARN'
  | 'CHICKEN_COOP'
  | 'SHEEP_PASTURE'
  | 'COW_PASTURE'
  | 'PIG_PEN'
  | 'WINDMILL'
  | 'BAKERY'
  | 'SMOKEHOUSE'
  | 'DAIRY'
  | 'LOOM'
  | 'SAWMILL'
  | 'STONEMASON';

export type PathCategory = 'PATH' | 'BORDER' | 'GATE' | 'LIGHTING' | 'FURNITURE';

export type PathType =
  | 'DIRT_PATH'
  | 'WOOD_FENCE'
  | 'WOOD_GATE'
  | 'WOOD_TORCH'
  | 'STONE_WALL'
  | 'STONE_GATE'
  | 'STONE_ARCH_GATE'
  | 'COBBLE_PATH'
  | 'TRIMMED_HEDGE'
  | 'WOOD_BENCH'
  | 'STREET_LAMP';

export type TreeSpecies = 'OAK' | 'PINE' | 'BIRCH';
export type TreeGrowthStage = 'SAPLING' | 'MATURE' | 'ANCIENT';

export type GroundObstacleKind =
  | 'BRAMBLES'
  | 'DENSE_SHRUB'
  | 'FIELD_STONE'
  | 'MOSSY_BOULDER';

export type ObstacleClearingKind = 'CHOP_TREE' | 'CLEAR_OBSTACLE' | 'FILL_POND';

export interface TreeStageSpec {
  readonly stage: TreeGrowthStage;
  readonly displayName: string;
  readonly nextStage: TreeGrowthStage | null;
  readonly growthToNextSeconds: number | null;
  readonly chopSeconds: number;
  readonly woodYield: number;
  readonly pantryRationCost: number;
}

export interface GroundObstacleSpec {
  readonly kind: GroundObstacleKind;
  readonly displayName: string;
  readonly category: 'BRUSH' | 'STONE';
  readonly footprintSize: 1 | 2;
  readonly clearSeconds: number;
  readonly yieldItem: 'WOOD' | 'STONE';
  readonly yieldAmount: number;
  readonly pantryRationCost: number;
}

export interface ObstacleClearingJob {
  readonly kind: ObstacleClearingKind;
  readonly targetId: string;
  readonly totalSeconds: number;
  readonly remainingSeconds: number;
  readonly workerArrived: boolean;
}

export interface WildTree {
  readonly id: string;
  readonly species: TreeSpecies;
  readonly stage: TreeGrowthStage;
  readonly microRow: number;
  readonly microCol: number;
  readonly growthSecondsElapsed: number;
  readonly variantSeed: number;
  readonly clearingJob: ObstacleClearingJob | null;
}

export interface GroundObstacle {
  readonly id: string;
  readonly kind: GroundObstacleKind;
  readonly microRow: number;
  readonly microCol: number;
  readonly variantSeed: number;
  readonly clearingJob: ObstacleClearingJob | null;
}

export type PondSize = 'SMALL' | 'MEDIUM' | 'LARGE';

export interface PondSizeSpec {
  readonly size: PondSize;
  readonly displayName: string;
  readonly spawnWeight: number;
  readonly minRadiusWorld: number;
  readonly maxRadiusWorld: number;
  readonly minCells: number;
  readonly maxCells: number;
  readonly pantryRationCost: number;
  readonly fillSeconds: number;
  readonly duckCount: number;
  readonly structureBufferCells: number;
}

export interface PondShapeProfile {
  readonly centerX: number;
  readonly centerZ: number;
  readonly baseRadius: number;
  readonly aspect: number;
  readonly rotation: number;
  readonly shapeSeed: number;
}

export interface NaturalPond {
  readonly id: string;
  readonly name: string;
  readonly size?: PondSize;
  readonly shape?: PondShapeProfile;
  readonly cells: readonly GridCoord[];
  readonly fillDurationSeconds: number;
  readonly clearingJob: ObstacleClearingJob | null;
  /** Remaining fish currently swimming in this pond (`0..POND_MAX_FISH`). */
  readonly fishAvailable?: number;
  /** Seconds elapsed toward regenerating +1 fish (`POND_FISH_REGEN_SECONDS`). */
  readonly fishRegenElapsedSeconds?: number;
  /** Short tactile cast cooldown in seconds between consecutive pond fishing casts. */
  readonly fishingCooldownRemainingSeconds?: number;
}

export type DayPhase = 'DAWN' | 'DAY' | 'DUSK' | 'NIGHT';

export interface TownCost {
  readonly items: ItemBag;
}

export interface BuildingBlueprint {
  readonly category: BuildingCategory;
  /** Base Lv.1 footprint width (`0.5u` subunits); `FARM_PLOT` expands dynamically by level! */
  readonly footprintWidth: number;
  readonly footprintHeight: number;
  readonly producesItem?: StorableItemId;
  readonly storageDepot?: StorageDepotFamily;
  readonly livestockSpecies?: LivestockSpecies;
}

export interface BuildingDefinition {
  readonly type: BuildingType;
  readonly displayName: string;
  readonly allowedTerrain: TerrainType;
  readonly unlockTownHallLevel: number;
  readonly maxLevel: number;
  readonly maxWorkers: number;
  /** False for Bakery Bakers, Smokehouse Cooks, Town Hall, and Cottages. */
  readonly consumesFoodUpkeep: boolean;
  readonly description: string;
  readonly workerRoleTitle: string;
  readonly blueprint: BuildingBlueprint;
}

/**
 * Unified craft queue slot used across all 7 workshops (`Windmill`, `Bakery`, `Smokehouse`,
 * `Dairy`, `Loom`, `Sawmill`, `Stonemason`).
 */
export interface CraftQueueSlot {
  /** Stable unique slot identifier (`slot_<buildingId>_<serial>`) preventing index-shift double cancels. */
  readonly id?: string;
  readonly recipeId: WorkshopRecipeId;
  readonly batchCount: number;
  readonly outputItem: StorableItemId;
  readonly outputQty: number;
  readonly paidInputs: ItemBag;
  readonly elapsedSeconds: number;
  readonly totalSeconds: number;
}

export type HaulerTripPhase = 'TO_PRODUCER' | 'TO_DROPOFF';

export interface HaulerTripState {
  readonly phase: HaulerTripPhase;
  readonly targetBuildingId: string;
  /** Multi-item unit-bounded cargo loaded onto this Hauler during `TO_DROPOFF`. */
  readonly cargo: ItemBag;
  /** Harvested bonus Seeds hauled by `GRANARY_BARN` directly into the player's RPG Inventory Bag. */
  readonly seedCargo?: SeedPouch;
  readonly carryUnits: number;
  readonly legElapsedSeconds: number;
  readonly legTotalSeconds: number;
}

export type WaterFetchPhase = 'TO_WELL' | 'TO_FARM';

export interface WaterFetchTripState {
  readonly phase: WaterFetchPhase;
  readonly workerSlotIndex: 0 | 1;
  readonly wellBuildingId: string;
  readonly waterAmount: number;
  readonly legElapsedSeconds: number;
  readonly legTotalSeconds: number;
}

export interface HaulerDropoffEvent {
  readonly storageId: string;
  readonly row: number;
  readonly col: number;
  readonly items: ItemBag;
  readonly seeds?: SeedPouch;
  readonly totalUnits: number;
}

export type PlacementCellStatus =
  | 'OK'
  | 'REFUND_ROAD'
  | 'BLOCKED_TERRAIN'
  | 'BLOCKED_BUILDING'
  | 'BLOCKED_OBSTACLE'
  | 'BLOCKED_CONSTRUCT';

export interface PathDefinition {
  readonly type: PathType;
  readonly displayName: string;
  readonly category: PathCategory;
  readonly unlockTownHallLevel: number;
  readonly footprintWidth: 1 | 2;
  readonly footprintHeight: 1 | 2;
  readonly rotatable: boolean;
  readonly blocksMovement: boolean;
  readonly isRoad: boolean;
  readonly connectsAsWall: boolean;
  readonly emitsNightLight: boolean;
  readonly speedMultiplier: number;
  readonly cost: TownCost;
}

export interface GridCoord {
  readonly row: number;
  readonly col: number;
}

export interface MicroBounds {
  readonly minMacroRow: number;
  readonly maxMacroRow: number;
  readonly minMacroCol: number;
  readonly maxMacroCol: number;
  readonly minMicroRow: number;
  readonly maxMicroRow: number;
  readonly minMicroCol: number;
  readonly maxMicroCol: number;
  readonly grassMinMicroRow: number;
  readonly grassMaxMicroRow: number;
  readonly grassMinMicroCol: number;
  readonly grassMaxMicroCol: number;
}

export interface IsoPoint {
  readonly x: number;
  readonly y: number;
}

export interface WorldPoint3D {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface PlacedBuilding {
  readonly id: string;
  readonly type: BuildingType;
  /** Host macro tile row. */
  readonly row: number;
  /** Host macro tile column. */
  readonly col: number;
  readonly level: number;
  readonly assignedWorkers: number;
  readonly customName: string;
  readonly productionProgress: number;
  /** Multi-item local output crate stored at this building (collected via menu or Hauler). */
  readonly storedItems: ItemBag;
  /** Harvested bonus Seeds held safely in a `FARM_PLOT` crate until collected or hauled by `GRANARY_BARN`. */
  readonly storedSeeds?: SeedPouch;
  readonly cycleSecondsElapsed: number;
  readonly microRow: number;
  readonly microCol: number;
  readonly rotated: boolean;
  readonly isUnderConstruction: boolean;
  readonly constructionSecondsRemaining: number;
  readonly constructionSecondsTotal: number;
  readonly isUpgrading: boolean;
  /** False while the assigned Builder villager is still walking ("En route") to the scaffold. */
  readonly builderArrived?: boolean;
  /** False while a newly assigned or relocated building worker/hauler is still walking ("En route") to the plot. */
  readonly workerArrived?: boolean;
  /** Open-air plantable crop beds (`FARM_PLOT` only: 2..11 beds across Lv.1..10). */
  readonly cropBeds?: readonly FarmBedState[];
  /** When enabled on a `FARM_PLOT`, harvested beds automatically replant `lastSeedId` from `seedPouch`. */
  readonly autoReplant?: boolean;
  /** Local Farm Plot water barrel supply (`0..farmMaxWaterForLevel(level)`). */
  readonly waterCurrent?: number;
  /** Authoritative active bucket-fetching trip between `FARM_PLOT` and `TOWN_WELL`. */
  readonly waterTrip?: WaterFetchTripState | null;
  /** Breeding-free zero-trough livestock pen (`CHICKEN_COOP`, `SHEEP_PASTURE`, `COW_PASTURE`, `PIG_PEN`). */
  readonly livestock?: LivestockPenState | null;
  /** Unified recipe queue across all 7 workshops (`WINDMILL`, `BAKERY`, `SMOKEHOUSE`, `DAIRY`, `LOOM`, `SAWMILL`, `STONEMASON`). */
  readonly craftQueue?: readonly CraftQueueSlot[];
  /** Optional auto-maintain recipe executed automatically when `craftQueue` is empty and destination room allows. */
  readonly standingRecipeId?: WorkshopRecipeId | null;
  /** Authoritative weight-based active hauling trip (`WOOD_STORAGE`, `STONE_STORAGE`, `GRANARY_BARN`). */
  readonly haulerTrip?: HaulerTripState | null;
}

export interface GridTile {
  readonly row: number;
  readonly col: number;
  readonly terrain: TerrainType;
  readonly sector: MapSector;
  readonly building: PlacedBuilding | null;
}

export type VillagerRole =
  | 'IDLE'
  | 'FARMER'
  | 'LUMBERJACK'
  | 'MINER'
  | 'RANCHER'
  | 'SHEPHERD'
  | 'WOOD_HAULER'
  | 'STONE_HAULER'
  | 'BARN_HAULER'
  | 'MILLER'
  | 'BAKER'
  | 'COOK'
  | 'DAIRYMAN'
  | 'WEAVER'
  | 'SAWYER'
  | 'STONEMASON';

export type VillagerActivity =
  | 'IDLE'
  | 'WALKING'
  | 'WORKING_BUILDING'
  | 'CHOPPING_TREE'
  | 'CLEARING_OBSTACLE'
  | 'FILLING_POND'
  | 'HAULING_TO_PLOT'
  | 'HAULING_TO_DROPOFF';

export interface WorldClockSnapshot {
  readonly cycleSeconds: number;
  readonly dayNumber: number;
  readonly normalizedTimeOfDay: number;
  readonly phase: DayPhase;
  readonly isNight: boolean;
  readonly daylightFactor: number;
  readonly artificialLightFactor: number;
  readonly twilightWarmth: number;
}

export interface OfflineEarningsReport {
  readonly offlineMillis: number;
  readonly simulatedMillis: number;
  readonly earnedItems: ItemBag;
  readonly rationsConsumed: number;
  readonly activeWorkersCount: number;
  readonly clockSource: string;
}

export interface ProductionRatesPerHour {
  readonly woodPerHour: number;
  readonly stonePerHour: number;
  readonly pantryDrainPerHour: number;
}

export type SouthGateSide = 'SE' | 'SW';

export interface TravelingMerchantOffer {
  readonly id: string;
  readonly giveItem: StorableItemId;
  readonly giveQty: number;
  /** Either a storable good OR a Seed Pouch item (never livestock!). */
  readonly receiveItem: StorableItemId | SeedItemId;
  readonly receiveIsSeed: boolean;
  readonly receiveQty: number;
  readonly claimed: boolean;
}

export interface TravelingMerchantState {
  readonly visitDayNumber: number;
  readonly gateSide: SouthGateSide;
  /** Increments immediately whenever all 3 trades in a batch are completed during the same day. */
  readonly batchSerial: number;
  /** Town Hall level for which this cart batch was generated (enables automatic refresh on TH upgrade). */
  readonly townHallLevel?: number;
  readonly offers: readonly TravelingMerchantOffer[];
}

export type CharterOrderSlotKind =
  | 'SURPLUS_FREIGHT'
  | 'PROVISION_CRATE'
  | 'GRAND_CHARTER';

export interface CharterOrderReward {
  readonly items?: ItemBag;
  readonly seeds?: SeedPouch;
  readonly charterSeals?: number;
}

export interface CharterOrder {
  readonly id: string;
  readonly slotIndex: 0 | 1 | 2;
  readonly kind: CharterOrderSlotKind;
  readonly title: string;
  readonly cost: ItemBag;
  readonly reward: CharterOrderReward;
  readonly claimed: boolean;
}

export interface CharterBoardState {
  readonly rotationIndex: number;
  readonly townHallLevel: number;
  readonly orders: readonly CharterOrder[];
}

export type NatureFindKind =
  | 'WILD_SEEDS'
  | 'FALLEN_BRANCH'
  | 'LOOSE_PEBBLES';

export interface NatureFindSpec {
  readonly kind: NatureFindKind;
  readonly displayName: string;
  readonly yieldItem: StorableItemId | SeedItemId;
  readonly isSeed: boolean;
  readonly baseYield: number;
  readonly perTownHallBonus: number;
}

export interface NatureFind {
  readonly id: string;
  readonly kind: NatureFindKind;
  readonly microRow: number;
  readonly microCol: number;
  readonly variantSeed: number;
}

export interface TownState {
  readonly worldSeed: number;
  readonly tiles: readonly GridTile[];
  /** Town Pantry Rations stocked from real Bakery, Dairy & Smokehouse dishes (`0..pantryCap`). */
  readonly pantryRations: number;
  /** Unified sparse inventory storing both the 7 Core Materials and RPG Inventory items (Ingredients & Meals). */
  readonly inventory: ItemBag;
  /** Dedicated Seeds stored inside RPG Inventory slots. */
  readonly seedPouch: SeedPouch;
  readonly lastTrueTimestampMillis: number;
  readonly lastClockSource: string;
  readonly isNtpSynced: boolean;
  readonly totalTicks: number;
  readonly paths: Readonly<Record<string, PathType>>;
  readonly pathRotations?: Readonly<Record<string, boolean>>;
  readonly foodConsumptionRemainderSeconds: number;
  readonly regrowthRemainderSeconds: number;
  readonly regrowthRollCount: number;
  readonly worldClockSeconds: number;
  readonly dayNumber: number;
  readonly wildTrees: readonly WildTree[];
  readonly groundObstacles: readonly GroundObstacle[];
  readonly ponds: readonly NaturalPond[];
  readonly travelingMerchant?: TravelingMerchantState | null;
  readonly merchantLastRolledDay?: number;
  /** 6-hour rotating Frontier Caravan Charter Orders (unlocks at TH3; 3rd Grand Charter at TH4+). */
  readonly charterBoard?: CharterBoardState | null;
  /** Permanent cosmetic prestige count earned from completing Grand Charter Orders. */
  readonly charterSeals?: number;
  readonly natureFinds?: readonly NatureFind[];
  readonly natureFindRemainderSeconds?: number;
  readonly natureFindRollCount?: number;
  readonly nextBuildingSerial?: number;
  /** Monotonic serial for stable unique workshop `CraftQueueSlot.id` tokens. */
  readonly nextCraftSlotSerial?: number;
  /** Deterministic counter incremented on each Farm Plot bed harvest for hybrid seed rolls. */
  readonly harvestSerial?: number;
}

export type ActionFailureCode =
  | 'OUT_OF_BOUNDS'
  | 'INVALID_TERRAIN'
  | 'FOOTPRINT_OBSTRUCTED'
  | 'EXPANSION_NEEDS_SPACE'
  | 'MACRO_ALIGNMENT_REQUIRED'
  | 'NO_HOST_TILE'
  | 'BUILDING_LOCKED'
  | 'BUILDING_LIMIT_REACHED'
  | 'INSUFFICIENT_RESOURCES'
  | 'INSUFFICIENT_SEEDS'
  | 'INSUFFICIENT_WATER'
  | 'NOT_FOUND'
  | 'UNDER_CONSTRUCTION'
  | 'ALREADY_UNDER_CONSTRUCTION'
  | 'ALREADY_CLEARING'
  | 'TOWN_HALL_LEVEL_REQUIRED'
  | 'MAX_LEVEL_REACHED'
  | 'INSUFFICIENT_VILLAGERS'
  | 'NOT_A_WORKSHOP'
  | 'NOT_A_FARM'
  | 'NOT_A_LIVESTOCK_PEN'
  | 'NO_WORKER_ASSIGNED'
  | 'RECIPE_LOCKED'
  | 'RECIPE_QUEUE_FULL'
  | 'INVALID_QUEUE_INDEX'
  | 'INVALID_BED_INDEX'
  | 'BED_ALREADY_PLANTED'
  | 'BED_EMPTY'
  | 'SEED_LOCKED'
  | 'PEN_FULL'
  | 'TROUGH_FULL'
  | 'BREED_REQUIREMENTS_NOT_MET'
  | 'BREED_ON_COOLDOWN'
  | 'ANIMAL_NOT_READY'
  | 'ITEM_NOT_EDIBLE'
  | 'PANTRY_FULL'
  | 'PANTRY_NEARLY_FULL'
  | 'POND_NO_FISH'
  | 'POND_COOLDOWN'
  | 'INVALID_QUANTITY'
  | 'INVALID_WORKER_DELTA'
  | 'WORKERS_NOT_ACCEPTED'
  | 'NO_WORKERS_TO_REMOVE'
  | 'WORKER_LIMIT_REACHED'
  | 'NO_IDLE_VILLAGERS'
  | 'CANNOT_MOVE_BUILDING'
  | 'SWAP_TARGET_MISMATCH'
  | 'CANNOT_DEMOLISH_TOWN_HALL'
  | 'CANNOT_DEMOLISH_TOWN_WELL'
  | 'LAST_COTTAGE_PROTECTED'
  | 'PATH_LOCKED'
  | 'PATH_ALREADY_EXISTS'
  | 'NO_TILE_CHANGES'
  | 'NOTHING_TO_COLLECT'
  | 'STORAGE_FULL'
  | 'MERCHANT_UNAVAILABLE'
  | 'OFFER_ALREADY_CLAIMED';

export interface EngineActionSuccess {
  readonly ok: true;
  readonly newState: TownState;
  readonly message: string;
  readonly offlineReport?: OfflineEarningsReport;
  readonly haulerDropoffs?: readonly HaulerDropoffEvent[];
}

export interface EngineActionFailure {
  readonly ok: false;
  readonly code: ActionFailureCode;
  readonly message: string;
}

export type EngineActionResult = EngineActionSuccess | EngineActionFailure;

export interface PlacementPreviewState {
  readonly type: BuildingType;
  readonly microRow: number;
  readonly microCol: number;
  readonly rotated: boolean;
  readonly isValid: boolean;
  readonly cost: TownCost;
  readonly swapBuildingId?: string | null;
  readonly swapBuildingType?: BuildingType | null;
  readonly upgradeTargetLevel?: number | null;
}

export const CURRENT_SAVE_VERSION = 7 as const;

export interface SaveEnvelope {
  readonly saveVersion: typeof CURRENT_SAVE_VERSION;
  readonly savedAtMillis: number;
  readonly state: TownState;
}
