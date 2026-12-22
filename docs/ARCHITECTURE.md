# Trade Frontier — Technical Architecture Specification (`v1.0.0`, `saveVersion: 5`)

> **Companion Specs:** Complete gameplay rules, zero-buff & gold-free design invariants, pure `TH1–TH10` progression, 45-item catalog, 19 buildings, 25 recipes, Daily 3-Batch Traveling Cart, and Mayors & Global Barter rules live in [`GAME_CONTENT_SPEC.md`](GAME_CONTENT_SPEC.md). Visual, shader & 252-model 3D asset guardrails live in [`VISUAL_ARCHITECTURE.md`](VISUAL_ARCHITECTURE.md). Local dev & Cloudflare deployment workflows live in [`DEPLOYMENT.md`](DEPLOYMENT.md).

---

## 1. High-Level Isomorphic System Architecture

```mermaid
flowchart TB
  subgraph Core["src/core/ (100% Pure Isomorphic TypeScript, Zero Renderer/DOM/Node Deps)"]
    Items["items.ts & recipes.ts (39 Goods, 6 Seeds, TH1..10 5x5 RPG 8..25-Slot Grid, Weight Helpers, 25 Workshop Recipes)"]
    Homestead["farming.ts, livestock.ts & activePlay.ts (Expanding Beds, Zero-Gold 4-Species Breeding, Daily 3-Batch Cart, Pond Fishing, Nature Finds, Pantry Stocking)"]
    TypesConst["types.ts, apiTypes.ts, constants.ts & presence.ts (19 Buildings, 11 Paths/Decor, TH1..10 Caps, 33 Actions, Online/Last Seen Helpers)"]
    Exchange["exchange.ts (39-Good Fixed 0%-Variance Barter Ratios & TH2+ Tier Gating)"]
    Spatial["coords.ts, mapGenerator.ts & pathfinding.ts (0.5u Subunit Grid, 3x3->12x12 Map, 2:3 Rim, 8-Way A*, 2x2 Roads)"]
    Sim["simulation.ts, worldClock.ts & devPresets.ts (300s-Slice applyElapsedTrueTime, Pantry Upkeep, Feed/Bag Dual Collect, Non-Food Barn Haulers, 45m Clock, Dev Presets)"]
    Persist["persistence.ts, legacyMigration.ts & inspector.ts (saveVersion: 5, Lossless v3/v4->v5 Adapter, Short +Stat Upgrade Labels)"]
  end

  subgraph Client["Browser / Capacitor Android Client (tf.senkrov.com & com.senkrov.tradefrontier)"]
    Net["src/net/ (apiClient.ts, townSync.ts, eventStream.ts & versionCheck.ts: Single Live Mode, Server-UTC Sync, Optimistic FIFO Queue, Live WS Push)"]
    Render["src/render/ (Manifest-Aware AssetRegistry w/ Prioritized Cold-Boot & Fallback-to-GLB Hot-Swap, Unified 1-Pass sampler2DShadow Auto/Eco/HD Pipeline, 9-Layer Dirty-Key Patching, 4-Biome World)"]
    AI["src/ai/ (Zero-Teleport Incremental Sync, 19-Model Villager Suite, 5-Archetype Villager Chats & Text-Free Cues, Weight Haulers, Multi-Species Livestock & Wildlife FSM)"]
    Audio["src/audio/ (Zero-Dep Procedural Web Audio: Pastoral Music, Biome Spatial Ambience, Stepped 0..100% SFX/Music)"]
    UI["src/ui/ (Weight-Free HUD, Wide 2-Col Split Desktop Panels, SideInspector, 5x5 RPG InventoryModal, BarnModal, SeedPickerModal, UpgradeModal, Mayors & Barter Modal, Dialogue Typewriter & Scroll Fades)"]
  end

  subgraph Worker["Cloudflare Worker + D1 + Durable Objects (https://tf.senkrov.com/api)"]
    API["worker/src/ (Authoritative Action Commit, Server-UTC Clock, Mayor Name + Passphrase Auth, Presence, Mayors Directory & Pinning, Open Visiting, 39-Good Global Barter, Background Stats, Feedback)"]
    DO["AccountEventsDO (SQLite Durable Object + WebSocket Hibernation: 60s Single-Use Tickets, ping->pong, TRADE_ACCEPTED / TOWN_UPDATED / ACCOUNT_DELETED Push)"]
    D1["Cloudflare D1 (trade-frontier-db, clean-slate 0005_v1_homestead.sql): accounts, sessions, login_attempts, towns, town_snapshots, pinned_mayors, account_stats, trade_offers, trade_settlements, tx_assertions, player_feedback"]
  end

  Core --> Net
  Core --> Render
  Core --> AI
  Core --> Audio
  Core --> UI
  Core --> API
  API <--> D1
  API --> DO
  Net <--> API
  Net <-.-> DO
```

---

