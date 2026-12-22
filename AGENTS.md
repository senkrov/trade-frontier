# AGENTS.md — Trade Frontier

> **Overview:** **Trade Frontier** (`com.senkrov.tradefrontier`) is a painterly 3D isometric homestead and town-builder running on Web (`https://tf.senkrov.com`) and landscape fullscreen Android.

---

## 1. Repository & Workflow Rules

1. **Architecture Boundaries:**
   - `src/core/` is pure, deterministic, renderer-agnostic TypeScript (no imports from `three`, DOM, or Capacitor) tested via Vitest (`npm test`).
   - `src/ui/` uses modular DOM/CSS — do not introduce React, Vue, or external UI frameworks.
2. **Git & Commit Standards:**
   - Remote: `https://github.com/senkrov/trade-frontier.git` (SHA-256 object format, default branch `master`, lowercase GitHub owner `senkrov`).
   - Commit identity: `senkrov <nev@senkrov.com>` and end every commit message with `Model: <exact active model name>` trailer line(s) (e.g., `Model: Gemini Helium`).
   - Never run `git commit` or `git push` unless explicitly authorized by the user's prompt; never force-push (`--force` or `--force-with-lease`).
   - Keep secrets, `.dev.vars`, `.wrangler/`, `local.properties`, `.env*`, keystores (`*.jks`, `*.keystore`), `.tmp/`, `reference/`, `dist/`, `*.apk`, `*.aab`, and log/temp files untracked.
3. **Autonomous Mobile CI/CD & Live Ops Workflow (`docs/DEPLOYMENT.md`):**
   - **Pre-commit verification gate:** `npm test` and `npm run build` (strict client + Worker `tsc` + Vite build) must both pass with zero errors before any commit.
   - **Worker CPU invariant:** All Cloudflare Worker routes and simulation catch-up paths must stay `<10 ms` CPU on Workers Free, with `nodejs_compat` kept disabled in `wrangler.jsonc`.
   - **Phone storage constraint (`sm-s948u1`):** Never install Android SDK, NDK, or Gradle toolchains locally or build local APKs unless explicitly requested—delegate APK compilation, signing, 16 KB (`0x4000`) ELF alignment checks, and Cloudflare Worker deploys to GitHub Actions.
   - **Workflow triggers (both on `push` to `master` and `workflow_dispatch`; no manual tag push required):**
     - **`.github/workflows/deploy.yml` (`Deploy`):** Clones SHA-256 `master`, runs `npm ci`, `npm test`, and `npm run build` on Node 22, then deploys Worker + `./dist` assets to `https://tf.senkrov.com` via `cloudflare/wrangler-action@v4`.
     - **`.github/workflows/android-ci.yml` (`Android Release`):** Clones SHA-256 `master`, runs `npm ci` and `npm run cap:sync`, sets up JDK 21 + Android SDK 35, signs via repository secrets, runs `testReleaseUnitTest`, `lintRelease`, `assembleRelease`, `apksigner verify`, and `python3 tools/qa/check_elf_alignment.py`, uploads `TradeFrontier-v<version>.apk`, and creates/pushes tag `v<version>` + GitHub Release automatically whenever `v<version>` does not yet exist (`workflow_dispatch` clobbers the asset if the release already exists).
   - **Atomic release version-bump checklist (`vX.Y.Z`):** Update all three together before committing:
     1. `package.json` → `"version": "X.Y.Z"`
     2. `src/core/apiTypes.ts` → `export const TRADE_FRONTIER_VERSION = 'X.Y.Z';` (re-exported as `APP_VERSION` in `src/ui/settingsStore.ts` and shared by client UI, `X-TF-App-Version`, and `worker/src/app.ts`)
     3. `android/app/build.gradle` → increment integer `versionCode` (+1) and update `versionName "X.Y.Z"`
   - **D1 Migrations:** Apply any new idempotent `migrations/*.sql` remotely (`npx wrangler d1 execute trade-frontier-db --remote --file migrations/<file>.sql`) before pushing Worker code that depends on the schema change.
   - **End-to-end automated ship sequence (only when prompt authorizes deploying/releasing):**
     1. Review `git status --short`, stage intended files only (never blind `git add -A`), commit to `master` with `Model: <exact active model name>` trailer, and `git push origin master` (no manual tag push—`android-ci.yml` creates `v<version>`).
     2. Watch CI runs via `gh run list -R senkrov/trade-frontier --limit 4` and `gh run watch <run-id> -R senkrov/trade-frontier --exit-status` until green (inspecting `gh run view <run-id> --log-failed` immediately on any failure).
     3. Run `node tools/cf_deploy_helper.mjs smoke` against `https://tf.senkrov.com` to confirm live bundle hash parity, `/api/health` + D1 readiness, asset byte integrity, and throwaway register/delete lifecycle.
   - **Live D1 feedback & telemetry triage (read-only; source `~/.bashrc` if Cloudflare env vars are unset in a subshell; requires token `Account: D1: Read` scope):**
     - `node tools/feedback_inbox.mjs queries` — print SQL and decode helpers.
     - `npx wrangler d1 execute trade-frontier-db --remote --json --command "SELECT status, COUNT(*) AS cnt FROM player_feedback GROUP BY status;"`
     - `npx wrangler d1 execute trade-frontier-db --remote --json --command "SELECT id, mayor_name, category, message, status, app_version, has_screenshot, client_info_json, town_snapshot_json, created_at_ms FROM player_feedback ORDER BY created_at_ms DESC LIMIT 50;"`
     - Decode screenshots into `.tmp/feedback/`: `mkdir -p .tmp/feedback && npx wrangler d1 execute trade-frontier-db --remote --json --command "SELECT id, feedback_id, mime_type, width, height, size_bytes, data_base64 FROM player_feedback_images WHERE feedback_id = '<ID>';" > .tmp/feedback/raw.json && node tools/feedback_inbox.mjs decode .tmp/feedback/raw.json`

