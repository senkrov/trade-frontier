# Trade Frontier — Master Visual, Shader & 3D Asset Architecture (`v1.0.0`)

> **Visual North Star (Vibrant *Trade Nations* Pop + *Quack* Craft):** Unite *Trade Nations*' bright, colorful, immediately readable progression with *Quack*'s cozy storybook craftsmanship inside a **Native Hi-Res Painterly 3D isometric renderer** (`Auto · Eco · HD` unified 1-pass `sampler2DShadow` pipeline). Sunlit spring-meadow grass (`#5da649` / `#3d7d3b`), clear cerulean ponds (`#46b2c8` → `#267da1`), bright overlapping leafy woodland trees (`#92d44e` → `#469447` → `#27593e`), a **surrounded 4-biome frontier** veiled by zero-geometry GPU atmospheric mist, **`252` handcrafted GLBs (`154` `.webp` UI thumbnails)** across all `19` buildings (`t1..t5`), `19` villager models, `4` livestock species, `6` multi-stage crops, and polished web-first carved-timber & brass UI panels.

---

## 1. Camera, Projection & Unified `Auto · Eco · HD` Pipeline (`v1.0.0`)

### 1.1 True Isometric Orthographic Camera (`35.264°` Pitch, Zero Rotation)
- **Projection:** `THREE.OrthographicCamera` with locked **Azimuth = `45.0°`** and **Elevation = `arctan(1 / √2) ≈ 35.26439°`**.
- **World-to-Camera Vector:** For any look-at target `(tx, ty, tz)` in Three.js world space (`+X` = South-East `microCol * 0.5`, `+Z` = South-West `microRow * 0.5`, `+Y` = Up), the camera sits at `(tx + d, ty + d, tz + d)`.
- **Screen Tile Ratio:** Every `1 × 1` subunit (`0.5u × 0.5u`, `SUBDIVISIONS_PER_PLOT = 10`, `PLOT_WORLD_SIZE = 5.0`) and `2 × 2` (`1.0u × 1.0u`) tile projects to an exact **`√3 : 1` (`1.732 : 1`)** screen diamond (`±30.0°` ground axes).
- **Controls:** Smooth 1:1 pointer/touch pan (with exponential inertia & smoothed two-finger trackpad pan via `TrackpadPanSmoother`) + midpoint-anchored pinch/wheel zoom up to `30×` hero zoom **only** (strictly zero yaw/pitch rotation), plus real-time desktop cursor-following placement & move ghost preview.

### 1.2 Zero-Flicker Unified `sampler2DShadow` `Auto · Eco · HD` Pipeline (`renderPipeline.ts`)
- **Single 1-Pass Hardware `sampler2DShadow` Depth Pass (`R8 + DEPTH_COMPONENT24`, `LessEqualCompare`, `LinearFilter`):** Renders a clean `LOAD_OP_CLEAR` shadow pass with 3-axis light-texel-snapped, ray-locked frustum bounds (`LightingSystem`), upwind caster shift, explicit `TEXTURE0..5` unbinding to eliminate sampler feedback hazards, per-vertex `aMaterialProps.zw` wind parity across consolidated VBOs, and `FrontSide` shadow casting (skipping the shadow pass automatically when `uShadowStrength <= 0.001` during twilight transitions).
- **`Eco` Mode:** Sharp **`<= 1.75` DPR** ceiling paired with **`2048²` 1-tap hardware `sampler2DShadow`**, `RGBA8` MSAA targets, and drift-free 60 FPS pacing for mobile and software/integrated GPUs.
- **`HD` Mode:** Full native DPR (`<= 2.25`), `RGBA8` 4× hardware MSAA scene target, **`4096²` 5-tap RGSS hardware `sampler2DShadow`**, and Quarter-Res Dual-Kawase HDR dusk/night bloom.
- **`Auto` Mode:** Closed-loop `AutoQualityController` (`qualityController.ts`) balancing frame pacing automatically between `Eco` and `HD`, with weak/software GPU auto-detection and `webglcontextlost`/`restored` recovery.
- **Spatial Chunking & Mist Culling:** `24u × 24u` spatial chunking + mist-occlusion pruning (`mist >= 0.985` skipped on CPU, fragment early-out at `>= 0.992`).

---

## 2. Quantitative Color Physics & Studio Painterly Shading (`quackShader.ts`)

### 2.1 Strict Luminance Window: Zero `#000000`, Zero `#FFFFFF`
No 3D pixel clips to pure black or pure white:
- **Scene Floor:** `#121617` (deep obsidian-pine shadow floor) and `#1A241E` (deepest tree/cliff occlusion).
- **Scene Ceiling:** `#EDD5B2` (warm honey-parchment lantern/hearth core). Glowing night windows read luminous through warm/cool hue contrast against `#212D38` night slate rather than white clipping.

