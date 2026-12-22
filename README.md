# Trade Frontier

Painterly 3D isometric homestead & town-builder uniting *Trade Nations*' colorful readability with cozy storybook craftsmanship.

- **Version:** `v1.0.0`
- **Live Web App:** `https://tf.senkrov.com`
- **Repository:** `https://github.com/senkrov/trade-frontier`
- **Platforms:** Landscape fullscreen Android (`com.senkrov.tradefrontier`) & desktop/mobile web browsers
- **Stack:** TypeScript, Vite, Three.js (WebGL2), modular DOM/CSS UI, procedural Web Audio, Cloudflare Workers + D1 + Durable Objects (`AccountEventsDO`), Capacitor 7 Android, Vitest, SHA-256 GitHub Actions CI/CD, and headless Blender `4.3.2` `.glb` assets

## Documentation

- [AGENTS.md](AGENTS.md) — Repository rules, `v1.0.0` baseline architecture, core invariants, and verification commands
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — Technical architecture & module map
- [docs/GAME_CONTENT_SPEC.md](docs/GAME_CONTENT_SPEC.md) — Economy, buildings, recipes, livestock, Traveling Cart, and multiplayer rules
- [docs/VISUAL_ARCHITECTURE.md](docs/VISUAL_ARCHITECTURE.md) — Painterly WebGL2 rendering pipeline & 3D asset architecture
- [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) — Local full-stack dev, GitHub Actions Cloudflare & Android release pipeline, and D1 migrations

## Quick Start

```bash
npm ci
npm test
npm run build
npm run dev
npm run cap:sync
```
