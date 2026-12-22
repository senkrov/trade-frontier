import * as fs from 'node:fs';
import * as path from 'node:path';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  ALL_LIVESTOCK_SPECIES,
  CELL_WORLD_SIZE,
  DAY_DURATION_SECONDS,
  applyDevFinishTimers,
  assignWorkers,
  breedLivestockAnimal,
  buyLivestockAnimal,
  computeMapMicroBounds,
  confirmBuildPlacement,
  executeMerchantTrade,
  expandTownMapForLevel,
  generateInitialTownState,
  generateTravelingMerchantVisit,
  getTravelingMerchantWorldPos,
  refillLivestockTrough,
  stepTravelingMerchantForClock,
  upgradeBuilding,
  type BuildingType,
  type CraftQueueSlot,
  type PlacedBuilding,
  type TownState,
} from '../../src/core';
import {
  AssetRegistry,
  BOOT_ESSENTIAL_MODEL_IDS,
  HERO_SLICE_MODEL_IDS,
  SheepFlockController,
  V2InterimVisualKit,
  chimneyLocalOffsetFor,
  computeLivestockVisualProfile,
  computeWindmillTargetSpeedMultiplier,
  computeWorldDirtyKeys,
  createQuackSharedUniforms,
  evaluateAtmosphericMistFactor,
  evaluateTerrainElevation,
  getSelectionWorldAnchor,
  hasDedicatedLivestockModel,
  isBuildingEmittingWorkshopSmoke,
  livestockModelIdFor,
} from '../../src/render';
import {
  DYNAMIC_SHADOW_LAYER,
  FOLIAGE_SHADOW_LAYER,
  SHADOW_CASTER_LAYER,
} from '../../src/render/quackShader';
import {
  MAX_PUFF_PARTICLES,
  MAX_SHARD_PARTICLES,
  WorldVfxSystem,
} from '../../src/render/vfxSystem';
import {
  clampToSpeciesOpenPen,
  getSpeciesPenLayout,
  isInsideSpeciesOpenPen,
} from '../../src/render/v2InterimKit';

function makeUnlockedV1Town(thLevel = 4): TownState {
  let state = generateInitialTownState({
    worldSeed: 9091,
    populateWilderness: false,
    initialTrueTimestampMillis: 1_700_000_000_000,
  });
  state = {
    ...state,
    pantryRations: 5_000,
    wildTrees: [],
    groundObstacles: [],
    ponds: [],
    inventory: {
      WOOD: 20_000,
      STONE: 20_000,
      WHEAT: 20_000,
      CORN: 2_000,
      POTATO: 2_000,
      WOOL: 10_000,
      MILLED_LUMBER: 10_000,
      CUT_STONE: 10_000,
      ANIMAL_FEED: 500,
      FISH: 200,
      FLOUR: 200,
    },
  };
  for (let lv = 2; lv <= thLevel; lv += 1) {
    const exp = expandTownMapForLevel(state, lv, true);
    state = {
      ...state,
      tiles: exp.tiles.map((t) =>
        t.building?.type === 'TOWN_HALL'
          ? { ...t, building: { ...t.building, level: lv } }
          : t,
      ),
      wildTrees: [],
      groundObstacles: [],
      ponds: [],
    };
  }
  return state;
}

