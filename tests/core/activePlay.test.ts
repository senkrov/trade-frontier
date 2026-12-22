import { describe, expect, it } from 'vitest';
import {
  CURRENT_SAVE_VERSION,
  DAY_DURATION_SECONDS,
  FULL_DAY_NIGHT_CYCLE_SECONDS,
  ITEM_DEFINITIONS,
  MAX_ACTIVE_NATURE_FINDS,
  MERCHANT_DAILY_VISIT_CHANCE,
  MERCHANT_MAX_OFFERS,
  NATURE_FIND_SPAWN_INTERVAL_SECONDS,
  NATURE_FIND_SPECS,
  SEED_DEFINITIONS,
  SOUTH_BORDER_GATE_AXIS_WORLD,
  applyDevFinishTimers,
  applyElapsedTrueTime,
  calculateCoreMaterialCaps,
  collectNatureFind,
  computeMapMicroBounds,
  confirmBuildPlacement,
  deserializeTownState,
  executeMerchantTrade,
  extractMerchantTownContext,
  generateInitialTownState,
  generateTravelingMerchantVisit,
  getItemCount,
  getSeedCount,
  getTravelingMerchantWorldPos,
  isValidSeedItemId,
  merchantRemainingDaylightSeconds,
  moveBuilding,
  natureFindYieldForTownHall,
  placeTileItem,
  rollNatureFindSpawn,
  serializeTownState,
  setTownHallLevelDev,
  unlockedMerchantItemsForTownHall,
  unlockedSeedsForTownHall,
  upgradeBuilding,
  type EngineActionResult,
  type SeedItemId,
  type TownState,
} from '../../src/core';

function expectOkState(res: EngineActionResult): TownState {
  expect(res.ok).toBe(true);
  if (!res.ok) throw new Error(`Expected ok, got ${res.code}: ${res.message}`);
  return res.newState;
}

function expectFailureCode(res: EngineActionResult, expectedCode: string): void {
  expect(res.ok).toBe(false);
  if (res.ok) throw new Error(`Expected failure ${expectedCode}, got ok`);
  expect(res.code).toBe(expectedCode);
}

