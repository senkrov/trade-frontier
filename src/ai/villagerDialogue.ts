/**
 * Trade Frontier — Personalized, Context-Aware Villager Dialogue Resolver.
 *
 * Pure deterministic dialogue generation driven by villager identity (name,
 * temperament, trait), live role/assignment, exact crops & workshop dishes,
 * Lv.5+ dual-worker partners, social/bench companions, active town events,
 * wildlife/forage sightings, weather, and day/night phase.
 *
 * Invariant guarantees:
 * - `speakerTitle` is ALWAYS the pure role title (`'Farmer'`, `'Villager'`,
 *   `'Mayor'`, `'Hauler'`, etc.); `speakerName` and `traitLabel` are returned
 *   as separate fields.
 * - Every returned branch is deterministic and yields >= 4 distinct lines so
 *   repeat taps / re-hovers always rotate cleanly.
 */

import {
  BUILDING_DEFINITIONS,
  ITEM_DEFINITIONS,
  SEED_DEFINITIONS,
  calculateTotalResidents,
  computeTh1HomesteadGuide,
  farmMaxWaterForLevel,
  farmWaterRefillThreshold,
  getBuildingById,
  getTownHallLevel,
  isBuildingStorageFull,
  isTownHungry,
  type ItemBag,
  type PlacedBuilding,
  type StorableItemId,
  type TownState,
  type VillagerRole,
  type WaterFetchPhase,
} from '../core';

export type VillagerDialogueMood = 'cheerful' | 'busy' | 'hungry' | 'evening';

export type DialogueAssignmentKind =
  | 'IDLE_ROAM'
  | 'WORK_BUILDING'
  | 'HAULER_STORAGE'
  | 'BUILD_CONSTRUCTION'
  | 'CHOP_TREE'
  | 'CLEAR_OBSTACLE'
  | 'FILL_POND';

export type DialogueTemperament =
  | 'BRISK'
  | 'COZY'
  | 'CURIOUS'
  | 'NATURE_LOVER'
  | 'SOCIAL'
  | 'STEADFAST';

export interface DialogueResolveContext {
  readonly state: TownState;
  readonly role: VillagerRole;
  readonly assignmentKind: DialogueAssignmentKind;
  readonly buildingId: string | null;
  readonly clearingToolId: string | null;
  readonly carryResource: StorableItemId | null;
  readonly isMayor: boolean;
  readonly isTourGuide?: boolean;
  readonly speakerName: string;
  readonly temperament: DialogueTemperament;
  readonly traitLabel: string;
  readonly idleBehavior: string;
  readonly isNightOrDusk: boolean;
  readonly isRaining: boolean;
  readonly partnerName: string | null;
  readonly coworkerName: string | null;
  readonly homeCottageLabel: string | null;
  readonly activeEventKind: string | null;
  readonly wildlifeKind: string | null;
  readonly natureFindDisplayName: string | null;
  readonly activeStandby: boolean;
  readonly offDutyRoaming?: boolean;
  readonly waterFetchPhase?: WaterFetchPhase | null;
}

export interface ResolvedVillagerDialogue {
  readonly speakerTitle: string;
  readonly speakerName: string;
  readonly traitLabel: string;
  readonly mood: VillagerDialogueMood;
  readonly lines: readonly string[];
}

// ---------------------------------------------------------------------------
// Internal Helpers
// ---------------------------------------------------------------------------

function cleanLabel(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function primaryItemInBag(bag: ItemBag): StorableItemId | null {
  let bestId: StorableItemId | null = null;
  let bestQty = -1;
  for (const [key, qty] of Object.entries(bag)) {
    if (!qty || qty <= 0) continue;
    const id = key as StorableItemId;
    if (qty > bestQty) {
      bestQty = qty;
      bestId = id;
    }
  }
  return bestId;
}

function finalizeLines(rawLines: readonly (string | null | undefined)[]): readonly string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const line of rawLines) {
    if (!line) continue;
    const trimmed = line.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
  }
  return out;
}

function buildResult(
  ctx: DialogueResolveContext,
  speakerTitle: string,
  mood: VillagerDialogueMood,
  lines: readonly (string | null | undefined)[],
): ResolvedVillagerDialogue {
  return {
    speakerTitle,
    speakerName: ctx.speakerName,
    traitLabel: ctx.traitLabel,
    mood,
    lines: finalizeLines(lines),
  };
}

// ---------------------------------------------------------------------------
// Temperament Flavor Pools
// ---------------------------------------------------------------------------

const TEMPERAMENT_IDLE_DAY: Readonly<Record<DialogueTemperament, readonly [string, string]>> = {
  BRISK: [
    'Crisp pace, clear sky — let me know what job needs tackling next!',
    'Got plenty of bounce in my boots today — ready to sprint into work!',
  ],
  COZY: [
    'Warm sunshine on the cobbles and fresh hearth smoke — pure storybook living!',
    'Taking a gentle stroll through the valley — nowhere else I would rather be.',
  ],
  CURIOUS: [
    'I love wandering past the workshops to see what new craft folks are trying!',
    'Always spotting some charming new detail tucked along the village paths.',
  ],
  NATURE_LOVER: [
    'Hear the songbirds up in the oaks? The whole meadow is singing today!',
    'Sweet clover breeze rolling off the hillside — makes you glad to be outside.',
  ],
  SOCIAL: [
    'Always brightens my morning bumping into friendly neighbors down on the plaza!',
    'Best part of frontier life is seeing everyone pitch in together!',
  ],
  STEADFAST: [
    'Walking the roads, checking the fences, keeping our little valley shipshape.',
    'Beam by beam and stone by stone, this town is built to stand proud.',
  ],
};

const TEMPERAMENT_IDLE_EVENING: Readonly<Record<DialogueTemperament, string>> = {
  BRISK: 'Wrapped up a full day — ready to hit the paths bright and early tomorrow!',
  COZY: 'Soft lantern glow and a gentle evening breeze — my favorite hour in town.',
  CURIOUS: 'Watching the first constellations blink awake above the northern ridge.',
  NATURE_LOVER: 'Crickets tuning up in the grass while fireflies drift near the reeds.',
  SOCIAL: 'Nothing cozier than hearing warm laughter drift between lit cottages at dusk.',
  STEADFAST: 'Everything is squared away and tidy for the night — rest easy, frontier.',
};

const TEMPERAMENT_IDLE_RAIN: Readonly<Record<DialogueTemperament, string>> = {
  BRISK: 'A brisk little drizzle never slowed me down — keeps the farm soil rich!',
  COZY: 'Pitter-patter of rain on the shingles makes a warm hearth feel twice as cozy!',
  CURIOUS: 'Ever watch how the rain rings ripple and overlap across the pond?',
  NATURE_LOVER: 'The pines and meadow ponds drink this rain right up — smells like spring!',
  SOCIAL: 'Good excuse to share stories under the eaves while the gentle rain falls!',
  STEADFAST: 'Steady frontier rain settles the earth and keeps our farm rows thriving.',
};

const TEMPERAMENT_WORK_CHATTER: Readonly<Record<DialogueTemperament, string>> = {
  BRISK: 'Keeping a brisk tempo — makes every shift fly right by!',
  COZY: 'Warm craft and unhurried care — that is how you make things people treasure.',
  CURIOUS: 'Still picking up clever little tricks to make this work even smoother!',
  NATURE_LOVER: 'Nothing beats working out under the open valley sky with a fresh ridge breeze!',
  SOCIAL: 'Makes the shift twice as cheerful whenever neighbors wave from the road!',
  STEADFAST: 'Steady hands, honest craft — you can count on this job getting done right.',
};

const TEMPERAMENT_HUNGRY: Readonly<Record<DialogueTemperament, string>> = {
  BRISK: 'Hard to keep a brisk pace when Town Food is empty and my stomach is rumbling!',
  COZY: 'Dreaming of a warm slice of bread and hot meals around the dinner table!',
  CURIOUS: 'Checking the dinner table again — still empty, hoping fresh bread lands soon!',
  NATURE_LOVER: 'Even meadow air cannot fill an empty stomach — sure could use hot meals!',
  SOCIAL: 'Whole neighborhood is waiting together at the dinner table for fresh bread!',
  STEADFAST: 'Holding steady on an empty stomach, ready the moment fresh Town Food arrives.',
};

function temperamentPorchLine(
  temperament: DialogueTemperament,
  cottageLabel: string,
  isNightOrDusk: boolean,
): string {
  if (isNightOrDusk) {
    switch (temperament) {
      case 'BRISK':
        return `Hanging my boots on the porch at ${cottageLabel} — early start tomorrow!`;
      case 'COZY':
        return `Lantern is glowing warm on the porch at ${cottageLabel} — time to wind down.`;
      case 'CURIOUS':
        return `Counting fireflies from the doorstep of ${cottageLabel} before turning in.`;
      case 'NATURE_LOVER':
        return `Listening to the night breeze whisper past the eaves of ${cottageLabel}.`;
      case 'SOCIAL':
        return `Waving goodnight to the neighbors from the front steps of ${cottageLabel}!`;
      case 'STEADFAST':
        return `Quiet evening watch from the porch of ${cottageLabel} — all is well in town.`;
    }
  }
  switch (temperament) {
    case 'BRISK':
      return `Quick breather by ${cottageLabel} before I am right back on my feet!`;
    case 'COZY':
      return `My favorite sunny perch in the valley is right on the porch at ${cottageLabel}.`;
    case 'CURIOUS':
      return `Love watching the whole village bustle past from the steps of ${cottageLabel}!`;
    case 'NATURE_LOVER':
      return `Clover and wildflowers are blooming right beside the porch at ${cottageLabel}!`;
    case 'SOCIAL':
      return `Anyone walking past ${cottageLabel} is always welcome to stop and chat!`;
    case 'STEADFAST':
      return `Kept the porch swept clean over at ${cottageLabel} — proud to call it home.`;
  }
}

