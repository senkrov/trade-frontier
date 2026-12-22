# AGENTS.md — Trade Frontier

> **Overview:** **Trade Frontier** (`com.senkrov.tradefrontier`) is a painterly 3D isometric homestead and town-builder running on Web (`https://tf.senkrov.com`) and landscape fullscreen Android.

---

## 1. Repository & Workflow Rules

1. **Architecture Boundaries:**
   - `src/core/` is pure, deterministic, renderer-agnostic TypeScript (no imports from `three`, DOM, or Capacitor) tested via Vitest (`npm test`).
   - `src/ui/` uses modular DOM/CSS — do not introduce React, Vue, or external UI frameworks.
2. **Git & Commit Standards:**
   - Remote: `https://github.com/senkrov/trade-frontier.git` (SHA-256 object format, default branch `master`).
   - Author commits as `Nev Senkrov <nev@senkrov.com>` and end every commit message with `Model: <Exact Model Name>` trailer line(s).
   - Run `npm test` and `npm run build` locally before pushing.
   - Keep secrets, `.dev.vars`, `.wrangler/`, `local.properties`, keystores (`*.jks`, `*.keystore`), `.tmp/`, `reference/`, and `*.apk` untracked.
3. **CI/CD & Releases (`docs/DEPLOYMENT.md`):**
   - **Web (`https://tf.senkrov.com`):** Pushing `master` triggers `.github/workflows/deploy.yml` (`npm ci` -> `npm test` -> `npm run build` -> `cloudflare/wrangler-action@v4`).
   - **Android (`TradeFrontier-v<version>.apk`):** Pushing `master` triggers `.github/workflows/android-ci.yml` (`npm run cap:sync` -> `testReleaseUnitTest` -> `lintRelease` -> signed `assembleRelease` -> `apksigner verify` -> 16 KB ELF alignment check -> artifact upload, plus automatic GitHub Release creation on new `v<version>` tags). Do not build local APKs unless requested.
   - **Version Bumps:** Update `"version"` in `package.json`, `TRADE_FRONTIER_VERSION` in `src/core/`, and both `versionCode` (increment integer) and `versionName` in `android/app/build.gradle`.
   - **D1 Migrations:** Apply any new idempotent `migrations/*.sql` remotely (`npx wrangler d1 execute trade-frontier-db --remote --file migrations/<file>.sql`) before pushing Worker code that depends on the schema change.

---

## 2. `v1.0.0` Baseline Architecture

| Layer | Baseline Scope | Directories |
| :--- | :--- | :--- |
| **Simulation Core (`saveVersion: 5`)** | Gold-free, XP-free, zero-buff Homestead economy (`6` seeds + `39` goods across `WOOD`/`STONE`/`GRANARY_BARN` depots and expandable `5x5` RPG Bag); `19` buildings (`Lv.1-10` across `TH1-TH10`), `2..11`-bed `FARM_PLOT`s, `4`-species livestock, `7` `craftQueue` workshops (`25` recipes), population-scaled number-free Town Hunger, full-bag + seed `BARN_HAULER`, Daily 3-Batch Traveling Cart, and `300s`-slice offline catch-up | `src/core/`, `docs/GAME_CONTENT_SPEC.md`, `tests/core/` |
| **3D Renderer, AI & Audio** | True Isometric `35.264°` WebGL2 `Auto · Eco · HD` pipeline (1-pass `R8 + DEPTH_COMPONENT24` `sampler2DShadow`, RGBA8-packed 24-ray BVH AO, `<0.01ms` `MeshTriangleBvh` picking, `AdaptiveTerrainRenderer` meadow zones, `RoadRibbonSystem` + `Tap · Paint · Erase` path brush, `357`-entry manifest w/ `90` bespoke `Lv.1-10` building GLBs, `12`-node articulated rigs, and procedural Web Audio soundscape) | `src/render/`, `src/ai/`, `src/audio/`, `tools/blender/`, `public/assets/` |
| **Cloudflare Worker, D1 & DO** | Single-origin Worker (`wrangler.jsonc`) serving SPA assets + `/api/*` + `/.well-known/assetlinks.json`, D1 (`trade-frontier-db`), `PBKDF2-SHA256` Mayor Name auth, `AccountEventsDO` WebSocket Hibernation, Mayors Directory/Pinning/Visiting, `"Looking For"` & Daily Care Packages, `TH2+` Global Barter (with partial fills & social alerts), and playtester feedback inbox (`POST /api/feedback`) | `worker/src/`, `migrations/`, `src/net/`, `tests/worker/` |
| **Android & GitHub Actions** | Landscape fullscreen Capacitor 7 app (`com.senkrov.tradefrontier`, `compileSdk 35`), `FrontierNotificationsPlugin`, App Shortcuts, `https://tf.senkrov.com` App Links & Autofill, 16 KB ELF check (`tools/qa/check_elf_alignment.py`), and SHA-256 workflows (`deploy.yml`, `android-ci.yml`) | `android/`, `.github/workflows/`, `tools/qa/` |