## 2. Module Map (`v1.0.0`, Gold-Free & XP-Free `saveVersion: 5`)

### 2.1 Pure Isomorphic Core (`src/core/`)
Zero imports from `three`, DOM globals, Capacitor, or Node built-ins; imported verbatim by both the Vite client and the Cloudflare Worker:
- `items.ts`: `39` `StorableItemId` goods across `WOOD` (5), `STONE` (4), and `GRANARY_BARN` (30; `ANIMAL_FEED.weight = 1`, ascending Bakery/Smokehouse/Dairy Rations with `Aged Cheese = 145 Rations`, clean rounded `tradePoints`), `6` `SeedItemId` seed pouches (`0` weight, `seedTradePoints` for Traveling Cart barter, `70–78%` harvest return), **Expandable `5×5` RPG Slot Grid Inventory helpers** (`RPG_INVENTORY_STACK_SIZE = 20`, `MAX_RPG_INVENTORY_SLOTS = 25`, `RPG_INVENTORY_SLOT_CHECKPOINTS` scaling `TH1: 8 → TH2: 10 → TH3: 12 → TH4: 14 → TH5: 16 → TH6: 18 → TH7: 20 → TH8: 22 → TH9: 23 → TH10: 25` slots, `isRpgInventoryFoodItem` admitting Seeds & Completed Food only, `buildRpgInventorySlots`, `countUsedRpgInventorySlots`, `maxAddableToRpgInventory`), `Object.hasOwn`-guarded validators, and internal depot weight helpers (`computeBagWeight`, `addItemToBagClampedByWeight`, `describeDepotUnitCapacity`). Zero Gold and zero Mayor Level/XP fields.
- `recipes.ts`: All `25` recipes (`1.50×–1.91×` TP value-add) across the `7` unified `craftQueue` workshops (`WINDMILL`, `BAKERY`, `SMOKEHOUSE`, `DAIRY`, `LOOM`, `SAWMILL`, `STONEMASON`), queue slot tables (`4..10`), artisan batch multipliers (`1×..7×`), and `3m` bulk refinery scaling (`Sawmill 1..18×` of `9W → 3 Lumber / 3m`, `Stonemason 1..17×` of `9S → 3 Cut Stone / 3m`).
- `farming.ts`: Expanding open-air `FARM_PLOT` state (`1 → 2 → 4 → 6` beds across `8×8 → 10×10 → 12×12` footprints), per-bed harvest yields (`3..10`), `expandFarmBedsForLevel`, `farmBedGrowthStage` (`0..3`), and deterministic `rollHybridSeedReturn` (`78% / 75% / 75% / 72% / 72% / 70%`).
- `livestock.ts`: Zero-Gold `4`-species husbandry specs (`CHICKEN`, `SHEEP` yielding `2 Wool/30m`, `COW`, `PIG`), `createStarterLivestockPen` (`2` starter adults on initial Lv.1 build completion), material+`ANIMAL_FEED` `acquireCost` (`PIG` net-positive `115 TP`) & `rehomeReturn` (`COW` anti-exploit `30 TP`), expanding pen footprints (`8×8 → 10×10 → 12×12`), pen capacity (`3..8`), expanded trough feed caps (`12..160`), `LIVESTOCK_BREEDING_GUARD_MIN_ADULTS = 2`, and `countBreedingAdults`.
- `activePlay.ts`: Daily Traveling Cart NPC (`MERCHANT_DAILY_VISIT_CHANCE = 1`, `MAX_MERCHANT_BATCHES_PER_DAY = 3` — up to `3` batches / `9` trades per daytime; batch 3 stays grayed out until Dawn via `isMerchantDailyLimitReached`; `1.08×–1.18×` favorability clamped `<= 1.22×`; pure `townHallLevel` gating via `unlockedMerchantItemsForTownHall`; cross-day Fisher-Yates seed rotation `maxGap <= 2N - 1`; scaled Slot 0 seed bundles `6–12`; `maxAddableToRpgInventory` slot guard on seed & edible rewards), Manual Pond Fishing (`fishPond`, `TH3+`), 1-tap Nature Finds (`WILD_SEEDS` yielding `4–8` lowest-stock unlocked seeds w/ guaranteed seed-drought & starvation `SEED_WHEAT` rescue), and Town Pantry stocking (`stockPantryWithItem` w/ `PANTRY_NEARLY_FULL` protection).
- `constants.ts` & `types.ts`: `19` functional buildings (`TH1–TH7` unlocks), `BUILDING_CAPS_BY_TH_LEVEL`, `11` paths/borders/gates/lighting/furniture, flattened Pantry Ration upkeep tables (`10..36/hr`, zero buffs), pure-material `TownCost = { items }` build/upgrade cost bands (all 7 Artisan Craft sinks in `TH5–TH10` & Lv.6–10 upgrades) & timers, wilderness/pond specs, and `CURRENT_SAVE_VERSION = 5`.
- `simulation.ts`: Authoritative mutations (placement, expanding Farm Plot & Livestock Pen upgrade shift check via `findExpandedOriginForBuilding`, free move, `50%` cumulative material demolish refund, worker staffing, `markJobWorkerArrived` physical arrival synchronization, menu-based `collectBuildingItem` with `feedPantry: true` + `PANTRY_NEARLY_FULL` guard and `feedPantry: false` RPG slot guard, bed planting + anti-softlock `uprootFarmBed`, `compostInventoryItem`, `discardSeedItem`, zero-gold livestock actions, flexible `1..maxBatch` partial workshop queueing + `CANCEL_WORKSHOP.slotId` w/ unclamped `100%` unstarted-slot refund & `0%` active-slot forfeit, clearing, paths/decor) plus deterministic **300s-slice `applyElapsedTrueTime`**, `Number.isSafeInteger` validation, and 5-path cargo-conserving non-food Haulers (`computeHaulableDepotWeight` & `greedyLoadHaulerCargo` excluding `isRpgInventoryFoodItem` so cooked dishes stay in kitchen Output Crates for `Feed` vs `Bag`, `returnHaulerCargoSafely`, `HaulerTripState`).
- `exchange.ts`: `39`-good `0%`-variance `tradePoints` ratio validation (`gcd` integer steps, `Number.isSafeInteger` checks), `EXCHANGE_UNLOCK_TH_LEVEL = 2`, flat `5` open offers, and `townHallLevel` tier gating.
- `presence.ts`: Pure multi-device Online / Last Seen presence helpers (`ONLINE_PRESENCE_WINDOW_MS = 180_000`, `isAccountOnline`, `formatLastSeenLabel`).
- `devPresets.ts`: Pure deterministic playtest town builders (`fresh_th1`, `homestead_th3`, `artisan_th5`, `setTownHallLevelDev`, `fillActiveProducersDev`, `refreshTravelingMerchantDev`) shared between client and `/api/town/dev`.
- `persistence.ts` & `legacyMigration.ts`: Strict `saveVersion: 5` serializer/deserializer (`Object.hasOwn`-guarded parsers) plus lossless `saveVersion: 3 → 5` and `saveVersion: 4 → 5` migration (`WHEAT_FARM → FARM_PLOT`, `WHEAT_STORAGE → GRANARY_BARN`, silently dropping legacy `gold`/`orders`/`mayorLevel`/`mayorXp`, regenerating daily Traveling Cart, preserving every building, item, seed & pantry ration) and `reconcileExcessAssignedWorkers`.
- `coords.ts`, `mapGenerator.ts`, `pathfinding.ts`, `inspector.ts`, `worldClock.ts`, `apiTypes.ts`: `0.5u` subunit coordinate math + `effectiveBuildingFootprintLevel` mid-upgrade footprint reservation, `3×3 → 12×12` progressive island & `2:3` Rock/Forest rim generator, seeded organic-Fourier ponds, 8-way subunit A* pathfinding, pure upgrade/clearing/pond inspector previews + concise weight-free `shortUpgradeBenefitLabel` & `describeNextTownHallUnlocks`, 45m visual Day/Night clock, and zero-dep shared API types (**`33` `TownActionPayload` variants** = `27` live incl. `MARK_JOB_ARRIVED` + `6` Mayor `Nev` Dev, `DevTownMutationRequest`, Mayors Directory / Pinning / Presence / `AccountStatsDto`, and `3` realtime event types).