function temperamentFarmerEmptyLine(temperament: DialogueTemperament): string {
  switch (temperament) {
    case 'BRISK':
      return 'Boots laced and rake set — drop seeds in this open soil and watch me fly!';
    case 'COZY':
      return 'Soft dark loam warms nicely in the sun while these furrows wait for seeds.';
    case 'CURIOUS':
      return 'Wondering which heirloom seed variety we should try in these open soil furrows!';
    case 'NATURE_LOVER':
      return 'Smell that rich dark loam — earthworms are already prepping these furrows for seeds!';
    case 'SOCIAL':
      return 'Neighbors keep asking what we will sow next in this fresh open soil!';
    case 'STEADFAST':
      return 'Every furrow is measured straight and true — solid loam ready for your next seed.';
  }
}

function temperamentFarmerGrowingLine(
  temperament: DialogueTemperament,
  primaryCrop: string,
): string {
  switch (temperament) {
    case 'BRISK':
      return `Zipping down every ${primaryCrop} row so these young sprouts never miss a beat!`;
    case 'COZY':
      return `Warm sun on the ${primaryCrop} beds makes the whole plot smell like harvest season.`;
    case 'CURIOUS':
      return `Checking every leaf along these ${primaryCrop} crops — growing stronger every hour!`;
    case 'NATURE_LOVER':
      return `Bees and sunshine are giving our ${primaryCrop} sprouts the best start in these beds!`;
    case 'SOCIAL':
      return `Folks walking past keep admiring how green our ${primaryCrop} rows look today!`;
    case 'STEADFAST':
      return `Steady watering and weed-free beds will turn these ${primaryCrop} crops into a fine yield.`;
  }
}

function temperamentHaulerCarryLine(
  temperament: DialogueTemperament,
  itemName: string,
): string {
  switch (temperament) {
    case 'BRISK':
      return `Making great time with this load of ${itemName} — clear the lane!`;
    case 'COZY':
      return `Careful hands on this ${itemName} so every piece arrives snug and sound.`;
    case 'CURIOUS':
      return `Fine craft went into this ${itemName} — always neat seeing what the town turns out!`;
    case 'NATURE_LOVER':
      return `Fresh valley breeze makes carrying ${itemName} down the meadow road feel light!`;
    case 'SOCIAL':
      return `Folks always cheer when a fresh crate of ${itemName} rolls past on the road!`;
    case 'STEADFAST':
      return `Square shoulders and steady stride — this ${itemName} will be stacked in no time.`;
  }
}

// ---------------------------------------------------------------------------
// Public Pure Role Title Resolver
// ---------------------------------------------------------------------------

export function resolveSpeakerTitle(
  role: VillagerRole,
  assignmentKind: DialogueAssignmentKind,
  isMayor: boolean,
  isTourGuide = false,
): string {
  if (isMayor) return 'Mayor';
  if (isTourGuide && assignmentKind === 'IDLE_ROAM') return 'Frontier Guide';
  switch (assignmentKind) {
    case 'BUILD_CONSTRUCTION':
      return 'Builder';
    case 'CHOP_TREE':
    case 'CLEAR_OBSTACLE':
    case 'FILL_POND':
      return 'Clearer';
    case 'HAULER_STORAGE':
      return 'Hauler';
    case 'WORK_BUILDING':
      switch (role) {
        case 'FARMER':
          return 'Farmer';
        case 'LUMBERJACK':
          return 'Lumberjack';
        case 'MINER':
          return 'Stone Miner';
        case 'SAWYER':
          return 'Sawyer';
        case 'STONEMASON':
          return 'Stonemason';
        case 'MILLER':
          return 'Miller';
        case 'BAKER':
          return 'Baker';
        case 'DAIRYMAN':
          return 'Dairyman';
        case 'COOK':
          return 'Cook';
        case 'WEAVER':
          return 'Weaver';
        case 'SHEPHERD':
          return 'Shepherd';
        case 'RANCHER':
          return 'Rancher';
        default:
          return 'Villager';
      }
    case 'IDLE_ROAM':
    default:
      return 'Villager';
  }
}

// ---------------------------------------------------------------------------
// Live Town Event Reactions
// ---------------------------------------------------------------------------

function resolveActiveEventDialogue(
  ctx: DialogueResolveContext,
  speakerTitle: string,
): ResolvedVillagerDialogue | null {
  const evt = ctx.activeEventKind;
  if (!evt) return null;

  const partner = cleanLabel(ctx.partnerName);
  const idleRainSafe = ctx.assignmentKind === 'IDLE_ROAM' && ctx.isRaining;
  const mood: VillagerDialogueMood =
    ctx.assignmentKind === 'IDLE_ROAM' && (ctx.isRaining || ctx.isNightOrDusk)
      ? 'evening'
      : 'cheerful';

  switch (evt) {
    case 'CONSTRUCTION_COMPLETE':
      return buildResult(
        ctx,
        speakerTitle,
        mood,
        idleRainSafe
          ? [
              'Even in this gentle rain, a newly finished roof deserves a loud cheer!',
              'Bravo to our builders — dry timber tucked neat under the frontier rain!',
              'This drizzle cannot dampen our applause — the valley just grew stronger!',
              'Good rain for the farm and a brand-new building standing proud!',
            ]
          : [
              'Bravo! Another fine frontier building standing proud in the valley!',
              'Look at that fresh timber and stonework — our builders outdid themselves!',
              partner
                ? `Was just applauding the finished roof with ${partner} — looks wonderful!`
                : 'Makes you proud hearing the last nail ring home across the meadow!',
              'What a milestone! Every new roof brings more life to our town!',
              TEMPERAMENT_WORK_CHATTER[ctx.temperament],
            ],
      );

    case 'PANTRY_RESTOCKED':
      return buildResult(
        ctx,
        speakerTitle,
        mood,
        idleRainSafe
          ? [
              'Hooray! Hot meals and fresh Town Food just arrived — cozy comfort in this rain!',
              'Best news all drizzle — the dinner table is stocked full of hot meals again!',
              'Nothing beats fresh hot meals at the dinner table while the rain feeds the farm!',
              'Cheers all around! Hot meals waiting dry and cozy out of the rain!',
            ]
          : [
              'Hooray! Fresh hot meals are back in Town Food — everybody cheer!',
              'Smell that warm cooking! A full dinner table lifts the whole valley!',
              partner
                ? `${partner} and I both cheered the second those hot meals hit the dinner table!`
                : 'Just what we needed — hearty hot meals on the dinner table for every worker!',
              'Nothing brings smiles to frontier faces faster than plenty of Town Food!',
              TEMPERAMENT_IDLE_DAY[ctx.temperament][0],
            ],
      );

    case 'FISH_CAUGHT':
      return buildResult(
        ctx,
        speakerTitle,
        mood,
        idleRainSafe
          ? [
              'What a splash! Pulled a gleaming catch right out of the rain-dimpled pond!',
              'Did you see that fish leap from the pond in the drizzle? Incredible!',
              'Fish always bite best in a light rain — fine catch from our pond!',
              'That pond catch will taste amazing smoked warm out of the rain!',
            ]
          : [
              'Whoa — did you see the size of that catch pulled from the pond?!',
              'What a gleaming fresh fish! Straight from the ripples to the Smokehouse!',
              partner
                ? `${partner} and I practically jumped when that line snapped taut at the pond!`
                : 'Nothing beats the thrill of a silver catch flashing over the pond bank!',
              'Fine casting! Our frontier ponds are brimming with supper today!',
              TEMPERAMENT_IDLE_DAY[ctx.temperament][1],
            ],
      );

    case 'CART_ARRIVED':
      return buildResult(
        ctx,
        speakerTitle,
        mood,
        idleRainSafe
          ? [
              'The Seed Wagon rolled up through the rain — fresh farm seeds aboard!',
              'Even in this drizzle, hearing the Seed Wagon bells lifts every spirit!',
              'Quick, let us check the Seed Wagon for fresh bundles before the rain lets up!',
              'Lanterns swinging in the rain — the Seed Wagon made it to the South Gate!',
            ]
          : [
              'Hear those wagon bells? The Seed Wagon just rolled up to the South Gate!',
              'Fresh seed bundles just arrived on the Seed Wagon!',
              partner
                ? `${partner} and I are heading down to peek at the Seed Wagon's new bundles!`
                : 'Always feels like harvest festival day when the Seed Wagon pulls into town!',
              'Let us see what seed bundles the Seed Wagon brought across the hills!',
              TEMPERAMENT_IDLE_DAY[ctx.temperament][0],
            ],
      );

    case 'CART_DEPARTING':
      return buildResult(
        ctx,
        speakerTitle,
        mood,
        idleRainSafe
          ? [
              'Safe travels through the rain — bring more farm seeds next visit!',
              'Waving goodbye to the Seed Wagon as it rolls out into the evening drizzle!',
              'Hope the wagon wheels hold firm in this rain — see you past the pond soon!',
              'Farewell, Seed Wagon! Good rain for our farm while you journey on!',
            ]
          : [
              'Safe travels down the valley road — see you next sunrise!',
              'There goes the Seed Wagon! Hope we stocked up on all the seeds we wanted.',
              partner
                ? `Waving off the Seed Wagon with ${partner} as the bells fade down the road.`
                : 'Always a cozy sight watching the Seed Wagon lantern roll off toward the hills.',
              'Until next sunrise — our fields will put these seeds to great use!',
              TEMPERAMENT_IDLE_EVENING[ctx.temperament],
            ],
      );

    default:
      return null;
  }
}

