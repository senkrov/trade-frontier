# Trade Frontier — Definitive Game Content Specification (`v1.0.0` Gold-Free Homestead Economy)

> **Status:** Authoritative Shipped Specification (`v1.0.0`, `saveVersion: 5`, `TRADE_FRONTIER_VERSION = "1.0.0"`)
> **Scope:** Complete gameplay rules, zero-buff & gold-free design invariants, pure **Town Hall Level (`TH1–TH10`)** progression spine (no Mayor Level or XP), `45`-item catalog (`6` Seed Pouches + `39` Storable Goods), Expandable `5×5` RPG Slot Grid Inventory (`8 → 25` slots across `TH1–TH10`, `20`/slot stack cap, Seeds & Completed Food only) + background Town Stockpile, `19` functional buildings with `TH1–TH10` progression & balance tables, `25` unified workshop recipes, `4`-species zero-gold livestock breeding, Daily 3-Batch (`9`-trade) Traveling Cart NPC, active play loops, `11` paths/borders/gates/decor, Mayors Directory with Pinning & Online/Last Seen presence, `TownActionRequest` + `/api/town/dev` mutations, wide split web UI panels, and server-authoritative `0%`-variance global multiplayer barter (`https://tf.senkrov.com`).
> **Companion Specs:** System & module architecture lives in [`ARCHITECTURE.md`](ARCHITECTURE.md). Visual & 3D shading guardrails live in [`VISUAL_ARCHITECTURE.md`](VISUAL_ARCHITECTURE.md).

---

## 1. Core Identity, Sacred Invariants & Design Principles

### 1.1 Vision
**Trade Frontier v1.0** unites classic *Trade Nations*' colorful economic clarity with cozy, hands-on homestead progression in a **100% Gold-free, XP-free, tangible goods economy**:
- **Single Progression Spine (`TH1 → TH10`):** **Town Hall Level (`1..10`)** is the single progression & unlock authority across the entire game — displayed in the top-left HUD, expanding the buildable meadow from `3×3` to `12×12` macro plots, expanding RPG Bag slots from `8` to `25`, and unlocking every crop, livestock species, workshop, recipe, Pond Fishing (`TH3`), Global Barter Exchange (`TH2`), and artisan craft. There is **no** Mayor Level or XP bar.
- **Zero Buffs / Zero Temporary Bonuses:** Strictly **zero** speed potions, ration sprints, adjacency auras, comfort multipliers, or temporary stat buffs anywhere in the simulation. Every timer, weight, capacity, cost, and yield is a permanent, clean, deterministic number.
- **100% Gold-Free Barter & Craft Economy:**
  - Every building, upgrade, path, livestock acquisition, and trade uses **real tangible goods** (`Wood`, `Stone`, `Milled Lumber`, `Cut Stone`, `Woven Cloth`, `Animal Feed`, crops, cooked dishes, and artisan crafts) — **zero Gold currency anywhere**.
  - **Daily Traveling Cart NPC** visits every day (`Dawn → Dusk`) at the SE or SW South Gate offering up to **`3` batches / `9` trades per daytime** (`MAX_MERCHANT_BATCHES_PER_DAY = 3`): Slot 0 valuable unlocked Seed Bundle (`2–5` seeds at fair `~1.00×` parity) + 2 stage-relevant goods-for-goods barters (`1.08×–1.18×`, clamped `<= 1.22×`), strictly gated to unlocked items (`giveItem` restricted to built operational buildings / always-gatherable Wood & Stone / non-starter surplus; untouched daytime cart auto-refreshes on Town Hall upgrade).
  - **Mayors & Global Barter Exchange (`TH1+` Directory / `TH2+` Barter, `EXCHANGE_UNLOCK_TH_LEVEL = 2`)** lets every Mayor browse all registered Mayors with Online/Last Seen presence, pin favorites, visit any town in read-only mode, and post/accept fixed-ratio (`0%` variance) goods-for-goods offers across all `39` storable goods unlocked at `<= townHallLevel`.
- **Beauty Meets Layout Efficiency:** Moving meadow buildings is **100% free** at all times. Thoughtful district layouts linked by `Dirt Path` (`1.15×`) and `Stone Path` (`1.25×`) accelerate authoritative depot-matched Specialist Haulers online and offline.

### 1.2 Upgraded Systems & Lossless Save Migration (`saveVersion: 5`)
- **Upgraded `WHEAT_FARM` → `FARM_PLOT`:** Replaced passive single-crop wheat farms with expanding open-air multi-bed farmland (`1 → 2 → 4 → 6` manually plantable beds across 6 crops).
- **Upgraded `WHEAT_STORAGE` → `GRANARY_BARN` & Background Town Stockpile:** Non-food materials (`Wood`, `Stone`, raw crops, `Fresh Fish`, `Flour`, `Animal Feed`, `Eggs`, `Milk`, `Butter`, `Wool`, meats, `Milled Lumber`, `Cut Stone`, `Woven Cloth`, and Artisan Crafts — `28` goods total) live as background **Town Stockpile** materials (shown on the bottom HUD, Town Stockpile popover, Storage Depot cards, and recipe cost chips, governed internally by depot capacities with zero raw `wt` weight math shown in UI).
- **Expandable RPG Slot Grid Inventory (`#modal-inventory`):** Holds **ONLY Seeds (`6` `SeedItemId`) and Completed Food Items (`11` dishes with `pantryRations > 0`)**, stacked up to **`20` per slot** (`RPG_INVENTORY_STACK_SIZE = 20`). Slot capacity expands cleanly with Town Hall Level (`RPG_INVENTORY_SLOT_CHECKPOINTS`): **`TH1: 8` → `TH2: 10` → `TH3: 12` → `TH4: 14` → `TH5: 16` → `TH6: 18` → `TH7: 20` → `TH8: 22` → `TH9: 23` → `TH10: 25` slots** (`MAX_RPG_INVENTORY_SLOTS = 25`), with locked checkpoint slots carrying `unlockTownHallLevel`.
- **Real Cooked Dishes + Dual Food Collection (`Feed` vs `Bag`):** Players craft `11` tangible Bakery, Smokehouse, and Dairy dishes. **`BARN_HAULER` skips completed food items (`pantryRations > 0`)**, leaving cooked dishes in kitchen Output Crates so the player always chooses between **`Feed`** (1-tap direct-to-Town-Pantry collection) and **`Bag`** (store into an RPG Inventory slot & `Granary & Barn` for Traveling Cart trades, Global Barter, or later `STOCK_PANTRY`).
- **Wide Split Web Panels, Unified Weight-Free Cards & Dynamic Scroll Cues:** Desktop inspectors (`Farm Plot`, Livestock Pens, Workshops, and Settings) present scannable wide 2-column `.panel-wide-split` layouts (`640×420`), complemented by dedicated `BarnModal`, `SeedPickerModal`, and `UpgradeModal` dialogs, dynamic edge scroll fades (`scrollCue.ts`), header `Move`/`Demolish` icons, concise `+stat` upgrade summaries, and zero `wt` weight math strings.
- **Lossless Migration (`saveVersion: 3 & 4 → 5`):** `src/core/legacyMigration.ts` and `src/core/persistence.ts` upgrade legacy towns seamlessly into gold-free `saveVersion: 5` (silently ignoring any legacy `mayorLevel` / `mayorXp` properties in stored JSON) while preserving layouts, buildings, inventory, seeds, pantry rations, and active timers.

---

## 2. Town Hall (`TH1..TH10`) Progression Spine & Unlock Table

### 2.1 Town Hall Milestones (`TH1 → TH10`)

