# Trade Frontier — Deployment & Release Guide

> **Reference for local full-stack development (`:5173` + `:8787`), GitHub Actions deployments to `https://tf.senkrov.com`, remote D1 migrations, and signed Android APK releases (`com.senkrov.tradefrontier`).**

---

## 1. Local Full-Stack Development (`http://localhost:5173` + Wrangler `:8787`)

Vite (`:5173`) proxies `/api/*` to a local Wrangler Worker (`:8787`) backed by local SQLite D1 and `AccountEventsDO`:

```bash
PROJECT_CACHE_DIR="$HOME/.cache/projects/trade-frontier"
mkdir -p "$PROJECT_CACHE_DIR/wrangler-state" "$PROJECT_CACHE_DIR/empty-assets"

# 1. Initialize local D1 schema (run once or when new migrations/*.sql are added)
for sql in migrations/0005_v1_homestead.sql migrations/0006_*.sql migrations/0007_*.sql; do
  [ -f "$sql" ] && npx wrangler d1 execute trade-frontier-db --local \
    --persist-to "$PROJECT_CACHE_DIR/wrangler-state" --file "$sql"
done

# 2. Start local Worker + D1 + AccountEventsDO on :8787
npx wrangler dev --local --ip 127.0.0.1 --port 8787 \
  --infer-origin-from-routes=false \
  --assets "$PROJECT_CACHE_DIR/empty-assets" \
  --persist-to "$PROJECT_CACHE_DIR/wrangler-state"

# 3. Start Vite HMR server on :5173 (in a second terminal)
VITE_API_BASE_URL=/api npm run dev -- --port 5173
```

Verify local health: `curl -sS http://127.0.0.1:5173/api/health`.

---

## 2. Production CI/CD (GitHub Actions on `master`)

`senkrov/trade-frontier` uses a SHA-256 Git repository on branch `master`. Pushing to `master` runs two workflows:

- **`.github/workflows/deploy.yml` (`Deploy`):** Clones `master` (SHA-256), runs `npm ci`, `npm test`, and `npm run build` on Node 22, and deploys Worker + `./dist` assets to `https://tf.senkrov.com` via `cloudflare/wrangler-action@v4` (`CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`).
- **`.github/workflows/android-ci.yml` (`Android Release`):** Runs `npm ci` and `npm run cap:sync`, sets up JDK 21 and Android SDK 35, decodes the signing keystore from repository secrets (`ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`), runs `./gradlew testReleaseUnitTest`, `lintRelease`, and `assembleRelease`, verifies APK signatures (`apksigner`) and 16 KB ELF alignment (`tools/qa/check_elf_alignment.py`), uploads `TradeFrontier-v<version>.apk`, and publishes a **GitHub Release** (`v<version>`) whenever that tag does not yet exist.

### Release Checklist

Both workflows trigger on `push` to `master` and `workflow_dispatch` (no manual tag push needed—`android-ci.yml` creates and pushes `v<version>` automatically when that tag does not yet exist).

```bash
# 1. If migrations/*.sql changed, apply to remote D1 first (Section 4)
# 2. For a new version (e.g. 1.0.1), update atomically:
#    - package.json ("version")
#    - src/core/apiTypes.ts (TRADE_FRONTIER_VERSION)
#    - android/app/build.gradle (increment integer versionCode + versionName)
npm test
npm run build

# 3. Review status and stage intended files only (avoid blind git add -A)
git status --short
git add <intended files>
git commit -m "feat: summary of changes" -m "Model: <Exact Active Model Name>"
git push origin master

# 4. Watch CI runs until green (inspect failures with gh run view <run-id> --log-failed)
gh run list -R senkrov/trade-frontier --limit 4
gh run watch <run-id> -R senkrov/trade-frontier --exit-status

# 5. Verify live production parity, /api/health, asset bytes, and auth lifecycle
node tools/cf_deploy_helper.mjs smoke
```

---

## 3. Production Bindings (`wrangler.jsonc`)

| Resource | Value |
| :--- | :--- |
| **Worker** | `trade-frontier` (`worker/src/index.ts`, `workers_dev: false`) |
| **Custom Domain** | `https://tf.senkrov.com` |
| **Static Assets** | `ASSETS` (`./dist`, `single-page-application`, `run_worker_first: ["/api/*", "/.well-known/*"]`) |
| **D1 Database** | `DB` -> `trade-frontier-db` (`fb583632-97e7-4d72-b02e-ddabde328094`) |
| **Durable Object** | `ACCOUNT_EVENTS` -> `AccountEventsDO` (SQLite `v1`) |
| **App Links** | `https://tf.senkrov.com/.well-known/assetlinks.json` (`com.senkrov.tradefrontier`) |

---

## 4. Remote D1 Migrations & Feedback Triage

GitHub Actions deploys Worker code and static assets without auto-running D1 SQL migrations. Keep new SQL statements idempotent (`CREATE TABLE IF NOT EXISTS`, `CREATE INDEX IF NOT EXISTS`) and apply them before pushing dependent Worker code:

```bash
CLOUDFLARE_API_TOKEN=... npx wrangler d1 execute trade-frontier-db --remote --file migrations/<new_migration>.sql
```

To query unread in-game playtester feedback (`player_feedback`):

```bash
CLOUDFLARE_API_TOKEN=... npx wrangler d1 execute trade-frontier-db --remote \
  --command "SELECT id, mayor_name, category, message, app_version, has_screenshot, created_at_ms FROM player_feedback WHERE status = 'new' ORDER BY created_at_ms DESC LIMIT 50"
```

---

## 5. Local Opt-In Android Gradle Verification

CI compiles and signs production release APKs automatically. On storage-constrained mobile containers (`sm-s948u1`), do **not** install Android SDK, NDK, or Gradle locally—delegate APK builds, signing, and 16 KB (`0x4000`) ELF alignment checks to `.github/workflows/android-ci.yml`. On a full workstation, to verify Android unit tests and lint locally:

```bash
npm run cap:sync
cd android && ./gradlew testReleaseUnitTest lintRelease --no-watch-fs
```