### 2.2 Client Modules (`src/ui/`, `src/render/`, `src/ai/`, `src/net/`, `src/audio/`)
- **`src/ui/` (Zero-Framework Weight-Free Modular DOM/CSS):**
  - `hud.ts`: Top-left vertical stack (`#hud-top-left`) showing **Town Hall Level** (`TH Lv.X`), **Villagers Staffing** (`#hud-villagers`), and **Traveling Cart** (`#btn-hud-cart`); top-right cluster with **RPG Inventory** (`#btn-hud-inventory`), **Mayors & Barter** (`#btn-hud-exchange`), **Settings** (`#btn-hud-settings`), and Mayor-`Nev`-only **Dev Fast-Track** (`#btn-hud-dev`); Bottom Resource Bar (`Wood`, `Stone`, `Wheat`, `Food` w/ Town Pantry Quick Stock popover, `Barn` `[data-res="barn"]` opening `#modal-barn`) + **`Build` FAB** (zero Gold, zero `wt` strings, zero XP bars). Also projects floating villager dialogue bubbles (driven by `dialogueTypewriter.ts`), subtle text-free `.villager-chat-cue` icons, world progress plaques, and carved-timber resource pops.
  - `sideInspector.ts`: Wide 2-column `.panel-wide-split` desktop layouts (`640×420`) for **Farm Plot**, **Livestock Pens**, and **Workshops**, paired with compact single-view floating cards for Civic/Housing/Storage/Rim/Wilderness/Ponds/Traveling Cart (zero `.insp-tabs`, header `Upgrade`/`Move`/`Demolish` actions, `Feed` vs `Bag` dual food collection, `Plant Bed` → `SeedPickerModal`, `Upgrade` → `UpgradeModal`, `scrollCue.ts` edge fades).
  - `inventoryModal.ts`: Expandable **`5×5` (`25`-cell) RPG Slot Grid Inventory** (`#modal-inventory`) holding strictly **Seeds (`6`) & Completed Food (`11`)** (`<= 20`/slot, locked cells showing `TH2..TH10` unlock badges, `Town Stockpile >` shortcut, and `.rpg-detail` `Feed 1` / `Feed Stack` / `Discard`).
  - `barnModal.ts`: Full 3-depot **Town Stockpile** browser (`#modal-barn`: `Timber`, `Stone`, `Barn` header meters + categorized 3-column grid of all `28` non-food stockpile goods with producer source labels and `scrollCue.ts` vertical fade).
  - `seedPickerModal.ts` & `upgradeModal.ts`: Dedicated modals for Farm Plot seed selection (`Fill All (N)` toggle, grow time & yield previews, `Visit Cart` shortcut) and building upgrades (`WHAT CHANGES` stat deltas + `MATERIALS NEEDED` affordability breakdown).
  - `dialogueTypewriter.ts` & `scrollCue.ts`: Snappy left-to-right letter-by-letter dialogue typewriter (`.vdlg-typed` + transparent `.vdlg-untyped` pre-measured spans so bubbles never jump/reflow) and `ResizeObserver`-backed dynamic scroll-edge fades (`bindScrollFade` / `updateScrollFadeClasses`, `.scroll-fade-y` / `.scroll-fade-x`).
  - Code-split secondary modals (`exchangeModal.ts` **Mayors & Barter** with `Mayors` search/Pinned/Other/Online/Last Seen/Visit + `Barter Market` + `Post Barter`; wide 2-column `settingsModal.ts` with `Auto · Eco · HD`, stepped audio, Feedback trigger, Mayor Log Out & 2-step Delete Town; `feedbackModal.ts` + `feedbackCapture.ts` + `feedbackErrorCapture.ts`; `devModal.ts`; `modals.ts`; `landingOverlay.ts`; `settingsStore.ts`; `icons.ts`).