| TH Level | Meadow Grid | RPG Bag Slots | Key Content & Feature Unlocks |
| :-: | :-: | :-: | :--- |
| **`TH1`** | `3×3` | **`8` slots** | `Town Hall`, `Cottage` (`3` cap — tight `4`-villager staffing), `Farm Plot`, `Logging Camp`, `Stone Quarry`, `Windmill`, `Bakery`; `Dirt Path`, `Wooden Fence`, `Wooden Gate`; `Wheat Seeds` (`Wheat`), `Flour`, `Country Bread`; Nature Finds Foraging; Daytime Traveling Cart; Mayors Directory, Pinning & Open Visiting |
| **`TH2`** | `4×4` | **`10` slots** | `Sawmill` (`Milled Lumber`); `+2 Cottages (5)`, `+1 Farm Plot`, `+1 Logging Camp`, `+1 Stone Quarry`; `Wooden Torch`; `Corn Seeds` (`Corn`), `Cornbread` (`2 Flour + 2 Corn`); **Open Global Barter Exchange** |
| **`TH3`** | `5×5` | **`12` slots** | `Wood Yard`, `Stone Yard`, `Granary & Barn`, `Chicken Coop` (`Chickens`, `Egg`, `Chicken`), `+1 Cottage (6)`; `Animal Feed` (`2 Wheat → 3 Animal Feed`), `Carrot Seeds` (`Carrot`), `Carrot Cake`; `Trimmed Hedge`, `Stone Wall`, `Stone Gate`; **Manual Pond Fishing** (`Fresh Fish`) |
| **`TH4`** | `6×6` | **`14` slots** | `Sheep Pasture` (`Sheep`, `Wool`), `Stonemason` (`Cut Stone`, `Millstone`), `Loom & Tailor` (`Woven Cloth`), `Sawmill` (`Wooden Crate`, `Timber Chair`), `+1 Cottage (7)`; `Stone Path`; `Potato Seeds` (`Potato`), `Corn Pasture Feed` (`1 Corn → 6 Animal Feed`) |
| **`TH5`** | `7×7` | **`16` slots** | `Cow Pasture` (`Dairy Cows`, `Milk`, `Beef`), `Dairy & Creamery` (`Butter`, `Aged Cheese`), `Smokehouse` (`Smoked Fish`, `Roast Chicken`, `Hearty Beef Stew`), `Loom` (`Wool Sweater`); `Wooden Bench`, `Arched Stone Gate`; `Cabbage Seeds` (`Cabbage`) |
| **`TH6`** | `8×8` | **`18` slots** | `Street Lamp`; `Pumpkin Seeds` (`Pumpkin`), `Pumpkin Pie`, `Hearty Pot Pie`, `Frontier Cloak` |
| **`TH7`** | `9×9` | **`20` slots** | `Pig Pen` (`Pigs`, `Pork`); `Smoked Ham`, `Grand Feast`, `Wagon Wheel`, `Garden Statue` |
| **`TH8`** | `10×10` | **`22` slots** | `TH8` building caps & Lv.8 building tier |
| **`TH9`** | `11×11` | **`23` slots** | `TH9` building caps & Lv.9 building tier across all 19 buildings |
| **`TH10`** | `12×12` | **`25` slots** | Maximum **`25` RPG Bag Slots**, complete `12×12` Frontier Island & Lv.10 Master buildings |

### 2.2 Starting Day-1 Homestead State (`TH1`)
- **Map Layout:** `3×3` buildable grass (`9` meadow plots) + `7` single-row elevated outer rim plots (`4 Forest / 3 Rock`) = `16` total macro plots (`micro 10..49`, grass `20..49`).
- **Town Hall Lv.1:** Placed dead-center at macro `(3, 3)` (`micro 30..39`), housing **`1` starter resident**. Both straight `1.0u` lanes to the SE and SW South Gates start clear of wilderness.
- **Guaranteed Starter Pond & Daily Cart:** `1` procedural pond spawns at TH1 so Pond Fishing is ready upon reaching `TH3` (plus `1–2` initial Nature Finds and Day-1 daytime Traveling Cart parked outside a South Gate).
- **Starting Supplies:** `240` Pantry Rations, Inventory `{ Wood: 220, Stone: 160, Wheat: 18, Flour: 6, Bread: 2 }`, Seed Pouch **`{ SEED_WHEAT: 5 }`** (`5` Wheat Seeds for a meaningful early farming loop).
- **Starting Caps (`TH1`):** `1,800 wt` each for `Wood Yard`, `Stone Yard`, and `Granary & Barn`; `250` Town Pantry Rations cap; `8` RPG Bag slots.

### 2.3 Island Expansion (`3×3 → 12×12`) & Town Hall Upgrade Costs
Every Town Hall upgrade expands the buildable meadow by `+1` macro plot per side and extends the single outer rim row (`row === 1` and `col === 1` only) at its two ends using the deterministic `2:3` Rock-to-Forest ratio (`RIM_ROCK_SHARE = 0.40`):

| TH Level | Grass Grid | Grass Plots | Rim Plots (`Forest / Rock`) | Total Plots | Subunit Bounds (`0.5u`) |
| :-: | :-: | :-: | :---: | :-: | :---: |
| **TH1** | `3×3` | `9` | `7` (`4 F / 3 R`) | `16` | `10..49` |
| **TH2** | `4×4` | `16` | `9` (`5 F / 4 R`) | `25` | `10..59` |
| **TH3** | `5×5` | `25` | `11` (`7 F / 4 R`) | `36` | `10..69` |
| **TH4** | `6×6` | `36` | `13` (`8 F / 5 R`) | `49` | `10..79` |
| **TH5** | `7×7` | `49` | `15` (`9 F / 6 R`) | `64` | `10..89` |
| **TH6** | `8×8` | `64` | `17` (`10 F / 7 R`) | `81` | `10..99` |
| **TH7** | `9×9` | `81` | `19` (`11 F / 8 R`) | `100` | `10..109` |
| **TH8** | `10×10` | `100` | `21` (`13 F / 8 R`) | `121` | `10..119` |
| **TH9** | `11×11` | `121` | `23` (`14 F / 9 R`) | `144` | `10..129` |
| **TH10** | `12×12` | `144` | `25` (`15 F / 10 R`) | `169` | `10..139` |

#### Town Hall Upgrade Requirements (`TH1→2` through `TH9→10`)
Town Hall upgrades require **only 1 idle villager Builder + Tangible Materials** (zero Mayor Level or minimum resident gates, and every material required at `TH N → TH N+1` is self-producible at `<= TH N`):

| Upgrade | Timer | Wood | Stone | Milled Lumber | Cut Stone | Woven Cloth | Artisan Craft Sinks |
| :--- | :-: | ---: | ---: | ---: | ---: | ---: | :--- |
| **TH1 → TH2** | `3m` | `180` | `120` | — | — | — | — |
| **TH2 → TH3** | `30m` | `650` | `500` | — | — | — | — |
| **TH3 → TH4** | `1h 30m` | `1,600` | `1,300` | — | — | — | — |
| **TH4 → TH5** | `3h` | `2,800` | `2,400` | `450` | — | — | `8 Wooden Crate` |
| **TH5 → TH6** | `4h 30m` | `4,800` | `4,200` | `950` | `850` | `24` | `16 Wooden Crate` |
| **TH6 → TH7** | `6h` | `7,500` | `6,800` | `1,700` | `1,550` | `55` | `10 Millstone, 12 Timber Chair, 8 Wool Sweater` |
| **TH7 → TH8** | `8h` | `11,500` | `10,500` | `2,800` | `2,600` | `90` | `16 Millstone, 18 Timber Chair, 14 Wool Sweater` |
| **TH8 → TH9** | `10h` | `17,000` | `15,500` | `4,400` | `4,100` | `145` | `16 Wagon Wheel, 12 Frontier Cloak, 10 Garden Statue` |
| **TH9 → TH10** | `12h` | `25,000` | `23,000` | `6,800` | `6,400` | `240` | `28 Wagon Wheel, 22 Frontier Cloak, 20 Garden Statue, 20 Wool Sweater` |

---

## 3. Master Item Catalog (`45` Items: `6` Seed Pouches + `39` Storable Goods)

Every crafting recipe in `src/core/recipes.ts` delivers a verified **`>= 1.50×` value-add** in clean rounded Barter `tradePoints` — making crafting strictly rewarding with zero reverse-barter arbitrage.