// ---------------------------------------------------------------------------
// Work Building Specialist Dialogue
// ---------------------------------------------------------------------------

function resolveWorkBuildingDialogue(
  ctx: DialogueResolveContext,
  speakerTitle: string,
  b: PlacedBuilding | undefined,
): ResolvedVillagerDialogue {
  const storageFull = Boolean(b && isBuildingStorageFull(b));
  const coworker = cleanLabel(ctx.coworkerName);
  const standby = ctx.activeStandby;
  const workFlavor = TEMPERAMENT_WORK_CHATTER[ctx.temperament];

  const headOutputItem = b?.craftQueue?.[0]?.outputItem ?? null;
  const activeCraft = Boolean(headOutputItem && !storageFull);
  const craftItemName = headOutputItem ? ITEM_DEFINITIONS[headOutputItem].displayName : null;

  switch (ctx.role) {
    case 'FARMER': {
      if (ctx.waterFetchPhase === 'TO_WELL') {
        return buildResult(ctx, speakerTitle, 'busy', [
          'Heading over to the Town Well to draw a fresh bucket of water for the farm barrel!',
          coworker
            ? `While ${coworker} tends the plot, I'm fetching cold spring water from the Town Well!`
            : 'Taking the oak bucket down to the Town Well so our farm barrel stays topped up!',
          'Nothing keeps frontier soil thriving like crisp well water drawn fresh from the windlass!',
          'Quick trip to the Town Well — our water barrel is due for a refill!',
        ]);
      }
      if (ctx.waterFetchPhase === 'TO_FARM') {
        return buildResult(ctx, speakerTitle, 'busy', [
          'Easy does it — carrying a brimming bucket of well water back to our Farm Plot barrel!',
          coworker
            ? `Bringing fresh Town Well water back for ${coworker} and our thirsty beds!`
            : 'Steady steps so I do not spill a drop before pouring this into the farm barrel!',
          'Cool clear water straight from the Town Well — right into the plot barrel it goes!',
          'Heavy bucket, full barrel — plenty of water for the next planting!',
        ]);
      }

      const beds = b?.cropBeds ?? [];
      const plantedBeds = beds.filter((bed) => bed.seedId !== null);
      const plantedCropNames: string[] = [];
      const ripeCropNames: string[] = [];
      for (const bed of plantedBeds) {
        if (!bed.seedId) continue;
        const seedDef = SEED_DEFINITIONS[bed.seedId];
        if (!seedDef) continue;
        const cropName = ITEM_DEFINITIONS[seedDef.cropId].displayName;
        if (!plantedCropNames.includes(cropName)) {
          plantedCropNames.push(cropName);
        }
        if (bed.totalSeconds > 0 && bed.elapsedSeconds / bed.totalSeconds >= 0.82) {
          if (!ripeCropNames.includes(cropName)) {
            ripeCropNames.push(cropName);
          }
        }
      }
      const hasRipe = ripeCropNames.length > 0;
      const primaryCrop = plantedCropNames[0] ?? 'Wheat';
      const secondCrop = plantedCropNames[1] ?? null;
      const ripeCrop = ripeCropNames[0] ?? primaryCrop;

      if (storageFull) {
        return buildResult(ctx, speakerTitle, 'cheerful', [
          standby
            ? 'Leaning by the fence in the sun — our harvest crate is packed to the brim!'
            : "Harvest crate's packed to the brim — ready for pickup!",
          coworker
            ? `${coworker} and I filled every inch of the harvest crate — ready for the Hauler!`
            : 'Not another stalk fits in the crate until we clear some room!',
          'All caught up here until the Barn Hauler swings by!',
          'Good earth treated us generously — crate is brimming over!',
          workFlavor,
        ]);
      }

      // CRITICAL INVARIANT: Every line MUST match /open soil|furrows|seed|loam/i
      if (plantedBeds.length === 0) {
        return buildResult(ctx, speakerTitle, 'cheerful', [
          standby
            ? 'Taking a sunlit breather by the gate — got open soil raked and ready for seeds!'
            : 'Got open soil over here whenever you have seeds!',
          coworker
            ? `${coworker} and I raked these furrows smooth — rich loam waiting for fresh seeds!`
            : 'Furrows are raked clean and ready for the next planting!',
          "Pick a crop from your Seed Pouch and I'll tend every row of open soil!",
          'Fresh dark loam waiting for wheat, carrots, or pumpkin seeds!',
          temperamentFarmerEmptyLine(ctx.temperament),
        ]);
      }

      const lowWaterNeedsWellTrip = Boolean(
        b &&
          b.assignedWorkers === 1 &&
          (b.waterCurrent ?? farmMaxWaterForLevel(b.level)) <= farmWaterRefillThreshold(b.level),
      );

      if (hasRipe) {
        return buildResult(ctx, speakerTitle, 'busy', [
          `These ${ripeCrop} beds are nearly ripe — fetch the harvest baskets!`,
          coworker
            ? `Calling ${coworker} over with extra baskets — our ${ripeCrop} crops are ready to pull!`
            : `Look at that rich color on our ${ripeCrop} rows — almost harvest time!`,
          lowWaterNeedsWellTrip
            ? `Right after pulling these ripe ${ripeCrop} crops, I'll queue a Town Well trip to refill our water barrel!`
            : secondCrop
              ? `Pulling ripe ${ripeCrop} while keeping a close eye on the ${secondCrop} beds too!`
              : 'Soil treated us right today; this bumper crop is ready to pull!',
          `Nothing beats ripe ${ripeCrop} sprouts and rows glowing in the frontier sun!`,
          workFlavor,
        ]);
      }

      // CRITICAL INVARIANT: Every line MUST match /crops|rows|sprouts|beds/i and mood: 'busy'
      return buildResult(ctx, speakerTitle, 'busy', [
        `These ${primaryCrop} crops are drinking up the sunshine!`,
        secondCrop
          ? `Tending both the ${primaryCrop} and ${secondCrop} rows today — healthy sprouts all around!`
          : `Our ${primaryCrop} rows are coming up green and strong across the plot!`,
        coworker
          ? `Working these ${primaryCrop} beds alongside ${coworker} keeps every sprout thriving!`
          : `Keeping the weeds out and the young ${primaryCrop} sprouts watered just right.`,
        lowWaterNeedsWellTrip
          ? `Once these ${primaryCrop} beds come in at harvest, I'll queue a Town Well bucket trip to top off our barrel!`
          : `Give these ${primaryCrop} beds a little longer and we'll have full crates!`,
        temperamentFarmerGrowingLine(ctx.temperament, primaryCrop),
      ]);
    }

    case 'LUMBERJACK':
      return buildResult(
        ctx,
        speakerTitle,
        storageFull ? 'cheerful' : 'busy',
        storageFull
          ? [
              standby
                ? 'Resting my axe by the porch — log skid is stacked high for the Wood Hauler!'
                : "Log skid's stacked high — ready for the Wood Hauler!",
              coworker
                ? `${coworker} and I stacked the timber rack clear to the top!`
                : 'Out of room on the timber rack until this Wood is collected!',
              'Every log split and stacked neat as a pin!',
              'Honing the axe edge while we wait for the yard to clear.',
              workFlavor,
            ]
          : [
              "Timber's splitting clean on the grain today!",
              coworker
                ? `${coworker} and I have a real rhythm going on these pine logs today!`
                : 'Smell that fresh pine resin up here on the ridge!',
              'Keeping the axe honed sharp and the woodpile climbing.',
              'Strong straight trunks up in these northern woods!',
              workFlavor,
            ],
      );

    case 'MINER':
      return buildResult(
        ctx,
        speakerTitle,
        storageFull ? 'cheerful' : 'busy',
        storageFull
          ? [
              standby
                ? 'Catching my breath by the crane post — quarry skid is loaded with granite!'
                : "Quarry skid's loaded down with granite — ready to haul!",
              coworker
                ? `${coworker} and I piled solid frontier stone high across the whole yard!`
                : "Can't stack another boulder until we clear the yard!",
              'Solid frontier stone piled high and waiting!',
              'Checking the hoist ropes while the Stone Hauler clears the skid.',
              workFlavor,
            ]
          : [
              'Struck a clean seam of grey granite in the pit!',
              coworker
                ? `${coworker} spots the granite seams while I drive the wedges — twice as fast!`
                : 'Crane hoist is running smooth — listen to that rock split!',
              'Good dense frontier stone for walls and foundations.',
              'One solid swing right along the fault line does the trick!',
              workFlavor,
            ],
      );

    case 'SAWYER': {
      const dishName = craftItemName ?? 'Milled Lumber';
      if (storageFull) {
        return buildResult(ctx, speakerTitle, 'cheerful', [
          `Plank racks are stacked solid with ${dishName} — ready for the Wood Hauler!`,
          coworker
            ? `${coworker} and I milled every board we can fit until the yard clears!`
            : 'Brushing sawdust off the carriage while we wait for room on the rack.',
          'Fresh seasoned timber waiting neat as a whistle for pickup!',
          workFlavor,
        ]);
      }
      return buildResult(
        ctx,
        speakerTitle,
        activeCraft ? 'busy' : 'cheerful',
        activeCraft
          ? [
              `Milling straight, true ${dishName} planks off the carriage!`,
              coworker
                ? `${coworker} feeds the logs straight while I guide the ${dishName} cuts!`
                : 'Nothing finer than the hum of a sharp saw through oak!',
              `Stacking fresh ${dishName} with spacers so every board seasons flat.`,
              "Sawdust in the air means the town's growing fast!",
              workFlavor,
            ]
          : [
              standby
                ? 'Oiling the saw teeth out in the sunshine — ready whenever you queue Milled Lumber!'
                : "Saw blade's oiled and set whenever you queue more lumber!",
              coworker
                ? `${coworker} and I swept the carriage track spotless for the next timber order!`
                : 'Carriage track is swept clean for the next timber order.',
              "Send over raw logs and I'll mill straight planks in no time!",
              'Keeping the blades razor-keen between timber batches.',
              workFlavor,
            ],
      );
    }

    case 'STONEMASON': {
      const dishName = craftItemName ?? 'Cut Stone';
      if (storageFull) {
        return buildResult(ctx, speakerTitle, 'cheerful', [
          `Bench is stacked full of finished ${dishName} — ready for pickup!`,
          coworker
            ? `${coworker} and I dressed a whole yard of smooth ${dishName} waiting on the Hauler!`
            : 'Wiping stone dust off the mallets while the Hauler clears our pallet.',
          'Every block squared clean and waiting for the Stone Storage yard!',
          workFlavor,
        ]);
      }
      return buildResult(
        ctx,
        speakerTitle,
        activeCraft ? 'busy' : 'cheerful',
        activeCraft
          ? [
              `Dressing each ${dishName} block square so the mortar sits tight!`,
              coworker
                ? `${coworker} squares the rough granite while I finish the bevels on our ${dishName}!`
                : 'Easy taps with the beech mallet — stone rewards patience.',
              `Shaping clean ${dishName} fit for a grand guildhall!`,
              'Check that bevel — smooth enough to catch the sunlight!',
              workFlavor,
            ]
          : [
              standby
                ? 'Taking a breather by the chisel rack — ready whenever you queue Cut Stone!'
                : 'Chisels are sharpened and waiting on your next stonework order!',
              coworker
                ? `${coworker} and I lined up fresh gauges while we wait on the next stone order.`
                : 'Bench is clear whenever you need fresh Cut Stone.',
              "Bring rough quarry rock and I'll carve something lasting!",
              'Testing the plumb square and keeping every iron edge keen.',
              workFlavor,
            ],
      );
    }

    case 'MILLER': {
      const dishName = craftItemName ?? 'Flour';
      const isFeed = headOutputItem === 'ANIMAL_FEED';
      if (storageFull) {
        return buildResult(ctx, speakerTitle, 'cheerful', [
          'Sacks are piled clear to the chute — ready for the Barn Hauler!',
          coworker
            ? `${coworker} and I tied off a full mountain of sacks waiting on pickup!`
            : 'Braked the sails while we wait for room in the mill crate.',
          'Clean mill floor and full grain sacks ready to head out!',
          workFlavor,
        ]);
      }
      return buildResult(
        ctx,
        speakerTitle,
        activeCraft ? 'busy' : 'cheerful',
        activeCraft
          ? isFeed
            ? [
                `Sails are humming — grinding hearty ${dishName} for our pastures and coops!`,
                coworker
                  ? `With ${coworker} feeding the hopper, this ${dishName} pours out smooth as silk!`
                  : `Listen to those millstones crush grain into rich ${dishName}!`,
                `Tying up fresh sacks of ${dishName} to keep every livestock trough brimming!`,
                'Steady valley wind turns grain into happy herds in no time!',
                workFlavor,
              ]
            : [
                `Sails are catching a steady breeze — grinding snowy ${dishName} fine!`,
                coworker
                  ? `With ${coworker} watching the hopper, this ${dishName} mills smooth as silk!`
                  : `Golden grain in the hopper, soft ${dishName} at the chute!`,
                'Listen to those millstones purr in the frontier wind!',
                `Tying up fresh ${dishName} sacks straight for the Bakery oven!`,
                workFlavor,
              ]
          : [
              standby
                ? 'Watching the wind vanes on the porch — queue Flour or Animal Feed anytime!'
                : "Hopper's swept clean — queue Flour or Animal Feed anytime!",
              coworker
                ? `${coworker} and I trimmed the sail canvas so we are ready the instant grain arrives!`
                : 'Sails are trimmed and waiting on the next grain harvest.',
              'Ready to grind wheat or corn as soon as an order comes in!',
              'Dressed the millstones sharp — just say the word when you want a batch!',
              workFlavor,
            ],
      );
    }

    case 'BAKER': {
      const dishName = craftItemName ?? 'Country Bread';
      const isSweetOrFeast =
        headOutputItem === 'PUMPKIN_PIE' ||
        headOutputItem === 'CARROT_CAKE' ||
        headOutputItem === 'GRAND_FEAST';
      if (storageFull) {
        return buildResult(ctx, speakerTitle, 'cheerful', [
          'Cooling racks are brimming with warm baked goods — ready for pickup!',
          coworker
            ? `${coworker} and I packed every shelf with fresh baking — smell that crust!`
            : 'Resting the wooden peel while the Hauler clears our cooling shelves!',
          'Whole lane smells like warm butter and fresh loaves right now!',
          workFlavor,
        ]);
      }
      return buildResult(
        ctx,
        speakerTitle,
        activeCraft ? 'busy' : 'cheerful',
        activeCraft
          ? [
              `Oven's at peak heat — pulling warm ${dishName} onto the rack!`,
              coworker
                ? `${coworker} keeps the hearth fed while I pull golden ${dishName} from the oven!`
                : isSweetOrFeast
                  ? `Spices and golden pastry on this ${dishName} — wish you could smell it!`
                  : `Crust on this ${dishName} is turning golden brown — wish you could smell it!`,
              'Nothing brings a frontier town together like fresh baking!',
              `Dusting the peel with flour for our next batch of ${dishName}!`,
              workFlavor,
            ]
          : [
              standby
                ? 'Banking the brick oven warm on the porch — queue up a bake whenever you like!'
                : 'Embers are glowing warm — queue up a bake anytime!',
              coworker
                ? `${coworker} and I dusted the cooling racks spotless for your next oven batch!`
                : 'Cooling racks are spotless and ready for fresh loaves.',
              "Bring flour, eggs, or pumpkins and I'll bake a frontier feast!",
              'Hearth bricks hold a sweet even warmth — just pick a recipe to start!',
              workFlavor,
            ],
      );
    }

    case 'DAIRYMAN': {
      const dishName = craftItemName ?? 'Aged Cheese';
      const isButter = headOutputItem === 'BUTTER';
      if (storageFull) {
        return buildResult(ctx, speakerTitle, 'cheerful', [
          'Porch shelves are packed with fresh dairy — ready for the Barn Hauler!',
          coworker
            ? `${coworker} and I stacked every butter crock and cheese wheel we can fit!`
            : 'Cool cellar is full to the rafters until pickup arrives!',
          'Rich golden creamery goods waiting neatly for collection!',
          workFlavor,
        ]);
      }
      return buildResult(
        ctx,
        speakerTitle,
        activeCraft ? 'busy' : 'cheerful',
        activeCraft
          ? isButter
            ? [
                `Steady plunge on the churn — rich golden ${dishName} is forming!`,
                coworker
                  ? `${coworker} and I take turns at the dasher to churn the sweetest ${dishName}!`
                  : `Listen for that splash-to-thump — means our ${dishName} is nearly ready!`,
                `Fresh pasture milk turns into silky ${dishName} for the Bakery!`,
                `Packing chilled pats of ${dishName} right off the wooden paddle!`,
                workFlavor,
              ]
            : [
                `Turning our ${dishName} wheels on the cool cellar shelves!`,
                coworker
                  ? `${coworker} and I make a fine pair crafting rich ${dishName} in the creamery!`
                  : `Fresh pasture milk makes the creamiest ${dishName} in the valley!`,
                `Waxing each wheel of ${dishName} so the flavor ripens smooth and nutty.`,
                `One wedge of this ${dishName} will make the whole town's dinner table happy!`,
                workFlavor,
              ]
          : [
              standby
                ? 'Polishing the copper milk pails in the shade — ready for your next dairy batch!'
                : 'Copper pails are scrubbed bright for the next milk delivery!',
              coworker
                ? `${coworker} and I scrubbed the churns spotless while waiting on fresh milk.`
                : "Cheese cellar's cool and ready whenever you queue Butter or Aged Cheese.",
              "Bring fresh milk from the pasture and we'll churn it gold!",
              'Cool cedar shelves are aired out and waiting for fresh curds.',
              workFlavor,
            ],
      );
    }

    case 'COOK': {
      const dishName = craftItemName ?? 'Smoked Fish';
      if (storageFull) {
        return buildResult(ctx, speakerTitle, 'cheerful', [
          'Smokehouse hooks are full of savory dishes — ready for pickup!',
          coworker
            ? `${coworker} and I filled the whole larder crate with hot frontier cooking!`
            : 'Keeping the platters warm until the Hauler clears some room!',
          'Savory hickory aroma drifting clear across the plaza right now!',
          workFlavor,
        ]);
      }
      return buildResult(
        ctx,
        speakerTitle,
        activeCraft ? 'busy' : 'cheerful',
        activeCraft
          ? [
              `Hickory smoke's curling slow — savory ${dishName} coming right up!`,
              coworker
                ? `${coworker} tends the hickory coals while I season up this ${dishName}!`
                : `Basting this ${dishName} right on cue — smell that sweet woodsmoke!`,
              `Low embers and patience turn out the finest ${dishName} on the frontier.`,
              `Plating hearty ${dishName} to keep our workers strong all day!`,
              workFlavor,
            ]
          : [
              standby
                ? 'Banked the hickory coals low on standby — bring fish or meat whenever you are ready!'
                : "Smoke-vault's banked and warm whenever you bring fish or meat!",
              coworker
                ? `${coworker} and I prepped the herb table and hooks for your next kitchen order!`
                : 'Hooks and seasoning counter are prepped for the next cook.',
              "Catch some pond fish or bring pasture cuts and I'll cook up a feast!",
              'Dry applewood and hickory stacked neat — ready to fire on your mark!',
              workFlavor,
            ],
      );
    }

    case 'WEAVER': {
      const dishName = craftItemName ?? 'Cloth';
      if (storageFull) {
        return buildResult(ctx, speakerTitle, 'cheerful', [
          `Bolts of fresh ${dishName} are stacked high — ready for pickup!`,
          coworker
            ? `${coworker} and I folded every yard of ${dishName} we can fit on the shelf!`
            : 'Pausing the loom until the Hauler clears our textile rack!',
          'Soft spun frontier fabric waiting neat and dry for collection!',
          workFlavor,
        ]);
      }
      return buildResult(
        ctx,
        speakerTitle,
        activeCraft ? 'busy' : 'cheerful',
        activeCraft
          ? [
              `Shuttle's flying clean across the warp — weaving soft ${dishName} today!`,
              coworker
                ? `With ${coworker} winding bobbins, this ${dishName} practically weaves itself!`
                : `Weaving soft frontier wool into tight, warm bolts of ${dishName}.`,
              'One-two on the treadles — look how even that weave sits!',
              `Spinning and weaving cozy ${dishName} for every homestead in town!`,
              workFlavor,
            ]
          : [
              standby
                ? 'Combing spare fleece by the sunlit window — queue Cloth whenever you have wool!'
                : "Loom's strung taut and waiting on fresh spun wool!",
              coworker
                ? `${coworker} and I wound fresh spindles neat while waiting on your next textile batch.`
                : 'Spindles are wound neat whenever you queue fresh Cloth.',
              "Send fleece from the pasture and I'll weave fine textiles!",
              'Every warp thread tensioned just right for the next roll of cloth.',
              workFlavor,
            ],
      );
    }

    case 'SHEPHERD': {
      const noFeed = (b?.livestock?.troughFeed ?? 0) <= 0;
      const isChickens = b?.type === 'CHICKEN_COOP';
      if (storageFull) {
        return buildResult(ctx, speakerTitle, 'cheerful', [
          isChickens
            ? 'Egg baskets are brimful — ready for the Barn Hauler to swing by!'
            : 'Wool bales are stacked high by the gate — ready for pickup!',
          coworker
            ? `${coworker} and I packed the paddock crate clear to the top!`
            : 'Holding off the next gather until we clear room in the crate!',
          isChickens
            ? 'Hens are proud of this morning’s haul — every basket full!'
            : 'Softest frontier fleece stacked neat and waiting for the Hauler!',
          workFlavor,
        ]);
      }
      if (noFeed) {
        return buildResult(
          ctx,
          speakerTitle,
          'cheerful',
          isChickens
            ? [
                standby
                  ? 'Leaning on the coop fence in the sun — top off the trough for fresh eggs!'
                  : 'Hens are pecking around — top off the feed trough for fresh eggs!',
                coworker
                  ? `${coworker} and I tidied the nesting straw — just need a scoop of Animal Feed!`
                  : "Coop's tidy, just waiting on a scoop of Animal Feed!",
                'Cluckers are eager for golden grain in the east trough!',
                'Refill the feed bin and these hens will lay in no time!',
                workFlavor,
              ]
            : [
                standby
                  ? 'Watching the flock graze from the gate — add Animal Feed so their wool grows thick!'
                  : "Flock's grazing quiet — add Animal Feed so their wool grows thick!",
                coworker
                  ? `${coworker} and I checked every fence rail — just waiting on Animal Feed in the trough!`
                  : "Feed trough's running empty over by the fence!",
                'Top up the grain trough and these ewes will thrive!',
                'Calm lambs resting in the clover until fresh Animal Feed arrives.',
                workFlavor,
              ],
        );
      }
      return buildResult(
        ctx,
        speakerTitle,
        'busy',
        isChickens
          ? [
              'Hens are clucking happy and the nesting boxes are warm!',
              coworker
                ? `${coworker} checks the nesting boxes while I scatter golden grain!`
                : 'Scattering golden feed so we get plenty of fresh eggs!',
              "Keeping the coop cozy and counting today's chicks!",
              'Feathers everywhere, but these hens earn their keep!',
              workFlavor,
            ]
          : [
              "Flock's looking fluffy and calm out in the paddock!",
              coworker
                ? `With ${coworker} watching the south fence, not a single lamb wanders off!`
                : 'Gentle hand with the crook keeps every lamb right at ease.',
              'Thick soft fleece coming in nicely on these sheep!',
              'Fresh grass and full troughs make for happy wool-bearers!',
              workFlavor,
            ],
      );
    }

    case 'RANCHER':
    default: {
      const noFeed = (b?.livestock?.troughFeed ?? 0) <= 0;
      const isPigs = b?.type === 'PIG_PEN';
      if (storageFull) {
        return buildResult(ctx, speakerTitle, 'cheerful', [
          isPigs
            ? 'Pen crate is loaded full — ready for the Barn Hauler to swing by!'
            : 'Milk churns are lined up full by the gate — ready for pickup!',
          coworker
            ? `${coworker} and I filled every single crate out here in the pasture!`
            : 'Giving the herd an extra brush while we wait for the Hauler!',
          'Fine pasture yield stacked neatly and waiting for collection!',
          workFlavor,
        ]);
      }
      if (noFeed) {
        return buildResult(ctx, speakerTitle, 'cheerful', [
          standby
            ? 'Resting by the rail on standby — pour in some Animal Feed when you can!'
            : "Trough's licked clean — pour in some Animal Feed when you can!",
          coworker
            ? `${coworker} and I checked the herd — healthy as can be, just waiting on feed!`
            : "Herd's healthy, just waiting on fresh feed in the trough!",
          "Bring a sack of Animal Feed from the Windmill to keep 'em growing!",
          isPigs
            ? 'These hogs keep nudging the empty trough — ready for grain!'
            : 'Cows are chewing clover while we wait on fresh Animal Feed!',
          workFlavor,
        ]);
      }
      return buildResult(
        ctx,
        speakerTitle,
        'busy',
        isPigs
          ? [
              'Hogs are snuffling happy as clams in the paddock!',
              coworker
                ? `${coworker} and I keep these troughs brimming and the whole pen happy!`
                : 'Keeping the pen fenced tight and the troughs topped off!',
              'Hearty frontier stock — growing rounder by the hour!',
              "Give a pig good grain and shade and you won't hear a complaint!",
              workFlavor,
            ]
          : [
              'Dairy cows are content and chewing clover in the sun!',
              coworker
                ? `${coworker} tends the calves while I fill the milk pails!`
                : 'Full pails of rich fresh milk coming out of this pasture!',
              'Brushing down the herd and checking the calves!',
              "Calm cattle and sweet meadow grass — rancher's dream!",
              workFlavor,
            ],
      );
    }
  }
}