---

## 2. `v1.1.0` Baseline Architecture

| Layer | Baseline Scope | Directories |
| :--- | :--- | :--- |
| **Simulation Core (`saveVersion: 7`)** | Gold-free, XP-free, zero-buff Homestead economy (`6` decoupled Seed Pouch varieties @ `999`, `0` bag slots + `38` goods across `WOOD`/`STONE`/`GRANARY_BARN` depots and expandable `16→36`-slot RPG Bag w/ `100` bulk / `50` standard stacks); `20` buildings (`Lv.1-10` across `TH1-TH10`), `2..11`-bed `FARM_PLOT`s (`Plant All` / `Harvest All` / `Auto-Replant`), breeding-free zero-trough `4`-species livestock (`herdCount 2..8`, compact `8×8`/`10×10` pens, dual ongoing+meat yields), `7` `craftQueue` workshops w/ `standingRecipeId` Auto-Maintain (`23` recipes), `POND_MAX_FISH = 10`, Daily 3-Batch Seed Wagon + 6h Frontier Caravan Charter Orders (`charterSeals`), and `<5 ms` closed-form single-clone offline catch-up | `src/core/`, `docs/GAME_CONTENT_SPEC.md`, `tests/core/` |
| **3D Renderer, AI & Audio** | True Isometric `35.264°` WebGL2 `Auto · Eco · HD` pipeline (1-pass `R8 + DEPTH_COMPONENT24` `sampler2DShadow`, RGBA8-packed 24-ray BVH AO, `<0.01ms` `MeshTriangleBvh` picking, `AdaptiveTerrainRenderer` meadow zones, `RoadRibbonSystem` + `Tap · Paint · Erase` path brush, `357`-entry manifest w/ `90` bespoke `Lv.1-10` building GLBs, `12`-node articulated rigs, and procedural Web Audio soundscape) | `src/render/`, `src/ai/`, `src/audio/`, `tools/blender/`, `public/assets/` |
| **Cloudflare Worker, D1 & DO** | Single-origin Worker (`wrangler.jsonc`) serving SPA assets + `/api/*` + `/.well-known/assetlinks.json`, D1 (`trade-frontier-db`), `PBKDF2-SHA256` Mayor Name auth, `AccountEventsDO` WebSocket Hibernation, Mayors Directory/Pinning/Visiting, `"Looking For"` & Daily Care Packages, `TH2+` Global Barter (with partial fills & social alerts), and playtester feedback inbox (`POST /api/feedback`) | `worker/src/`, `migrations/`, `src/net/`, `tests/worker/` |
| **Android & GitHub Actions** | Landscape fullscreen Capacitor 7 app (`com.senkrov.tradefrontier`, `compileSdk 35`), `FrontierNotificationsPlugin`, App Shortcuts, `https://tf.senkrov.com` App Links & Autofill, 16 KB ELF check (`tools/qa/check_elf_alignment.py`), and SHA-256 workflows (`deploy.yml`, `android-ci.yml`) | `android/`, `.github/workflows/`, `tools/qa/` |