### 3.1 Seed Pouch Items (`6` Seeds — `0` Storage Weight, Pure Barter & Foraging)
Seeds live in the dedicated `seedPouch` (`0` Barn weight, never player-traded). Players obtain seeds through **Daily Traveling Cart Slot 0 Seed Bundles** (`2–5` seeds calibrated by `townHallLevel` and crop tier, priced at fair parity using `seedTradePoints`), **rare 1-Tap Nature Finds (`Wild Grain Pouch`: `18%` roll weight, `1–2` seeds, plus guaranteed `2`-seed rescue whenever total player seeds + planted beds `< 3`)**, and **`35–48%` deterministic hybrid seed return** on crop harvest (`rollHybridSeedReturn(worldSeed, harvestSerial, seedId)`):

| # | Seed ID | Display Name | Crop Output | Unlock TH | Cart `seedTradePoints` | Grow Time | Base Yield / Bed | Hybrid Seed Return |
| :-: | :--- | :--- | :--- | :-: | ---: | :-: | :-: | :-: |
| 1 | `SEED_WHEAT` | **Wheat Seeds** | `WHEAT` | `TH1` | `5` | `3m` (`180s`) | `3` | `48%` |
| 2 | `SEED_CORN` | **Corn Seeds** | `CORN` | `TH2` | `14` | `7m` (`420s`) | `3` | `45%` |
| 3 | `SEED_CARROT` | **Carrot Seeds** | `CARROT` | `TH3` | `16` | `15m` (`900s`) | `3` | `42%` |
| 4 | `SEED_POTATO` | **Potato Seeds** | `POTATO` | `TH4` | `25` | `35m` (`2,100s`) | `3` | `40%` |
| 5 | `SEED_CABBAGE` | **Cabbage Seeds** | `CABBAGE` | `TH5` | `36` | `75m` (`4,500s`) | `3` | `38%` |
| 6 | `SEED_PUMPKIN` | **Pumpkin Seeds** | `PUMPKIN` | `TH6` | `66` | `3h` (`10,800s`) | `3` | `35%` |

### 3.2 Complete 39 Storable Goods Table (`WOOD` 5 · `STONE` 4 · `GRANARY_BARN` 30)
Internal integer `weight` governs depot storage capacity and Hauler carry loads under the hood (zero `wt` weight math is displayed in player-facing UI). All `39` storable goods are eligible for fixed-ratio Global Barter once unlocked at `TH2+` (`townHallLevel >= unlockTownHallLevel`). The `11` completed food items with `pantryRations > 0` occupy the player's **RPG Slot Grid Inventory** (`<= 20` per slot) when bagged (**`Bag`**) or can be sent straight to the Town Pantry from their Output Crate (**`Feed`**), while the remaining `28` non-food goods live strictly in the background **Town Stockpile**:

| # | Item ID | Display Name | Depot Family | Weight | Unlock TH | Barter `tradePoints` | Pantry Rations |
| :-: | :--- | :--- | :---: | :-: | :-: | ---: | ---: |
| 1 | `WOOD` | **Wood** | `WOOD` | `4` | `TH1` | `3` | — |
| 2 | `MILLED_LUMBER` | **Milled Lumber** | `WOOD` | `6` | `TH2` | `15` | — |
| 3 | `WOOD_CRATE` | **Wooden Crate** | `WOOD` | `5` | `TH4` | `35` | — |
| 4 | `TIMBER_CHAIR` | **Timber Chair** | `WOOD` | `6` | `TH4` | `70` | — |
| 5 | `WAGON_WHEEL` | **Wagon Wheel** | `WOOD` | `7` | `TH7` | `100` | — |
| 6 | `STONE` | **Stone** | `STONE` | `5` | `TH1` | `3` | — |
| 7 | `CUT_STONE` | **Cut Stone** | `STONE` | `8` | `TH4` | `15` | — |
| 8 | `MILLSTONE` | **Millstone** | `STONE` | `9` | `TH4` | `55` | — |
| 9 | `GARDEN_STATUE` | **Garden Statue** | `STONE` | `10` | `TH7` | `130` | — |
| 10 | `WHEAT` | **Wheat** | `GRANARY_BARN` | `1` | `TH1` | `2` | — |
| 11 | `CORN` | **Corn** | `GRANARY_BARN` | `2` | `TH2` | `6` | — |
| 12 | `CARROT` | **Carrot** | `GRANARY_BARN` | `1` | `TH3` | `7` | — |
| 13 | `POTATO` | **Potato** | `GRANARY_BARN` | `2` | `TH4` | `11` | — |
| 14 | `CABBAGE` | **Cabbage** | `GRANARY_BARN` | `2` | `TH5` | `16` | — |
| 15 | `PUMPKIN` | **Pumpkin** | `GRANARY_BARN` | `3` | `TH6` | `30` | — |
| 16 | `FISH` | **Fresh Fish** | `GRANARY_BARN` | `2` | `TH3` | `9` | — |
| 17 | `FLOUR` | **Flour** | `GRANARY_BARN` | `1` | `TH1` | `6` | — |
| 18 | `ANIMAL_FEED` | **Animal Feed** | `GRANARY_BARN` | `1` | `TH3` | `2` | — |
| 19 | `EGG` | **Egg** | `GRANARY_BARN` | `1` | `TH3` | `6` | — |
| 20 | `CHICKEN_MEAT` | **Chicken** | `GRANARY_BARN` | `3` | `TH3` | `20` | — |
| 21 | `WOOL` | **Wool** | `GRANARY_BARN` | `2` | `TH4` | `12` | — |
| 22 | `MILK` | **Milk** | `GRANARY_BARN` | `3` | `TH5` | `16` | — |
| 23 | `BEEF` | **Beef** | `GRANARY_BARN` | `4` | `TH5` | `35` | — |
| 24 | `PORK` | **Pork** | `GRANARY_BARN` | `4` | `TH7` | `40` | — |
| 25 | `BUTTER` | **Butter** | `GRANARY_BARN` | `2` | `TH5` | `25` | — |
| 26 | `CHEESE` | **Aged Cheese** | `GRANARY_BARN` | `3` | `TH5` | `55` | **`145`** |
| 27 | `BREAD` | **Country Bread** | `GRANARY_BARN` | `2` | `TH1` | `20` | **`55`** |
| 28 | `CORNBREAD` | **Cornbread** | `GRANARY_BARN` | `2` | `TH2` | `45` | **`145`** |
| 29 | `CARROT_CAKE` | **Carrot Cake** | `GRANARY_BARN` | `3` | `TH3` | `60` | **`260`** |
| 30 | `PUMPKIN_PIE` | **Pumpkin Pie** | `GRANARY_BARN` | `3` | `TH6` | `130` | **`625`** |
| 31 | `GRAND_FEAST` | **Grand Feast** | `GRANARY_BARN` | `5` | `TH7` | `450` | **`1,600`** |
| 32 | `SMOKED_FISH` | **Smoked Fish** | `GRANARY_BARN` | `2` | `TH5` | `25` | **`95`** |
| 33 | `ROAST_CHICKEN` | **Roast Chicken** | `GRANARY_BARN` | `3` | `TH5` | `55` | **`210`** |
| 34 | `BEEF_STEW` | **Hearty Beef Stew** | `GRANARY_BARN` | `4` | `TH5` | `140` | **`450`** |
| 35 | `HEARTY_POT_PIE` | **Hearty Pot Pie** | `GRANARY_BARN` | `4` | `TH6` | `130` | **`560`** |
| 36 | `SMOKED_HAM` | **Smoked Ham** | `GRANARY_BARN` | `4` | `TH7` | `110` | **`680`** |
| 37 | `WOVEN_CLOTH` | **Woven Cloth** | `GRANARY_BARN` | `3` | `TH4` | `40` | — |
| 38 | `WOOL_SWEATER` | **Wool Sweater** | `GRANARY_BARN` | `3` | `TH5` | `130` | — |
| 39 | `FRONTIER_CLOAK` | **Frontier Cloak** | `GRANARY_BARN` | `4` | `TH6` | `180` | — |