### 2.2 Master Sampled HEX Palettes

| Palette Group | Deep / Shadow | Midtone | Sunlit / Highlight | Accent / Notes |
| :--- | :---: | :---: | :---: | :--- |
| **Meadow Grass** | `#3D7D3B` / `#253324` | `#5DA649` | `#8F9D61` / `#A0AE71` | **Shadows shift `+40°` cooler** into pine-emerald (never olive-khaki) |
| **Grass Tufts & Bushes** | `#1F331D` | `#3B522B` / `#516539` | `#7C944E` | Blades darker than ground, `0%` specular |
| **Wildflowers & Berries** | `#4A5E38` (stems) | `#D98B6C` (coral) | `#E2BE6B` (buttercup) | `#7A72A6` (lavender), `#B84A39` (crimson berries) |
| **Oak (`OAK`)** | `#1E302F` / `#27593E` | `#469447` | `#7B9452` / `#92D44E` | Furrowed bark `#382922` → `#523B2F` with flared roots |
| **Pine (`PINE`)** | `#162626` / `#213B34` | `#355643` | `#4F7552` / `#729463` | Tiered evergreen bough skirts; dark cinnamon-umber trunk |
| **Birch (`BIRCH`)** | `#263824` / `#415931` | `#6B8542` | `#96AD58` / `#B8C773` | Cream-white bark `#C9C2B4` with `#332E2B` lenticels |
| **Pond & Sea Water** | `#267DA1` / `#405E5A` | `#46B2C8` / `#64B0A2` | `#94C9BE` (glint/wake) | `#5C633C` lily pads; `#D47A72` lotus; shoreward SE surf |
| **Sedimentary Rocks** | `#253335` | `#46584D` / `#5A6366` | `#7C8784` | Vertical-cleavage slate slabs with `#6D8549` moss caps |
| **Roof Materials** | `#4A3028` / `#212729` | `#6F392F` / `#2F3F45` | `#9C4C39` / `#455861` | Red-terracotta (Town Hall civic landmark), honey thatch, cedar, blue-grey slate |
| **Timber, Plaster & Brick** | `#241B17` / `#5E3819` | `#3B2A21` / `#C1B5A7` | `#916244` / `#DDD4C5` | Proud dark-oak posts, cream lime-plaster, warm brick ovens |
| **Dusk & Night Glow** | `#212D38` (moon sky) | `#CBA062` (pool) | `#DDBE85` / `#EDD5B2` | Warm `normD^1.5` town lantern pools (`MAX_LANTERN_LIGHTS = 64`) |

### 2.3 Continuous Painterly `N·L`, Offline 24-Ray BVH `_AO` & Living Atmosphere
- **Packed 24-Ray Fibonacci BVHTree Cavity AO:** Baked offline in Blender (`tools/blender/kit.py`) and folded into normalized RGBA8 `COLOR_0.a` (read by `assetRegistry.ts`), giving crisp architectural crevices with zero runtime screen-space AO shimmer.
- **Hue-Preserving AgX Highlight Shoulder & Emissive Flames:** Smooth directional/hemisphere shading with animated `emissive_flame` torches/hearths and 64-lantern screen-rectangle-culled dusk/night point lights (`Street Lamp 7.8u`, `Torch 5.8u`, `Hearth 5.4u`, `Window 4.3u`).
- **Living-World Atmospheric Layers (Zero Extra Draw Calls):** Soft NW→SE drifting daytime cloud shadows (`quackShader.ts`, `pondWater.ts`), pooled dusk/night fireflies near ponds & meadows (`vfxSystem.ts`), subtle shoreward-rolling SE coastline surf & damp-sand waterline (`pondWater.ts`, `islandBuilder.ts`), diagonal wind sway, and instanced drifting canopy leaves.

---

## 3. Surrounded 4-Biome World, Foliage & Wildlife