---

## 3. Core Invariants (Do Not Break)

1. **Dynamic Subunit Grid (`computeMapMicroBounds`):** Never hardcode map bounds (`SUBDIVISIONS_PER_PLOT = 10`, `CELL_WORLD_SIZE = 0.5`). Playable `GRASS` scales `3x3 -> 12x12` macro plots across `TH1-TH10`; `LOGGING_CAMP` and `STONE_QUARRY` stay `10x10` macro-aligned on the single outer rim (`row === 1 || col === 1` only).
2. **Gold-Free & XP-Free Homestead Economy (`docs/GAME_CONTENT_SPEC.md`):** Zero Gold, zero Mayor XP, zero temporary buffs, and zero raw weight (`wt`) strings in UI (`TownCost = { items }`). The `5x5` RPG Bag (`8 -> 25` unlocked slots across `TH1-TH10`, stack size `20`) holds Seeds (`6`) and Completed Food (`11`) only; `BARN_HAULER` skips completed food so players choose `Feed` vs `Bag`. Preserve all `0`-Rations / Full-Barn / Full-Bag anti-softlock paths.
3. **Active Check-In Production Invariant (`v1.1.2`):** Only `LOGGING_CAMP` and `STONE_QUARRY` extract continuously without player input. Every other facility requires periodic player interaction:
   - **Farm Plots:** Zero `Auto-Replant`; harvested beds always return to empty soil (`Harvest All` stays 1-tap; `Plant All` & overhead sprout bubble always open `SeedPickerModal` in "Plant All Empty Beds" mode on both mobile and desktop).
   - **Livestock Pens (Option A):** Zero auto-hauling (`depotFamilyForBuildingOutput` returns `null`). Staffed pens run exactly 1 batch cycle (`15m`/`20m`/`30m`/`30m`), deposit a generous dual/primary yield (guaranteed meat on Coop/Cow), and pause at `Ready to Collect` (`cycleSecondsElapsed = 0`) until the player collects.
   - **Workshops:** Zero infinite `standingRecipeId` auto-execution. Workshops run strictly player-queued `craftQueue` slots (`6 -> 12` slots across `Lv.1–10`) via `+1` or atomic 1-tap `Fill Queue` (`fillQueue: true`), then pause cleanly when drained.
4. **Buildings, Workshops & Cargo Conservation:** `20` buildings scale `Lv.1-10` (`<= TH level`) under `BUILDING_CAPS_BY_TH_LEVEL` with Builder-required non-producing construction and frozen upgrade buffers. Expanding `FARM_PLOT`s and Livestock Pens reserve target footprints via `effectiveBuildingFootprintLevel`. Workshops refund `100%` (unclamped) on unstarted queue slots (`index > 0`) and `0%` on the active slot (`index === 0`). Meadow moves are free, demolish refunds `50%` cumulative materials, and all `5` trip-clearing paths return hauler cargo via `returnHaulerCargoSafely`.
5. **Multiplayer, Sync & Clock:** Daily 3-Batch Traveling Cart (`Dawn -> Dusk`), `TH1+` Mayors Directory/Pinning/Read-Only Visiting/Daily Care Packages, and `TH2+` `0%`-variance Global Barter (`5` open offers, partial fills, overflow-safe seller credits). Server-authoritative `version_seq` optimistic concurrency and `300s`-slice `applyElapsedTrueTime`.
6. **Pathfinding, World Clock & Visuals (`docs/VISUAL_ARCHITECTURE.md`):** 8-way `findMicroPath` (no corner cutting, walkable gates, road speed preferences); `45m` visual-only world clock (`30m` day / `15m` night); `AssetRegistry` prioritized cold-boot preload with in-place fallback-to-GLB hot-swap; True Isometric `35.264°` painterly shading (no `#000` outlines, no `#FFF` clips, no rectangular dirt baseplates).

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