describe('v1.0 Active Play: Daily 3-Offer × 3-Page Seed Wagon & Instant 1-Tap Nature Finds (TH1–TH10)', () => {
  describe('Daily Seed Wagon (South Gates, Dawn-to-Dusk, 3 Seed Bundles/Page × 3 Daily Pages + Skip Page)', () => {
    it('generates 3 TH-gated Seed Bundles per page traded for varied unlocked resources (Slot 0 guaranteed Wheat Seeds, zero livestock, zero XP)', () => {
      expect(MERCHANT_DAILY_VISIT_CHANCE).toBe(1);
      expect(MERCHANT_MAX_OFFERS).toBe(3);

      for (const thLv of [1, 2, 3, 4, 5, 6, 7, 8, 10]) {
        const unlocked = new Set(unlockedMerchantItemsForTownHall(thLv));
        const unlockedSeeds = new Set(unlockedSeedsForTownHall(thLv));
        for (const item of unlocked) {
          expect(ITEM_DEFINITIONS[item].unlockTownHallLevel).toBeLessThanOrEqual(thLv);
          expect(item).not.toBe('ANIMAL_FEED');
        }

        const seenSeedsAcrossDays = new Set<SeedItemId>();

        for (let d = 1; d <= 12; d += 1) {
          const visit = generateTravelingMerchantVisit(10_000 + d * 97 + thLv * 13, d, thLv, 0);
          expect(visit.visitDayNumber).toBe(d);
          expect(visit.batchSerial).toBe(0);
          expect(visit.townHallLevel).toBe(thLv);
          expect(['SE', 'SW']).toContain(visit.gateSide);
          expect(visit.offers).toHaveLength(MERCHANT_MAX_OFFERS);
          expect(visit.offers[0]!.receiveItem).toBe('SEED_WHEAT');

          for (const slot of visit.offers) {
            expect(slot.receiveIsSeed).toBe(true);
            expect(isValidSeedItemId(slot.receiveItem)).toBe(true);
            const seedId = slot.receiveItem as SeedItemId;
            expect(unlockedSeeds.has(seedId)).toBe(true);
            expect(unlocked.has(slot.giveItem)).toBe(true);
            expect(slot.giveItem).not.toBe(SEED_DEFINITIONS[seedId].cropId);
            if (thLv <= 3) {
              expect(slot.giveItem).not.toBe('WHEAT');
            }
            expect(slot.receiveQty).toBeGreaterThanOrEqual(2);
            expect(slot.receiveQty).toBeLessThanOrEqual(12);
            expect(slot.giveQty).toBeGreaterThan(0);
            expect('rewardXp' in slot).toBe(false);
            expect(slot.claimed).toBe(false);
            seenSeedsAcrossDays.add(seedId);

            const givePts = slot.giveQty * ITEM_DEFINITIONS[slot.giveItem].tradePoints;
            const recvPts = slot.receiveQty * SEED_DEFINITIONS[seedId].seedTradePoints;
            expect(recvPts / givePts).toBeGreaterThanOrEqual(1.0);
            expect(recvPts / givePts).toBeLessThanOrEqual(1.7);
          }
        }

        // Across a single day's 3 pages, EVERY unlocked seed appears!
        const dayPageSeeds = new Set<SeedItemId>();
        for (let b = 0; b < 3; b += 1) {
          const v = generateTravelingMerchantVisit(77_777, 3, thLv, b, 'SE');
          expect(v.gateSide).toBe('SE');
          expect(v.batchSerial).toBe(b);
          for (const o of v.offers) {
            dayPageSeeds.add(o.receiveItem as SeedItemId);
          }
        }
        expect(dayPageSeeds.size).toBe(unlockedSeeds.size);
        expect(seenSeedsAcrossDays.size).toBe(unlockedSeeds.size);
      }
    });

    it('arrives every single day during Dawn/Day, departs cleanly at Dusk, and returns fresh at Dawn next morning', () => {
      let state = generateInitialTownState({
        initialTrueTimestampMillis: 1_750_000_000_000,
        worldSeed: 424242,
        populateWilderness: false,
      });

      expect(state.travelingMerchant).not.toBeNull();
      expect(state.travelingMerchant!.visitDayNumber).toBe(1);

      const nightStart = generateInitialTownState({
        initialTrueTimestampMillis: 1_750_000_000_000,
        worldSeed: 424242,
        worldClockSeconds: DAY_DURATION_SECONDS + 120,
        populateWilderness: false,
      });
      expect(nightStart.travelingMerchant).toBeNull();

      for (let d = 2; d <= 11; d += 1) {
        state = expectOkState(
          applyElapsedTrueTime(
            state,
            state.lastTrueTimestampMillis + FULL_DAY_NIGHT_CYCLE_SECONDS * 1000,
          ),
        );
        expect(state.dayNumber).toBe(d);
        expect(state.travelingMerchant).not.toBeNull();
        expect(state.travelingMerchant!.visitDayNumber).toBe(d);
        expect(state.travelingMerchant!.batchSerial).toBe(0);
        expect(state.travelingMerchant!.offers).toHaveLength(3);
      }

      const remSec = merchantRemainingDaylightSeconds(state);
      expect(remSec).toBeGreaterThan(0);
      expect(remSec).toBeLessThanOrEqual(DAY_DURATION_SECONDS);

      const duskState = expectOkState(
        applyElapsedTrueTime(
          state,
          state.lastTrueTimestampMillis + (remSec + 5) * 1000,
        ),
      );
      expect(duskState.travelingMerchant).toBeNull();

      const dawnNextDay = expectOkState(
        applyElapsedTrueTime(
          duskState,
          duskState.lastTrueTimestampMillis + 16 * 60 * 1000,
        ),
      );
      expect(dawnNextDay.dayNumber).toBe(12);
      expect(dawnNextDay.travelingMerchant).not.toBeNull();
      expect(dawnNextDay.travelingMerchant!.visitDayNumber).toBe(12);
      expect(dawnNextDay.travelingMerchant!.batchSerial).toBe(0);
    });

    it('enforces exact 3-offer × 3-page rule (claims 1–2 gray out; 3rd claim or Skip Page turns page; finishing/skipping Page 3 departs until Dawn) & Inventory slot guards', () => {
      const base = generateInitialTownState({
        initialTrueTimestampMillis: 1_750_000_000_000,
        worldSeed: 9911,
        populateWilderness: false,
      });
      const visit = generateTravelingMerchantVisit(9911, base.dayNumber, 1, 0);
      const offer0 = visit.offers[0]!;
      const offer1 = visit.offers[1]!;
      const offer2 = visit.offers[2]!;
      const caps = calculateCoreMaterialCaps(base);

      // 1. Insufficient items rejected without mutation
      const poorState: TownState = {
        ...base,
        travelingMerchant: visit,
        inventory: {
          [offer1.giveItem]: Math.max(0, offer1.giveQty - 1),
        },
      };
      expectFailureCode(executeMerchantTrade(poorState, offer1.id), 'INSUFFICIENT_RESOURCES');

      // 2. Full decoupled Seed Pouch (999/999) rejects seed trade cleanly without mutation
      const fullSlotsState: TownState = {
        ...base,
        travelingMerchant: visit,
        seedPouch: {
          SEED_WHEAT: 999,
          SEED_CORN: 999,
          SEED_CARROT: 999,
          SEED_POTATO: 999,
          SEED_CABBAGE: 999,
          SEED_PUMPKIN: 999,
        },
        inventory: {
          [offer1.giveItem]: offer1.giveQty + 50,
        },
      };
      expectFailureCode(executeMerchantTrade(fullSlotsState, offer1.id), 'STORAGE_FULL');

      // 3. Seed trade succeeds EVEN WHEN Wheat Core Material cap is 100% full!
      const fullBarnSeedState: TownState = {
        ...base,
        travelingMerchant: visit,
        inventory: {
          [offer0.giveItem]: offer0.giveQty + 20,
          WHEAT: caps.WHEAT + 10,
        },
      };
      const seedRes = executeMerchantTrade(fullBarnSeedState, offer0.id);
      expect(seedRes.ok).toBe(true);
      if (seedRes.ok) {
        expect(getSeedCount(seedRes.newState.seedPouch, offer0.receiveItem as SeedItemId)).toBe(
          getSeedCount(fullBarnSeedState.seedPouch, offer0.receiveItem as SeedItemId) +
            offer0.receiveQty,
        );
      }

      // 4. Full 3-offer Page 1 flow -> turns to Page 2, then skipping Pages 2 & 3 departs until Dawn:
      let rich: TownState = {
        ...base,
        travelingMerchant: visit,
        inventory: {
          WOOD: 200,
          STONE: 200,
          WHEAT: 200,
          FLOUR: 40,
          BREAD: 40,
        },
      };

      const after1Res = executeMerchantTrade(rich, offer0.id);
      expect(after1Res.ok).toBe(true);
      if (!after1Res.ok) return;
      rich = after1Res.newState;
      expect(rich.travelingMerchant!.batchSerial).toBe(0);
      expect(rich.travelingMerchant!.offers.map((o) => o.claimed)).toEqual([
        true,
        false,
        false,
      ]);

      expectFailureCode(executeMerchantTrade(rich, offer0.id), 'OFFER_ALREADY_CLAIMED');

      const after2Res = executeMerchantTrade(rich, offer1.id);
      expect(after2Res.ok).toBe(true);
      if (!after2Res.ok) return;
      rich = after2Res.newState;
      expect(rich.travelingMerchant!.batchSerial).toBe(0);
      expect(rich.travelingMerchant!.offers.filter((o) => o.claimed)).toHaveLength(2);

      const after3Res = executeMerchantTrade(rich, offer2.id);
      expect(after3Res.ok).toBe(true);
      if (!after3Res.ok) return;
      const page2State = after3Res.newState;
      expect(page2State.travelingMerchant).not.toBeNull();
      expect(page2State.travelingMerchant!.batchSerial).toBe(1);
      expect(page2State.travelingMerchant!.visitDayNumber).toBe(visit.visitDayNumber);
      expect(page2State.travelingMerchant!.gateSide).toBe(visit.gateSide);
      expect(page2State.travelingMerchant!.offers).toHaveLength(3);
      expect(page2State.travelingMerchant!.offers.every((o) => !o.claimed && o.receiveIsSeed)).toBe(
        true,
      );
      expectFailureCode(executeMerchantTrade(page2State, offer2.id), 'NOT_FOUND');

      // Skip Page 2 with 0 claims -> advances to Page 3 (`batchSerial === 2`)
      const page3State = expectOkState(executeMerchantTrade(page2State, 'skip_page'));
      expect(page3State.travelingMerchant).not.toBeNull();
      expect(page3State.travelingMerchant!.batchSerial).toBe(2);

      // Final page (`Page 3/3`) CANNOT be skipped!
      expectFailureCode(
        executeMerchantTrade(page3State, 'skip_page'),
        'INVALID_QUANTITY',
      );
      expect(page3State.travelingMerchant!.batchSerial).toBe(2);

      // Buying out all 3 offers on Page 3/3 departs the Seed Wagon for the rest of the day!
      let buyoutState: TownState = {
        ...page3State,
        inventory: {
          WOOD: 500,
          STONE: 500,
          WHEAT: 500,
          MILLED_LUMBER: 500,
          CUT_STONE: 500,
          WOOL: 500,
          WOVEN_CLOTH: 500,
          FLOUR: 100,
        },
        seedPouch: {},
      };
      for (const o of page3State.travelingMerchant!.offers) {
        buyoutState = expectOkState(executeMerchantTrade(buyoutState, o.id));
      }
      expect(buyoutState.travelingMerchant).toBeNull();

      expectFailureCode(
        executeMerchantTrade(buyoutState, 'skip_page'),
        'MERCHANT_UNAVAILABLE',
      );
      expectFailureCode(
        executeMerchantTrade({ ...base, travelingMerchant: null }, offer1.id),
        'MERCHANT_UNAVAILABLE',
      );
    });

    it('matches deterministic merchant state across single 72h offline jump vs 72 hourly steps', () => {
      const start = generateInitialTownState({
        initialTrueTimestampMillis: 1_750_000_000_000,
        worldSeed: 7331,
        populateWilderness: false,
      });
      const singleJump = expectOkState(
        applyElapsedTrueTime(start, start.lastTrueTimestampMillis + 72 * 3600 * 1000),
      );

      let stepped = start;
      for (let h = 1; h <= 72; h += 1) {
        stepped = expectOkState(
          applyElapsedTrueTime(stepped, start.lastTrueTimestampMillis + h * 3600 * 1000),
        );
      }

      expect(singleJump.merchantLastRolledDay).toBe(stepped.merchantLastRolledDay);
      expect(singleJump.travelingMerchant).toEqual(stepped.travelingMerchant);
    });

    it('parks cleanly outside both South Perimeter Gates with inward-facing yaw', () => {
      const state = generateInitialTownState({
        initialTrueTimestampMillis: 1_750_000_000_000,
        worldSeed: 555,
      });
      const bounds = computeMapMicroBounds(state);
      const maxX = (bounds.grassMaxMicroCol + 1) * 0.5;
      const maxZ = (bounds.grassMaxMicroRow + 1) * 0.5;

      const se = getTravelingMerchantWorldPos(bounds, 'SE');
      expect(se.x).toBeCloseTo(maxX + 2.35, 4);
      expect(se.z).toBeCloseTo(SOUTH_BORDER_GATE_AXIS_WORLD, 4);
      expect(se.yaw).toBeCloseTo(Math.PI * 0.5, 4);

      const sw = getTravelingMerchantWorldPos(bounds, 'SW');
      expect(sw.x).toBeCloseTo(SOUTH_BORDER_GATE_AXIS_WORLD, 4);
      expect(sw.z).toBeCloseTo(maxZ + 2.35, 4);
      expect(sw.yaw).toBe(0);
    });

    it('restricts Traveling Cart giveItem to built buildings (plus Wood/Stone) and auto-refreshes an untouched daytime cart when Town Hall upgrades', () => {
      // 1. Fresh TH1 town with 0 built Windmill/Bakery/Farm -> Cart ONLY asks to give Wood or Stone!
      for (let d = 1; d <= 10; d += 1) {
        const fresh = generateInitialTownState({
          worldSeed: 4000 + d * 37,
          initialTrueTimestampMillis: 1_760_000_000_000,
          populateWilderness: false,
        });
        expect(fresh.travelingMerchant).not.toBeNull();
        for (const o of fresh.travelingMerchant!.offers) {
          expect(['WOOD', 'STONE']).toContain(o.giveItem);
        }
      }

      // 2. TH3 town without a built Chicken Coop or Sawmill NEVER asks to give EGG, CHICKEN_MEAT, CARROT_CAKE, or MILLED_LUMBER
      const unbuiltTh3 = setTownHallLevelDev(
        generateInitialTownState({
          worldSeed: 7070,
          initialTrueTimestampMillis: 1_760_000_000_000,
          populateWilderness: false,
        }),
        3,
      );
      const ctxTh3 = extractMerchantTownContext(unbuiltTh3);
      for (let d = 1; d <= 15; d += 1) {
        const v = generateTravelingMerchantVisit(7070 + d * 19, d, 3, 0, undefined, ctxTh3);
        for (const o of v.offers) {
          expect(['WOOD', 'STONE', 'FISH']).toContain(o.giveItem);
          expect(o.giveItem).not.toBe('EGG');
          expect(o.giveItem).not.toBe('CHICKEN_MEAT');
          expect(o.giveItem).not.toBe('MILLED_LUMBER');
        }
      }

      // 3. Completing a Town Hall upgrade while untouched daytime cart is parked refreshes it immediately on the same gate!
      let upgrading = generateInitialTownState({
        worldSeed: 9191,
        initialTrueTimestampMillis: 1_760_000_000_000,
        worldClockSeconds: 200,
        populateWilderness: false,
      });
      upgrading = {
        ...upgrading,
        inventory: { ...upgrading.inventory, WOOD: 500, STONE: 500, WHEAT: 120 },
      };
      const origGate = upgrading.travelingMerchant!.gateSide;
      expect(upgrading.travelingMerchant!.townHallLevel).toBe(1);
      upgrading = expectOkState(upgradeBuilding(upgrading, 3, 3));
      const finished = expectOkState(applyDevFinishTimers(upgrading, 'BUILDS'));
      expect(finished.travelingMerchant).not.toBeNull();
      expect(finished.travelingMerchant!.gateSide).toBe(origGate);
      expect(finished.travelingMerchant!.townHallLevel).toBe(2);
    });
  });

  describe('Instant 1-Tap Nature Finds (Wild Seeds, Fallen Branch, Loose Pebbles)', () => {
    it('spawns 1-2 initial finds and strictly respects MAX_ACTIVE_NATURE_FINDS = 4 even across 72h', () => {
      const initial = generateInitialTownState({
        initialTrueTimestampMillis: 1_750_000_000_000,
        worldSeed: 202604,
      });
      expect(initial.natureFinds!.length).toBeGreaterThanOrEqual(1);
      expect(initial.natureFinds!.length).toBeLessThanOrEqual(2);

      let cur = initial;
      for (let i = 0; i < 10; i += 1) {
        cur = expectOkState(
          applyElapsedTrueTime(
            cur,
            cur.lastTrueTimestampMillis + NATURE_FIND_SPAWN_INTERVAL_SECONDS * 1000,
          ),
        );
        expect(cur.natureFinds!.length).toBeLessThanOrEqual(MAX_ACTIVE_NATURE_FINDS);
      }
      expect(cur.natureFinds!.length).toBe(MAX_ACTIVE_NATURE_FINDS);

      const after72h = expectOkState(
        applyElapsedTrueTime(initial, initial.lastTrueTimestampMillis + 72 * 3600 * 1000),
      );
      expect(after72h.natureFinds!.length).toBeLessThanOrEqual(MAX_ACTIVE_NATURE_FINDS);
    });

    it('collects in 1 tap at 0 Pantry Rations, scales yield by TH level, rescues < 3 seed droughts, and stores Wild Seeds free in Seed Pouch', () => {
      const base = setTownHallLevelDev(
        generateInitialTownState({
          initialTrueTimestampMillis: 1_750_000_000_000,
          worldSeed: 8821,
          populateWilderness: false,
        }),
        4,
      );
      const testWoodFind = {
        id: 'nf_test_wood',
        kind: 'FALLEN_BRANCH' as const,
        microRow: 24,
        microCol: 24,
        variantSeed: 777,
      };
      const testSeedFind = {
        id: 'nf_test_seeds',
        kind: 'WILD_SEEDS' as const,
        microRow: 26,
        microCol: 24,
        variantSeed: 778,
      };
      const th4Hungry: TownState = {
        ...base,
        pantryRations: 0,
        inventory: { WOOD: 50 },
        seedPouch: { SEED_WHEAT: 2 },
        natureFinds: [testWoodFind, testSeedFind],
      };

      const expectedWood = natureFindYieldForTownHall('FALLEN_BRANCH', 4);
      expect(expectedWood).toBeGreaterThan(NATURE_FIND_SPECS.FALLEN_BRANCH.baseYield);

      // Even at 0 Rations, 1-tap collect succeeds!
      const afterWood = expectOkState(collectNatureFind(th4Hungry, testWoodFind.id));
      expect(getItemCount(afterWood.inventory, 'WOOD')).toBe(50 + expectedWood);
      expect(afterWood.pantryRations).toBe(0);

      // Wild Seeds go straight into zero-weight Seed Pouch (rare 1-2 seeds; >=2 during <3 seed drought rescue)!
      const expectedSeeds = natureFindYieldForTownHall('WILD_SEEDS', 4);
      expect(expectedSeeds).toBe(1);
      expect(natureFindYieldForTownHall('WILD_SEEDS', 5)).toBe(2);
      const afterSeeds = expectOkState(collectNatureFind(afterWood, testSeedFind.id));
      const totalSeedsAfter = Object.values(afterSeeds.seedPouch).reduce(
        (acc, n) => acc + (n ?? 0),
        0,
      );
      // th4Hungry has 2 SEED_WHEAT (< 3 total seeds) -> drought rescue yields >= 2 of lowest-stock unlocked seed!
      expect(totalSeedsAfter).toBe(2 + Math.max(2, expectedSeeds));
      expect(
        getSeedCount(afterSeeds.seedPouch, 'SEED_CORN') +
          getSeedCount(afterSeeds.seedPouch, 'SEED_CARROT') +
          getSeedCount(afterSeeds.seedPouch, 'SEED_POTATO'),
      ).toBe(Math.max(2, expectedSeeds));
      expect(afterSeeds.natureFinds).toHaveLength(0);

      // Seed-drought guard: whenever total player seeds + planted beds < 3, rollNatureFindSpawn forces WILD_SEEDS!
      const droughtState: TownState = {
        ...base,
        seedPouch: { SEED_WHEAT: 1 },
        natureFinds: [],
      };
      for (let roll = 1; roll <= 8; roll += 1) {
        const spawned = rollNatureFindSpawn({ ...droughtState, natureFindRollCount: roll });
        expect(spawned).not.toBeNull();
        expect(spawned!.kind).toBe('WILD_SEEDS');
      }

      // If Wood cap is full, STORAGE_FULL keeps the branch intact on the grass!
      const caps = calculateCoreMaterialCaps(th4Hungry);
      const cappedState: TownState = {
        ...th4Hungry,
        inventory: { WOOD: caps.WOOD },
        natureFinds: [testWoodFind],
      };
      expectFailureCode(collectNatureFind(cappedState, testWoodFind.id), 'STORAGE_FULL');
      expect(cappedState.natureFinds).toHaveLength(1);
    });

    it('automatically sweeps Nature Finds out of the way when placing/moving buildings or placing paths', () => {
      const base = generateInitialTownState({
        initialTrueTimestampMillis: 1_750_000_000_000,
        worldSeed: 31415,
        populateWilderness: false,
      });
      const withFinds: TownState = {
        ...base,
        inventory: { WOOD: 500, STONE: 500, WHEAT: 100 },
        natureFinds: [
          { id: 'nf_path', kind: 'LOOSE_PEBBLES', microRow: 40, microCol: 34, variantSeed: 11 },
          { id: 'nf_build', kind: 'WILD_SEEDS', microRow: 22, microCol: 22, variantSeed: 22 },
          { id: 'nf_move', kind: 'FALLEN_BRANCH', microRow: 22, microCol: 42, variantSeed: 33 },
        ],
      };

      const afterPath = expectOkState(placeTileItem(withFinds, 40, 34, 'DIRT_PATH'));
      expect(afterPath.natureFinds!.some((f) => f.id === 'nf_path')).toBe(false);
      expect(afterPath.natureFinds!.some((f) => f.id === 'nf_build')).toBe(true);

      const afterBuild = expectOkState(confirmBuildPlacement(afterPath, 'COTTAGE', 20, 20));
      expect(afterBuild.natureFinds!.some((f) => f.id === 'nf_build')).toBe(false);

      const placedCot = afterBuild.tiles.find((t) => t.building?.type === 'COTTAGE')!.building!;
      const finishedState: TownState = {
        ...afterBuild,
        tiles: afterBuild.tiles.map((t) =>
          t.building?.id === placedCot.id
            ? {
                ...t,
                building: {
                  ...t.building,
                  isUnderConstruction: false,
                  constructionSecondsRemaining: 0,
                },
              }
            : t,
        ),
      };
      const afterMove = expectOkState(moveBuilding(finishedState, placedCot.id, 20, 40));
      expect(afterMove.natureFinds!.some((f) => f.id === 'nf_move')).toBe(false);
    });

    it('round-trips Active Play fields cleanly through saveVersion 5 persistence', () => {
      const base = setTownHallLevelDev(
        generateInitialTownState({
          initialTrueTimestampMillis: 1_750_000_000_000,
          worldSeed: 5150,
        }),
        4,
      );
      const visit = generateTravelingMerchantVisit(5150, base.dayNumber, 4, 2, 'SW');
      const enriched: TownState = {
        ...base,
        travelingMerchant: visit,
        merchantLastRolledDay: base.dayNumber,
        natureFindRemainderSeconds: 125.5,
        natureFindRollCount: 9,
      };

      const rawJson = serializeTownState(enriched);
      expect(JSON.parse(rawJson).saveVersion).toBe(CURRENT_SAVE_VERSION);
      const parsed = deserializeTownState(rawJson);
      expect(parsed).not.toBeNull();
      expect(parsed!.travelingMerchant).toEqual(visit);
      expect(parsed!.merchantLastRolledDay).toBe(base.dayNumber);
      expect(parsed!.natureFinds).toEqual(enriched.natureFinds);
      expect(parsed!.natureFindRemainderSeconds).toBeCloseTo(125.5, 4);
      expect(parsed!.natureFindRollCount).toBe(9);
    });
  });
});