### 3.3 Expandable RPG Slot Grid Inventory vs Background Town Stockpile
- **Seeds & Completed Food Only (`isRpgInventoryFoodItem`):** The `25`-cell (`5×5`) RPG Slot Grid Inventory (`#modal-inventory`) holds **strictly the `6` `SeedItemId` seed types and the `11` completed food items (`pantryRations > 0`)**. All `28` non-food materials and artisan crafts stay out of `#modal-inventory` in the background **Town Stockpile**.
- **Stack Size & Town Hall Slot Checkpoints (`RPG_INVENTORY_SLOT_CHECKPOINTS`):**
  - Each unlocked slot holds up to **`20` items** of a single seed or food type (`RPG_INVENTORY_STACK_SIZE = 20`; stacks `> 20` spill cleanly into additional unlocked slots via `Math.ceil(qty / 20)`).
  - Unlocked slot capacity scales across **`MAX_RPG_INVENTORY_SLOTS = 25`** fixed grid cells:
    - **`TH1`: `8` slots** · **`TH2`: `10` slots** · **`TH3`: `12` slots** · **`TH4`: `14` slots** · **`TH5`: `16` slots** · **`TH6`: `18` slots** · **`TH7`: `20` slots** · **`TH8`: `22` slots** · **`TH9`: `23` slots** · **`TH10`: `25` slots** (locked cells carry `unlockTownHallLevel`).
- **Authoritative Slot Capacity Guard (`maxAddableToRpgInventory`) & Stack Discard:**
  - `COLLECT_BUILDING_ITEM` (`Bag` / `feedPantry: false` on edible dishes), `TRADE_WITH_MERCHANT` (Seed Bundles and edible rewards), `COLLECT_NATURE_FIND` (`WILD_SEEDS`), and Global Barter `acceptTradeOffer` (when buying an edible dish) enforce `maxAddableToRpgInventory(seedPouch, inventory, townHallLevel, target)`.
  - Players can free RPG Inventory slots at any time via **`STOCK_PANTRY`**, **`COMPOST_ITEM`**, or **`DISCARD_SEED`**.

---

## 4. Town Pantry Food Upkeep, Dual Food Collection & `0`-Rations Anti-Softlock

- **Dual Food Collection (`COLLECT_BUILDING_ITEM` — `Feed` vs `Bag`):** Whenever an Output Crate holds an edible dish (`pantryRations > 0`), the unified Side Inspector presents two clear actions:
  1. **`Feed`** (`feedPantry: true`): Transfers dishes straight from the Output Crate into `state.pantryRations` (up to `calculatePantryCap(state)`), bypassing both RPG Inventory slots and Barn capacity completely.
  2. **`Bag`** (`feedPantry: false`): Transfers dishes into the player's RPG Slot Grid Inventory & `Granary & Barn` (`state.inventory`, bounded by `maxAddableToRpgInventory` and depot capacity).
- **Feeding from Inventory (`STOCK_PANTRY`) & `PANTRY_NEARLY_FULL` Protection:** Players can convert any of the `11` edible goods in their RPG Inventory into `state.pantryRations`. Both `STOCK_PANTRY` and `COLLECT_BUILDING_ITEM { feedPantry: true }` enforce **`PANTRY_NEARLY_FULL` protection**: if remaining Pantry room cannot hold a full dish AND is `< Math.ceil(def.pantryRations * 0.25)`, the action refuses cleanly rather than wasting rations.
- **Mandatory Hourly Worker Upkeep (`WORKER_FOOD_UPKEEP_BY_LEVEL`):** Every actively employed, non-exempt worker drains Pantry Rations scaled smoothly by their building's level:
  - **`Lv.1..Lv.10` Rations/hr:** **`[10, 12, 14, 16, 19, 22, 25, 28, 32, 36]`** Rations/hr.
- **Strictly Upkeep-Exempt (`0` Rations/hr):** `Bakery` Bakers, `Smokehouse` Cooks, Builders, `Town Hall`, `Cottages`, and Idle Villagers.
- **`0`-Rations Starvation Pause & Anti-Softlock Proof:**
  - When `pantryRations === 0`, all non-exempt buildings pause cleanly until Pantry Rations are stocked.
  - **Hard Softlock Immunity:**
    1. **`Bakery`** (`TH1`) and **`Smokehouse`** (`TH5`) continue operating normally (`0` Rations/hr upkeep).
    2. **Staffed `Farm Plots` planted with `SEED_WHEAT`** and **`Windmill` `MILL_FLOUR` jobs** (`TH1`) continue at **`50%` emergency pace** (`HUNGRY_WHEAT_FARM_RATE_MULT = 0.5`).
    3. **`UPROOT_FARM_BED`** clears any paused non-Wheat growing crop bed back to empty soil (`0` seed refund) even at `0` Rations and `0` Farmers.
    4. **`COMPOST_ITEM` & `DISCARD_SEED`** permanently discard items or seeds to free depot capacity or RPG Inventory slots.
    5. **Manual Pond Fishing** (`TH3+`) and **1-Tap Nature Finds** (`Wild Grain Pouch` — guaranteed seed rescue when total player seeds + planted beds `< 3`, plus `SEED_WHEAT` rescue at `0` Rations) remain playable at `0` Rations.

---

## 5. Complete 19 Functional Buildings Roster, Caps & Scaling

### 5.1 Building Rules, Construction Builders & Refunds
- **Level Cap:** All `19` buildings upgrade from `Lv.1` to `Lv.10`, strictly bounded by `building.level <= townHall.level` (`TOWN_HALL_LEVEL_REQUIRED`).
- **Single-Worker Standard:** Every producer, farm, livestock pen, storage depot, and workshop takes **`1` worker max** (`0` on `Town Hall` and `Cottage`).
- **Builder-Required Construction (`isUnderConstruction`):** Constructing a new building or upgrading an unstaffed building reserves `1` idle villager as Builder (`0` Rations/hr); upgrading an already-staffed building uses its own assigned worker as Builder. Completing initial Lv.1 construction of any Livestock Pen automatically populates **`2` starter adult animals** (`createStarterLivestockPen`).
- **Rim Placement & Free Moving:** `Logging Camp` (`FOREST`) and `Stone Quarry` (`ROCK`) sit `10×10` macro-aligned on the single outer rim row (`row === 1 || col === 1`). Moving any meadow building is **100% free** and instant.
- **Demolish Refund:** Refunds **`50%` (floored)** of cumulative materials invested across initial Lv.1 placement plus all paid upgrades.

### 5.2 Complete 19-Building Matrix (`saveVersion: 5`, `0.5u` Subunits)