describe('v1.0 Sole NPC Trader — Daily Daytime Traveling Cart (SE / SW South Gate)', () => {
  it('parks the daily Traveling Cart cleanly outside SE & SW South Gates across TH1..TH10 inside the mist margin', () => {
    for (const thLevel of [1, 4, 7, 10]) {
      const state = makeUnlockedV1Town(thLevel);
      const bounds = computeMapMicroBounds(state);
      const playMinX = bounds.minMicroCol * CELL_WORLD_SIZE;
      const playMaxX = (bounds.maxMicroCol + 1) * CELL_WORLD_SIZE;
      const playMinZ = bounds.minMicroRow * CELL_WORLD_SIZE;
      const playMaxZ = (bounds.maxMicroRow + 1) * CELL_WORLD_SIZE;
      const grassMaxX = (bounds.grassMaxMicroCol + 1) * CELL_WORLD_SIZE;
      const grassMaxZ = (bounds.grassMaxMicroRow + 1) * CELL_WORLD_SIZE;

      const seCart = getTravelingMerchantWorldPos(bounds, 'SE');
      const swCart = getTravelingMerchantWorldPos(bounds, 'SW');

      // Strictly outside playable SE / SW fence borders and aligned with gate approach
      expect(seCart.x).toBeGreaterThan(grassMaxX + 1.5);
      expect(seCart.yaw).toBeCloseTo(Math.PI * 0.5, 5);
      expect(swCart.z).toBeGreaterThan(grassMaxZ + 1.5);
      expect(swCart.yaw).toBeCloseTo(0, 5);

      // Clearly legible inside the atmospheric mist margin
      const fogBounds = { x: playMinX, y: playMaxX, z: playMinZ, w: playMaxZ };
      expect(evaluateAtmosphericMistFactor(seCart.x, seCart.z, fogBounds)).toBeLessThan(0.15);
      expect(evaluateAtmosphericMistFactor(swCart.x, swCart.z, fogBounds)).toBeLessThan(0.15);

      // Clean finite terrain elevation
      expect(Number.isFinite(evaluateTerrainElevation(state.ponds, seCart.x, seCart.z, bounds))).toBe(true);
      expect(Number.isFinite(evaluateTerrainElevation(state.ponds, swCart.x, swCart.z, bounds))).toBe(true);
    }
  });

  it('resolves selection anchor for the Traveling Cart during Dawn-Dusk and returns null after Dusk departure', () => {
    const base = makeUnlockedV1Town(4);
    const visit = generateTravelingMerchantVisit(base.worldSeed, 1, 4, 0, 'SE');
    const dayState: TownState = {
      ...base,
      dayNumber: 1,
      worldClockSeconds: 300,
      travelingMerchant: visit,
    };
    const bounds = computeMapMicroBounds(dayState);
    const expectedPos = getTravelingMerchantWorldPos(bounds, visit.gateSide);

    const anchor = getSelectionWorldAnchor(dayState, { kind: 'merchant' });
    expect(anchor).not.toBeNull();
    expect(anchor!.worldX).toBeCloseTo(expectedPos.x, 5);
    expect(anchor!.worldZ).toBeCloseTo(expectedPos.z, 5);
    expect(anchor!.topWorldY).toBeGreaterThan(anchor!.baseWorldY);
    expect(anchor!.footprintRadius).toBeGreaterThan(1.0);

    // After Dusk, cart departs cleanly and selection anchor becomes null
    const steppedNight = stepTravelingMerchantForClock({
      currentMerchant: dayState.travelingMerchant,
      lastRolledDay: dayState.merchantLastRolledDay,
      worldSeed: dayState.worldSeed,
      dayNumber: dayState.dayNumber,
      worldClockSeconds: DAY_DURATION_SECONDS + 15,
      townHallLevel: 4,
    });
    expect(steppedNight.travelingMerchant).toBeNull();
    const nightState: TownState = {
      ...dayState,
      worldClockSeconds: DAY_DURATION_SECONDS + 15,
      travelingMerchant: steppedNight.travelingMerchant,
    };
    expect(getSelectionWorldAnchor(nightState, { kind: 'merchant' })).toBeNull();
  });

  it('keeps merchantKey invariant across claimed trades & same-day batchSerial rolls (zero flicker) while updating on arrival, gate/day change, and departure', () => {
    const base = makeUnlockedV1Town(4);
    const withoutCart: TownState = { ...base, travelingMerchant: null };
    const kAbsent = computeWorldDirtyKeys(withoutCart);
    expect(kAbsent.merchantKey).toBe('NONE');

    const visit = generateTravelingMerchantVisit(base.worldSeed, 1, 4, 0, 'SE');
    const exactRequiredInventory: Record<string, number> = {};
    for (const o of visit.offers) {
      exactRequiredInventory[o.giveItem] = (exactRequiredInventory[o.giveItem] ?? 0) + o.giveQty;
    }
    let state: TownState = {
      ...base,
      dayNumber: 1,
      worldClockSeconds: 180,
      travelingMerchant: visit,
      inventory: exactRequiredInventory,
    };
    const kArrived = computeWorldDirtyKeys(state);
    expect(kArrived.merchantKey).toContain('1:SE:');
    expect(kArrived.terrainKey).toBe(kAbsent.terrainKey);
    expect(kArrived.horizonKey).toBe(kAbsent.horizonKey);
    expect(kArrived.flatRoadsKey).toBe(kAbsent.flatRoadsKey);

    // Complete all 3 offers in batch 0 -> increments batchSerial to 1 on the same day without rebuilding cart mesh!
    for (const offer of visit.offers) {
      const res = executeMerchantTrade(state, offer.id);
      expect(res.ok, res.message).toBe(true);
      if (res.ok) state = res.newState;
      const kAfter = computeWorldDirtyKeys(state);
      expect(kAfter.merchantKey).toBe(kArrived.merchantKey);
    }
    expect(state.travelingMerchant?.batchSerial).toBe(1);
    expect(state.travelingMerchant?.gateSide).toBe('SE');
    expect(computeWorldDirtyKeys(state).merchantKey).toBe(kArrived.merchantKey);

    // Next day / opposite gate updates merchantKey cleanly without touching terrain
    const nextDayState: TownState = {
      ...state,
      dayNumber: 2,
      travelingMerchant: generateTravelingMerchantVisit(state.worldSeed, 2, 4, 0, 'SW'),
    };
    const kNextDay = computeWorldDirtyKeys(nextDayState);
    expect(kNextDay.merchantKey).toContain('2:SW:');
    expect(kNextDay.merchantKey).not.toBe(kArrived.merchantKey);
    expect(kNextDay.terrainKey).toBe(kArrived.terrainKey);

    // Dusk departure returns merchantKey cleanly to NONE
    const kDeparted = computeWorldDirtyKeys({ ...nextDayState, travelingMerchant: null });
    expect(kDeparted.merchantKey).toBe('NONE');
  });

  it('preloads merchant_wagon at cold boot with articulated wheel, hitch-shaft & stall-display nodes while excluding retired stall/pier/boat models', () => {
    expect(BOOT_ESSENTIAL_MODEL_IDS).toContain('merchant_wagon');
    for (const retiredId of ['frontier_market_stall', 'coastal_trade_pier', 'trade_boat'] as const) {
      expect(HERO_SLICE_MODEL_IDS).toContain(retiredId);
      expect(BOOT_ESSENTIAL_MODEL_IDS).not.toContain(retiredId);
    }

    const assets = new AssetRegistry(createQuackSharedUniforms());
    const wagon = assets.instantiate('merchant_wagon');
    expect(wagon.getObjectByName('Merchant_Wagon')).toBeDefined();
    expect(wagon.getObjectByName('Rotor_Wheel_Front')).toBeDefined();
    expect(wagon.getObjectByName('Rotor_Wheel_Rear')).toBeDefined();
    expect(wagon.getObjectByName('Prop_Hitch_Shafts')).toBeDefined();
    expect(wagon.getObjectByName('Prop_Stall_Display')).toBeDefined();
    assets.dispose();
  });
});