// ---------------------------------------------------------------------------
// Idle Roam / Social / Nature / Wildlife / Night / Rain Dialogue
// ---------------------------------------------------------------------------

function resolveWildlifeLines(
  wildlifeKind: string | null,
  temperament: DialogueTemperament,
): readonly string[] {
  switch (wildlifeKind) {
    case 'deer':
      return [
        'Shh — look at that gentle deer grazing right along the meadow edge!',
        'Such a calm forest deer! Glad they feel safe wandering near our village.',
        'Watch how softly those ears flick toward the pines — pure frontier magic.',
        'Seeing deer visit the ridge always feels like a good omen for the valley.',
        TEMPERAMENT_IDLE_DAY[temperament][1],
      ];
    case 'rabbit':
      return [
        'Aw, look at that little cottontail hopping through the clover!',
        'Hold still — that rabbit is twitching its nose right beside the path!',
        'Bet that fluffy bunny is eyeing our carrot beds from the grass!',
        'Never gets old watching woodland rabbits dart across the sunlit meadow.',
        TEMPERAMENT_IDLE_DAY[temperament][1],
      ];
    case 'duck':
      return [
        'Look at those ducks paddling smooth rings across the pond!',
        'Hear that cheerful little quack? The pond ducks seem extra lively today.',
        'Feather-light ripples trailing behind every duck on the water — so soothing!',
        'Our valley ducks sure picked the coziest pond in the whole frontier.',
        TEMPERAMENT_IDLE_DAY[temperament][1],
      ];
    case 'bird':
      return [
        'Listen to that songbird trilling right overhead — sweetest melody in town!',
        'Look at those little meadow birds swooping down to hop through the grass!',
        'Watching songbirds glide over the cottages always lifts my heart.',
        'Bright little wings flashing in the sunlight — spring feels endless here!',
        TEMPERAMENT_IDLE_DAY[temperament][1],
      ];
    default:
      return [
        'Shh — just admiring the gentle woodland critters sharing our valley!',
        'Love how comfortable the wild creatures feel around our cozy village.',
        'Quiet moments watching meadow wildlife are my favorite part of the day.',
        'Between the birds, deer, and ducks, this hillside is full of life!',
        TEMPERAMENT_IDLE_DAY[temperament][1],
      ];
  }
}