| # | Building (`BuildingType`) | Category | Unlock TH | Footprint (`0.5u` / world) | Terrain | Rotatable | Worker Role | Food Upkeep | Initial Lv.1 Material Cost & Timer |
| :-: | :--- | :--- | :-: | :---: | :--- | :-: | :--- | :-: | :--- |
| 1 | **Town Hall** (`TOWN_HALL`) | Civic | `TH1` | `10×10` (`5.0u`) | `GRASS` | Yes | *(1 starter res)* | Exempt | Built (`10m` ref: `180W, 120S`) |
| 2 | **Cottage** (`COTTAGE`) | Housing | `TH1` | `6×6` (`3.0u`) | `GRASS` | Yes | None | Exempt | `50W, 10S` (`15s`) |
| 3 | **Farm Plot** (`FARM_PLOT`) | Agriculture | `TH1` | `8×8` → `10×10` → `12×12` | `GRASS` | Yes | Farmer (`2` at `Lv.5+`, `+50%` speed) | Yes | `45W, 10S` (`15s`) |
| 4 | **Logging Camp** (`LOGGING_CAMP`) | Raw Producer | `TH1` | `10×10` (`5.0u`, macro) | `FOREST` | No | Lumberjack (`2` at `Lv.5+`, `+50%` speed) | Yes | `40W, 10S` (`15s`) |
| 5 | **Stone Quarry** (`STONE_QUARRY`) | Raw Producer | `TH1` | `10×10` (`5.0u`, macro) | `ROCK` | No | Stone Miner (`2` at `Lv.5+`, `+50%` speed) | Yes | `55W, 5S` (`20s`) |
| 6 | **Windmill** (`WINDMILL`) | Workshop | `TH1` | `8×8` (`4.0u`) | `GRASS` | Yes | Miller | Yes | `70W, 35S` (`20s`) |
| 7 | **Bakery** (`BAKERY`) | Workshop | `TH1` | `6×6` (`3.0u`) | `GRASS` | Yes | Baker | **Exempt** | `60W, 25S` (`20s`) |
| 8 | **Wood Yard** (`WOOD_STORAGE`) | Storage | `TH3` | `6×6` (`3.0u`) | `GRASS` | Yes | Wood Hauler | Yes | `180W, 60S` (`45s`) |
| 9 | **Stone Yard** (`STONE_STORAGE`) | Storage | `TH3` | `6×6` (`3.0u`) | `GRASS` | Yes | Stone Hauler | Yes | `160W, 75S` (`45s`) |
| 10 | **Granary & Barn** (`GRANARY_BARN`) | Storage | `TH3` | `6×6` (`3.0u`) | `GRASS` | Yes | Barn Hauler | Yes | `170W, 65S` (`45s`) |
| 11 | **Chicken Coop** (`CHICKEN_COOP`) | Livestock | `TH3` | `8×8` → `10×10` → `12×12` | `GRASS` | Yes | Rancher | Yes | `150W, 50S` (`1m`, starts w/ 2 Hens) |
| 12 | **Sawmill** (`SAWMILL`) | Workshop | `TH2` | `8×8` (`4.0u`) | `GRASS` | Yes | Sawyer | Yes | `240W, 130S` (`2m`) |
| 13 | **Sheep Pasture** (`SHEEP_PASTURE`) | Livestock | `TH4` | `8×8` → `10×10` → `12×12` | `GRASS` | Yes | Shepherd | Yes | `320W, 150S` (`2m`, starts w/ 2 Sheep) |
| 14 | **Loom & Tailor** (`LOOM`) | Workshop | `TH4` | `8×8` (`4.0u`) | `GRASS` | Yes | Weaver | Yes | `480W, 360S, 12 Wool` (`8m`) |
| 15 | **Stonemason** (`STONEMASON`) | Workshop | `TH4` | `8×8` (`4.0u`) | `GRASS` | Yes | Stonemason | Yes | `520W, 680S, 80 Lumber` (`5m`) |
| 16 | **Cow Pasture** (`COW_PASTURE`) | Livestock | `TH5` | `8×8` → `10×10` → `12×12` | `GRASS` | Yes | Rancher | Yes | `680W, 420S, 80 Lumber` (`6m`, starts w/ 2 Cows) |
| 17 | **Dairy & Creamery** (`DAIRY`) | Workshop | `TH5` | `6×6` (`3.0u`) | `GRASS` | Yes | Dairyman | Yes | `650W, 580S, 90 Lumber` (`6m`) |
| 18 | **Smokehouse** (`SMOKEHOUSE`) | Workshop | `TH5` | `6×6` (`3.0u`) | `GRASS` | Yes | Cook | **Exempt** | `480W, 420S, 60 Lumber` (`4m`) |
| 19 | **Pig Pen** (`PIG_PEN`) | Livestock | `TH7` | `8×8` → `10×10` → `12×12` | `GRASS` | Yes | Rancher | Yes | `1,200W, 900S, 180 Lumber, 140 Cut Stone` (`8m`, starts w/ 2 Pigs) |

### 5.3 Progressive Building Caps (`BUILDING_CAPS_BY_TH_LEVEL`, `TH1..TH10`)

| Building | TH1 | TH2 | TH3 | TH4 | TH5 | TH6 | TH7 | TH8 | TH9 | TH10 |
| :--- | :-: | :-: | :-: | :-: | :-: | :-: | :-: | :-: | :-: | :-: |
| **Town Hall** | `1` | `1` | `1` | `1` | `1` | `1` | `1` | `1` | `1` | `1` |
| **Cottage** | `3` | `5` | `6` | `7` | `7` | `7` | `7` | `7` | `7` | `7` |
| **Farm Plot** | `1` | `2` | `2` | `3` | `3` | `4` | `4` | `5` | `5` | `6` |
| **Logging Camp** | `1` | `2` | `3` | `4` | `4` | `5` | `5` | `6` | `7` | `7` |
| **Stone Quarry** | `1` | `2` | `3` | `4` | `4` | `5` | `5` | `6` | `7` | `7` |
| **Wood Yard** | `0` | `0` | `1` | `1` | `2` | `2` | `2` | `3` | `3` | `3` |
| **Stone Yard** | `0` | `0` | `1` | `1` | `2` | `2` | `2` | `3` | `3` | `3` |
| **Granary & Barn** | `0` | `0` | `1` | `1` | `2` | `2` | `2` | `3` | `3` | `3` |
| **Chicken Coop** | `0` | `0` | `1` | `2` | `2` | `2` | `2` | `3` | `3` | `3` |
| **Sheep Pasture** | `0` | `0` | `0` | `1` | `2` | `2` | `3` | `4` | `4` | `5` |
| **Cow Pasture** | `0` | `0` | `0` | `0` | `1` | `2` | `2` | `2` | `3` | `3` |
| **Pig Pen** | `0` | `0` | `0` | `0` | `0` | `0` | `1` | `2` | `2` | `3` |
| **Windmill** | `1` | `1` | `1` | `2` | `2` | `2` | `2` | `3` | `3` | `3` |
| **Bakery** | `1` | `1` | `1` | `2` | `2` | `2` | `2` | `3` | `3` | `3` |
| **Smokehouse** | `0` | `0` | `0` | `0` | `1` | `2` | `2` | `2` | `3` | `3` |
| **Dairy & Creamery** | `0` | `0` | `0` | `0` | `1` | `1` | `2` | `2` | `2` | `3` |
| **Loom & Tailor** | `0` | `0` | `0` | `1` | `2` | `2` | `3` | `3` | `3` | `3` |
| **Sawmill** | `0` | `1` | `1` | `1` | `2` | `2` | `2` | `3` | `3` | `3` |
| **Stonemason** | `0` | `0` | `0` | `1` | `1` | `2` | `2` | `2` | `3` | `3` |

### 5.4 Housing, Pantry, Unified Weight Storage, Haulers & Rim Producers (`Lv.1..10`)

| Level | Cottage Res | Cottage Pantry Cap | TH Base Pantry Cap | TH Base Depot Wt (each) | Storage Depot Bonus Wt | Hauler Carry Wt | Rim Output (`60s` / hr) | Local Output Crate Wt Cap | Worker Upkeep (`Rations/hr`) |
| :-: | :-: | ---: | ---: | ---: | ---: | ---: | :---: | ---: | :-: |
| **Lv.1** | `1` | `+200` | `250` | `1,800` | `+3,000` | `24` | `2` (`120/h`) | `450` | `10` |
| **Lv.2** | `2` | `+350` | `420` | `2,800` | `+5,600` | `34` | `3` (`180/h`) | `800` | `12` |
| **Lv.3** | `3` | `+550` | `650` | `4,200` | `+9,500` | `48` | `4` (`240/h`) | `1,300` | `14` |
| **Lv.4** | `4` | `+800` | `1,000` | `6,200` | `+15,500` | `66` | `6` (`360/h`) | `2,000` | `16` |
| **Lv.5** | `5` | `+1,100` | `1,450` | `9,000` | `+24,000` | `90` | `8` (`480/h`) | `3,000` | `19` |
| **Lv.6** | `6` | `+1,450` | `2,000` | `13,000` | `+36,000` | `120` | `11` (`660/h`) | `4,300` | `22` |
| **Lv.7** | `7` | `+1,900` | `2,750` | `18,000` | `+52,000` | `155` | `15` (`900/h`) | `6,000` | `25` |
| **Lv.8** | `8` | `+2,400` | `3,700` | `25,000` | `+74,000` | `195` | `20` (`1,200/h`) | `8,200` | `28` |
| **Lv.9** | `9` | `+3,000` | `4,900` | `34,000` | `+102,000` | `240` | `26` (`1,560/h`) | `11,000` | `32` |
| **Lv.10** | `10` | `+3,700` | `6,500` | `46,000` | `+140,000` | `290` | `34` (`2,040/h`) | `15,000` | `36` |