---

## 3. Core Invariants (Do Not Break)

1. **Dynamic Subunit Grid (`computeMapMicroBounds`):** Never hardcode map bounds (`SUBDIVISIONS_PER_PLOT = 10`, `CELL_WORLD_SIZE = 0.5`). Playable `GRASS` scales `3x3 -> 12x12` macro plots across `TH1-TH10`; `LOGGING_CAMP` and `STONE_QUARRY` stay `10x10` macro-aligned on the single outer rim (`row === 1 || col === 1` only).
2. **Gold-Free & XP-Free Homestead Economy (`docs/GAME_CONTENT_SPEC.md`):** Zero Gold, zero Mayor XP, zero temporary buffs, and zero raw weight (`wt`) strings in UI (`TownCost = { items }`). The `5x5` RPG Bag (`8 -> 25` unlocked slots across `TH1-TH10`, stack size `20`) holds Seeds (`6`) and Completed Food (`11`) only; `BARN_HAULER` skips completed food so players choose `Feed` vs `Bag`. Preserve all `0`-Rations / Full-Barn / Full-Bag anti-softlock paths.
3. **Buildings, Workshops & Cargo Conservation:** `19` buildings scale `Lv.1-10` (`<= TH level`) under `BUILDING_CAPS_BY_TH_LEVEL` with Builder-required non-producing construction and frozen upgrade buffers. Expanding `FARM_PLOT`s and Livestock Pens reserve target footprints via `effectiveBuildingFootprintLevel`. Workshops refund `100%` (unclamped) on unstarted queue slots (`index > 0`) and `0%` on the active slot (`index === 0`). Meadow moves are free, demolish refunds `50%` cumulative materials, and all `5` trip-clearing paths return hauler cargo via `returnHaulerCargoSafely`.
4. **Multiplayer, Sync & Clock:** Daily 3-Batch Traveling Cart (`Dawn -> Dusk`), `TH1+` Mayors Directory/Pinning/Read-Only Visiting/Daily Care Packages, and `TH2+` `0%`-variance Global Barter (`5` open offers, partial fills, overflow-safe seller credits). Server-authoritative `version_seq` optimistic concurrency and `300s`-slice `applyElapsedTrueTime`.
5. **Pathfinding, World Clock & Visuals (`docs/VISUAL_ARCHITECTURE.md`):** 8-way `findMicroPath` (no corner cutting, walkable gates, road speed preferences); `45m` visual-only world clock (`30m` day / `15m` night); `AssetRegistry` prioritized cold-boot preload with in-place fallback-to-GLB hot-swap; True Isometric `35.264°` painterly shading (no `#000` outlines, no `#FFF` clips, no rectangular dirt baseplates).

---

## 4. Verification & Operations Commands

```bash
npm test                                               # Vitest suite (45 files / 350 tests)
npm run typecheck                                      # Client + Worker TypeScript check
npm run build                                          # Typecheck + Vite production bundle -> dist/
npm run cap:sync                                       # Build web bundle and sync into android/
node tools/cf_deploy_helper.mjs smoke                  # Verify live https://tf.senkrov.com health, assets & auth lifecycle
python3 tools/qa/check_elf_alignment.py <apk>          # Verify 16 KB (0x4000) ELF PT_LOAD alignment
python3 tools/qa/cdp_capture.py --out .tmp/qa --all-viewports  # Headless Chromium WebGL2 QA
node tools/feedback_inbox.mjs queries                  # Print SQL/decode helpers for D1 player_feedback triage
```