Derived dynamically from `computeMapMicroBounds(state)` (`3×3` at TH1 → `12×12` at TH10 macro grass + single `NE/NW` Forest/Rock rim):
1. **`NW / NE` Mountain Forest & Granite Cliffs:** Single playable `Forest`/`Rock` rim (`row === 1 || col === 1`) backed seamlessly by a dense `~1.75u`-spaced old-growth northern forest belt and mossy granite cliffs fading smoothly into GPU atmospheric mist. West Rim (`col === 1 && row > 1`) extractors auto-rotate `+90°` (`+Math.PI * 0.5`) to face `+X` into the sunlit meadow.
2. **`Center` Sunlit Meadow:** Vibrant spring meadow with **rustic wooden survey stakes & stone cairns** clearly marking the active `SE/SW` clearing border as the town expands (`TH1 → TH10`), plus seamless `RoadRibbonSystem` paving under operational Town Halls (`DIRT_PATH` `Lv.1–5`, continuous Voronoi `COBBLE_PATH` `Lv.6–10`).
3. **`SE` Rocky Seaside & Cerulean Channel:** Meadow transitions organically to rocky seaside bluffs, shoreward-rolling surf, a cerulean sea channel, and a distant offshore landmass teaser.
4. **`SW` Terracotta Canyon & Ochre Foothills:** Warm terracotta canyon walls and ochre sandstone foothills.
5. **Zero-Geometry Atmospheric Shader Mist:** Pure GPU fragment mist fade (`uFogBounds`, `uFogColor`, `uFogParams` across `QuackShader`, `PondWater`/`SeaWater`, and Layer-0 `AtmosphericMistBackdrop`) veiling locked territory and deep forest, adapting to Dawn/Day/Dusk/Night sky colors and peeling back automatically on Town Hall upgrades.
6. **Wilderness, Ponds & Fauna:** `2×2` woodland trees (`OAK`, `PINE`, `BIRCH` × `SAPLING/MATURE/ANCIENT`), `1×1`/`2×2` brush & boulder obstacles, seeded organic-Fourier ponds with swimming Ducks + wakes, soaring/foraging Songbirds, Woodland Deer, Meadow Rabbits, and `4` animated pasture Livestock species (`Chicken/Chick`, `Sheep/Lamb`, `Cow/Calf`, `Pig/Piglet`).

---

## 4. `v1.0.0` 252-Model 3D Asset Suite, Villagers & Living Chat Presentation

### 4.1 Complete Asset Library (`252` GLBs · `39.47 MB` · `154` `.webp` Thumbnails)
**Universal Rule:** **ZERO rectangular dirt/grass baseplates, ZERO swampy roofs, ZERO stuck fallback boxes.**
- **19 Functional Buildings × 5 Standalone Tiers (`t1..t5`):** Re-indexed cleanly via `buildingTierForLevel(level)` (`T1 = Lv.1` pioneer camps/tents/open firepits → `T2 = Lv.2–3` notched-log & thatch → `T3 = Lv.4–5` cedar half-timber → `T4 = Lv.6–7` limestone guild → `T5 = Lv.8–10` masterwork village estates). Includes:
  - Expanding open-air **`FARM_PLOT`** (`BedSlot_1..6` binding live 3-stage `crop_<crop>_s1..3` across all `6` crops: Wheat, Carrot, Potato, Corn, Cabbage, Pumpkin).
  - Open-air **`CHICKEN_COOP`**, **`SHEEP_PASTURE`**, **`COW_PASTURE`**, **`PIG_PEN`** with live `Trough_Feed_1..3` fill visuals and animated adult/baby herds.
  - 100% open-sky *Trade Nations* Stockpiles (`WOOD_STORAGE`, `STONE_STORAGE`, `GRANARY_BARN`) and massive animated open-pit **`STONE_QUARRY`** (`Quarry_CranePivot/HoistCable/HoistRock/WorkStone`) + animated **`WINDMILL`** (`Windmill_Sails`) and **`SAWMILL`** (`Sawmill_Wheel/Saw/Blade/Carriage`, halting completely when idle/unstaffed/full/hungry).
  - Cozy specialized workshops (`BAKERY`, `SMOKEHOUSE`, `DAIRY`, `LOOM`, `STONEMASON`) with canonical `Stock_Primary/Secondary_1..4` piles.
- **19-Model Handcrafted Villager Suite & Articulated Rigs (`poseBlender.ts`):**
  - Dedicated 12-node zero-rest-rotation rigs (`Hips`, `Forearm`, `Shin`, `Tool_Socket`, `Carry_Socket`) for `villager_mayor`, `villager_builder`, `villager_idle`, `villager_townsfolk_b..d`, `villager_farmer`, `villager_lumberjack`, `villager_miner`, `villager_hauler`, `villager_baker`, `villager_shepherd`, `villager_sawyer`, `villager_stonemason`, `villager_miller`, `villager_cook`, `villager_dairyman`, `villager_weaver`, and `villager_rancher`.
  - Swappable tools (`tool_axe`, `tool_pickaxe`, `tool_shovel`, `tool_watering_can`, `tool_fishing_rod`, `tool_hammer`) and canonical `carry_*` goods matching building stockpile props 1:1.
- **Daily Traveling Cart & Active-Play Props:** Striped-awning `merchant_wagon.glb` (animated roll-in/roll-out at SE/SW South Gate), `forage_berries`, `forage_branch`, `forage_pebbles`, `prop_fishing_bobber`, scaffolds (`scaffold_3x3..7x7`), and `11` subunit paths/borders/gates/lighting/benches.
- **Prioritized Cold-Boot & Zero-Teleport Fallback Hot-Swap:** `BOOT_ESSENTIAL_MODEL_IDS` prioritizes all `19` villagers, `merchant_wagon`, and `forage_*` first; any entity spawned before its `.glb` finishes streaming swaps seamlessly in-place with zero teleport.