- **`src/render/` (Native Hi-Res Painterly 3D Renderer):**
  - `assetRegistry.ts`: **Manifest-Aware `AssetRegistry` with Prioritized Cold-Boot & Zero-Teleport Fallback-to-GLB Hot-Swap** (`252` GLBs, `39.47 MB`, `154` `.webp` thumbs — detailed in Section 5 below), RGBA8 `COLOR_0.a` 24-ray BVH AO reader, per-node VBO consolidation, and `10×10×10` `CoarseOccupancyGrid`.
  - `worldScene.ts`: 9-layer dirty-key incremental scene patching, hybrid `InstancedMesh` batching, dynamic `BedSlot_1..6` crop stage instantiation (`crop_<crop>_s<1..3>`), `Trough_Feed_1..3` fill visuals, `Stock_Primary/Secondary_1..4` piles, animated `Windmill_Sails`, `Sawmill_*`, `Quarry_*` hoists, South-Gate **Daily Traveling Cart**, 4-biome world, and automatic fallback-to-GLB refresh across buildings, villagers, wildlife, livestock, Traveling Cart, and Nature Finds.
  - `renderPipeline.ts`, `qualityController.ts`, `lightingSystem.ts`, `quackShader.ts`, `islandBuilder.ts`, `pondWater.ts`, `roadRibbonBuilder.ts`, `interactionOverlays.ts`, `vfxSystem.ts`, `wildlifeAndVillagers.ts`, `v2InterimKit.ts`, `cameraController.ts`: Unified 1-pass `R8 + DEPTH_COMPONENT24` hardware `sampler2DShadow` (`Eco` `2048²` 1-tap @ `<= 1.75` DPR, `HD` `4096²` 5-tap @ `<= 2.25` DPR), `RGBA8` MSAA targets, 64-lantern screen-rect dusk/night lighting, daytime drifting cloud shadows, dusk/night fireflies, shoreward SE surf, GPU shader mist, and analytical terrain picking.