---

## 6. Specialized Homestead Mechanics

### 6.1 Expanding Open-Air Farm Plots (`FARM_PLOT`)
- **Footprint, Bed Count & Per-Bed Yield Scaling (`Lv.1..10`):**
  - **`Lv.1`:** `8×8` (`4.0u`), **`1` bed**, `3` crops / harvest
  - **`Lv.2`:** `8×8` (`4.0u`), **`2` beds**, `3` crops / harvest
  - **`Lv.3–5`:** **`10×10` (`5.0u`)**, **`4` beds**, `3 → 4 → 5` crops / harvest
  - **`Lv.6–10`:** **`12×12` (`6.0u`)**, **`6` beds**, `6 → 7 → 8 → 9 → 10` crops / harvest
- **Manual Planting, Uprooting & Hybrid Seed Return:** Planting requires `1` assigned Farmer (`PLANT_FARM_BED`) and `isSeedUnlockedForTownHall(seedId, thLevel)`. Harvests deposit into `building.storedItems` and roll deterministic hybrid seed recovery (`48%` Wheat, `45%` Corn, `42%` Carrot, `40%` Potato, `38%` Cabbage, `35%` Pumpkin).

### 6.2 Zero-Gold 4-Species Livestock Husbandry & Guarded Breeding

| Species | Pen Building | Unlock TH | Add Adult (`acquireCost`) | Rehome Return | Breed Cost & Cooldown | Baby Grow Time | Feed / Cycle | Ongoing Output | Lifespan Cycles | Meat Harvest (Guarded `>= 2` Adults) |
| :--- | :--- | :-: | :--- | :--- | :---: | :-: | :-: | :--- | :-: | :--- |
| **Chicken** (`Chick`) | `CHICKEN_COOP` | `TH3` | `3 Feed, 6 Wheat, 8 Wood` | `1 Feed, 2 Wheat` | `2 Feed` / `15m` | `20m` | `1 / 15m` | `2 Eggs` | `12` (`3h`) | `1 Chicken` (`CHICKEN_MEAT`) |
| **Sheep** (`Lamb`) | `SHEEP_PASTURE` | `TH4` | `6 Feed, 14 Wood, 8 Wheat` | `2 Feed, 1 Wool` | `4 Feed` / `30m` | `45m` | `1 / 30m` | **`2 Wool`** | **Indefinite** | None *(rehome spare adults)* |
| **Dairy Cow** (`Calf`) | `COW_PASTURE` | `TH5` | `10 Feed, 8 Corn, 18 Wood` | `2 Feed, 1 Milk` | `6 Feed` / `45m` | `90m` | `1 / 45m` | `2 Milk` | `16` (`12h`) | `2 Beef` |
| **Pig** (`Piglet`) | `PIG_PEN` | `TH7` | `5 Feed, 4 Potato, 12 Wood` | `2 Feed, 6 Wood` | `5 Feed` / `40m` | `75m` | `1 / 60m` | *(Growing)* | `4` (`4h`) | `4 Pork` |

### 6.3 7 Unified `craftQueue` Workshops & All 25 Recipes
All 7 workshops (`WINDMILL`, `BAKERY`, `SMOKEHOUSE`, `DAIRY`, `LOOM`, `SAWMILL`, `STONEMASON`) share a single deterministic `craftQueue` engine (`[4, 5, 6, 6, 7, 7, 8, 8, 9, 10]` slots across `Lv.1..10`), gated by `townHallLevel >= recipe.unlockTownHallLevel` and `building.level >= recipe.unlockBuildingLevel`:

| # | Workshop | Recipe ID | Display Name | Unlock TH | Unlock Bldg Lv | Base Inputs | Base Output | Duration | Scaling Mode |
| :-: | :--- | :--- | :--- | :-: | :-: | :--- | :--- | :-: | :---: |
| 1 | **Windmill** | `MILL_FLOUR` | Mill Flour | `TH1` | `1` | `2 Wheat` | `1 Flour` | `2m` | Artisan |
| 2 | **Windmill** | `MILL_FEED_CARROT` | Mill Animal Feed | `TH3` | `1` | **`2 Wheat`** | **`3 Animal Feed`** | `2m 30s` | Artisan |
| 3 | **Windmill** | `MILL_FEED_CORN` | Corn Pasture Feed | `TH4` | `2` | `1 Corn` | `6 Animal Feed` | `3m` | Artisan |
| 4 | **Bakery** | `BAKE_BREAD` | Country Bread | `TH1` | `1` | `2 Flour` | `1 Country Bread` (`55 Rat`) | `3m` | Artisan |
| 5 | **Bakery** | `BAKE_CORNBREAD` | Cornbread | `TH2` | `2` | `2 Flour, 2 Corn` | `1 Cornbread` (`145 Rat`) | `6m` | Artisan |
| 6 | **Bakery** | `BAKE_CARROT_CAKE` | Carrot Cake | `TH3` | `3` | `2 Flour, 2 Carrot, 2 Egg` | `1 Carrot Cake` (`260 Rat`) | `8m` | Artisan |
| 7 | **Bakery** | `BAKE_PUMPKIN_PIE` | Pumpkin Pie | `TH6` | `6` | `2 Flour, 1 Pumpkin, 2 Egg, 1 Butter` | `1 Pumpkin Pie` (`625 Rat`) | `15m` | Artisan |
| 8 | **Bakery** | `BAKE_GRAND_FEAST` | Grand Feast | `TH7` | `7` | `2 Bread, 1 Aged Cheese, 1 Roast Chicken, 1 Pumpkin Pie` | `1 Grand Feast` (`1,600 Rat`) | `30m` | Artisan |
| 9 | **Smokehouse** | `SMOKE_FISH` | Smoked Fish | `TH5` | `1` | `1 Fresh Fish, 2 Wood` | `1 Smoked Fish` (`95 Rat`) | `5m` | Artisan |
| 10 | **Smokehouse** | `COOK_ROAST_CHICKEN` | Roast Chicken | `TH5` | `1` | `1 Chicken, 2 Carrot, 1 Wood` | `1 Roast Chicken` (`210 Rat`) | `9m` | Artisan |
| 11 | **Smokehouse** | `COOK_BEEF_STEW` | Hearty Beef Stew | `TH5` | `1` | `1 Beef, 2 Potato, 1 Butter` | `1 Hearty Beef Stew` (`450 Rat`) | `15m` | Artisan |
| 12 | **Smokehouse** | `COOK_HEARTY_POT_PIE` | Hearty Pot Pie | `TH6` | `2` | `1 Chicken, 2 Flour, 1 Butter, 1 Cabbage` | `1 Hearty Pot Pie` (`560 Rat`) | `15m` | Artisan |
| 13 | **Smokehouse** | `SMOKE_HAM` | Smoked Ham | `TH7` | `3` | `1 Pork, 1 Cabbage, 2 Wood` | `1 Smoked Ham` (`680 Rat`) | `15m` | Artisan |
| 14 | **Dairy** | `CHURN_BUTTER` | Churn Butter | `TH5` | `1` | `1 Milk` | `1 Butter` | `8m` | Artisan |
| 15 | **Dairy** | `AGE_CHEESE` | Age Cheese | `TH5` | `1` | `2 Milk` | `1 Aged Cheese` (`145 Rat`) | `12m` | Artisan |
| 16 | **Loom** | `WEAVE_CLOTH` | Woven Cloth | `TH4` | `1` | `2 Wool` | `1 Woven Cloth` | `10m` | Artisan |
| 17 | **Loom** | `KNIT_SWEATER` | Wool Sweater | `TH5` | `2` | `2 Woven Cloth` | `1 Wool Sweater` | `20m` | Artisan |
| 18 | **Loom** | `SEW_CLOAK` | Frontier Cloak | `TH6` | `3` | `2 Woven Cloth, 2 Wool` | `1 Frontier Cloak` | `25m` | Artisan |
| 19 | **Sawmill** | `SAW_MILLED_LUMBER` | Milled Lumber | `TH2` | `1` | `9 Wood` | `3 Milled Lumber` | `3m` | **Refinery** |
| 20 | **Sawmill** | `CRAFT_WOOD_CRATE` | Wooden Crate | `TH4` | `2` | `1 Milled Lumber, 2 Wood` | `1 Wooden Crate` | `6m` | Artisan |
| 21 | **Sawmill** | `CRAFT_TIMBER_CHAIR` | Timber Chair | `TH4` | `3` | `2 Milled Lumber, 1 Wool` | `1 Timber Chair` | `12m` | Artisan |
| 22 | **Sawmill** | `CRAFT_WAGON_WHEEL` | Wagon Wheel | `TH7` | `6` | `4 Milled Lumber` | `1 Wagon Wheel` | `20m` | Artisan |
| 23 | **Stonemason** | `CARVE_CUT_STONE` | Cut Stone | `TH4` | `1` | `9 Stone` | `3 Cut Stone` | `3m` | **Refinery** |
| 24 | **Stonemason** | `CARVE_MILLSTONE` | Millstone | `TH4` | `2` | `2 Cut Stone, 1 Stone` | `1 Millstone` | `12m` | Artisan |
| 25 | **Stonemason** | `CARVE_GARDEN_STATUE` | Garden Statue | `TH7` | `6` | `4 Cut Stone, 1 Milled Lumber` | `1 Garden Statue` | `24m` | Artisan |