function resolveIdleRoamDialogue(
  ctx: DialogueResolveContext,
  speakerTitle: string,
): ResolvedVillagerDialogue {
  const partner = cleanLabel(ctx.partnerName);
  const home = cleanLabel(ctx.homeCottageLabel);
  const findName = cleanLabel(ctx.natureFindDisplayName);
  const idleMood: VillagerDialogueMood = ctx.isNightOrDusk ? 'evening' : 'cheerful';

  // CRITICAL INVARIANT: Raining idle villager -> EVERY line matches /rain|drizzle|pond|farm/i & mood: 'evening'
  if (ctx.isRaining) {
    return buildResult(ctx, speakerTitle, 'evening', [
      'Nothing like a gentle frontier rain to green up the farm crops!',
      'Meadow smells wonderful in this rain!',
      'Good rain for the farm beds and ponds today!',
      partner
        ? `Comparing weather notes with ${partner} — mighty fine rain for our ponds and farm!`
        : 'A warm hearth sounds mighty fine in this drizzle!',
      ctx.isMayor
        ? 'Even the ledger stays dry indoors — good rain for our farm beds and ponds!'
        : TEMPERAMENT_IDLE_RAIN[ctx.temperament],
    ]);
  }

  // Specific rich idle behaviors
  if (ctx.idleBehavior === 'SPOT_NATURE_FIND') {
    const itemLabel = findName ?? 'wild meadow forage';
    return buildResult(ctx, speakerTitle, idleMood, [
      `Look what I spotted in the meadow — ${itemLabel}!`,
      `Good eye today! There is ${itemLabel} tucked right along the grass here.`,
      `Found some fresh ${itemLabel} just waiting to be gathered up!`,
      `Never know what the valley leaves out for us — ${itemLabel} right at my boots!`,
      ctx.isNightOrDusk
        ? `Even by lantern light you can spot ${itemLabel} glinting in the grass!`
        : `Glad I wandered this way — ${itemLabel} always comes in handy!`,
    ]);
  }

  if (ctx.idleBehavior === 'ADMIRE_WILDLIFE') {
    return buildResult(
      ctx,
      speakerTitle,
      idleMood,
      resolveWildlifeLines(ctx.wildlifeKind, ctx.temperament),
    );
  }

  if (ctx.idleBehavior === 'STARGAZE') {
    return buildResult(ctx, speakerTitle, 'evening', [
      'Clear sky tonight — you can count a thousand stars over the ridge!',
      partner
        ? `Picking out constellations with ${partner} while fireflies drift past!`
        : 'Fireflies dancing in the grass below, bright stars glowing overhead.',
      'Crisp night air and endless constellations — makes the valley feel timeless.',
      'Wonder what distant frontiers lie beyond those northern stars?',
      TEMPERAMENT_IDLE_EVENING[ctx.temperament],
    ]);
  }

  if (ctx.idleBehavior === 'TEND_MEADOW') {
    return buildResult(ctx, speakerTitle, idleMood, [
      'Giving the meadow wildflowers a cool splash so the paths stay bright!',
      'A little water keeps the clover and daisies blooming right beside the roads.',
      home
        ? `Tending the flowers along the lane leading back toward ${home}!`
        : 'Love keeping the grass borders lush and colorful for everyone walking by!',
      'Fresh petals and sunlit dew — makes every village walk feel welcoming.',
      TEMPERAMENT_IDLE_DAY[ctx.temperament][0],
    ]);
  }

  if (ctx.idleBehavior === 'WALK_CHAT') {
    return buildResult(
      ctx,
      speakerTitle,
      idleMood,
      partner
        ? [
            `Taking a nice walk-and-talk down the path with ${partner}!`,
            `${partner} always has the best stories while we stretch our legs around town.`,
            `Nothing beats a slow stroll through the valley catching up with ${partner}!`,
            `Just comparing notes on the neighborhood with ${partner} as we walk!`,
            ctx.isNightOrDusk
              ? TEMPERAMENT_IDLE_EVENING[ctx.temperament]
              : TEMPERAMENT_IDLE_DAY[ctx.temperament][0],
          ]
        : [
            'Stretching my legs down the village road with good company!',
            'Nothing like a neighborly walk-and-talk to trade the latest town news!',
            'Paths are smooth and the company is even better today.',
            'Walking the loop around the plaza and enjoying the valley breeze!',
            ctx.isNightOrDusk
              ? TEMPERAMENT_IDLE_EVENING[ctx.temperament]
              : TEMPERAMENT_IDLE_DAY[ctx.temperament][0],
          ],
    );
  }

  if (ctx.idleBehavior === 'CHAT') {
    return buildResult(
      ctx,
      speakerTitle,
      idleMood,
      partner
        ? [
            `Just catching up with ${partner} — always good to share the latest news!`,
            `${partner} was just saying how cozy the town has been looking lately.`,
            `Stopping for a quick neighborly chat with ${partner}!`,
            `Good company makes the whole frontier feel right at home — eh, ${partner}?`,
            ctx.isNightOrDusk
              ? TEMPERAMENT_IDLE_EVENING[ctx.temperament]
              : TEMPERAMENT_IDLE_DAY[ctx.temperament][0],
          ]
        : [
            'Stopping for a friendly chat — love hearing how everyone is doing!',
            'Always plenty of cheerful news to trade down on the village plaza.',
            'Good neighbors are the heart and soul of any frontier settlement!',
            'Swapping stories and laughs before heading on down the road.',
            ctx.isNightOrDusk
              ? TEMPERAMENT_IDLE_EVENING[ctx.temperament]
              : TEMPERAMENT_IDLE_DAY[ctx.temperament][0],
          ],
    );
  }

  if (ctx.idleBehavior === 'SIT_BENCH') {
    return buildResult(
      ctx,
      speakerTitle,
      idleMood,
      partner
        ? [
            `Sharing this bench with ${partner} — best seat in the whole valley!`,
            `Resting our boots here with ${partner} and watching the village bustle by.`,
            ctx.isNightOrDusk
              ? `${partner} and I found the coziest lantern-lit bench to unwind at dusk!`
              : `${partner} and I found the sunniest bench in town to catch our breath!`,
            `Nothing like swapping quiet stories on the bench with ${partner}.`,
            ctx.isNightOrDusk
              ? TEMPERAMENT_IDLE_EVENING[ctx.temperament]
              : TEMPERAMENT_IDLE_DAY[ctx.temperament][1],
          ]
        : [
            'Best seat in town to watch the village bustle by!',
            'Resting my boots on this bench — ready whenever needed!',
            ctx.isNightOrDusk
              ? 'Warm lantern light makes this bench extra peaceful tonight.'
              : 'Nice breeze coming down off the hillside today.',
            'Ready to pitch in whenever a job opens up!',
            ctx.isNightOrDusk
              ? TEMPERAMENT_IDLE_EVENING[ctx.temperament]
              : TEMPERAMENT_IDLE_DAY[ctx.temperament][1],
          ],
    );
  }

  if (ctx.idleBehavior === 'WARM_HANDS') {
    return buildResult(ctx, speakerTitle, 'evening', [
      'Warming my hands by the glow — crisp evening breeze rolling off the ridge!',
      partner
        ? `Sharing the cozy torchlight warmth out here with ${partner}!`
        : 'Nothing beats the crackle of a frontier torch once the sun dips low.',
      'Lanterns and firelight turn the whole plaza into a cozy hearth at night!',
      'Toasty fingers and quiet twilight — ready for a restful night.',
      TEMPERAMENT_IDLE_EVENING[ctx.temperament],
    ]);
  }

  if (ctx.idleBehavior === 'BROWSE_CART') {
    return buildResult(ctx, speakerTitle, idleMood, [
      'Checking out what seed bundles the Seed Wagon rolled in with today!',
      'Plenty of fresh seed pouches stacked on the Seed Wagon!',
      'Always fun when the Seed Wagon pulls up to the South Gate!',
      "Looking over today's seed bundles down at the Seed Wagon!",
      TEMPERAMENT_IDLE_DAY[ctx.temperament][0],
    ]);
  }

  if (ctx.idleBehavior === 'WATCH_POND') {
    return buildResult(ctx, speakerTitle, idleMood, [
      ctx.isNightOrDusk
        ? 'Watching lantern reflections and fireflies shimmer across the pond.'
        : 'Watching the ducks glide across the pond — so peaceful.',
      "Water's crystal clear today; bet there are fish biting!",
      'Taking a quiet breather along the pond bank.',
      'Ripples on the water never get old.',
      ctx.isNightOrDusk
        ? TEMPERAMENT_IDLE_EVENING[ctx.temperament]
        : TEMPERAMENT_IDLE_DAY[ctx.temperament][1],
    ]);
  }

  if (ctx.idleBehavior === 'WATCH_WORK') {
    return buildResult(ctx, speakerTitle, idleMood, [
      'Love watching our crafters work — steady skill in every motion!',
      'Always inspiring seeing the workshops humming across the valley.',
      'Might pick up a trick or two just watching how cleanly they work!',
      'Hardworking neighbors keep this frontier thriving day after day.',
      TEMPERAMENT_IDLE_DAY[ctx.temperament][0],
    ]);
  }

  if (ctx.idleBehavior === 'HOME_PORCH' || ctx.idleBehavior === 'REST_HOME') {
    const cottageName = home ?? 'my cottage';
    return buildResult(ctx, speakerTitle, idleMood, [
      temperamentPorchLine(ctx.temperament, cottageName, ctx.isNightOrDusk),
      `Best view in the valley is right from the doorstep of ${cottageName}!`,
      ctx.isNightOrDusk
        ? `Stepping out on the porch at ${cottageName} to enjoy the quiet lantern glow.`
        : `Taking a relaxed porch break at ${cottageName} — call me whenever a job opens!`,
      `Nothing feels cozier than coming home to ${cottageName}.`,
      ctx.isNightOrDusk
        ? TEMPERAMENT_IDLE_EVENING[ctx.temperament]
        : TEMPERAMENT_IDLE_DAY[ctx.temperament][1],
    ]);
  }

  // Mayor strolling (day or evening)
  if (ctx.isMayor) {
    const pop = calculateTotalResidents(ctx.state);
    return buildResult(
      ctx,
      speakerTitle,
      idleMood,
      ctx.isNightOrDusk
        ? [
            "Evening ledger looks sound — the town's resting easy under lantern light!",
            'Warm windows all around the plaza tonight. Fine frontier work!',
            'Another peaceful dusk across our valley.',
            "Reviewing tomorrow's building plans before turning in.",
            home
              ? temperamentPorchLine(ctx.temperament, home, true)
              : TEMPERAMENT_IDLE_EVENING[ctx.temperament],
          ]
        : [
            `Town charter's thriving — ${pop} ${pop === 1 ? 'resident calls' : 'residents call'} this valley home!`,
            'Reviewing the depot ledgers — steady frontier progress!',
            'Every new road and workshop puts our frontier town on the map!',
            'Always happy to pitch in wherever our town needs a hand!',
            home
              ? temperamentPorchLine(ctx.temperament, home, false)
              : TEMPERAMENT_IDLE_DAY[ctx.temperament][0],
          ],
    );
  }

  // Dusk/Night general idle stroll
  if (ctx.isNightOrDusk) {
    return buildResult(ctx, speakerTitle, 'evening', [
      TEMPERAMENT_IDLE_EVENING[ctx.temperament],
      'Lanterns look cozy tonight!',
      'Quiet evening across the meadow.',
      'Fireflies are out down by the water tonight.',
      home
        ? temperamentPorchLine(ctx.temperament, home, true)
        : 'Warm glow from the cottages makes the whole road feel like home.',
    ]);
  }

  // Daytime general idle stroll (distinct per temperament + optional home porch mention)
  const [dayFlavorA, dayFlavorB] = TEMPERAMENT_IDLE_DAY[ctx.temperament];
  return buildResult(ctx, speakerTitle, 'cheerful', [
    dayFlavorA,
    'Ready to pitch in whenever a job opens up!',
    home
      ? temperamentPorchLine(ctx.temperament, home, false)
      : 'Lovely sunlit day for a stroll down the village path!',
    "Town's really coming together — proud to live here!",
    dayFlavorB,
    'Just let me know where an extra pair of hands is needed!',
  ]);
}