- **`src/ai/`, `src/net/`, `src/audio/`:**
  - `src/ai/{villagerSystem,buildingStations,poseBlender}.ts`: Zero-teleport incremental sync + in-place `refreshFallbackModels()`, `19`-model handcrafted villager suite (`villager_mayor`, `villager_builder`, `villager_townsfolk_b..d`, all worker roles), worker physical arrival signaling (`MARK_JOB_ARRIVED`), road-timed velocity-bounded Hauler catch-up, cursor hover reactions with dialogue bubbles, and `5`-archetype villager-on-villager conversations (`casual`, `lively`, `curious`, `laugh`, `quick`, `<= 3` concurrent pairs, repeat-partner avoidance) emitting subtle text-free `.villager-chat-cue` icons (`dots`, `question`, `exclaim`, `heart`, `music`).
  - `src/net/{apiClient,townSync,eventStream,versionCheck}.ts`: Same-origin `/api` vs `https://tf.senkrov.com/api` auto-routing, sequential FIFO optimistic action queue w/ `409` reconciliation, 30s heartbeat + `AccountEventsDO` live push stream, Mayors Directory & Pinning APIs, and tab-resume `LiveVersionChecker`.
  - `src/audio/`: Zero-dependency Web Audio procedural pastoral music (`PastoralMusicEngine`), biome spatial ambience (`AmbientNatureEngine`), and spatial work foley (`SfxSynth`) with `0..100%` stepped volume controls.

---

## 3. Coordinate Systems, Spatial Contract & 19-Building Roster (`saveVersion: 5`)

Every macro plot in `TownState.tiles` subdivides into a **`10×10` subunit grid** (`SUBDIVISIONS_PER_PLOT = 10`, `CELL_WORLD_SIZE = 0.5`, `PLOT_WORLD_SIZE = 5.0`):

| Space | Representation | Origin & Axis Convention | Notes |
| :--- | :--- | :--- | :--- |
| **Macro Plot** | `(row, col)` | `TOWN_HALL` starts at `(3, 3)` | `TH1` grass: `2..4 × 2..4` (`3×3`, `9` plots) + `7` single-row outer rim (`4F/3R`) = `16` plots. Expands `+1` plot/side every TH level to `TH10` grass: `2..13 × 2..13` (`12×12`, `144` plots) + `25` rim (`15F/10R`, `2:3` Rock:Forest ratio) = `169` plots. |
| **Subunit Cell (Micro-Cell)** | `(microRow, microCol)` | `(row * 10 + dr, col * 10 + dc)` | `TH1` `10..49` (`grass 20..49`, `TOWN_HALL` `30..39`) → `TH10` `10..139` (`grass 20..139`). Always derived dynamically via `computeMapMicroBounds(state)`. |
| **Three.js 3D World** | `(x, y, z)` via `microToWorld3D` | `x = microCol * 0.5` (+SE), `z = microRow * 0.5` (+SW), `y = elevation` (+Up) | `1` subunit = `0.5u`; `1` macro plot = `5.0u × 5.0u`. Fixed orthographic True Isometric camera (`35.264°`, pan + zoom only). |

### Exact 19-Building Footprints (`saveVersion: 5`, Pure `TH1–TH10` Unlocks)

| BuildingType | Terrain | Subunit Footprint (`0.5u` / World) | Rotatable | Unlock TH | Workers | Food Upkeep |
| :--- | :--- | :---: | :-: | :-: | :-: | :-: |
| `TOWN_HALL` | `GRASS` | `10×10` (`5.0u`) | Yes | `TH1` | `0` *(1 starter)* | Exempt |
| `COTTAGE` | `GRASS` | `6×6` (`3.0u`) | Yes | `TH1` | `0` | Exempt |
| `FARM_PLOT` | `GRASS` | `8×8` (Lv.1–2) → `10×10` (Lv.3–5) → `12×12` (Lv.6–10) | Yes | `TH1` | `1` | Yes |
| `LOGGING_CAMP` | `FOREST` | `10×10` (`5.0u`, macro-aligned) | No | `TH1` | `1` | Yes |
| `STONE_QUARRY` | `ROCK` | `10×10` (`5.0u`, macro-aligned) | No | `TH1` | `1` | Yes |
| `WINDMILL` | `GRASS` | `8×8` (`4.0u`) | Yes | `TH1` | `1` | Yes |
| `BAKERY` | `GRASS` | `6×6` (`3.0u`) | Yes | `TH1` | `1` | **Exempt** |
| `WOOD_STORAGE` | `GRASS` | `6×6` (`3.0u`) | Yes | `TH2` | `1` | Yes |
| `STONE_STORAGE` | `GRASS` | `6×6` (`3.0u`) | Yes | `TH2` | `1` | Yes |
| `GRANARY_BARN` | `GRASS` | `6×6` (`3.0u`) | Yes | `TH2` | `1` | Yes |
| `CHICKEN_COOP` | `GRASS` | `8×8` (Lv.1–3) → `10×10` (Lv.4–5) → `12×12` (Lv.6–10) | Yes | `TH2` | `1` | Yes |
| `SAWMILL` | `GRASS` | `8×8` (`4.0u`) | Yes | `TH2` | `1` | Yes |
| `SHEEP_PASTURE` | `GRASS` | `8×8` (Lv.1–3) → `10×10` (Lv.4–5) → `12×12` (Lv.6–10) | Yes | `TH3` | `1` | Yes |
| `LOOM` | `GRASS` | `8×8` (`4.0u`) | Yes | `TH4` | `1` | Yes |
| `STONEMASON` | `GRASS` | `8×8` (`4.0u`) | Yes | `TH4` | `1` | Yes |
| `COW_PASTURE` | `GRASS` | `8×8` (Lv.1–3) → `10×10` (Lv.4–5) → `12×12` (Lv.6–10) | Yes | `TH5` | `1` | Yes |
| `DAIRY` | `GRASS` | `6×6` (`3.0u`) | Yes | `TH5` | `1` | Yes |
| `SMOKEHOUSE` | `GRASS` | `6×6` (`3.0u`) | Yes | `TH5` | `1` | **Exempt** |
| `PIG_PEN` | `GRASS` | `8×8` (Lv.1–3) → `10×10` (Lv.4–5) → `12×12` (Lv.6–10) | Yes | `TH7` | `1` | Yes |