describe('v1.0 Workshop Smoke (Smokehouse), Windmill Sails & Pooled VFX', () => {
  it('emits Smokehouse chimney smoke when actively crafting (even when hungry) and pauses when idle/unstaffed/full', () => {
    for (let lv = 1; lv <= 10; lv += 1) {
      const offset = chimneyLocalOffsetFor('SMOKEHOUSE', lv);
      expect(offset, `Smokehouse Lv.${lv} chimney offset`).not.toBeNull();
      expect(offset!.warmHearth).toBe(true);
      expect(offset!.eveningOnly).toBe(false);
    }

    const baseState = makeUnlockedV1Town(4, 30);
    const sampleQueue: readonly CraftQueueSlot[] = [
      {
        recipeId: 'SMOKE_FISH',
        batchCount: 1,
        outputItem: 'SMOKED_FISH',
        outputQty: 2,
        paidInputs: { FISH: 2, WOOD: 1 },
        elapsedSeconds: 10,
        totalSeconds: 120,
      },
    ];
    const smokehouse: PlacedBuilding = {
      id: 'b_smoke_1',
      type: 'SMOKEHOUSE',
      row: 3,
      col: 4,
      level: 1,
      assignedWorkers: 1,
      customName: '',
      productionProgress: 0,
      storedItems: {},
      cycleSecondsElapsed: 0,
      microRow: 30,
      microCol: 40,
      rotated: false,
      isUnderConstruction: false,
      constructionSecondsRemaining: 0,
      constructionSecondsTotal: 0,
      isUpgrading: false,
      craftQueue: sampleQueue,
    };

    expect(isBuildingEmittingWorkshopSmoke(baseState, smokehouse)).toBe(true);
    // Exempt from hunger just like Bakery so players can always cook food to recover
    const hungryState: TownState = { ...baseState, pantryRations: 0 };
    expect(isBuildingEmittingWorkshopSmoke(hungryState, smokehouse)).toBe(true);
    // Pauses when idle, unstaffed, or under construction
    expect(isBuildingEmittingWorkshopSmoke(baseState, { ...smokehouse, craftQueue: [] })).toBe(false);
    expect(isBuildingEmittingWorkshopSmoke(baseState, { ...smokehouse, assignedWorkers: 0 })).toBe(false);
    expect(
      isBuildingEmittingWorkshopSmoke(baseState, { ...smokehouse, isUnderConstruction: true }),
    ).toBe(false);
  });

  it('computes Windmill_Sails target speed multiplier smoothly across active milling, idle breeze, and construction', () => {
    const baseState = makeUnlockedV1Town(4, 30);
    const flourSlot: readonly CraftQueueSlot[] = [
      {
        recipeId: 'MILL_FLOUR',
        batchCount: 1,
        outputItem: 'FLOUR',
        outputQty: 2,
        paidInputs: { WHEAT: 3 },
        elapsedSeconds: 0,
        totalSeconds: 90,
      },
    ];
    const mill: PlacedBuilding = {
      id: 'b_mill_1',
      type: 'WINDMILL',
      row: 3,
      col: 4,
      level: 1,
      assignedWorkers: 1,
      customName: '',
      productionProgress: 0,
      storedItems: {},
      cycleSecondsElapsed: 0,
      microRow: 30,
      microCol: 40,
      rotated: false,
      isUnderConstruction: false,
      constructionSecondsRemaining: 0,
      constructionSecondsTotal: 0,
      isUpgrading: false,
      craftQueue: flourSlot,
    };

    expect(computeWindmillTargetSpeedMultiplier(baseState, mill)).toBe(1.0);
    expect(computeWindmillTargetSpeedMultiplier(baseState, { ...mill, craftQueue: [] })).toBeCloseTo(
      0.16,
      4,
    );
    expect(
      computeWindmillTargetSpeedMultiplier(baseState, { ...mill, assignedWorkers: 0 }),
    ).toBeCloseTo(0.16, 4);
    expect(
      computeWindmillTargetSpeedMultiplier({ ...baseState, pantryRations: 0 }, mill),
    ).toBeCloseTo(0.5, 4);
    expect(
      computeWindmillTargetSpeedMultiplier(baseState, { ...mill, isUnderConstruction: true }),
    ).toBe(0);
  });

  it('WorldVfxSystem v1.0 seed-plant, livestock-feed, and fishing-splash bursts stay within 2 draw calls and off shadow layers', () => {
    const uniforms = createQuackSharedUniforms();
    const vfx = new WorldVfxSystem(uniforms);

    expect(vfx.group.children.length).toBeLessThanOrEqual(2);
    for (const child of vfx.group.children) {
      expect(child.layers.isEnabled(SHADOW_CASTER_LAYER)).toBe(false);
      expect(child.layers.isEnabled(FOLIAGE_SHADOW_LAYER)).toBe(false);
      expect(child.layers.isEnabled(DYNAMIC_SHADOW_LAYER)).toBe(false);
    }

    vfx.emitSeedPlantPuff(18, 0.3, 18);
    expect(vfx.activeShardCount).toBeGreaterThanOrEqual(9);
    expect(vfx.activePuffCount).toBeGreaterThanOrEqual(4);

    const shardsAfterSeed = vfx.activeShardCount;
    vfx.emitLivestockFeedPuff(20, 0.4, 20);
    expect(vfx.activeShardCount).toBeGreaterThan(shardsAfterSeed);

    const shardsAfterFeed = vfx.activeShardCount;
    vfx.emitFishingSplash(24, -0.1, 24);
    expect(vfx.activeShardCount).toBeGreaterThan(shardsAfterFeed);
    expect(vfx.activeShardCount).toBeLessThanOrEqual(MAX_SHARD_PARTICLES);
    expect(vfx.activePuffCount).toBeLessThanOrEqual(MAX_PUFF_PARTICLES);

    // Expire cleanly to zero
    for (let i = 0; i < 60; i += 1) {
      vfx.update(0.05, i * 0.05);
    }
    expect(vfx.activeShardCount).toBe(0);
    expect(vfx.activePuffCount).toBe(0);
    vfx.dispose();
  });
});