// ---------------------------------------------------------------------------
// Main Personalized Contextual Dialogue Resolver
// ---------------------------------------------------------------------------

export function resolvePersonalizedDialogue(
  ctx: DialogueResolveContext,
): ResolvedVillagerDialogue {
  const speakerTitle = resolveSpeakerTitle(
    ctx.role,
    ctx.assignmentKind,
    ctx.isMayor,
    Boolean(ctx.isTourGuide),
  );
  const b = ctx.buildingId ? getBuildingById(ctx.state, ctx.buildingId) : undefined;
  const coworker = cleanLabel(ctx.coworkerName);

  // 1. Town-wide Town Food hunger awareness (`0` Town Food)
  // CRITICAL INVARIANT: EVERY line MUST match /empty|bread|stomach|rations/i & mood: 'hungry'
  if (isTownHungry(ctx.state)) {
    if (ctx.role === 'BAKER' || ctx.role === 'COOK') {
      const activelyCooking = Boolean(b && (b.craftQueue?.length ?? 0) > 0);
      const headDish = b?.craftQueue?.[0]?.outputItem;
      const dishName = headDish ? ITEM_DEFINITIONS[headDish].displayName : 'bread';
      return buildResult(
        ctx,
        speakerTitle,
        'hungry',
        activelyCooking
          ? [
              `Firing the hearth at full tilt — hot meals of ${dishName} and warm bread coming right up!`,
              `Hang tight, everyone! Fresh ${dishName} is almost ready for our empty dinner table!`,
              'Cooking a rescue batch of hot meals so nobody works on an empty stomach!',
              'Warm bread and hearty hot meals coming off the fire as fast as I can bake!',
            ]
          : [
              "Town Food's empty! Queue up a dish here and I'll bake hot meals for the whole town!",
              'Hearth embers are lit — send over ingredients for warm bread and hot meals!',
              'Stomachs are rumbling across town — start a bread batch and my oven is ready!',
              'An empty dinner table will not last long once you queue a hot meal here!',
            ],
      );
    }

    if (ctx.role === 'FARMER' && ctx.waterFetchPhase) {
      return buildResult(ctx, speakerTitle, 'hungry', [
        "Town Food's empty, so I'm still hauling well water to keep our emergency bread grain growing!",
        'Fetching Town Well water on an empty stomach so we can plant Wheat for hot meals!',
        'Keeping the farm barrel filled so our town can bake warm bread for the empty dinner table!',
        'Even on an empty stomach, fresh well water comes first so we can grow grain for bread!',
      ]);
    }

    if (
      ctx.role === 'FARMER' &&
      b?.type === 'FARM_PLOT' &&
      b.cropBeds?.some((bed) => bed.seedId === 'SEED_WHEAT')
    ) {
      return buildResult(ctx, speakerTitle, 'hungry', [
        "Town Food's empty, so I'm pushing through to bring this Wheat harvest in!",
        'Working on an empty stomach to get emergency grain over to the mill!',
        'One good Wheat harvest and we can bake warm bread and hot meals again!',
        coworker
          ? `${coworker} and I are rushing this Wheat so the dinner table gets fresh warm bread!`
          : 'Tending every stalk so our empty dinner table can fill back up with warm bread!',
      ]);
    }

    return buildResult(ctx, speakerTitle, 'hungry', [
      "Town Food's empty — got any fresh bread?",
      'Hard to keep swinging tools on an empty stomach!',
      "Stomach's rumbling! Wish the dinner table had a warm loaf of bread right now.",
      'Working at half pace on an empty stomach until fresh Town Food arrives.',
      TEMPERAMENT_HUNGRY[ctx.temperament],
    ]);
  }

  // Determine whether a Hauler is actively carrying cargo so carrying invariant always holds
  const haulerTrip =
    ctx.assignmentKind === 'HAULER_STORAGE' ? (b?.haulerTrip ?? null) : null;
  const haulerCarriedId =
    ctx.assignmentKind === 'HAULER_STORAGE'
      ? (ctx.carryResource ??
        (haulerTrip?.phase === 'TO_DROPOFF' ? primaryItemInBag(haulerTrip.cargo) : null))
      : null;

  // 2. Live Town Event Reactions (Construction Complete, Pantry Restocked, Fish Caught, Merchant Cart)
  if (ctx.activeEventKind && !haulerCarriedId) {
    const eventDialogue = resolveActiveEventDialogue(ctx, speakerTitle);
    if (eventDialogue) return eventDialogue;
  }

  // 3. Active Scaffold Carpenter Builder
  if (ctx.assignmentKind === 'BUILD_CONSTRUCTION') {
    const bName = b ? BUILDING_DEFINITIONS[b.type].displayName : 'new structure';
    const workFlavor = TEMPERAMENT_WORK_CHATTER[ctx.temperament];
    return buildResult(
      ctx,
      speakerTitle,
      'busy',
      b?.isUpgrading
        ? [
            `Raising the ${bName} to Level ${b.level + 1} — framing's solid!`,
            `Reinforcing the ${bName} rafters with mortise and tenon!`,
            coworker
              ? `With ${coworker} driving pegs across the scaffold, this ${bName} upgrade is flying up!`
              : "Measure twice, hammer once — this upgrade's looking sharp!",
            "Plumb line's dead true on the new timber frame!",
            workFlavor,
          ]
        : [
            `Framing up the new ${bName} — won't be long now!`,
            'Pegging these oak beams tight so they stand for generations!',
            coworker
              ? `${coworker} and I are setting these ${bName} rafters square as a whistle!`
              : 'Love seeing fresh scaffolds rise across the frontier!',
            "Hammer's ringing steady — wait till you see the finished roof!",
            workFlavor,
          ],
    );
  }

  // 4. Wilderness Clearer (`CHOP_TREE`, `CLEAR_OBSTACLE`, `FILL_POND`)
  if (ctx.assignmentKind === 'CHOP_TREE') {
    return buildResult(ctx, speakerTitle, 'busy', [
      'Clearing this timber to open up fresh building ground!',
      'A few more clean swings and this trunk comes right down!',
      'Opening up the meadow and bringing extra Wood home!',
      "Watch your step — timber's nearly ready to fall!",
      TEMPERAMENT_WORK_CHATTER[ctx.temperament],
    ]);
  }

  if (ctx.assignmentKind === 'FILL_POND') {
    return buildResult(ctx, speakerTitle, 'busy', [
      'Shoveling good firm earth to level out this pond!',
      'Packing the fill soil solid so you can build right over it!',
      'One spadeful at a time — dry meadow coming right up!',
      'Almost level with the grass bank now!',
      TEMPERAMENT_WORK_CHATTER[ctx.temperament],
    ]);
  }

  if (ctx.assignmentKind === 'CLEAR_OBSTACLE') {
    const isRock = ctx.clearingToolId === 'tool_pickaxe';
    return buildResult(
      ctx,
      speakerTitle,
      'busy',
      isRock
        ? [
            'Splitting this boulder out of the way for clean plots!',
            'Good extra Stone in these field rocks once they crack!',
            'Clearing the stones so your roads can run straight!',
            'Almost broke through the last granite seam here!',
            TEMPERAMENT_WORK_CHATTER[ctx.temperament],
          ]
        : [
            'Hacking back these brambles to tidy up the meadow!',
            'Clearing out the thickets for new homestead plots!',
            'Snip and chop — this patch will be clear grass soon!',
            'Making room for new paths across the valley!',
            TEMPERAMENT_WORK_CHATTER[ctx.temperament],
          ],
    );
  }

  // 4b. Off-Duty Specialists & Haulers taking a break in the village square
  if (
    ctx.offDutyRoaming &&
    (ctx.assignmentKind === 'WORK_BUILDING' || ctx.assignmentKind === 'HAULER_STORAGE') &&
    !haulerTrip &&
    !haulerCarriedId
  ) {
    const workplaceName = b ? BUILDING_DEFINITIONS[b.type].displayName : 'workshop';
    const partner = cleanLabel(ctx.partnerName);
    const mood: VillagerDialogueMood = ctx.isNightOrDusk ? 'evening' : 'cheerful';
    return buildResult(ctx, speakerTitle, mood, [
      partner
        ? `Taking a breather from the ${workplaceName} and catching up with ${partner}!`
        : `Taking a quick breather from the ${workplaceName} — stretching my legs around town!`,
      ctx.idleBehavior === 'BROWSE_CART'
        ? `Checking out the Seed Wagon while the ${workplaceName} is quiet!`
        : ctx.idleBehavior === 'SIT_BENCH'
          ? `Resting my feet on a bench — I'll head right back to the ${workplaceName} when work picks up!`
          : ctx.idleBehavior === 'WARM_HANDS'
            ? `Warming up by the fire after a good shift at the ${workplaceName}!`
            : `All caught up at the ${workplaceName} — enjoying a stroll through the square!`,
      `Just give the word at the ${workplaceName} and I'll jog right back to my post!`,
      ctx.isNightOrDusk
        ? `Nice quiet evening out of the ${workplaceName} before turning in.`
        : `Fresh air beats waiting around an empty ${workplaceName}!`,
      TEMPERAMENT_WORK_CHATTER[ctx.temperament],
    ]);
  }

  // 5. Specialist Haulers (`HAULER_STORAGE`)
  if (ctx.assignmentKind === 'HAULER_STORAGE') {
    const depotName = b ? BUILDING_DEFINITIONS[b.type].displayName : 'storage yard';
    const targetB = haulerTrip ? getBuildingById(ctx.state, haulerTrip.targetBuildingId) : undefined;
    const sourceName = targetB ? BUILDING_DEFINITIONS[targetB.type].displayName : 'workshop';

    // CRITICAL INVARIANT: Every line MUST contain ITEM_DEFINITIONS[carriedId].displayName & mood: 'busy'
    if (haulerCarriedId) {
      const itemName = ITEM_DEFINITIONS[haulerCarriedId].displayName;
      return buildResult(ctx, speakerTitle, 'busy', [
        `Hauling fresh ${itemName} to the ${depotName}!`,
        `Bringing ${itemName} over from the ${sourceName}!`,
        coworker
          ? `Split the road with ${coworker} — carrying this ${itemName} straight home!`
          : `Steady footing — got a full load of ${itemName} here!`,
        `Keeping the ${itemName} moving while the roads are clear!`,
        temperamentHaulerCarryLine(ctx.temperament, itemName),
      ]);
    }

    if (haulerTrip?.phase === 'TO_PRODUCER') {
      return buildResult(ctx, speakerTitle, 'busy', [
        `Heading over to the ${sourceName} for the next pickup!`,
        `On my way to clear the output crate at the ${sourceName}!`,
        coworker
          ? `Tag-teaming the roads with ${coworker} — heading for the ${sourceName} now!`
          : "Brisk walk down the road — crates won't haul themselves!",
        `Making a pickup run to the ${sourceName} right now!`,
        TEMPERAMENT_WORK_CHATTER[ctx.temperament],
      ]);
    }

    return buildResult(ctx, speakerTitle, ctx.isNightOrDusk ? 'evening' : 'cheerful', [
      ctx.activeStandby
        ? `Resting by the ${depotName} porch — cart ropes coiled for the next pickup!`
        : 'Checking the yards for the next haul!',
      coworker
        ? `${coworker} and I kept every single depot buffer cleared out ahead of schedule!`
        : 'Cart ropes are coiled and ready whenever a crate fills up.',
      'All local buffers are clear for now — catching my breath!',
      'Good roads make every haul twice as smooth!',
      TEMPERAMENT_WORK_CHATTER[ctx.temperament],
    ]);
  }

  // 6. Plot-Bound Building Specialists (`WORK_BUILDING`)
  if (ctx.assignmentKind === 'WORK_BUILDING') {
    return resolveWorkBuildingDialogue(ctx, speakerTitle, b);
  }

  // 7. Idle / Strolling Townsfolk (`IDLE_ROAM`)
  if (ctx.isTourGuide) {
    const thLv = getTownHallLevel(ctx.state);
    const guideMood: VillagerDialogueMood = ctx.isNightOrDusk ? 'evening' : 'cheerful';
    if (thLv < 2) {
      const step = computeTh1HomesteadGuide(ctx.state);
      return buildResult(ctx, 'Frontier Guide', guideMood, [
        step?.dialogue,
        'Always happy to lend a hand in any workshop or camp — just assign me whenever a slot opens!',
        'Click Town Hall anytime to see how much Wood, Stone, and Wheat stockpile room we have.',
        'Tapping finished food bubbles at the Bakery feeds the whole village straight away!',
        'With 3 Cottages plus our starter pair, we can keep all 5 starter buildings humming at once!',
      ]);
    }
    const pop = calculateTotalResidents(ctx.state);
    return buildResult(ctx, 'Frontier Guide', guideMood, [
      `Remember when it was just you, me, and a single tent? Look at our Lv.${thLv} frontier town now!`,
      `${pop} proud settlers calling this valley home — glad I stayed on to help build it!`,
      'Whenever you need an extra hand at a mill, pasture, or scaffold, count me right in!',
      'Every new storage yard and workshop makes this meadow feel twice as alive!',
      ctx.isNightOrDusk
        ? 'Warm hearth lights all across the valley tonight — we came a long way from Day 1!'
        : 'Sunny skies over a thriving settlement — nothing beats watching a frontier town grow!',
    ]);
  }
  return resolveIdleRoamDialogue(ctx, speakerTitle);
}