### Placeables, Obstacles & Ponds (`saveVersion: 5`)
- **`2×2` (`1.0u × 1.0u`, snapped road grid):** `DIRT_PATH` (`1.15×`), `COBBLE_PATH` (`1.25×`).
- **`2×1` (`1.0u × 0.5u`, rotatable):** `WOOD_GATE`, `STONE_GATE`, `STONE_ARCH_GATE` (all walkable), `WOOD_BENCH`.
- **`1×1` (`0.5u × 0.5u`):** `WOOD_FENCE`, `STONE_WALL`, `TRIMMED_HEDGE`, `WOOD_TORCH`, `STREET_LAMP`, plus `BRAMBLES` & `FIELD_STONE`.
- **`2×2` (`1.0u × 1.0u`):** Wild trees (`OAK`, `PINE`, `BIRCH` × `SAPLING/MATURE/ANCIENT`), `DENSE_SHRUB`, `MOSSY_BOULDER`.
- **Procedural Ponds:** `SMALL` (`18–42` cells), `MEDIUM` (`44–84`), `LARGE` (`88–165`), each with `5` regenerating fish for `TH3+` Manual Pond Fishing.

---

## 4. Core Simulation Invariants (`src/core/simulation.ts`)

1. **Zero Buffs, Zero Gold, Zero XP & Pure Isomorphic Determinism:** Zero temporary bonuses or buffs anywhere; zero Gold currency; zero Mayor Level/XP; zero renderer/DOM/Node imports in `src/core/`. All dictionary lookups use `Object.hasOwn(...)` and all numeric inputs enforce `Number.isSafeInteger(...)`.
2. **Deterministic 300s-Slice `applyElapsedTrueTime`:**
   - Refuses backward timestamps (`targetTrueTimestampMillis < prevMs`) and has **no artificial `8h` offline cap**.
   - Advances elapsed time in fixed **`maxStep = 300` seconds (`5m`, exact divisor of `3,600s`)** slices — preserving `1s` real-time precision AND bit-identical determinism between `1h` and `72h+` offline catch-up.
   - Each slice executes in deterministic order: (1) 45m Day/Night world clock & Daily 3-Batch (`9`-trade) Traveling Cart (`Dawn → Dusk` arrival/departure, pure `thLevel` gating); (2) flattened level-scaled Pantry Ration upkeep (`10..36/hr`); (3) buildings (construction/upgrades + Farm Plot bed expansion + initial Lv.1 Livestock Pen `2` starter adults + TH map expansion, rim raw producers, multi-bed Farm Plots w/ `50%` Wheat anti-softlock floor & `70–78%` hybrid seed return, 4-species Livestock pens w/ 2-adult breeding guard, 7 `craftQueue` workshops w/ `3m` refinery slots); (4) weight-bounded depot-matched `HaulerTripState` trips; (5) wild tree growth/chopping, ground obstacles, pond filling & pond fish regeneration (`+1` / `240s`); (6) hourly `3.5%` wild tree regrowth & `240s` Nature Find spawns (`WILD_SEEDS` `4–8` lowest-stock unlocked seeds + seed-drought guard).