---

## 7. Active Play Systems, Daily Traveling Cart & Player Barter

### 7.1 Daily 3-Batch (`9`-Trade) Traveling Cart NPC (`TRADE_WITH_MERCHANT`)
- **Daily Schedule (`MERCHANT_DAILY_VISIT_CHANCE = 1`, `MAX_MERCHANT_BATCHES_PER_DAY = 3`):** Visits every day (`Dawn → Dusk`, `worldClockSeconds < 1,800s`) outside either the `SE` or `SW` South Gate. An untouched daytime cart automatically refreshes on the same gate when Town Hall upgrades (or if any unclaimed offer references an item locked at the current TH level).
- **Strict Unlock & Stage-Matched Gating (`unlockedMerchantItemsForTownHall` + `extractMerchantTownContext`):** Every offer item is strictly gated to `<= townHallLevel` (verifying its producing building and upstream recipe inputs are unlockable). `giveItem` is additionally restricted to items producible by the player's currently built operational buildings (plus always-gatherable Wood/Stone and non-starter inventory surplus), while Slots 1–2 enforce stage-relevant tier banding, `receiveQty` caps, and TP-ratio spread limits.
- **3-Trade Batch Structure (`MERCHANT_MAX_OFFERS = 3`):**
  - **Slot 0 (Valuable Unlocked Seed Bundle):** **`2–5` seeds** calibrated by `townHallLevel` & crop tier (`receiveIsSeed: true`, zero Barn weight), rotating via deterministic Fisher-Yates permutations (`pickSeedForCartBatch`) and priced at fair parity (`~1.00×`, clamped `0.90×–1.12×`) via `seedTradePoints`.
  - **Slots 1 & 2 (Stage-Relevant Goods-for-Goods Barters):** Two distinct unlocked goods-for-goods swaps (`1.08×–1.18×` Trade Point parity, clamped `<= 1.22×`).

### 7.2 Manual Pond Fishing (`FISH_POND`)
- **Unlock:** **`TH3`** (`POND_FISHING_UNLOCK_TH_LEVEL = 3`, `ITEM_DEFINITIONS.FISH.unlockTownHallLevel = 3`). Works at `0` Pantry Rations.
- **Fish School Rhythm:** Each natural pond holds up to **`5` fish** (`POND_MAX_FISH = 5`), regenerating **`+1` fish every `4m`** (`240s`), with a **`6s` cast cooldown**. Adds **`+1 Fresh Fish`** (`weight 2`, `9` TP) into `Granary & Barn`.

### 7.3 Periodic 1-Tap Nature Finds (`COLLECT_NATURE_FIND`)
- **Cadence & Cap:** Rolls every **`4m`** (`240s`) on unobstructed meadow grass, capped at **`4` active finds** (`MAX_ACTIVE_NATURE_FINDS = 4`).
- **Town Hall Tier Scaling & Seed Drought Guard:**
  - `WILD_SEEDS` (**Wild Grain Pouch**): Rare **`18%` roll weight**, yielding **`1` seed (`TH1–4`) / `2` seeds (`TH5–10`)** of the player's lowest-stock TH-unlocked seed (`pickSeedForNatureFind`). Whenever `countTotalPlayerSeedsAndPlantedBeds(state) < 3`, `rollNatureFindSpawn` forces a `WILD_SEEDS` spawn and `collectNatureFind` guarantees **`>= 2` Wheat Seeds** so no town can ever suffer a seed drought!
  - `FALLEN_BRANCH` (**Fallen Timber**): `8 + 6 × (townHallLevel - 1)` `Wood`.
  - `LOOSE_PEBBLES` (**Loose Fieldstone**): `8 + 6 × (townHallLevel - 1)` `Stone`.

### 7.4 Mayors Directory, Pinning, Open Visiting & 39-Good Global Barter
- **Mayors Directory, Pinning & Open Read-Only Visiting (`TH1+`):** The legacy mutual Friends system is completely retired. In **`Mayors & Barter`** (`GET /api/mayors`, `POST /api/mayors/pin`, `GET /api/mayors/:accountId/town`), every player can search and browse all registered Mayors (`/^[A-Za-z]{3,12}$/`, exact preserved casing), see live multi-device **`Online`** or relative **`Last seen`** presence (`src/core/presence.ts`, `ONLINE_PRESENCE_WINDOW_MS = 180_000`), pin favorite Mayors to the top (**`Pinned Mayors`** vs **`Other Mayors`**), and visit **any** Mayor's live server-stepped 3D town in read-only spectator mode.
- **Open Fixed-Ratio Global Barter Exchange (`EXCHANGE_UNLOCK_TH_LEVEL = 2`, `TH2+`):**
  - **Eligible Goods:** All **`39` storable goods** (Seeds are never player-traded). Every open offer is visible on the open Global Barter Market (no Friends-only split), displaying the seller's Town Hall level and Online/Last Seen status.
  - **Town-Hall Tier Gating:** Both poster and acceptor must have `townHallLevel >= 2` AND `isItemUnlockedForTownHall(good, townHallLevel)` for **both** traded goods.
  - **Flat Slot Cap & Direct-Storage Atomic Settlement:** Up to **`5` simultaneous open offers** (`MAX_OPEN_EXCHANGE_OFFERS = 5`) with atomic D1 `db.batch()` dual-town settlement, buyer RPG slot + depot `409 BUYER_STORAGE_FULL` guard, seller-overflow-safe unclamped credits, and 72h lazy expiry sweep.

---

## 8. Exact Paths, Borders, Gates, Lighting & Furniture Catalog (`11` Items)