describe('v1.0 4-Species Livestock Visual Polish (Baby / Adult / Ready-For-Harvest & Dedicated GLB Promotion)', () => {
  it('differentiates all 4 species and baby scales on fallback models while locking scale = 1.0 & null tint on dedicated GLBs', () => {
    for (const species of ALL_LIVESTOCK_SPECIES) {
      const babyFb = computeLivestockVisualProfile(species, 'BABY', false);
      const adultFb = computeLivestockVisualProfile(species, 'ADULT', false);
      const readyFb = computeLivestockVisualProfile(species, 'READY_FOR_HARVEST', false);

      // Babies are unmistakably smaller & livelier than adults
      expect(babyFb.scaleX).toBeLessThan(adultFb.scaleX * 0.65);
      expect(babyFb.scaleY).toBeLessThan(adultFb.scaleY * 0.65);
      expect(babyFb.hopHeight).toBeGreaterThan(adultFb.hopHeight);
      expect(babyFb.speedMult).toBeGreaterThan(adultFb.speedMult);
      expect(babyFb.strideFreqMult).toBeGreaterThan(adultFb.strideFreqMult);

      // READY_FOR_HARVEST adds gentle subtle fullness (never extreme/gaudy)
      expect(readyFb.scaleX).toBeGreaterThan(adultFb.scaleX);
      expect(readyFb.scaleX).toBeLessThan(adultFb.scaleX * 1.15);
      expect(readyFb.scaleY).toBeGreaterThan(adultFb.scaleY);

      // Dedicated real GLB keeps natural 1.0 proportions & zero forced fallback tint
      const babyReal = computeLivestockVisualProfile(species, 'BABY', true);
      const adultReal = computeLivestockVisualProfile(species, 'ADULT', true);
      const readyReal = computeLivestockVisualProfile(species, 'READY_FOR_HARVEST', true);

      expect(babyReal.scaleX).toBe(1.0);
      expect(babyReal.scaleY).toBe(1.0);
      expect(babyReal.scaleZ).toBe(1.0);
      expect(babyReal.fallbackTint).toBeNull();

      expect(adultReal.scaleX).toBe(1.0);
      expect(adultReal.scaleY).toBe(1.0);
      expect(adultReal.scaleZ).toBe(1.0);
      expect(adultReal.fallbackTint).toBeNull();

      expect(readyReal.fallbackTint).toBeNull();
      expect(readyReal.scaleX).toBeCloseTo(1.09, 3);
      expect(readyReal.scaleY).toBeCloseTo(1.05, 3);
    }

    // Species silhouette differentiation on fallbacks: Cow > Sheep > Pig height & Chicken perky small
    const cowAdult = computeLivestockVisualProfile('COW', 'ADULT', false);
    const pigAdult = computeLivestockVisualProfile('PIG', 'ADULT', false);
    const chickenAdult = computeLivestockVisualProfile('CHICKEN', 'ADULT', false);
    expect(cowAdult.scaleY).toBeGreaterThan(1.25);
    expect(pigAdult.scaleY).toBeLessThan(0.85);
    expect(chickenAdult.scaleX).toBeLessThan(0.85);
    expect(cowAdult.fallbackTint).not.toBeNull();
    expect(pigAdult.fallbackTint).not.toBeNull();
    expect(chickenAdult.fallbackTint).not.toBeNull();
  });

  it('hasDedicatedLivestockModel distinguishes real dedicated GLBs from fallback aliases in AssetRegistry', () => {
    const uniforms = createQuackSharedUniforms();
    const reg = new AssetRegistry(uniforms);

    const fakeSheepTpl = {
      id: 'wildlife_sheep',
      root: new THREE.Group(),
      isFallback: false,
      sockets: [],
      localBounds: new THREE.Box3(),
      occupancy: null,
      instancedParts: [],
    };
    const fakeCowTpl = {
      id: 'livestock_cow',
      root: new THREE.Group(),
      isFallback: false,
      sockets: [],
      localBounds: new THREE.Box3(),
      occupancy: null,
      instancedParts: [],
    };
    const internals = reg as unknown as {
      manifestIds: Set<string>;
      templates: Map<string, unknown>;
    };
    internals.manifestIds = new Set(['wildlife_sheep', 'livestock_cow']);
    internals.templates.set('wildlife_sheep', fakeSheepTpl);
    internals.templates.set('livestock_cow', fakeCowTpl);

    // Real dedicated models -> true
    expect(hasDedicatedLivestockModel(reg, 'wildlife_sheep')).toBe(true);
    expect(hasDedicatedLivestockModel(reg, 'livestock_cow')).toBe(true);
    // Missing from manifest -> falls back to wildlife_sheep -> hasRealTemplate is true, but NOT dedicated!
    expect(reg.hasRealTemplate('livestock_pig')).toBe(true);
    expect(hasDedicatedLivestockModel(reg, 'livestock_pig')).toBe(false);
    expect(hasDedicatedLivestockModel(reg, 'livestock_lamb')).toBe(false);
    expect(hasDedicatedLivestockModel(reg, 'livestock_calf')).toBe(false);
    expect(hasDedicatedLivestockModel(undefined, 'wildlife_sheep')).toBe(false);

    reg.dispose();
  });

  it('SheepFlockController spawns all 4 livestock species, preserves position on BABY->ADULT maturation, and disposes cloned tint materials cleanly', () => {
    const uniforms = createQuackSharedUniforms();
    const kit = new V2InterimVisualKit(uniforms);
    const flocks = new SheepFlockController(kit);

    let state = makeUnlockedV1Town(7, 35);
    // Add a cottage so we have workers for pens if needed
    const cot = confirmBuildPlacement(state, 'COTTAGE', 20, 20);
    if (cot.ok) {
      const f = applyDevFinishTimers(cot.newState, 'BUILDS');
      if (f.ok) state = f.newState;
    }

    const penTypes: readonly { readonly type: BuildingType; readonly r: number; readonly c: number }[] = [
      { type: 'CHICKEN_COOP', r: 50, c: 20 },
      { type: 'SHEEP_PASTURE', r: 50, c: 32 },
      { type: 'COW_PASTURE', r: 62, c: 20 },
      { type: 'PIG_PEN', r: 62, c: 32 },
    ];

    for (const p of penTypes) {
      const placed = confirmBuildPlacement(state, p.type, p.r, p.c);
      expect(placed.ok, `Place ${p.type}`).toBe(true);
      if (placed.ok) {
        const fin = applyDevFinishTimers(placed.newState, 'BUILDS');
        state = fin.ok ? fin.newState : placed.newState;
      }
    }

    // Seed each pen with 1 BABY, 1 ADULT, and 1 READY_FOR_HARVEST animal
    for (const p of penTypes) {
      const tile = state.tiles.find((t) => t.building?.type === p.type)!;
      const buy1 = buyLivestockAnimal(state, tile.row, tile.col);
      expect(buy1.ok).toBe(true);
      if (buy1.ok) state = buy1.newState;
      const species = state.tiles.find((t) => t.building?.id === tile.building!.id)!.building!
        .livestock!.species;
      state = {
        ...state,
        tiles: state.tiles.map((t) =>
          t.building?.id === tile.building!.id && t.building.livestock
            ? {
                ...t,
                building: {
                  ...t.building,
                  livestock: {
                    ...t.building.livestock,
                    animals: [
                      {
                        id: `${species.toLowerCase()}_baby_1`,
                        species,
                        stage: 'BABY',
                        cycleElapsedSeconds: 0,
                        lifespanCyclesRemaining: 4,
                      },
                      {
                        id: `${species.toLowerCase()}_adult_1`,
                        species,
                        stage: 'ADULT',
                        cycleElapsedSeconds: 0,
                        lifespanCyclesRemaining: 4,
                      },
                      {
                        id: `${species.toLowerCase()}_ready_1`,
                        species,
                        stage: 'READY_FOR_HARVEST',
                        cycleElapsedSeconds: 0,
                        lifespanCyclesRemaining: 0,
                      },
                    ],
                  },
                },
              }
            : t,
        ),
      };
    }

    const bounds = computeMapMicroBounds(state);
    flocks.syncTownState(state, bounds, false);
    flocks.update(0.05, 0.05, state);

    const internal = flocks as unknown as {
      sheep: {
        animalId: string;
        species: string;
        stage: string;
        modelKey: string;
        localX: number;
        localZ: number;
        curScaleX: number;
        curScaleY: number;
        ownedMaterials: THREE.ShaderMaterial[];
      }[];
    };
    expect(internal.sheep.length).toBe(12); // 4 species x 3 stages

    const pigBaby = internal.sheep.find((s) => s.animalId === 'pig_baby_1')!;
    const pigAdult = internal.sheep.find((s) => s.animalId === 'pig_adult_1')!;
    const pigReady = internal.sheep.find((s) => s.animalId === 'pig_ready_1')!;
    expect(pigBaby.modelKey).toBe(livestockModelIdFor('PIG', true));
    expect(pigBaby.curScaleY).toBeLessThan(pigAdult.curScaleY * 0.7);
    expect(pigReady.curScaleX).toBeGreaterThan(pigAdult.curScaleX * 1.02);
    expect(pigBaby.ownedMaterials.length).toBeGreaterThan(0);

    // Mature pig_baby_1 -> ADULT in-place: position stays preserved (zero pen teleport!)
    const prevX = pigBaby.localX;
    const prevZ = pigBaby.localZ;
    const maturedState: TownState = {
      ...state,
      tiles: state.tiles.map((t) =>
        t.building?.type === 'PIG_PEN' && t.building.livestock
          ? {
              ...t,
              building: {
                ...t.building,
                livestock: {
                  ...t.building.livestock,
                  animals: t.building.livestock.animals.map((a) =>
                    a.id === 'pig_baby_1' ? { ...a, stage: 'ADULT' as const } : a,
                  ),
                },
              },
            }
          : t,
      ),
    };
    flocks.syncTownState(maturedState, bounds, false);
    const maturedPig = internal.sheep.find((s) => s.animalId === 'pig_baby_1')!;
    expect(maturedPig.modelKey).toBe(livestockModelIdFor('PIG', false));
    expect(maturedPig.localX).toBeCloseTo(prevX, 4);
    expect(maturedPig.localZ).toBeCloseTo(prevZ, 4);

    // Verify clean update ticks & disposal
    for (let step = 0; step < 20; step += 1) {
      expect(() => flocks.update(0.05, 0.1 + step * 0.05, maturedState)).not.toThrow();
    }
    flocks.dispose();
    expect(flocks.group.children.length).toBe(0);
    kit.dispose();
  });

  it('enforces per-species 3D shelter/trough obstacle cutouts, animates Tail nodes across all species, and biases fed animals toward troughs', () => {
    for (let tier = 1; tier <= 5; tier += 1) {
      // 1. Chicken Coop: full-width North (-Z) raised Hen-House is blocked across x=0 & +x while front scratch yard is open
      const chickenLayout = getSpeciesPenLayout('CHICKEN', tier);
      expect(isInsideSpeciesOpenPen(0.2, -chickenLayout.halfSpan + 0.15, tier, 'CHICKEN')).toBe(false);
      expect(isInsideSpeciesOpenPen(0.0, 0.55, tier, 'CHICKEN')).toBe(true);
      expect(
        isInsideSpeciesOpenPen(
          chickenLayout.troughApron.x,
          chickenLayout.troughApron.z,
          tier,
          'CHICKEN',
        ),
      ).toBe(true);

      // 2. Cow Pasture: West (-X) Gambrel Milking Byre & North Fodder Bunk are blocked while East/South meadow is open
      const cowLayout = getSpeciesPenLayout('COW', tier);
      expect(isInsideSpeciesOpenPen(-cowLayout.halfSpan + 0.2, 0.1, tier, 'COW')).toBe(false);
      expect(isInsideSpeciesOpenPen(0.65, 0.25, tier, 'COW')).toBe(true);
      expect(
        isInsideSpeciesOpenPen(cowLayout.troughApron.x, cowLayout.troughApron.z, tier, 'COW'),
      ).toBe(true);

      // 3. Pig Pen: North/NW Hog-Ark huts, central rubbing post & West slop trough are blocked while mud yard is open
      const pigLayout = getSpeciesPenLayout('PIG', tier);
      expect(isInsideSpeciesOpenPen(-pigLayout.halfSpan + 0.2, -pigLayout.halfSpan + 0.2, tier, 'PIG')).toBe(false);
      const fHalf = tier >= 4 ? 2.75 : tier === 3 ? 2.25 : 1.75;
      expect(isInsideSpeciesOpenPen(0.28 * fHalf, -0.05, tier, 'PIG')).toBe(false);
      expect(
        isInsideSpeciesOpenPen(pigLayout.troughApron.x, pigLayout.troughApron.z, tier, 'PIG'),
      ).toBe(true);

      // 4. Sheep Pasture: NW manger & East water trough blocked, trough apron open, and clamp always lands inside open pen
      const sheepLayout = getSpeciesPenLayout('SHEEP', tier);
      expect(
        isInsideSpeciesOpenPen(sheepLayout.troughApron.x, sheepLayout.troughApron.z, tier, 'SHEEP'),
      ).toBe(true);

      for (const sp of ALL_LIVESTOCK_SPECIES) {
        for (const [tx, tz] of [
          [-3, -3],
          [0, -2.5],
          [-2.5, 0],
          [2.5, 2.5],
          [0.28 * fHalf, -0.05],
        ] as const) {
          const c = clampToSpeciesOpenPen(tx, tz, tier, sp);
          expect(isInsideSpeciesOpenPen(c.x, c.z, tier, sp)).toBe(true);
        }
      }
    }

    // Verify real GLB exports on disk carry zero-rest-rotation 'Tail' child nodes AND
    // createLivestockRig + SheepFlockController bind & animate 'Tail' + visit fed troughs!
    const modelsDir = path.resolve(process.cwd(), 'public/assets/models');
    for (const stem of [
      'livestock_chicken',
      'livestock_chick',
      'livestock_cow',
      'livestock_calf',
      'livestock_pig',
      'livestock_piglet',
    ] as const) {
      const buf = fs.readFileSync(path.join(modelsDir, `${stem}.glb`));
      const jsonLen = buf.readUInt32LE(12);
      const gltf = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8')) as {
        nodes?: { name?: string }[];
      };
      const nodeNames = (gltf.nodes ?? []).map((n) => n.name);
      expect(nodeNames, `${stem}.glb Tail node`).toContain('Tail');
    }

    const uniforms = createQuackSharedUniforms();
    const mockAssets = {
      hasRealTemplate: () => true,
      getTemplate: (id: string) => ({ id, isFallback: false }),
      instantiate: (id: string) => {
        const root = new THREE.Group();
        root.name = id;
        const body = new THREE.Group();
        body.name = 'Body';
        const head = new THREE.Group();
        head.name = 'Head';
        const tail = new THREE.Group();
        tail.name = 'Tail';
        const earL = new THREE.Group();
        earL.name = id.includes('chick') ? 'Wing_L' : 'Ear_L';
        const earR = new THREE.Group();
        earR.name = id.includes('chick') ? 'Wing_R' : 'Ear_R';
        head.add(earL, earR);
        for (const lname of ['Leg_FL', 'Leg_FR', 'Leg_BL', 'Leg_BR']) {
          const leg = new THREE.Group();
          leg.name = lname;
          body.add(leg);
        }
        body.add(head, tail);
        root.add(body);
        return root;
      },
    } as unknown as AssetRegistry;
    const kit = new V2InterimVisualKit(uniforms);
    const flocks = new SheepFlockController(kit, mockAssets);

    let state = makeUnlockedV1Town(7);
    for (const [bType, r, c] of [
      ['CHICKEN_COOP', 50, 20],
      ['COW_PASTURE', 50, 34],
      ['PIG_PEN', 64, 20],
    ] as const) {
      const placed = confirmBuildPlacement(state, bType, r, c);
      expect(placed.ok).toBe(true);
      if (placed.ok) {
        const fin = applyDevFinishTimers(placed.newState, 'BUILDS');
        if (fin.ok) state = fin.newState;
      }
    }

    state = {
      ...state,
      tiles: state.tiles.map((t) => {
        if (!t.building || !['CHICKEN_COOP', 'COW_PASTURE', 'PIG_PEN'].includes(t.building.type)) {
          return t;
        }
        const sp =
          t.building.type === 'CHICKEN_COOP'
            ? 'CHICKEN'
            : t.building.type === 'COW_PASTURE'
              ? 'COW'
              : 'PIG';
        return {
          ...t,
          building: {
            ...t.building,
            livestock: {
              species: sp,
              troughFeed: 8,
              animals: [
                {
                  id: `${sp.toLowerCase()}_1`,
                  species: sp,
                  stage: 'ADULT',
                  cycleElapsedSeconds: 0,
                  lifespanCyclesRemaining: 4,
                },
                {
                  id: `${sp.toLowerCase()}_2`,
                  species: sp,
                  stage: 'BABY',
                  cycleElapsedSeconds: 0,
                  lifespanCyclesRemaining: 4,
                },
              ],
            },
          },
        };
      }),
    };

    const bounds = computeMapMicroBounds(state);
    flocks.syncTownState(state, bounds, false);

    const internal = flocks as unknown as {
      sheep: {
        species: 'CHICKEN' | 'SHEEP' | 'COW' | 'PIG';
        pastureTier: number;
        localX: number;
        localZ: number;
        atTrough: boolean;
        tailWag: number;
        tailPitch: number;
        rig: { tail?: THREE.Object3D };
      }[];
    };
    expect(internal.sheep.length).toBe(6);

    let sawTailMotion = 0;
    let sawTroughVisit = false;
    for (let step = 1; step <= 180; step += 1) {
      flocks.update(0.08, step * 0.08, state);
      for (const a of internal.sheep) {
        expect(isInsideSpeciesOpenPen(a.localX, a.localZ, a.pastureTier, a.species)).toBe(true);
        expect(a.rig.tail).toBeDefined();
        if (Math.abs(a.rig.tail!.rotation.z) + Math.abs(a.rig.tail!.rotation.x) > 0.01) {
          sawTailMotion += 1;
        }
        if (a.atTrough) {
          sawTroughVisit = true;
        }
      }
    }
    expect(sawTailMotion).toBeGreaterThan(20);
    expect(sawTroughVisit).toBe(true);

    flocks.dispose();
    kit.dispose();
  });

  it('spawns 3rd bought chicken and 4th bred baby chick immediately in Lv.2 CHICKEN_COOP with distinct separated coordinates when static layoutSignature is unchanged', () => {
    const uniforms = createQuackSharedUniforms();
    const kit = new V2InterimVisualKit(uniforms);
    const flocks = new SheepFlockController(kit);

    let state = makeUnlockedV1Town(4);
    const placed = confirmBuildPlacement(state, 'CHICKEN_COOP', 50, 20);
    expect(placed.ok).toBe(true);
    state = applyDevFinishTimers(placed.newState!, 'BUILDS').newState!;
    const coopTile = state.tiles.find((t) => t.building?.type === 'CHICKEN_COOP')!;
    const up2 = upgradeBuilding(state, coopTile.row, coopTile.col);
    expect(up2.ok).toBe(true);
    state = applyDevFinishTimers(up2.newState!, 'BUILDS').newState!;
    const staffed = assignWorkers(state, coopTile.row, coopTile.col, 1);
    expect(staffed.ok).toBe(true);
    state = staffed.newState!;

    const bounds = computeMapMicroBounds(state);
    const baselineSig = computeWorldDirtyKeys(state).layoutSignature;
    flocks.syncTownState(state, bounds, false);
    expect(flocks.group.children.length).toBe(2);

    // Buy 3rd chicken + stock trough + breed 4th baby chick: static layoutSignature stays identical
    const buy3 = buyLivestockAnimal(state, coopTile.row, coopTile.col);
    expect(buy3.ok).toBe(true);
    state = buy3.newState!;
    expect(computeWorldDirtyKeys(state).layoutSignature).toBe(baselineSig);
    flocks.syncTownState(state, bounds, false);
    expect(flocks.group.children.length).toBe(3);

    const fed = refillLivestockTrough(state, coopTile.row, coopTile.col, 10);
    expect(fed.ok).toBe(true);
    const bred = breedLivestockAnimal(fed.newState!, coopTile.row, coopTile.col);
    expect(bred.ok).toBe(true);
    state = bred.newState!;
    expect(computeWorldDirtyKeys(state).layoutSignature).toBe(baselineSig);
    flocks.syncTownState(state, bounds, false);
    expect(flocks.group.children.length).toBe(4);

    const positions = flocks.getSheepPositionsForPasture(coopTile.building!.id);
    expect(positions.length).toBe(4);
    for (let i = 0; i < positions.length; i += 1) {
      for (let j = i + 1; j < positions.length; j += 1) {
        const dist = Math.hypot(
          positions[i]!.x - positions[j]!.x,
          positions[i]!.z - positions[j]!.z,
        );
        expect(dist).toBeGreaterThan(0.18);
      }
    }

    flocks.dispose();
    kit.dispose();
  });
});