3. **Expanding-Footprint Reservation, 5-Path Cargo Conservation & Anti-Softlock Hardening:**
   - **Expanding-Footprint Upgrade Reservation (`effectiveBuildingFootprintLevel`):** Upgrading `FARM_PLOT` and Livestock Pens immediately reserve their target `level + 1` footprint while `isUpgrading: true` so no concurrent build/move can overlap mid-upgrade.
   - **5-Path `HaulerTripState` Cargo Conservation & Cooked-Food Exclusion (`returnHaulerCargoSafely`):** `BARN_HAULER` hauls only non-food stockpile goods (`!isRpgInventoryFoodItem`), leaving completed dishes (`pantryRations > 0`) in kitchen Output Crates for the player's **`Feed`** vs **`Bag`** choice. Clearing `haulerTrip` during `reconcileExcessAssignedWorkers`, `upgradeBuilding`, `moveBuilding`, `demolishBuilding`, or Hauler `assignWorkers` unassignment returns any carried `TO_DROPOFF` cargo unclamped to the source producer's `storedItems` (or directly into `inventory` unclamped if the source no longer exists) — zero lost goods.
   - **Workshop Cancellation, Dual Food Collection, `5×5` RPG Bag & Anti-Softlock Actions:** All 7 workshops support flexible `1..maxBatch` partial batching and stable `CANCEL_WORKSHOP.slotId` (`100%` **unclamped** refund on unstarted slots `index > 0`; `0%` on active slot `index === 0`). `STOCK_PANTRY` and `collectBuildingItem(..., { feedPantry: true })` enforce `PANTRY_NEARLY_FULL` protection (`room < ceil(pantryRations * 0.25)`), while `collectBuildingItem(..., { feedPantry: false })` on edible dishes, Traveling Cart seed/food rewards, `WILD_SEEDS` Nature Finds, and Global Barter edible purchases enforce `5×5` RPG Inventory slot capacity (`8 → 25` slots across `TH1–TH10`, `20`/slot max stack). `UPROOT_FARM_BED`, `COMPOST_ITEM`, and `DISCARD_SEED` guarantee zero starvation, Full-Barn, or Full-Bag softlocks. Demolishing refunds `50%` (floored) of cumulative materials invested.
4. **Lossless `saveVersion: 3 & 4 → 5` Migration (`legacyMigration.ts`):** Upgrades both legacy v0.6 (`saveVersion: 3`) and v1.0-pre (`saveVersion: 4`) towns automatically on `deserializeTownState` (stripping `gold`, `orders`, `mayorLevel`, `mayorXp`, upgrading `travelingMerchant` to the daily 3-batch Seed+Barter Cart, preserving all buildings, inventory, seeds & pantry rations).

---

## 5. Manifest-Aware `AssetRegistry`, Prioritized Boot & Zero-Teleport Fallback Hot-Swap

`src/render/assetRegistry.ts` and `src/render/worldScene.ts` enforce a strict **zero-404, zero-stuck-fallback** asset loading contract across all **`252` `.glb` models (`39.47 MB`)** and **`154` `.webp` thumbnails**:
1. **Single Manifest Fetch (`ensureManifestLoaded`):** Fetches `/assets/models/manifest.json` once on boot (with timeout protection) and indexes valid model IDs into `manifestIds: Set<string>`.
2. **Prioritized Cold-Boot Essentials (`BOOT_ESSENTIAL_MODEL_IDS`):** Orders boot models by visual prominence (`Priority 0`: all `19` `villager_*`, `merchant_wagon`, `forage_*`; `Priority 1`: starter `_t1` buildings, scaffolds, paths & wood fences/gates; `Priority 2`: wildlife, livestock, trees, obstacles, crops; `Priority 3`: carry loads & tools), so high-visibility characters and structures arrive first even on constrained networks.
3. **Zero-Teleport In-Place Fallback Hot-Swap (`hasRealTemplate`):** If the `9.5s` boot failsafe expires before every model finishes decoding, procedural fallbacks stand in temporarily and **automatically upgrade in-place** the instant their real `.glb` finishes streaming in `ensureStateAssetsLoaded` or `streamHigherTierAssetsInBackground`:
   - Buildings (`buildingsMap` `:0` signature)
   - Villagers, equipped tools & carry loads (`LiveVillagerSystem.refreshFallbackModels()`)
   - Ambient ducks, deer, rabbits & songbirds (`WildlifeAndVillagersSystem.refreshFallbackModels()`)
   - Pasture livestock (`SheepFlockController.hasPendingFallbackModels()`)
   - Traveling Cart (`ManagedMerchantEntry.loaded`) & Nature Finds (`ManagedNatureFindEntry.loaded`)

---

## 6. Authoritative Cloudflare Worker + D1 + `AccountEventsDO` Backend (`https://tf.senkrov.com`)

- **Single-Origin Hosting (`wrangler.jsonc`):** Serves the Vite production SPA (`dist/`) via Cloudflare Workers Static Assets (`ASSETS`, `not_found_handling: "single-page-application"`, `run_worker_first: ["/api/*"]`) while routing `/api/*` to `worker/src/index.ts`, bound to D1 **`trade-frontier-db`** (`DB`) and Durable Object **`AccountEventsDO`** (`ACCOUNT_EVENTS`), attached to custom domain **`tf.senkrov.com`** (`workers_dev: false`).
- **Clean-Slate v1.0 D1 Schema (`migrations/0005_v1_homestead.sql`):**
  - `accounts` (`id`, `mayor_name` `COLLATE NOCASE UNIQUE`, `password_hash`, `password_salt`, `created_at`, `last_login_at`, `last_seen_at`)
  - `sessions` (`token_hash`, `account_id`, `expires_at`, `created_at`, `last_seen_at`, `platform`, `app_version`) & `login_attempts` (per-mayor `5/15m` & per-IP `20/15m` throttling)
  - `towns` (`account_id`, `save_version`, `state_json`, `th_level`, `world_seed`, `version_seq`, `last_server_ts`, `updated_at`)
  - `town_snapshots` (`id`, `account_id`, `reason`, `save_version`, `th_level`, `state_json`, `created_at` — automatic pre-upgrade backups for future `v1.1+` migrations)
  - `pinned_mayors` (`account_id`, `target_account_id`, `pinned_at` — one-way mayor pinning replacing `friendships`)
  - `account_stats` (`account_id`, logins, active UTC days, `total_actions`, `th_milestones_json`, buildings, crops, livestock, workshops, pantry rations, fishing, nature finds, merchant & barter trades, towns visited)
  - `trade_offers` (open global market, zero `visibility` column), `trade_settlements`, `tx_assertions`
  - `player_feedback` & `player_feedback_images` (`POST /api/feedback`, `20/24h` rate limit)