| # | Item ID | Display Name | Category | Subunit Size (`0.5u`) | Unlock TH | Walkable | Speed Mult | Night Glow | Cost |
| :-: | :--- | :--- | :--- | :---: | :-: | :-: | :-: | :-: | :--- |
| 1 | `DIRT_PATH` | **Dirt Path** | Path | `2×2` (`1.0u`) | `TH1` | Yes | `1.15×` | No | `4 Stone` |
| 2 | `WOOD_FENCE` | **Wooden Fence** | Border | `1×1` (`0.5u`) | `TH1` | No | — | No | `4 Wood` |
| 3 | `WOOD_GATE` | **Wooden Gate** | Gate | `2×1` (rotatable) | `TH1` | **Yes** | `1.00×` | No | `12 Wood` |
| 4 | `WOOD_TORCH` | **Wooden Torch** | Lighting | `1×1` (`0.5u`) | `TH2` | No | — | **Yes** | `16 Wood` |
| 5 | `TRIMMED_HEDGE` | **Trimmed Hedge** | Border | `1×1` (`0.5u`) | `TH3` | No | — | No | `4 Wood, 4 Wheat` |
| 6 | `STONE_WALL` | **Stone Wall** | Border | `1×1` (`0.5u`) | `TH3` | No | — | No | `2 Stone` |
| 7 | `STONE_GATE` | **Stone Gate** | Gate | `2×1` (rotatable) | `TH3` | **Yes** | `1.00×` | No | `8 Stone, 8 Wood` |
| 8 | `COBBLE_PATH` | **Stone Path** | Path | `2×2` (`1.0u`) | `TH4` | Yes | `1.25×` | No | `20 Stone` |
| 9 | `WOOD_BENCH` | **Wooden Bench** | Furniture | `2×1` (rotatable) | `TH5` | No | — | No | `4 Milled Lumber, 2 Wool` |
| 10 | `STONE_ARCH_GATE` | **Arched Stone Gate** | Gate | `2×1` (rotatable) | `TH5` | **Yes** | `1.00×` | No | `12 Stone, 8 Wood` |
| 11 | `STREET_LAMP` | **Street Lamp** | Lighting | `1×1` (`0.5u`) | `TH6` | No | — | **Yes** | `4 Cut Stone, 4 Milled Lumber` |

---

## 9. Wilderness, Procedural Ponds, Wildlife & Atmosphere

### 9.1 Harvestable Wild Trees (`OAK`, `PINE`, `BIRCH` — `2×2` Subunits) & Passive Wilderness Regrowth
- **Starter Town Density:** Fresh `TH1` towns spawn an airy, uncrowded wilderness (`5–8` trees including at least `1` Sapling, `2–4` brush/stone obstacles, and **strictly `1` starter pond**) leaving clean open meadow around Town Hall.
- **Passive Wilderness Regrowth (`45m` cadence):** Every `45m` (`TREE_REGROWTH_INTERVAL_SECONDS = 2,700s`), untouched outskirts grass (`>= 4` cells from any building, path, pond, tree, or obstacle) passively spawns either a new **`SAPLING`** tree (`62%`, always starting at the smallest stage and growing `SAPLING → MATURE → ANCIENT` if left untouched) or a natural brush/stone obstacle (`38%`) while below light outskirts density caps (`3.2%` trees / `1.5%` obstacles). Filled ponds stay permanently gone and never passively respawn.

| Stage | Growth to Next | Chop Time | Pantry Ration Cost | Wood Yield |
| :--- | :-: | :-: | ---: | ---: |
| **Sapling** | `12h` (`43,200s`) | `5s` | `5 Rations` | `+6 Wood` |
| **Mature** | `36h` (`129,600s`) | `12s` | `12 Rations` | `+16 Wood` |
| **Ancient** | Terminal | `22s` | `20 Rations` | `+32 Wood` |

### 9.2 Clearable Ground Obstacles (`4` Variants)
| Variant ID | Display Name | Size (`0.5u`) | Clear Time | Pantry Ration Cost | Yield |
| :--- | :--- | :---: | :-: | ---: | ---: |
| `BRAMBLES` | **Low Brambles** | `1×1` | `4s` | `4 Rations` | `+6 Wood` |
| `DENSE_SHRUB` | **Dense Shrub** | `2×2` | `8s` | `8 Rations` | `+14 Wood` |
| `FIELD_STONE` | **Small Field Stone** | `1×1` | `5s` | `5 Rations` | `+16 Stone` |
| `MOSSY_BOULDER` | **Mossy Boulder** | `2×2` | `12s` | `14 Rations` | `+36 Stone` |

### 9.3 Seeded Procedural Natural Ponds
| Pond Size | Spawn Weight | Cell Range (`0.5u`) | Fill Time | Pantry Ration Cost | Ambient Ducks |
| :--- | :-: | :-: | :-: | ---: | :-: |
| **Small Pond** | `58%` | `18–42` | `12s` | `20 Rations` | `1` |
| **Medium Pond** | `32%` | `44–84` | `22s` | `35 Rations` | `2` |
| **Large Pond** | `10%` | `88–165` | `36s` | `55 Rations` | `3` |

### 9.4 Living Villagers, Dialogue Typewriter & Ambient Chats
- **19 Handcrafted Villager Models & Organic Daily Life:** Dedicated role models (`Mayor`, `Builder`, `Farmer`, `Lumberjack`, `Miner`, `Miller`, `Baker`, `Cook`, `Dairyman`, `Weaver`, `Sawyer`, `Stonemason`, `Rancher`, `Shepherd`, `Hauler`, plus `4` distinct Townsfolk silhouettes) commute on paths, animate multi-beat work routines, sit on benches, gather by torches at dusk, and react dynamically to cursor proximity.
- **Readable Left-to-Right Dialogue Typewriter & Storybook Fade (`src/ui/dialogueTypewriter.ts`):** When a villager speaks to the Mayor on hover/tap, the bubble reserves its final wrapped box upfront (zero jump/reflow), types out smoothly left-to-right (`32 chars/s`, `~31 ms/char` with punctuation beats, `<= 2.0s` cap), stays readable across generous sustained hover (`6.8s`) and post-hover linger (`1.8s`) windows, and exits with a gentle upward parchment drift-fade (`360ms`).
- **Varied Villager-on-Villager Conversations:** Idle villagers organically pair into `5` distinct conversation archetypes (`casual`, `lively`, `curious`, `laugh`, `quick` — capped at `<= 3` concurrent pairs with repeat-partner avoidance), exchanging alternating turns and subtle text-free `.villager-chat-cue` icon bubbles (`dots`, `question`, `exclaim`, `heart`, `music`) so the village feels alive without text clutter.

---

## 10. Always-Online Authoritative Backend Summary (`https://tf.senkrov.com`)

- **Single Live Mode & Clean-Slate v1.0 D1 Schema:** Always-online authoritative persistence on Cloudflare Workers + D1 (`trade-frontier-db`, clean-slate `migrations/0005_v1_homestead.sql`: `accounts` w/ `last_login_at`/`last_seen_at`, `sessions` w/ `last_seen_at`/`platform`/`app_version`, `login_attempts`, `towns` querying solely `th_level`, `town_snapshots` for future `v1.1+` upgrades, `pinned_mayors`, `account_stats`, `trade_offers`, `trade_settlements`, `tx_assertions`, `player_feedback`, `player_feedback_images`) + Hibernating WebSocket Durable Object `AccountEventsDO` (`TRADE_ACCEPTED`, `TOWN_UPDATED`, `ACCOUNT_DELETED`).
- **Auth & Presence:** Mayor Name (`/^[A-Za-z]{3,12}$/`, `COLLATE NOCASE UNIQUE`, preserved casing) + unrestricted Passphrase (`PBKDF2-SHA256`, `100,000` iter) + concurrent multi-device 256-bit Bearer tokens + live presence stamping on API/WS activity + 2-step `POST /api/account/delete`.
- **Background Account Statistics (`GET /api/account/stats`):** Every login, active UTC day, TH milestone (`th_milestones_json`), build/upgrade/clear/crop/livestock/workshop/fishing/foraging/trade/visit action is tracked automatically in `account_stats` in the background (player-facing Town Hall Ledger UI tab planned for a future update).
- **Authoritative Mutations & Playtest Fast-Track (`/api/town/action`, `/api/town/dev`):**
  - `GET /api/town` steps town time to server UTC without incrementing `version_seq` on passive clock ticks.
  - `POST /api/town/action` executes all **`27`** live gameplay mutations (including `MARK_JOB_ARRIVED` worker arrival synchronization) plus `6` Mayor `Nev`-gated Dev action variants on top of server-UTC `applyElapsedTrueTime`.
  - `POST /api/town/dev` (`DevTownMutationRequest`, strictly `403 DEV_FORBIDDEN` unless `isDevMayorName(account.mayorName)`) executes pure deterministic playtest presets (`src/core/devPresets.ts`: `'fresh_th1'`, `'homestead_th3'`, `'artisan_th5'`), `setTownHallLevelDev` (`1..10`), `fillActiveProducersDev` (`0..1`), `refreshTravelingMerchantDev`, timer finishes, and resource/seed/ration grants.