### 4.2 Living Villager Conversations & Dialogue Typewriter
- **Readable Left-to-Right Dialogue Typewriter & Storybook Exit (`src/ui/dialogueTypewriter.ts`):** Cursor-hover/tap villager speech bubbles pre-measure their full wrapped dimensions using inline `.vdlg-typed` + transparent `.vdlg-untyped` spans so text types comfortably left-to-right (`32 chars/s` with punctuation pauses, `<= 2.0s` cap) with zero bubble resize jitter, lingers warmly (`1.8s` post-hover / `6.8s` sustained hover), and gently drifts upward while fading (`@keyframes vdlg-exit`, `360ms`) instead of vanishing abruptly.
- **5-Archetype Villager-on-Villager Chats & Text-Free Cues (`src/ai/villagerSystem.ts`):** Idle villagers organically pair into `casual`, `lively`, `curious`, `laugh`, and `quick` conversations (capped at `<= 3` concurrent pairs with `lastChatPartnerId` repeat avoidance), alternating turns with subtle text-free `.villager-chat-cue` bubbles (`dots`, `question`, `exclaim`, `heart`, `music`) so ambient town life reads effortlessly without text clutter.

---

## 5. 45-Minute Day/Night Lighting, Spatial Audio & Web-First UI System

### 5.1 45-Minute Day/Night Lighting Curve (`30m Day / 15m Night`)
Driven continuously by `evaluateWorldClock(state.worldClockSeconds, state.dayNumber)`:

| Phase | Clock Window | Sun / Moon Key | Sky / Ground Hemi | Atmosphere & Artificial Lights (`artificialLightFactor`) |
| :--- | :--- | :--- | :--- | :--- |
| **Dawn** | `0s .. 120s` | `#E49B68` (`0.3 → 1.25`) | `#7A8FA8` / `#354839` | Rosy-gold low sun; windows & lanterns smoothly extinguish (`1 → 0`). |
| **Day** | `120s .. 1680s` | `#FFF3D6` (`1.30`) | `#9CC0B8` / `#374D3A` | Crisp sunlit meadow; `+40°` cool emerald shadows; drifting cloud shadows. |
| **Dusk** | `1680s .. 1800s` | `#DF844E` (`1.25 → 0.22`) | `#5E546E` / `#2E3A33` | Warm golden-hour; honey-amber windows & lanterns ignite (`0 → 1`); dusk fireflies awaken. |
| **Night** | `1800s .. 2700s` | `#6C8CB5` (`0.42` moon) | `#283A4A` / `#1B2826` | Cool slate-blue moonlight keeps entire frontier legible; luminous `#DDBE85` windows & warm `#CBA062` lantern pools + Quarter-Res Dual-Kawase HDR bloom. |

### 5.2 Procedural Web Audio (`src/audio/`)
- Zero-dependency Web Audio synthesizer (`PastoralMusicEngine` in `D Major` day / `D Dorian` night, `AmbientNatureEngine` with biome-aware SE surf / SW canyon breeze / NW-NE forest songbirds / pond shimmer / Dusk-Night crickets, and spatially panned work foley in `SfxSynth`), wired to stepped **`0..100%` (`20%` increments)** `Sound` & `Music` controls in Settings.

### 5.3 Web-First Carved-Timber & Brass UI System (`src/ui/`, `src/style.css`)
- **Theme:** Deep woodland slate surfaces (`#16211c`) trimmed with brushed antique brass borders, self-hosted `Fraunces` display typography on headers/titles, and crisp tabular numerals.
- **Wide 2-Column Desktop Split Panels (`.panel-wide-split`, `640×420`):** Used across **Settings**, **Farm Plot**, **Livestock Pens**, and **Workshops** so status/controls stay anchored left while beds, herds, or scrollable recipe lists breathe cleanly on the right — paired with dedicated **Town Stockpile** (`#modal-barn`), **Seed Picker**, **Upgrade**, **`5×5` RPG Inventory** (`#modal-inventory`), and **Mayors & Barter** (`#modal-exchange`, showing live green `Online` / `Last seen` badges and golden Pin toggles) modals.
- **Dynamic Scroll Edge Fades (`src/ui/scrollCue.ts`):** Soft mask fades (`scroll-fade-y` / `scroll-fade-x`) automatically signal off-screen content in horizontal Build Drawers and vertical recipe/stockpile/mayors lists without bulky scrollbar chrome.
- **Clean World Indicators:** Unified carved-timber & brass plaques for ready outputs, unassigned slots, construction/clearing progress bars, and resource popups, with clean 3D outline-only hover (`0` floating hover tooltip pills) and terrain-contoured selection rings.