- **Authoritative Town Sync & `33` `TownActionPayload` Mutations (`worker/src/townService.ts`):**
  - `GET /api/town`: Computes `effectiveNow = Math.max(row.last_server_ts, Date.now())` and steps `applyElapsedTrueTime(..., { simulateVirtualHaulers: true, autoCompleteArrivedClearing: true })` **without incrementing `version_seq`** on passive clock ticks, preventing spurious `409 VERSION_CONFLICT` races across devices.
  - `POST /api/town/action`: Validates payloads with `Object.hasOwn` and `Number.isSafeInteger`, checks optional `expectedVersionSeq` (`409 VERSION_CONFLICT` on mismatch) and `clientMutationId`, executes one of **`27`** live gameplay actions (including `MARK_JOB_ARRIVED`, `UPROOT_FARM_BED`, `COMPOST_ITEM`, `DISCARD_SEED`, `CANCEL_WORKSHOP.slotId`) or **`6`** Mayor `Nev`-gated Dev actions, stamps presence (`accounts.last_seen_at` / `sessions.last_seen_at`), increments `account_stats` in the background (excluding automated `MARK_JOB_ARRIVED` from human `total_actions`), and persists `save_version`, `state_json`, and `th_level` with optimistic `WHERE account_id = ? AND version_seq = ?` (retrying up to `3×`).
  - `POST /api/town/dev`: Mayor `Nev`-only fast-track presets & state jump mutations (`403 DEV_FORBIDDEN` for everyone else).
- **Mayors Directory, Pinning, Open Visiting & Background Stats (`worker/src/mayors.ts`, `worker/src/accountStats.ts`):**
  - `GET /api/mayors`: Lists all registered Mayors sorted by `isPinned DESC, isOnline DESC, lastSeenAt DESC` with live multi-device presence (`Online` within `180s` or relative `Last seen`).
  - `POST /api/mayors/pin`: One-way pin/unpin toggle (`pinned_mayors`).
  - `GET /api/mayors/:accountId/town`: Open read-only spectator view of any Mayor's live server-stepped town (increments `account_stats.towns_visited`).
  - `GET /api/account/stats`: Authenticated personal lifetime metrics (collected automatically in background; Town Hall Ledger UI tab planned for a future milestone).
- **Open 39-Good Global Barter Exchange (`worker/src/exchange.ts`):**
  - `GET /api/exchange/offers`, `POST /api/exchange/offers`, `POST /api/exchange/offers/:id/accept`, `POST /api/exchange/offers/:id/cancel` enforce **`townHallLevel >= 2`**, flat `5` open offers, `0%`-variance `tradePoints` across all `39` storable goods, buyer RPG slot + depot weight guard (`409 BUYER_STORAGE_FULL`), **seller-overflow-safe unclamped credits** on settlement/cancel/72h expiry, and atomic D1 `db.batch()` dual-town `version_seq` + `trade_settlements` + `tx_assertions` locking.
- **Hibernating WebSocket Real-Time Push (`worker/src/eventsDo.ts`, `worker/src/eventBus.ts`, `src/net/eventStream.ts`):**
  - Per-account SQLite Durable Object **`AccountEventsDO`** using WebSocket Hibernation (`acceptWebSocket`, `setWebSocketAutoResponse('ping' -> 'pong')`) for zero idle duration billing.
  - Short-lived single-use `60s` tickets minted via `POST /api/events/ticket` and consumed atomically on `GET /api/events/ws?accountId=...&ticket=...`.
  - Broadcasts `TRADE_ACCEPTED`, `TOWN_UPDATED`, and `ACCOUNT_DELETED` for instant multi-device & barter reconciliation.
- **Capacitor Android APK (`com.senkrov.tradefrontier`):** Landscape fullscreen (`sensorLandscape`, `shortEdges`, `adjustResize` + `MainActivity` IME inset bridge, AndroidX `OnBackPressedCallback` double-back guard, `>= 44px` touch targets, `server.androidScheme: "https"`, `minSdkVersion = 26`, `targetSdkVersion = 35`) connecting to `https://tf.senkrov.com/api`.
