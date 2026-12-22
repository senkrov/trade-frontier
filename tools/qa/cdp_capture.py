#!/usr/bin/env python3
"""
Trade Frontier v1.0 (Gold-Free `saveVersion: 5`) — Zero-Backdoor Headless Chromium WebGL2 QA

Drives headless Chromium over raw Chrome DevTools Protocol WebSockets with CDP
`Fetch.enable` interception for `https://tf.senkrov.com/api/*` so ZERO dev
backdoors or `?demo=1` hooks are ever needed in `src/` or `worker/`.

Verifies the complete Gold-Free v1.0 Homestead Economy & Interactivity experience on a
deterministic Mayor Lv.28 / TH7 (`saveVersion: 5`) town generated directly from pure `src/core/`:
  1. Unauthenticated Auth screen (bundled FrauncesDisplay font, `>= 44px` touch
     targets, clean Log In / Create Town tabs).
  2. `v1_01_town_hud.png` — Top-left vertical stack (`#hud-top-left`) with Mayor Level
     (`#hud-mayor`) on top and Villagers (`#hud-villagers`) directly underneath; top-right
     Traveling Cart (`#btn-hud-cart`), Inventory (`#btn-hud-inventory`), Friends & Barter,
     Feedback, Dev (`Nev`), Settings; classic Bottom Resource Bar (`Wood`, `Stone`, `Wheat`,
     `Food`, `Barn`) + `Build` FAB with ZERO Gold, ZERO `wt` weight math strings, and ZERO
     legacy Market modal/dock!
  3. `v1_02_pantry_popover.png` — Mayor Level Next Unlocks preview, Wheat popover (`"Visit Cart"`
     single-line non-wrapping button `height <= 46px`), Barn `[data-res="barn"]` Town Stockpile
     popover (staying out of `#modal-inventory`), and Town Pantry 1-Tap Quick Stock popover
     (all with zero `wt` weight strings).
  4. `v1_03_build_drawer.png` — Build Drawer `Farms & Pens` tab with real `.webp` thumbs,
     pure material costs (zero Gold, zero `wt` strings), and `#hud-top-left` hidden on Mobile
     Landscape (`915x412`) so there is zero overlap with `#hud-villagers`.
  5. `v1_04_inventory_modal.png` — Expandable RPG Slot Grid Inventory (`#modal-inventory`:
     `20` `.rpg-slot` cells in `.rpg-grid` = `12` unlocked `.is-filled` + `.is-empty` slots and
     `8` `.is-locked` `Lv.30`/`Lv.40`/`Lv.50` checkpoint slots at Mayor Lv.28; ZERO `.ex-tab`
     tabs, ZERO non-seed/non-food items, ZERO `wt` strings, ZERO Direct Sell / Gold UI, and
     `.rpg-detail` `[data-invact="stock"]` `Feed` + `[data-act="compost-item"]` /
     `[data-act="discard-seed"]` `Discard`).
  6. `v1_05_traveling_cart.png` — Unified single-view Daily 3-Batch (`MAX_MERCHANT_BATCHES_PER_DAY = 3`)
     Traveling Cart inspector opened via `#btn-hud-cart` (zero `.insp-tabs`, zero `wt` / `+XP`
     tags): verifies 3 trades including Slot 0 Seed bundle, clicks 1st trade, asserts slot grays
     out (`.is-claimed`) while the other 2 remain untouched, then completes 2nd & 3rd trades and
     verifies clean refresh from batch 0 -> batch 1.
  7. `v1_06_barter_modal.png` — Friends & Barter modal (`Friends`, `Global Barter`, `Post Barter`)
     + Feedback modal `.insp-x` close button size check (`width >= 40px`, `height >= 40px`).
  8. `v1_07_farm_inspector.png` — Unified single-view Farm Plot Lv.3 inspector (zero `.insp-tabs`,
     zero `wt` strings, `[data-act="uproot-bed"]` on growing beds, `Plant All`
     `[data-act="plant-all-empty"]` + live click test + Output Crate collection).
  9. `v1_08_livestock_inspector.png` — Unified single-view Sheep Pasture inspector (zero
     `.insp-tabs`, zero `wt` strings, zero-Gold `Add` + `Rehome` + `Breed`).
 10. `v1_09_bakery_inspector.png` — Unified single-view Bakery inspector (zero `.insp-tabs`,
     zero `wt` strings, `[data-act="queue-craft"]` recipes + Output Crate showing BOTH `Feed`
     direct-to-Pantry and `Bag` RPG Inventory buttons).
 11. Strict audit: 0 uncaught JS exceptions, 0 console errors, 0 WebGL warnings/errors,
     0 HTTP 404s, zero `wt` weight math strings, and zero-buffs copy invariant.

Usage:
    python3 tools/qa/cdp_capture.py --out .tmp/qa_v1 --all-viewports
    python3 tools/qa/cdp_capture.py --url http://127.0.0.1:4177/ --out .tmp/qa_v1 --width 915 --height 412
"""

from __future__ import annotations

import argparse
import base64
import copy
import json
import os
import random
import shutil
import socket
import struct
import subprocess
import sys
import tempfile
import time
import urllib.parse
import urllib.request
from typing import Any, Callable


REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))

MAX_MERCHANT_BATCHES_PER_DAY = 3

EDIBLE_RATIONS: dict[str, int] = {
    "CHEESE": 145,
    "BREAD": 55,
    "CORNBREAD": 145,
    "CARROT_CAKE": 260,
    "PUMPKIN_PIE": 625,
    "GRAND_FEAST": 1600,
    "SMOKED_FISH": 95,
    "ROAST_CHICKEN": 210,
    "BEEF_STEW": 450,
    "SMOKED_HAM": 680,
    "HEARTY_POT_PIE": 560,
}

SEED_GROW_SECONDS: dict[str, int] = {
    "SEED_WHEAT": 180,
    "SEED_CARROT": 420,
    "SEED_CORN": 1080,
    "SEED_POTATO": 2400,
    "SEED_CABBAGE": 4500,
    "SEED_PUMPKIN": 10800,
}


def build_v1_fixtures() -> dict[str, Any]:
    """Generate authentic Gold-Free `saveVersion: 5` pure Town Hall Lv.7 (`TH7`) fixtures from `src/core/`."""
    os.makedirs(os.path.join(REPO_ROOT, ".tmp"), exist_ok=True)
    bundle_path = os.path.join(REPO_ROOT, ".tmp", f"qa_v1_core_{os.getpid()}.mjs")
    esbuild_bin = os.path.join(REPO_ROOT, "node_modules", "esbuild", "bin", "esbuild")
    if not os.path.exists(esbuild_bin):
        esbuild_bin = os.path.join(REPO_ROOT, "node_modules", ".bin", "esbuild")
    subprocess.run(
        [
            esbuild_bin,
            os.path.join(REPO_ROOT, "src", "core", "index.ts"),
            "--bundle",
            "--format=esm",
            "--platform=node",
            f"--outfile={bundle_path}",
        ],
        check=True,
        cwd=REPO_ROOT,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.PIPE,
    )

    gen_script = f"""
import * as core from {json.dumps(bundle_path)};

const nowMs = Date.now();
const fourteenDaysAgo = nowMs - 14 * 24 * 3600 * 1000;

let state = core.generateInitialTownState({{
  worldSeed: 202610,
  populateWilderness: true,
  initialTrueTimestampMillis: nowMs,
  clockSource: 'Server Clock',
  isNtpSynced: true,
}});

// Ample pure-material build budget while constructing the showcase homestead (zero Gold, pure TH progression!)
state = {{
  ...state,
  pantryRations: 460,
  inventory: {{
    WOOD: 80000,
    STONE: 80000,
    MILLED_LUMBER: 20000,
    CUT_STONE: 20000,
    WOVEN_CLOTH: 8000,
    WOOL: 500,
    WOOD_CRATE: 500,
    TIMBER_CHAIR: 500,
    WAGON_WHEEL: 500,
    MILLSTONE: 500,
    GARDEN_STATUE: 500,
    WOOL_SWEATER: 500,
    FRONTIER_CLOAK: 500,
    WHEAT: 2000,
    CARROT: 500,
    CORN: 500,
    POTATO: 500,
    CABBAGE: 500,
    FLOUR: 500,
    ANIMAL_FEED: 500,
  }},
  seedPouch: {{
    SEED_WHEAT: 14,
    SEED_CARROT: 9,
    SEED_CORN: 6,
    SEED_POTATO: 5,
    SEED_CABBAGE: 4,
  }},
}};

const fin = (s) => {{
  const r = core.applyDevFinishTimers(s, 'BUILDS');
  return r.ok ? r.newState : s;
}};

const placeAny = (type, rStart, cStart) => {{
  for (let r = rStart; r <= 90; r += 2) {{
    for (let c = cStart; c <= 90; c += 2) {{
      const res = core.confirmBuildPlacement(state, type, r, c);
      if (res.ok) {{
        state = fin(res.newState);
        return true;
      }}
    }}
  }}
  return false;
}};

// Upgrade to TH7 with Cottages supporting full town population (unlocks ALL 4 livestock pens + all 7 workshops!)
for (let i = 0; i < 4; i++) placeAny('COTTAGE', 20, 20);
for (let lv = 1; lv < 7; lv++) {{
  for (const t of state.tiles) {{
    if (t.building?.type === 'COTTAGE' && t.building.level < lv) {{
      const u = core.upgradeBuilding(state, t.row, t.col);
      if (u.ok) state = fin(u.newState);
    }}
  }}
  const up = core.upgradeBuilding(state, 3, 3);
  if (up.ok) state = fin(up.newState);
  placeAny('COTTAGE', 20, 20);
}}

// Trim wilderness near center while keeping 1 scenic pond
const keptPond = state.ponds[0] ? [state.ponds[0]] : [];
state = {{
  ...state,
  wildTrees: state.wildTrees.slice(0, 10),
  groundObstacles: state.groundObstacles.slice(0, 5),
  ponds: keptPond,
}};

// Place & upgrade Farm Plot to Lv.3 FIRST so its 8x8 -> 10x10 expansion has plenty of room
// (4 beds total: 2 planted + 2 empty so Plant All Empty (2) is showcased cleanly!)
placeAny('FARM_PLOT', 42, 30);
const fp = state.tiles.find(t => t.building?.type === 'FARM_PLOT');
if (fp) {{
  for (let i = 0; i < 2; i++) {{
    const u = core.upgradeBuilding(state, fp.row, fp.col);
    if (u.ok) state = fin(u.newState);
  }}
  const aw = core.assignWorkers(state, fp.row, fp.col, 1);
  if (aw.ok) state = aw.newState;
  for (const [idx, seed] of [[0, 'SEED_CARROT'], [1, 'SEED_CORN']]) {{
    const pl = core.plantFarmBed(state, fp.row, fp.col, idx, seed);
    if (pl.ok) state = pl.newState;
  }}
}}

// Place all 4 Livestock Pens (finishing Lv.1 automatically seeds 2 starter adults!) + Workshops + Granary & Barn + Rim Logging Camp
placeAny('CHICKEN_COOP', 42, 46);
placeAny('SHEEP_PASTURE', 56, 30);
placeAny('COW_PASTURE', 56, 46);
placeAny('PIG_PEN', 56, 60);
placeAny('WINDMILL', 24, 48);
placeAny('BAKERY', 34, 48);
placeAny('SMOKEHOUSE', 34, 58);
placeAny('DAIRY', 44, 68);
placeAny('LOOM', 66, 46);
placeAny('GRANARY_BARN', 44, 58);

const forestRimTile = state.tiles.find(t => t.terrain === 'FOREST' && !t.building);
if (forestRimTile) {{
  const lc = core.confirmBuildPlacement(
    state,
    'LOGGING_CAMP',
    forestRimTile.row * core.SUBDIVISIONS_PER_PLOT,
    forestRimTile.col * core.SUBDIVISIONS_PER_PLOT,
  );
  if (lc.ok) {{
    state = fin(lc.newState);
    const awLc = core.assignWorkers(state, forestRimTile.row, forestRimTile.col, 1);
    if (awLc.ok) state = awLc.newState;
  }}
}}

// Upgrade Sheep Pasture to Lv.2 (cap 4) so 2 starter adults + 1 bred Lamb = 3/4 leaves open slot for zero-Gold Add button
const sheepTile = state.tiles.find(t => t.building?.type === 'SHEEP_PASTURE');
if (sheepTile) {{
  const upSheep = core.upgradeBuilding(state, sheepTile.row, sheepTile.col);
  if (upSheep.ok) state = fin(upSheep.newState);
}}

// Staff all 4 Livestock Pens, refill trough Feed, and breed 1 baby from the 2 starter adults!
for (const bType of ['CHICKEN_COOP', 'SHEEP_PASTURE', 'COW_PASTURE', 'PIG_PEN']) {{
  const tile = state.tiles.find(t => t.building?.type === bType);
  if (!tile) continue;
  const aw = core.assignWorkers(state, tile.row, tile.col, 1);
  if (aw.ok) state = aw.newState;
  const feed = core.refillLivestockTrough(state, tile.row, tile.col, 10);
  if (feed.ok) state = feed.newState;
  const br = core.breedLivestockAnimal(state, tile.row, tile.col);
  if (br.ok) state = br.newState;
}}

// Staff Bakery, Smokehouse, Windmill, Dairy & Loom + queue active Bakery bread so chimney smoke & recipes showcase cleanly
for (const [bType, rec] of [
  ['BAKERY', 'BAKE_BREAD'],
  ['SMOKEHOUSE', 'SMOKE_FISH'],
  ['WINDMILL', 'MILL_FLOUR'],
  ['DAIRY', 'CHURN_BUTTER'],
  ['LOOM', 'WEAVE_CLOTH'],
]) {{
  const tile = state.tiles.find(t => t.building?.type === bType);
  if (!tile) continue;
  const aw = core.assignWorkers(state, tile.row, tile.col, 1);
  if (aw.ok) state = aw.newState;
  if (bType === 'BAKERY') {{
    const q = core.queueWorkshopRecipe(state, tile.row, tile.col, rec);
    if (q.ok) state = q.newState;
  }}
}}

// Generate Day-1 daytime Daily 3-Batch Traveling Cart (Slot 0 Seed bundle + Slots 1-2 goods barters, pure thLevel gated)
const thLv = core.getTownHallLevel(state);
const cartBatch0 = core.generateTravelingMerchantVisit(state.worldSeed, 1, thLv, 0);
const cartBatch1 = core.generateTravelingMerchantVisit(state.worldSeed, 1, thLv, 1, cartBatch0.gateSide);
const cartBatch2 = core.generateTravelingMerchantVisit(state.worldSeed, 1, thLv, 2, cartBatch0.gateSide);

// Realistic Town Stockpile (non-food materials = 0 RPG slots) + <= 8 RPG Inventory slots
// (4 seed stacks <= 20 + 4 cooked food stacks <= 20 = 8 / 12 unlocked slots at Mayor Lv.28,
// leaving 4 empty unlocked slots for Bakery Bag & Traveling Cart Batch 0 -> Batch 1 trades + 8 locked slots!)
const showcaseSeedPouch = {{
  SEED_WHEAT: 12,
  SEED_CARROT: 8,
  SEED_CORN: 6,
  SEED_POTATO: 5,
}};

const showcaseInventory = {{
  WOOD: 520,
  STONE: 440,
  WHEAT: 64,
  CARROT: 28,
  CORN: 24,
  POTATO: 20,
  CABBAGE: 16,
  FISH: 12,
  FLOUR: 32,
  ANIMAL_FEED: 36,
  EGG: 18,
  WOOL: 22,
  MILK: 16,
  BUTTER: 10,
  MILLED_LUMBER: 65,
  CUT_STONE: 48,
  WOVEN_CLOTH: 18,
  WOOD_CRATE: 12,
  TIMBER_CHAIR: 8,
  MILLSTONE: 8,
}};

// Guarantee cumulative affordability across all 9 offers in Batches 0, 1 & 2 while keeping RPG slots <= 8/12
const neededForCart = {{}};
for (const batch of [cartBatch0, cartBatch1, cartBatch2]) {{
  for (const off of batch.offers) {{
    neededForCart[off.giveItem] = (neededForCart[off.giveItem] || 0) + off.giveQty;
  }}
}}
const chosenEdibleDishes = new Map();
for (const [itemId, needQty] of Object.entries(neededForCart)) {{
  if (core.isRpgInventoryFoodItem(itemId)) {{
    chosenEdibleDishes.set(itemId, Math.min(core.RPG_INVENTORY_STACK_SIZE, needQty + 2));
  }} else {{
    const cur = showcaseInventory[itemId] || 0;
    if (cur < needQty + 10) {{
      showcaseInventory[itemId] = needQty + 10;
    }}
  }}
}}
for (const [dishId, defaultQty] of [
  ['BREAD', 10],
  ['CORNBREAD', 6],
  ['CARROT_CAKE', 4],
  ['SMOKED_FISH', 7],
  ['CHEESE', 6],
]) {{
  if (chosenEdibleDishes.size >= 4) break;
  if (!chosenEdibleDishes.has(dishId)) {{
    chosenEdibleDishes.set(dishId, defaultQty);
  }}
}}
for (const [dishId, qty] of chosenEdibleDishes.entries()) {{
  showcaseInventory[dishId] = qty;
}}

state = {{
  ...state,
  pantryRations: 460,
  inventory: showcaseInventory,
  seedPouch: showcaseSeedPouch,
  dayNumber: 1,
  worldClockSeconds: 680,
  travelingMerchant: cartBatch0,
  merchantLastRolledDay: 1,
  tiles: state.tiles.map(t => {{
    if (t.building?.type === 'FARM_PLOT' && t.building.cropBeds) {{
      return {{
        ...t,
        building: {{
          ...t.building,
          // < 50% crate fill so Farm Plot shows empty-bed .sprout-bubble.tone-sprout (no collect bubble) while still testable in inspector!
          storedItems: {{ WHEAT: 4, CARROT: 2 }},
          cropBeds: t.building.cropBeds.map((bed, idx) =>
            bed.seedId
              ? {{ ...bed, elapsedSeconds: bed.totalSeconds * (idx === 0 ? 0.52 : 0.30) }}
              : bed
          ),
        }},
      }};
    }}
    if (t.building?.type === 'BAKERY') {{
      return {{
        ...t,
        building: {{
          ...t.building,
          // Country Bread in Output Crate so Feed AND Bag buttons are both visible & testable!
          storedItems: {{ BREAD: 4 }},
        }},
      }};
    }}
    if (t.building?.type === 'LOGGING_CAMP') {{
      const capWt = core.buildingMaxLocalWeight(t.building);
      const unitWt = Math.max(1, core.ITEM_DEFINITIONS.WOOD.weight);
      const readyQty = Math.max(12, Math.ceil((capWt * 0.56) / unitWt));
      return {{
        ...t,
        building: {{
          ...t.building,
          // ~56% full -> .collect-bubble.tone-ready (50%-74% 2-tone brown & terracotta-red)
          storedItems: {{ WOOD: readyQty }},
        }},
      }};
    }}
    if (t.building?.type === 'WINDMILL') {{
      const capWt = core.buildingMaxLocalWeight(t.building);
      const unitWt = Math.max(1, core.ITEM_DEFINITIONS.FLOUR.weight);
      const urgentQty = Math.max(8, Math.ceil((capWt * 0.80) / unitWt));
      return {{
        ...t,
        building: {{
          ...t.building,
          // ~80% full -> .collect-bubble.tone-urgent (75%-99% 2-tone burnt-umber & amber-orange)
          storedItems: {{ FLOUR: urgentQty }},
        }},
      }};
    }}
    if (t.building?.type === 'COW_PASTURE') {{
      const capWt = core.buildingMaxLocalWeight(t.building);
      const unitWt = Math.max(1, core.ITEM_DEFINITIONS.MILK.weight);
      const urgentQty = Math.max(6, Math.ceil((capWt * 0.80) / unitWt));
      return {{
        ...t,
        building: {{
          ...t.building,
          // ~80% full right in center-left meadow -> .collect-bubble.tone-urgent (75%-99% 2-tone burnt-umber & amber-orange)
          storedItems: {{ MILK: urgentQty }},
        }},
      }};
    }}
    if (t.building?.type === 'CHICKEN_COOP') {{
      const capWt = core.buildingMaxLocalWeight(t.building);
      const unitWt = Math.max(1, core.ITEM_DEFINITIONS.EGG.weight);
      const readyQty = Math.max(4, Math.ceil((capWt * 0.56) / unitWt));
      return {{
        ...t,
        building: {{
          ...t.building,
          // ~56% full right in center meadow -> .collect-bubble.tone-ready (50%-74% 2-tone brown & terracotta-red)
          storedItems: {{ EGG: readyQty }},
        }},
      }};
    }}
    if (t.building?.type === 'LOOM') {{
      const capWt = core.buildingMaxLocalWeight(t.building);
      const unitWt = Math.max(1, core.ITEM_DEFINITIONS.WOVEN_CLOTH.weight);
      const fullQty = Math.max(4, Math.ceil(capWt / unitWt));
      return {{
        ...t,
        building: {{
          ...t.building,
          // 100% full -> .collect-bubble.tone-full (100% crimson-red urgent alert)
          storedItems: {{ WOVEN_CLOTH: fullQty }},
        }},
      }};
    }}
    return t;
  }}),
}};

// Sanity check saveVersion: 5 round-trip + pure TH7 RPG Slot Grid invariants (18 unlocked + 2 locked at TH8 = 20)
const serialized = core.serializeTownState(state, nowMs);
const hydrated = core.deserializeTownState(serialized);
if (!hydrated || 'gold' in hydrated || 'orders' in hydrated || 'mayorLevel' in hydrated || 'mayorXp' in hydrated) {{
  throw new Error('saveVersion 5 round-trip invariant failed (unexpected legacy field)!');
}}
if (core.getTownHallLevel(hydrated) !== 7) {{
  throw new Error('Expected TH7 showcase fixture, got TH' + core.getTownHallLevel(hydrated));
}}
const capSlots = core.rpgInventorySlotCapForTownHall(core.getTownHallLevel(hydrated));
const usedSlots = core.countUsedRpgInventorySlots(hydrated.seedPouch, hydrated.inventory);
const builtSlots = core.buildRpgInventorySlots(hydrated.seedPouch, hydrated.inventory, core.getTownHallLevel(hydrated));
const seedSlotCount = builtSlots.filter(s => s.kind === 'seed').length;
const foodSlotCount = builtSlots.filter(s => s.kind === 'food').length;
if (capSlots !== 20 || usedSlots > 12 || seedSlotCount < 1 || foodSlotCount < 1 || capSlots - usedSlots < 2) {{
  throw new Error(
    `RPG slot fixture invariant failed: cap=${{capSlots}}, used=${{usedSlots}}, seeds=${{seedSlotCount}}, food=${{foodSlotCount}}`
  );
}}
// Verify all 3 trades of cartBatch0 execute cleanly and leave cartBatch1 100% fulfillable
let cartTestState = hydrated;
for (const off of cartBatch0.offers) {{
  const tr = core.executeMerchantTrade(cartTestState, off.id);
  if (!tr.ok) {{
    throw new Error(`cartBatch0 offer ${{off.id}} failed simulation precheck: ${{tr.code}} ${{tr.message}}`);
  }}
  cartTestState = tr.newState;
}}
for (const off of cartBatch1.offers) {{
  const tr = core.executeMerchantTrade({{ ...cartTestState, travelingMerchant: cartBatch1 }}, off.id);
  if (!tr.ok) {{
    throw new Error(`cartBatch1 offer ${{off.id}} failed post-batch0 simulation precheck: ${{tr.code}} ${{tr.message}}`);
  }}
}}

const freshTh1 = core.deserializeTownState(
  core.serializeTownState(core.createDevPresetTownState('fresh_th1', nowMs, hydrated.worldSeed), nowMs)
);
if (!freshTh1 || core.getTownHallLevel(freshTh1) !== 1) {{
  throw new Error('fresh_th1 preset round-trip failed!');
}}

process.stdout.write(JSON.stringify({{
  nowMs,
  fourteenDaysAgo,
  saveVersion: core.CURRENT_SAVE_VERSION,
  town: hydrated,
  freshTh1,
  nextMerchantBatch: cartBatch1,
  merchantBatches: [cartBatch0, cartBatch1, cartBatch2],
}}));
"""
    res = subprocess.run(
        ["node", "--input-type=module", "-e", gen_script],
        check=True,
        cwd=REPO_ROOT,
        capture_output=True,
        text=True,
    )
    try:
        os.remove(bundle_path)
    except OSError:
        pass
    return json.loads(res.stdout)


class CdpSocket:
    def __init__(self, ws_url: str) -> None:
        assert ws_url.startswith("ws://")
        rest = ws_url[len("ws://"):]
        hostport, path = rest.split("/", 1)
        host, port = hostport.split(":")
        self.sock = socket.create_connection((host, int(port)), timeout=120)
        key = base64.b64encode(os.urandom(16)).decode()
        req = (
            f"GET /{path} HTTP/1.1\r\nHost: {hostport}\r\nUpgrade: websocket\r\n"
            f"Connection: Upgrade\r\nSec-WebSocket-Key: {key}\r\nSec-WebSocket-Version: 13\r\n\r\n"
        )
        self.sock.sendall(req.encode())
        resp = b""
        while b"\r\n\r\n" not in resp:
            resp += self.sock.recv(4096)
        if b" 101 " not in resp.split(b"\r\n", 1)[0]:
            raise RuntimeError(f"WebSocket handshake failed: {resp[:200]!r}")
        self.buf = resp.split(b"\r\n\r\n", 1)[1]
        self.next_id = 1
        self.events: list[dict[str, Any]] = []
        self.async_ids: set[int] = set()
        self.on_fetch_paused: Callable[[dict[str, Any]], None] | None = None

    def _recv_exact(self, n: int) -> bytes:
        while len(self.buf) < n:
            chunk = self.sock.recv(1 << 20)
            if not chunk:
                raise ConnectionError("socket closed")
            self.buf += chunk
        out, self.buf = self.buf[:n], self.buf[n:]
        return out

    def _send_text(self, text: str) -> None:
        payload = text.encode()
        header = bytearray([0x81])
        n = len(payload)
        if n < 126:
            header.append(0x80 | n)
        elif n < 65536:
            header.append(0x80 | 126)
            header += struct.pack(">H", n)
        else:
            header.append(0x80 | 127)
            header += struct.pack(">Q", n)
        mask = os.urandom(4)
        header += mask
        masked = bytes(b ^ mask[i % 4] for i, b in enumerate(payload))
        self.sock.sendall(bytes(header) + masked)

    def _recv_message(self) -> str:
        chunks: list[bytes] = []
        while True:
            b0, b1 = self._recv_exact(2)
            opcode = b0 & 0x0F
            n = b1 & 0x7F
            if n == 126:
                n = struct.unpack(">H", self._recv_exact(2))[0]
            elif n == 127:
                n = struct.unpack(">Q", self._recv_exact(8))[0]
            data = self._recv_exact(n)
            if opcode == 0x9:
                continue
            chunks.append(data)
            if b0 & 0x80:
                return b"".join(chunks).decode("utf-8", "replace")

    def send_async(self, method: str, params: dict[str, Any] | None = None) -> int:
        mid = self.next_id
        self.next_id += 1
        self.async_ids.add(mid)
        self._send_text(json.dumps({"id": mid, "method": method, "params": params or {}}))
        return mid

    def call(self, method: str, params: dict[str, Any] | None = None) -> dict[str, Any]:
        mid = self.next_id
        self.next_id += 1
        self._send_text(json.dumps({"id": mid, "method": method, "params": params or {}}))
        while True:
            msg = json.loads(self._recv_message())
            msg_id = msg.get("id")
            if msg_id == mid:
                if "error" in msg:
                    raise RuntimeError(f"{method}: {msg['error']}")
                return msg.get("result", {})
            if msg_id is not None and msg_id in self.async_ids:
                self.async_ids.discard(msg_id)
                continue
            if msg.get("method") == "Fetch.requestPaused" and self.on_fetch_paused is not None:
                self.on_fetch_paused(msg.get("params", {}))
            else:
                self.events.append(msg)

    def evaluate(self, expr: str, await_promise: bool = True) -> Any:
        res = self.call(
            "Runtime.evaluate",
            {"expression": expr, "awaitPromise": await_promise, "returnByValue": True},
        )
        if "exceptionDetails" in res:
            raise RuntimeError(f"JS exception: {res['exceptionDetails']}")
        return res.get("result", {}).get("value")


def wait_for_devtools(port: int, timeout: float = 25.0) -> str:
    deadline = time.time() + timeout
    while time.time() < deadline:
        try:
            with urllib.request.urlopen(f"http://127.0.0.1:{port}/json/list", timeout=2) as r:
                targets = json.loads(r.read())
            for t in targets:
                if t.get("type") == "page":
                    return t["webSocketDebuggerUrl"]
        except Exception:
            time.sleep(0.25)
    raise TimeoutError("DevTools not reachable")


def apply_mock_action(
    nev_sync: dict[str, Any],
    action: dict[str, Any],
    next_merchant_batch: dict[str, Any] | list[dict[str, Any]] | None = None,
) -> None:
    """Apply key Gold-Free `saveVersion: 5` actions in-memory so server reconciliation matches client optimistic state."""
    st = nev_sync["state"]
    atype = action.get("type")

    if atype == "PLANT_FARM_BED":
        row, col = action.get("row"), action.get("col")
        bed_idx = int(action.get("bedIndex", 0))
        seed_id = str(action.get("seedId", "SEED_WHEAT"))
        pouch = st.setdefault("seedPouch", {})
        if int(pouch.get(seed_id, 0)) > 0:
            pouch[seed_id] = int(pouch[seed_id]) - 1
            if pouch[seed_id] <= 0:
                pouch.pop(seed_id, None)
            for t in st.get("tiles", []):
                b = t.get("building")
                if b and t.get("row") == row and t.get("col") == col:
                    for bed in b.get("cropBeds") or []:
                        if bed.get("bedIndex") == bed_idx and not bed.get("seedId"):
                            bed["seedId"] = seed_id
                            bed["elapsedSeconds"] = 0
                            bed["totalSeconds"] = SEED_GROW_SECONDS.get(seed_id, 180)
                            break
                    break

    elif atype == "UPROOT_FARM_BED":
        row, col = action.get("row"), action.get("col")
        bed_idx = int(action.get("bedIndex", -1))
        for t in st.get("tiles", []):
            b = t.get("building")
            if b and t.get("row") == row and t.get("col") == col:
                for bed in b.get("cropBeds") or []:
                    if bed.get("bedIndex") == bed_idx and bed.get("seedId"):
                        bed["seedId"] = None
                        bed["elapsedSeconds"] = 0
                        bed["totalSeconds"] = 0
                        break
                break

    elif atype == "COMPOST_ITEM":
        item_id = str(action.get("itemId", ""))
        qty = max(1, int(action.get("quantity", 1)))
        inv = st.setdefault("inventory", {})
        have = int(inv.get(item_id, 0))
        take = min(have, qty)
        if take > 0:
            rem = have - take
            if rem > 0:
                inv[item_id] = rem
            else:
                inv.pop(item_id, None)

    elif atype == "DISCARD_SEED":
        seed_id = str(action.get("seedId", ""))
        qty = max(1, int(action.get("quantity", 1)))
        pouch = st.setdefault("seedPouch", {})
        have = int(pouch.get(seed_id, 0))
        take = min(have, qty)
        if take > 0:
            rem = have - take
            if rem > 0:
                pouch[seed_id] = rem
            else:
                pouch.pop(seed_id, None)

    elif atype == "STOCK_PANTRY":
        item_id = str(action.get("itemId", ""))
        qty = max(1, int(action.get("quantity", 1)))
        rations_each = EDIBLE_RATIONS.get(item_id, 0)
        inv = st.setdefault("inventory", {})
        have = int(inv.get(item_id, 0))
        take = min(have, qty)
        if take > 0 and rations_each > 0:
            rem = have - take
            if rem > 0:
                inv[item_id] = rem
            else:
                inv.pop(item_id, None)
            st["pantryRations"] = int(st.get("pantryRations", 0)) + take * rations_each

    elif atype == "COLLECT_BUILDING_ITEM":
        row, col = action.get("row"), action.get("col")
        item_id = str(action.get("itemId", ""))
        feed_pantry = bool(action.get("feedPantry", False))
        inv = st.setdefault("inventory", {})
        for t in st.get("tiles", []):
            b = t.get("building")
            if b and t.get("row") == row and t.get("col") == col:
                stored = b.get("storedItems") or {}
                qty = int(stored.get(item_id, 0))
                if qty > 0:
                    if feed_pantry and item_id in EDIBLE_RATIONS:
                        st["pantryRations"] = int(st.get("pantryRations", 0)) + qty * EDIBLE_RATIONS[item_id]
                    else:
                        inv[item_id] = int(inv.get(item_id, 0)) + qty
                    stored.pop(item_id, None)
                break

    elif atype == "TRADE_WITH_MERCHANT":
        offer_id = str(action.get("offerId", ""))
        merchant = st.get("travelingMerchant")
        if isinstance(merchant, dict):
            offers = merchant.get("offers") or []
            inv = st.setdefault("inventory", {})
            pouch = st.setdefault("seedPouch", {})
            for off in offers:
                if off.get("id") == offer_id and not off.get("claimed"):
                    give_item = str(off.get("giveItem", ""))
                    give_qty = int(off.get("giveQty", 0))
                    have = int(inv.get(give_item, 0))
                    if have >= give_qty and give_qty > 0:
                        rem = have - give_qty
                        if rem > 0:
                            inv[give_item] = rem
                        else:
                            inv.pop(give_item, None)
                        recv_item = str(off.get("receiveItem", ""))
                        recv_qty = int(off.get("receiveQty", 0))
                        if off.get("receiveIsSeed"):
                            pouch[recv_item] = int(pouch.get(recv_item, 0)) + recv_qty
                        else:
                            inv[recv_item] = int(inv.get(recv_item, 0)) + recv_qty
                        off["claimed"] = True
                    break

            # ONLY refresh into 3 fresh trades when ALL 3 slots in the current batch are claimed
            # AND batchSerial + 1 < MAX_MERCHANT_BATCHES_PER_DAY (3 batches / 9 trades per daytime; batch 3 stays grayed out until Dawn)!
            if offers and all(bool(o.get("claimed")) for o in offers):
                next_serial = int(merchant.get("batchSerial", 0)) + 1
                if next_serial < MAX_MERCHANT_BATCHES_PER_DAY:
                    matched_batch: dict[str, Any] | None = None
                    if isinstance(next_merchant_batch, list):
                        for cand in next_merchant_batch:
                            if isinstance(cand, dict) and int(cand.get("batchSerial", -1)) == next_serial:
                                matched_batch = cand
                                break
                    elif (
                        isinstance(next_merchant_batch, dict)
                        and int(next_merchant_batch.get("batchSerial", -1)) == next_serial
                    ):
                        matched_batch = next_merchant_batch

                    if matched_batch is not None:
                        st["travelingMerchant"] = copy.deepcopy(matched_batch)
                    else:
                        day = int(merchant.get("visitDayNumber", 1))
                        gate = merchant.get("gateSide", "SE")
                        fresh_offers = []
                        for idx, prev in enumerate(offers):
                            fresh_offers.append(
                                {
                                    **prev,
                                    "id": f"m_{day}_{next_serial}_{idx}",
                                    "claimed": False,
                                }
                            )
                        st["travelingMerchant"] = {
                            "visitDayNumber": day,
                            "gateSide": gate,
                            "batchSerial": next_serial,
                            "offers": fresh_offers,
                        }

    nev_sync["versionSeq"] = int(nev_sync.get("versionSeq", 1)) + 1


def run_viewport_qa(
    url: str,
    out_dir: str,
    width: int,
    height: int,
    scale: float,
    base_fixtures: dict[str, Any],
    landing_only: bool = False,
) -> list[str]:
    os.makedirs(out_dir, exist_ok=True)
    fixtures = copy.deepcopy(base_fixtures)
    now_ms = fixtures["nowMs"]
    created_at = fixtures["fourteenDaysAgo"]
    next_merchant_batch = fixtures.get("merchantBatches") or fixtures.get("nextMerchantBatch")
    nev_account = {"id": "acc_nev", "mayorName": "Nev", "createdAt": created_at}
    nev_sync: dict[str, Any] = {
        "ok": True,
        "state": fixtures["town"],
        "account": nev_account,
        "serverNowMs": now_ms,
        "versionSeq": 18,
        "offlineElapsedSeconds": 0,
    }
    mayors_payload: dict[str, Any] = {
        "ok": True,
        "mayors": [
            {
                "accountId": "acc_maple",
                "mayorName": "Maple",
                "townHallLevel": 7,
                "createdAt": created_at,
                "lastLoginAt": now_ms - 180_000,
                "lastSeenAt": now_ms - 15_000,
                "isOnline": True,
                "isPinned": True,
                "pinnedAt": now_ms - 86400_000,
            },
            {
                "accountId": "acc_rowan",
                "mayorName": "Rowan",
                "townHallLevel": 4,
                "createdAt": created_at,
                "lastLoginAt": now_ms - 5_400_000,
                "lastSeenAt": now_ms - 1_200_000,
                "isOnline": False,
                "isPinned": False,
                "pinnedAt": None,
            },
            {
                "accountId": "acc_clover",
                "mayorName": "Clover",
                "townHallLevel": 2,
                "createdAt": created_at,
                "lastLoginAt": now_ms - 3 * 86400_000,
                "lastSeenAt": now_ms - 2 * 86400_000,
                "isOnline": False,
                "isPinned": False,
                "pinnedAt": None,
            },
        ],
        "onlineCount": 1,
        "totalCount": 3,
        "serverNowMs": now_ms,
    }
    exchange_payload = {
        "ok": True,
        "offers": [
            {
                "id": "off_1",
                "sellerId": "acc_maple",
                "sellerMayorName": "Maple",
                "sellerTownHallLevel": 7,
                "sellerIsOnline": True,
                "sellerLastSeenAt": now_ms - 15_000,
                "offerGood": "CHEESE",
                "offerQty": 3,
                "wantGood": "MILLED_LUMBER",
                "wantQty": 11,
                "status": "OPEN",
                "buyerId": None,
                "createdAt": now_ms - 3600_000,
                "expiresAt": now_ms + 68 * 3600_000,
                "isOwnOffer": False,
            }
        ],
        "ownOpenOffers": [],
        "maxOpenOffers": 5,
        "serverNowMs": now_ms,
    }

    parsed_base = urllib.parse.urlparse(url)
    page_origin = f"{parsed_base.scheme}://{parsed_base.netloc}"
    port = random.randint(9300, 9800)
    profile = tempfile.mkdtemp(prefix="tf-qa-v1-")
    chrome = shutil.which("chromium") or "/usr/bin/chromium"
    proc = subprocess.Popen(
        [
            chrome,
            "--headless=new",
            f"--remote-debugging-port={port}",
            f"--user-data-dir={profile}",
            "--no-first-run",
            "--no-default-browser-check",
            "--enable-webgl",
            "--ignore-gpu-blocklist",
            "--use-angle=swiftshader",
            "--enable-unsafe-swiftshader",
            f"--window-size={width},{height}",
            "about:blank",
        ],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )

    errors: list[str] = []
    try:
        cdp = CdpSocket(wait_for_devtools(port))

        def fulfill(req_id: str, status: int, body_obj: Any | None) -> None:
            headers = [
                {"name": "Access-Control-Allow-Origin", "value": page_origin},
                {"name": "Access-Control-Allow-Headers", "value": "Authorization, Content-Type, X-TF-Platform, X-TF-App-Version"},
                {"name": "Access-Control-Allow-Methods", "value": "GET, POST, DELETE, OPTIONS"},
                {"name": "Content-Type", "value": "application/json; charset=utf-8"},
            ]
            body_bytes = b"" if body_obj is None else json.dumps(body_obj).encode("utf-8")
            cdp.send_async(
                "Fetch.fulfillRequest",
                {
                    "requestId": req_id,
                    "responseCode": status,
                    "responseHeaders": headers,
                    "body": base64.b64encode(body_bytes).decode("ascii"),
                },
            )

        def on_fetch_paused(params: dict[str, Any]) -> None:
            req_id = params["requestId"]
            req = params.get("request", {})
            method = req.get("method", "GET").upper()
            parsed = urllib.parse.urlparse(req.get("url", ""))
            path = parsed.path
            if method == "OPTIONS":
                fulfill(req_id, 204, None)
                return
            if path == "/api/auth/check-mayor-name":
                qs = urllib.parse.parse_qs(parsed.query)
                candidate = (qs.get("mayorName") or [""])[0]
                taken = candidate.lower() in ("nev", "maple", "rowan", "clover")
                fulfill(
                    req_id,
                    200,
                    {
                        "ok": True,
                        "valid": True,
                        "available": not taken,
                        **({"reason": f'"{candidate}" is already taken'} if taken else {}),
                    },
                )
                return
            if path in ("/api/auth/login", "/api/auth/register"):
                fulfill(
                    req_id,
                    200 if path.endswith("/login") else 201,
                    {
                        "ok": True,
                        "token": "qa_session_token_0123456789abcdef0123456789abcdef",
                        "expiresAt": now_ms + 30 * 24 * 3600_000,
                        "account": nev_account,
                        "town": nev_sync,
                    },
                )
                return
            if path == "/api/events/ticket":
                fulfill(req_id, 200, {"ok": True, "ticket": "", "accountId": "", "expiresAt": 0})
                return
            if path in ("/api/town", "/api/town/sync"):
                fulfill(req_id, 200, nev_sync)
                return
            if path == "/api/town/action":
                try:
                    action = json.loads(req.get("postData") or "{}")
                    if action.get("type") == "DEV_LOAD_PRESET" and action.get("preset") == "fresh_th1" and "freshTh1" in fixtures:
                        nev_sync["state"] = copy.deepcopy(fixtures["freshTh1"])
                        nev_sync["versionSeq"] = int(nev_sync.get("versionSeq", 1)) + 1
                    else:
                        apply_mock_action(nev_sync, action, next_merchant_batch)
                except Exception:
                    pass
                fulfill(req_id, 200, nev_sync)
                return
            if path == "/api/mayors":
                fulfill(req_id, 200, mayors_payload)
                return
            if path == "/api/mayors/pin":
                try:
                    pin_req = json.loads(req.get("postData") or "{}")
                    target_id = pin_req.get("accountId")
                    pinned = bool(pin_req.get("pinned"))
                    for m in mayors_payload["mayors"]:
                        if m["accountId"] == target_id:
                            m["isPinned"] = pinned
                            m["pinnedAt"] = now_ms if pinned else None
                except Exception:
                    pass
                fulfill(req_id, 200, {"ok": True, "accountId": "acc_maple", "mayorName": "Maple", "isPinned": True, "pinnedAt": now_ms, "message": "Updated pin.", "serverNowMs": now_ms})
                return
            if path == "/api/exchange/offers":
                fulfill(req_id, 200, exchange_payload)
                return
            fulfill(req_id, 200, {"ok": True})

        cdp.on_fetch_paused = on_fetch_paused
        cdp.call("Page.enable")
        cdp.call("Runtime.enable")
        cdp.call("Log.enable")
        cdp.call("Network.enable")
        cdp.call(
            "Emulation.setDeviceMetricsOverride",
            {"width": width, "height": height, "deviceScaleFactor": scale, "mobile": height <= 480},
        )
        cdp.call(
            "Fetch.enable",
            {"patterns": [{"urlPattern": "https://tf.senkrov.com/api/*"}]},
        )

        def settle(ms: int) -> None:
            cdp.evaluate(f"new Promise(r => setTimeout(r, {ms}))")

        def shot(name: str) -> None:
            settle(320)
            data = cdp.call("Page.captureScreenshot", {"format": "png"})["data"]
            out_path = os.path.join(out_dir, name)
            with open(out_path, "wb") as f:
                f.write(base64.b64decode(data))
            print(f"  [shot] {out_path}", flush=True)

        def wait_for(expr: str, timeout_s: float = 25.0) -> bool:
            deadline = time.time() + timeout_s
            while time.time() < deadline:
                if cdp.evaluate(expr):
                    return True
                settle(180)
            return False

        print(f"[qa:v1] Viewport {width}x{height} @{scale}x -> {url}", flush=True)
        cdp.call("Page.navigate", {"url": url})
        if not wait_for("Boolean(document.querySelector('#loading-screen.hidden') && document.querySelector('.landing-overlay.is-title-mode:not(.hidden)'))", 75.0):
            errors.append("Landing title screen did not appear within timeout")
            return errors
        settle(450)

        # 0a. Living 3D Title Screen + FrauncesDisplay font + >= 44px touch targets + zero overflow
        title_info = cdp.evaluate("""
          (async () => {
            await document.fonts.ready;
            const loaded = [...document.fonts].filter(f => f.status === 'loaded').map(f => f.family);
            const sizes = ['[data-open-auth="register"]', '[data-open-auth="signin"]', '.landing-chrome-btn'].map(s => {
              const r = document.querySelector(s)?.getBoundingClientRect();
              return { s, h: r ? Math.round(r.height) : 0, bottom: r ? Math.round(r.bottom) : 0 };
            });
            const overlay = document.querySelector('.landing-overlay');
            return {
              loaded,
              sizes,
              overflowY: overlay ? overlay.scrollHeight - overlay.clientHeight : 0,
              innerHeight: window.innerHeight,
            };
          })()
        """)
        if not any("FrauncesDisplay" in f for f in title_info["loaded"]):
            errors.append(f"FrauncesDisplay font missing: {title_info['loaded']}")
        for item in title_info["sizes"]:
            if item["h"] < 44:
                errors.append(f"Title screen touch target < 44px: {item}")
            if item["bottom"] > title_info["innerHeight"]:
                errors.append(f"Title screen control clipped below viewport: {item}")
        if title_info["overflowY"] > 2:
            errors.append(f"Title screen overflowed vertically by {title_info['overflowY']}px")
        shot("v1_00a_landing_title.png")

        # 0b. Open Create Town dialog -> verify live validation UI, zero scroll & >= 44px targets
        cdp.evaluate("document.querySelector('[data-open-auth=\"register\"]')?.click()")
        if not wait_for("Boolean(document.querySelector('.landing-overlay.is-auth-mode .auth-form'))", 8.0):
            errors.append("Create Town auth dialog did not open from Title Screen")
            return errors
        settle(320)
        reg_info = cdp.evaluate("""
          (() => {
            const card = document.querySelector('.landing-card.is-auth-card');
            const sizes = ['.landing-head-btn', '.auth-tab', 'input[name=mayorName]', 'input[name=password]', '[data-auth-submit]'].map(s => {
              const r = document.querySelector(s)?.getBoundingClientRect();
              return { s, h: r ? Math.round(r.height) : 0 };
            });
            return {
              sizes,
              cardOverflowY: card ? card.scrollHeight - card.clientHeight : 0,
              hasStatus: Boolean(document.querySelector('[data-mayor-status]')),
              hasCount: Boolean(document.querySelector('[data-mayor-count]')),
            };
          })()
        """)
        for item in reg_info["sizes"]:
            if item["h"] < 44:
                errors.append(f"Register touch target < 44px: {item}")
        if not reg_info["hasStatus"] or not reg_info["hasCount"]:
            errors.append(f"Create Town live validation elements missing: {reg_info}")
        if reg_info["cardOverflowY"] > 4:
            errors.append(f"Create Town auth card overflowed vertically by {reg_info['cardOverflowY']}px")
        shot("v1_00c_auth_register.png")

        # 0c. Switch to Log In tab -> verify Back-to-Title roundtrip + Log In dialog screenshot
        cdp.evaluate("document.querySelector('[data-act=\"back-to-title\"]')?.click()")
        if not wait_for("Boolean(document.querySelector('.landing-overlay.is-title-mode'))", 5.0):
            errors.append("Back button did not return to Title Screen")
            return errors
        cdp.evaluate("document.querySelector('[data-open-auth=\"signin\"]')?.click()")
        if not wait_for("Boolean(document.querySelector('.landing-overlay.is-auth-mode .auth-form'))", 8.0):
            errors.append("Log In auth dialog did not open from Title Screen")
            return errors
        settle(320)
        shot("v1_00b_auth_login.png")

        if landing_only:
            # Verify live availability state on Create Town with a valid name & return cleanly
            cdp.evaluate("""
              (() => {
                document.querySelector('[data-authtab="register"]')?.click();
              })()
            """)
            settle(160)
            cdp.evaluate("""
              (() => {
                const u = document.querySelector('.auth-form input[name=mayorName]');
                const p = document.querySelector('.auth-form input[name=password]');
                if (u) { u.value = 'Alden'; u.dispatchEvent(new Event('input', { bubbles: true })); }
                if (p) { p.value = 'homestead2026'; p.dispatchEvent(new Event('input', { bubbles: true })); }
              })()
            """)
            wait_for("Boolean(document.querySelector('[data-mayor-status].is-available'))", 5.0)
            settle(260)
            shot("v1_00d_auth_register_ready.png")
            return errors

        # Log In -> Live Gold-Free TH7 / Mayor Lv.28 town
        cdp.evaluate("""
          (() => {
            const u = document.querySelector('.auth-form input[name=mayorName]');
            const p = document.querySelector('.auth-form input[name=password]');
            u.value = 'Nev';
            u.dispatchEvent(new Event('input', { bubbles: true }));
            p.value = 'frontier123';
            p.dispatchEvent(new Event('input', { bubbles: true }));
            document.querySelector('[data-auth-submit]').click();
          })()
        """)
        if not wait_for("Boolean(document.querySelector('.game-hud:not(.hidden)'))", 60.0):
            errors.append("Failed to enter live town after Log In")
            return errors
        wait_for("document.querySelectorAll('.world-pips-layer .world-pip').length > 0", 35.0)
        settle(900)

        primary_modal_dims: dict[str, tuple[int, int]] = {}
        submenu_dims: dict[str, tuple[int, int]] = {}
        inspector_dims: dict[str, tuple[int, int]] = {}

        # 1. v1_01_town_hud.png — Top-left stack (#hud-town-hall over #hud-villagers, zero Mayor Level/XP),
        #    unified 2-tone 50%/75%/100% collect & sprout bubbles w/ sub-pixel transforms, Gold-free & weight-free bottom bar
        hud_check = cdp.evaluate("""
          (() => {
            const hud = document.querySelector('.game-hud');
            const topLeft = document.querySelector('#hud-top-left');
            const thChip = document.querySelector('#hud-town-hall');
            const legacyMayor = document.querySelector('#hud-mayor, .hud-mayor-meter');
            const villagers = document.querySelector('#hud-villagers');
            const cartBtn = document.querySelector('#btn-hud-cart');
            const cartSvg = cartBtn?.querySelector('svg');
            const settingsBtn = document.querySelector('#btn-hud-settings');
            const devBtn = document.querySelector('#btn-hud-dev');
            const mr = thChip?.getBoundingClientRect();
            const vr = villagers?.getBoundingClientRect();
            const cr = cartBtn?.getBoundingClientRect();
            const sr = cartSvg?.getBoundingClientRect();
            const setr = settingsBtn?.getBoundingClientRect();
            const dr = devBtn && !devBtn.classList.contains('hidden') ? devBtn.getBoundingClientRect() : null;
            const resKeys = [...document.querySelectorAll('#hud-resources [data-res]')].map(el => el.getAttribute('data-res'));
            const hudTxt = hud?.innerText || '';
            const pips = [...document.querySelectorAll('.world-pips-layer .world-pip')];
            const pipTransforms = pips.map(el => el.style.transform || '');
            const allValidTranslate3d = pips.length > 0 && pipTransforms.every(t => /^translate3d\\(-?\\d+(?:\\.\\d+)?px,\\s*-?\\d+(?:\\.\\d+)?px,\\s*0(?:px)?\\)$/.test(t));
            const hasSubpixelCoord = pipTransforms.some(t => /\\.\\d+px/.test(t));
            const allSubpixelTranslate3d = allValidTranslate3d && hasSubpixelCoord;
            return {
              hasTopLeft: Boolean(topLeft),
              hasLegacyMayor: Boolean(legacyMayor),
              thText: (thChip?.textContent || '').trim(),
              thRect: mr ? { left: mr.left, top: mr.top, right: mr.right, bottom: mr.bottom, w: mr.width, h: mr.height } : null,
              villagersRect: vr ? { left: vr.left, top: vr.top, right: vr.right, bottom: vr.bottom, w: vr.width, h: vr.height } : null,
              settingsRect: setr ? { left: setr.left, top: setr.top, right: setr.right, bottom: setr.bottom, w: setr.width, h: setr.height } : null,
              devRect: dr ? { left: dr.left, top: dr.top, right: dr.right, bottom: dr.bottom, w: dr.width, h: dr.height } : null,
              resKeys,
              hasGoldChip: Boolean(document.querySelector('[data-res="gold"]')),
              hasMarketBtn: Boolean(document.querySelector('#btn-hud-market')),
              hasMarketModal: Boolean(document.querySelector('#modal-market')),
              hasFeedbackHudBtn: Boolean(document.querySelector('#btn-hud-feedback')),
              hasCartBtn: Boolean(cartBtn),
              cartInTopLeft: Boolean(cartBtn && topLeft && topLeft.contains(cartBtn)),
              cartHasBadge: Boolean(cartBtn?.querySelector('.hud-badge, #hud-cart-badge')),
              cartText: (cartBtn?.textContent || '').trim(),
              cartRect: cr ? { left: cr.left, top: cr.top, right: cr.right, bottom: cr.bottom, w: cr.width, h: cr.height } : null,
              cartIconOffsetX: cr && sr ? Math.abs((sr.left + sr.width / 2) - (cr.left + cr.width / 2)) : 99,
              cartIconOffsetY: cr && sr ? Math.abs((sr.top + sr.height / 2) - (cr.top + cr.height / 2)) : 99,
              hasMayorLvText: /mayor\\s*(lv|level|xp)/i.test(hudTxt),
              hasWtWord: /\\bwt\\b/i.test(hudTxt),
              pipCount: pips.length,
              allSubpixelTranslate3d,
              sampleTransforms: pipTransforms.slice(0, 3),
              readyBubbles: document.querySelectorAll('.collect-bubble.tone-ready').length,
              urgentBubbles: document.querySelectorAll('.collect-bubble.tone-urgent').length,
              fullBubbles: document.querySelectorAll('.collect-bubble.tone-full').length,
              sproutBubbles: document.querySelectorAll('.sprout-bubble.tone-sprout').length,
              th1GuideHiddenAtTh7: Boolean(document.querySelector('#hud-th1-guide.hidden')),
              vw: window.innerWidth,
              vh: window.innerHeight,
            };
          })()
        """)
        if not hud_check["th1GuideHiddenAtTh7"]:
            errors.append(f"TH1 Homestead Guide pill (#hud-th1-guide) must retire and stay hidden at TH2+ (TH7): {hud_check}")
        if (
            not hud_check["hasTopLeft"]
            or hud_check["hasLegacyMayor"]
            or not hud_check["thRect"]
            or not hud_check["villagersRect"]
            or "7" not in hud_check["thText"]
            or hud_check["hasMayorLvText"]
        ):
            errors.append(f"HUD top-left Town Hall stack (#hud-top-left / #hud-town-hall / #hud-villagers) check failed: {hud_check}")
        else:
            mr = hud_check["thRect"]
            vr = hud_check["villagersRect"]
            if mr["left"] > hud_check["vw"] * 0.45 or mr["top"] > hud_check["vh"] * 0.35:
                errors.append(f"#hud-town-hall not positioned top-left: {mr}")
            if vr["top"] < mr["bottom"] - 2:
                errors.append(f"#hud-villagers does not sit directly underneath #hud-town-hall: th={mr}, villagers={vr}")
            if abs(vr["left"] - mr["left"]) > 12:
                errors.append(f"#hud-villagers not left-aligned with #hud-town-hall: th={mr}, villagers={vr}")
            is_desktop_web = hud_check["vw"] >= 961 and hud_check["vh"] >= 540
            if is_desktop_web:
                cr = hud_check["cartRect"]
                if not hud_check["cartInTopLeft"] or not cr:
                    errors.append(f"Desktop web Traveling Cart button must be inside #hud-top-left: {hud_check}")
                elif cr["top"] < vr["bottom"] - 2 or abs(cr["left"] - vr["left"]) > 12:
                    errors.append(f"Desktop web Traveling Cart button must sit directly underneath #hud-villagers: villagers={vr}, cart={cr}")
            else:
                if hud_check["cartInTopLeft"]:
                    errors.append(f"Mobile Traveling Cart button should stay in top-right status bar: {hud_check}")
        if (
            not hud_check["allSubpixelTranslate3d"]
            or hud_check["readyBubbles"] < 1
            or hud_check["urgentBubbles"] < 1
            or hud_check["fullBubbles"] < 1
            or hud_check["sproutBubbles"] < 1
        ):
            errors.append(
                f"Unified 2-tone 50%/75%/100% collect + sprout bubbles or sub-pixel jitter-free transform check failed: {hud_check}"
            )
        expected_res = ["wood", "stone", "wheat", "pantry", "barn"]
        if hud_check["resKeys"] != expected_res:
            errors.append(f"Bottom bar resource keys mismatch (expected {expected_res}): {hud_check['resKeys']}")
        if hud_check["hasGoldChip"] or hud_check["hasMarketBtn"] or hud_check["hasMarketModal"]:
            errors.append(f"Stale Gold / Market / Boat element found in HUD: {hud_check}")
        if hud_check["hasFeedbackHudBtn"]:
            errors.append("Feedback button (#btn-hud-feedback) must be moved into Settings, not remain in top-right HUD!")
        if hud_check["hasWtWord"]:
            errors.append(f"Forbidden 'wt' weight string found in HUD: {hud_check}")
        if not hud_check["hasCartBtn"]:
            errors.append("Traveling Cart button (#btn-hud-cart) missing!")
        elif hud_check["cartHasBadge"] or hud_check["cartText"] != "" or hud_check["cartIconOffsetX"] > 2.5 or hud_check["cartIconOffsetY"] > 2.5:
            errors.append(f"Traveling Cart button must have centered icon and zero badge/number text: {hud_check}")
        if not hud_check["devRect"] or not hud_check["settingsRect"]:
            errors.append(f"Mayor Nev Dev button (#btn-hud-dev) or Settings button missing: {hud_check}")
        else:
            dr = hud_check["devRect"]
            setr = hud_check["settingsRect"]
            if dr["top"] < setr["bottom"] - 1 or abs(dr["right"] - setr["right"]) > 4:
                errors.append(f"Dev button (#btn-hud-dev) must sit directly below Settings (#btn-hud-settings): settings={setr}, dev={dr}")
        shot("v1_01_town_hud.png")

        # 2. v1_02_pantry_popover.png & v1_02b_barn_stockpile.png — Town Hall Next Unlocks + Wheat Popover + Unified BarnModal + Pantry Quick Stock
        cdp.evaluate("document.querySelector('#hud-town-hall')?.click()")
        settle(250)
        th_pop_check = cdp.evaluate("""
          (() => {
            const pop = document.querySelector('#hud-food-popover:not(.hidden)');
            const txt = pop?.innerText || '';
            return {
              open: Boolean(pop),
              txt,
              hasInspectBtn: Boolean(pop?.querySelector('[data-pop-open="town_hall"]')),
              hasMayorXp: /mayor\\s*(lv|level|xp)/i.test(txt),
              hasWt: /\\bwt\\b/i.test(txt),
            };
          })()
        """)
        if (
            not th_pop_check["open"]
            or ("Town Hall" not in th_pop_check["txt"] and "TH" not in th_pop_check["txt"])
            or not th_pop_check["hasInspectBtn"]
            or th_pop_check["hasMayorXp"]
            or th_pop_check["hasWt"]
        ):
            errors.append(f"Town Hall top-left popover check failed: {th_pop_check}")

        # Wheat Popover regression check: "Visit Cart" button must not overflow/wrap awkwardly (height <= 46px)
        cdp.evaluate("document.querySelector('[data-res=\"wheat\"]')?.click()")
        settle(260)
        wheat_pop_check = cdp.evaluate("""
          (() => {
            const pop = document.querySelector('#hud-food-popover');
            const popTxt = pop?.innerText || '';
            const btn = document.querySelector('#hud-food-popover [data-pop-open="cart"]');
            if (!btn) return { found: false, text: '', height: 0, overflowX: false, hasWt: /\\bwt\\b/i.test(popTxt) };
            const r = btn.getBoundingClientRect();
            return {
              found: true,
              text: (btn.textContent || '').trim(),
              height: Math.round(r.height),
              overflowX: btn.scrollWidth > btn.clientWidth + 2,
              hasWt: /\\bwt\\b/i.test(popTxt),
            };
          })()
        """)
        if (
            not wheat_pop_check["found"]
            or "Visit Cart" not in wheat_pop_check["text"]
            or wheat_pop_check["height"] > 46
            or wheat_pop_check["overflowX"]
            or wheat_pop_check["hasWt"]
        ):
            errors.append(
                f"Wheat popover 'Visit Cart' / weight-free check failed (expected text 'Visit Cart', height <= 46px, no overflow, zero wt): {wheat_pop_check}"
            )

        # Pantry quick-stock popover
        cdp.evaluate("document.querySelector('[data-res=\"pantry\"]')?.click()")
        settle(280)
        pantry_pop_check = cdp.evaluate("""
          (() => {
            const pop = document.querySelector('#hud-food-popover');
            const txt = pop?.innerText || '';
            return {
              txt: txt.slice(0, 220),
              hasQuickStock: Boolean(pop?.querySelector('[data-pop-stock]')) || /quick\\s*(stock|feed)/i.test(txt),
              hasWt: /\\bwt\\b/i.test(txt),
            };
          })()
        """)
        if not pantry_pop_check["hasQuickStock"] or pantry_pop_check["hasWt"]:
            errors.append(f"Pantry popover Quick Stock / weight-free check failed: {pantry_pop_check}")
        shot("v1_02_pantry_popover.png")
        cdp.evaluate("document.querySelector('[data-res=\"pantry\"]')?.click()")
        settle(150)

        # Barn chip ([data-res="barn"]) opens unified Primary Center Modal #modal-barn (BarnModal, 584x388 desktop / 568x356 mobile)
        cdp.evaluate("document.querySelector('[data-res=\"barn\"]')?.click()")
        if not wait_for("Boolean(document.querySelector('#modal-barn:not(.hidden)'))", 8.0):
            errors.append("Clicking [data-res='barn'] did not open unified #modal-barn!")
        else:
            barn_modal_check = cdp.evaluate("""
              (() => {
                const modal = document.querySelector('#modal-barn:not(.hidden)');
                const card = modal?.querySelector('.modal-card');
                const body = modal?.querySelector('.barn-modal-body, .modal-body');
                const cr = card ? card.getBoundingClientRect() : null;
                const txt = modal?.innerText || '';
                return {
                  cardW: cr ? Math.round(cr.width) : 0,
                  cardH: cr ? Math.round(cr.height) : 0,
                  closeBtns: modal ? modal.querySelectorAll('.insp-x, [data-close]').length : 0,
                  scrollbarWidth: body ? getComputedStyle(body).scrollbarWidth : '',
                  depotPills: modal ? modal.querySelectorAll('.barn-depot-pill').length : 0,
                  itemCards: modal ? modal.querySelectorAll('.barn-item-card').length : 0,
                  hasUnifiedSummaryPill: /Stored\\s*·\\s*TH\\s*Lv\\.\\d+/i.test(modal?.querySelector('#barn-summary')?.textContent || ''),
                  hasScrollFade: Boolean(body?.classList.contains('scroll-fade-y')),
                  popOpen: Boolean(document.querySelector('#hud-food-popover:not(.hidden)')),
                  invOpen: Boolean(document.querySelector('#modal-inventory:not(.hidden)')),
                  hasWt: /\\bwt\\b/i.test(txt),
                  hasMayorLv: /mayor\\s*(lv|level|xp)/i.test(txt),
                };
              })()
            """)
            primary_modal_dims["barn"] = (barn_modal_check["cardW"], barn_modal_check["cardH"])
            if (
                barn_modal_check["closeBtns"] > 0
                or barn_modal_check["scrollbarWidth"] != "none"
                or barn_modal_check["depotPills"] != 3
                or barn_modal_check["itemCards"] < 12
                or not barn_modal_check["hasUnifiedSummaryPill"]
                or not barn_modal_check["hasScrollFade"]
                or barn_modal_check["popOpen"]
                or barn_modal_check["invOpen"]
                or barn_modal_check["hasWt"]
                or barn_modal_check["hasMayorLv"]
            ):
                errors.append(f"Unified BarnModal (#modal-barn) Town Stockpile check failed: {barn_modal_check}")
            shot("v1_02b_barn_stockpile.png")
            cdp.evaluate("document.querySelector('#modal-barn')?.click()")
            settle(180)
            if cdp.evaluate("Boolean(document.querySelector('#modal-barn:not(.hidden)'))"):
                errors.append("#modal-barn did not close when clicking outside on backdrop!")

        def press_escape() -> None:
            cdp.evaluate("""
              window.dispatchEvent(new KeyboardEvent('keydown', {
                key: 'Escape',
                code: 'Escape',
                bubbles: true,
                cancelable: true,
              }))
            """)

        # 3. v1_03_build_drawer.png — Constant width & height across all 4 tabs, hidden scrollbar, zero close X, backdrop click close
        cdp.evaluate("document.querySelector('#btn-hud-build')?.click()")
        wait_for("Boolean(document.querySelector('.drawer-backdrop:not(.hidden)'))", 5.0)
        drawer_tab_dims: dict[str, tuple[int, int]] = {}
        for tab_key in ("homestead", "workshops", "paths", "farming"):
            cdp.evaluate(f"document.querySelector('[data-tab={json.dumps(tab_key)}]')?.click()")
            settle(90)
            d_rect = cdp.evaluate("""
              (() => {
                const card = document.querySelector('.drawer-backdrop:not(.hidden) .build-drawer');
                const r = card ? card.getBoundingClientRect() : null;
                return r ? [Math.round(r.width), Math.round(r.height)] : [0, 0];
              })()
            """)
            drawer_tab_dims[tab_key] = (d_rect[0], d_rect[1])
        drawer_sizes = list(drawer_tab_dims.values())
        if any(abs(w - drawer_sizes[0][0]) > 1 or abs(h - drawer_sizes[0][1]) > 1 for (w, h) in drawer_sizes):
            errors.append(f"BuildDrawer width/height changed across tabs (must stay constant): {drawer_tab_dims}")

        wait_for(
            """(() => {
              const drawer = document.querySelector('.drawer-backdrop:not(.hidden)');
              if (!drawer) return false;
              const imgs = [...drawer.querySelectorAll('img')];
              return imgs.length > 0 && imgs.every(img => img.complete && img.naturalWidth > 0);
            })()""",
            8.0,
        )
        settle(160)
        drawer_check = cdp.evaluate("""
          (() => {
            const drawer = document.querySelector('.drawer-backdrop:not(.hidden)');
            const row = drawer?.querySelector('.drawer-row');
            const imgs = drawer ? [...drawer.querySelectorAll('img')] : [];
            const webpLoaded = imgs.filter(img => (img.currentSrc || img.src || '').includes('.webp') && img.complete && img.naturalWidth > 0).length;
            const goldChips = drawer ? drawer.querySelectorAll('.is-gold').length : 0;
            const closeBtns = drawer ? drawer.querySelectorAll('.insp-x, [data-close]').length : 0;
            const txt = drawer?.innerText || '';
            const topLeft = document.querySelector('#hud-top-left');
            const tlStyle = topLeft ? getComputedStyle(topLeft) : null;
            return {
              imgCount: imgs.length,
              webpLoaded,
              goldChips,
              closeBtns,
              scrollbarWidth: row ? getComputedStyle(row).scrollbarWidth : '',
              hasGoldWord: /\\bgold\\b/i.test(txt),
              hasWtWord: /\\bwt\\b/i.test(txt),
              topLeftOpacity: tlStyle ? tlStyle.opacity : '',
              topLeftVisibility: tlStyle ? tlStyle.visibility : '',
              topLeftDisplay: tlStyle ? tlStyle.display : '',
            };
          })()
        """)
        if (
            drawer_check["webpLoaded"] == 0
            or drawer_check["goldChips"] > 0
            or drawer_check["closeBtns"] > 0
            or drawer_check["scrollbarWidth"] != "none"
            or drawer_check["hasGoldWord"]
            or drawer_check["hasWtWord"]
        ):
            errors.append(f"Build drawer Farms & Pens check failed (thumbs/no-X/no-scrollbar/zero-Gold/zero-wt): {drawer_check}")
        if height <= 480:
            tl_hidden = (
                drawer_check["topLeftOpacity"] == "0"
                or drawer_check["topLeftVisibility"] == "hidden"
                or drawer_check["topLeftDisplay"] == "none"
            )
            if not tl_hidden:
                errors.append(
                    f"Mobile Build Drawer ({width}x{height}) overlap regression: #hud-top-left must be hidden while drawer is open: {drawer_check}"
                )
        shot("v1_03_build_drawer.png")
        # Close Build Drawer via outside backdrop click (no X button!)
        cdp.evaluate("document.querySelector('.drawer-backdrop:not(.hidden)')?.click()")
        settle(180)
        if cdp.evaluate("Boolean(document.querySelector('.drawer-backdrop:not(.hidden)'))"):
            errors.append("BuildDrawer did not close when clicking outside on .drawer-backdrop!")

        # 4. v1_04_inventory_modal.png — Expandable 20-Slot RPG Grid Inventory (constant primary modal dimensions, zero X button, backdrop close)
        cdp.evaluate("document.querySelector('#btn-hud-inventory')?.click()")
        wait_for("Boolean(document.querySelector('#modal-inventory:not(.hidden)'))", 10.0)
        # Select a filled Seed slot first to verify [data-act="discard-seed"] in .rpg-detail
        cdp.evaluate("""
          (() => {
            const modal = document.querySelector('#modal-inventory');
            const seedBtn = modal?.querySelector('.rpg-slot.is-filled.is-seed') || modal?.querySelector('.rpg-slot.is-filled');
            seedBtn?.click();
          })()
        """)
        settle(140)
        seed_detail_check = cdp.evaluate("""
          (() => {
            const modal = document.querySelector('#modal-inventory');
            const txt = modal?.innerText || '';
            return {
              discardSeedBtns: modal ? modal.querySelectorAll('.rpg-detail [data-act="discard-seed"], [data-act="discard-seed"]').length : 0,
              hasWtWord: /\\bwt\\b/i.test(txt),
            };
          })()
        """)
        # Then select a filled Completed Food slot so .rpg-detail shows Feed ([data-invact="stock"]) + Discard ([data-act="compost-item"])
        cdp.evaluate("""
          (() => {
            const modal = document.querySelector('#modal-inventory');
            const filled = [...(modal?.querySelectorAll('.rpg-slot.is-filled') || [])];
            const foodBtn = modal?.querySelector('.rpg-slot.is-filled.is-food') || filled[filled.length - 1];
            foodBtn?.click();
          })()
        """)
        settle(140)
        inv_check = cdp.evaluate("""
          (() => {
            const modal = document.querySelector('#modal-inventory');
            const card = modal?.querySelector('.modal-card');
            const body = modal?.querySelector('.modal-body');
            const cr = card ? card.getBoundingClientRect() : null;
            const tabs = [...(modal?.querySelectorAll('.ex-tab') || [])];
            const allSlots = [...(modal?.querySelectorAll('.rpg-grid .rpg-slot, .rpg-slot') || [])];
            const uniqueSlots = [...new Set(allSlots)];
            const filledSlots = modal ? modal.querySelectorAll('.rpg-slot.is-filled').length : 0;
            const emptySlots = modal ? modal.querySelectorAll('.rpg-slot.is-empty').length : 0;
            const lockedEls = [...(modal?.querySelectorAll('.rpg-slot.is-locked') || [])];
            const lockedTxt = lockedEls.map(el => (el.textContent || '').trim()).join(' ');
            const txt = modal?.innerText || '';
            const sellBtns = modal ? modal.querySelectorAll('[data-invact="sell"], [data-invact="buy-seeds"]').length : 0;
            const stockBtns = modal ? modal.querySelectorAll('[data-invact="stock"]').length : 0;
            const compostBtns = modal ? modal.querySelectorAll('[data-act="compost-item"]').length : 0;
            const closeBtns = modal ? modal.querySelectorAll('.insp-x, [data-close]').length : 0;
            const btnLabels = [...(modal?.querySelectorAll('button') || [])].map(b => (b.textContent || '').trim());
            const hasForbiddenBtn = btnLabels.some(l => /\\bsell\\b|\\bbuy\\b/i.test(l));
            const hasFeedLabel = btnLabels.some(l => /\\bfeed\\b/i.test(l));
            const hasNonRpgItem = /\\b(Milled Lumber|Woven Cloth|Animal Feed|Cut Stone|Flour|Wooden Crate)\\b/i.test(txt);
            return {
              cardW: cr ? Math.round(cr.width) : 0,
              cardH: cr ? Math.round(cr.height) : 0,
              scrollbarWidth: body ? getComputedStyle(body).scrollbarWidth : '',
              closeBtns,
              hasRpgGrid: Boolean(modal?.querySelector('.rpg-grid')),
              hasRpgDetail: Boolean(modal?.querySelector('.rpg-detail')),
              tabCount: tabs.length,
              totalSlots: uniqueSlots.length,
              filledSlots,
              emptySlots,
              unlockedSlots: filledSlots + emptySlots,
              lockedSlots: lockedEls.length,
              hasTh8Lock: /TH\\s*(?:Lv\\.?\\s*)?8/i.test(lockedTxt),
              hasTh10Lock: /TH\\s*(?:Lv\\.?\\s*)?10/i.test(lockedTxt),
              hasCpHeaderText: /\\+\\d+\\s+at\\s+TH/i.test(modal?.querySelector('#inv-summary')?.textContent || ''),
              hasStockpileLink: Boolean(modal?.querySelector('[data-invact="open-barn"]')),
              hasMayorLock: /Mayor/i.test(lockedTxt),
              stockBtns,
              hasFeedLabel,
              compostBtns,
              discardSeedBtns: 0,
              sellBtns,
              hasForbiddenBtn,
              hasNonRpgItem,
              hasGoldWord: /\\bgold\\b/i.test(txt),
              hasWtWord: /\\bwt\\b/i.test(txt),
            };
          })()
        """)
        primary_modal_dims["inventory"] = (inv_check["cardW"], inv_check["cardH"])
        inv_check["discardSeedBtns"] = seed_detail_check["discardSeedBtns"]
        inv_check["hasWtWord"] = inv_check["hasWtWord"] or seed_detail_check["hasWtWord"]
        if (
            not inv_check["hasRpgGrid"]
            or not inv_check["hasRpgDetail"]
            or inv_check["closeBtns"] > 0
            or inv_check["scrollbarWidth"] != "none"
            or inv_check["tabCount"] != 0
            or inv_check["totalSlots"] != 25
            or inv_check["unlockedSlots"] != 20
            or inv_check["filledSlots"] < 2
            or inv_check["emptySlots"] < 4
            or inv_check["lockedSlots"] != 5
            or not inv_check["hasTh8Lock"]
            or not inv_check["hasTh10Lock"]
            or inv_check["hasCpHeaderText"]
            or not inv_check["hasStockpileLink"]
            or inv_check["hasMayorLock"]
            or inv_check["stockBtns"] < 1
            or not inv_check["hasFeedLabel"]
            or inv_check["compostBtns"] < 1
            or inv_check["discardSeedBtns"] < 1
            or inv_check["sellBtns"] > 0
            or inv_check["hasForbiddenBtn"]
            or inv_check["hasNonRpgItem"]
            or inv_check["hasGoldWord"]
            or inv_check["hasWtWord"]
        ):
            errors.append(f"RPG Slot Grid Inventory modal check failed: {inv_check}")
        shot("v1_04_inventory_modal.png")
        # Test 1-tap Stockpile header bridge ([data-invact="open-barn"]) -> closes Inventory & opens BarnModal, then reopen & test backdrop close
        cdp.evaluate("document.querySelector('#modal-inventory [data-invact=\"open-barn\"]')?.click()")
        settle(160)
        bridge_check = cdp.evaluate("""
          ({
            invClosed: Boolean(document.querySelector('#modal-inventory.hidden')),
            barnOpen: Boolean(document.querySelector('#modal-barn:not(.hidden)')),
          })
        """)
        if not bridge_check["invClosed"] or not bridge_check["barnOpen"]:
            errors.append(f"Inventory -> Town Stockpile header bridge failed: {bridge_check}")
        cdp.evaluate("document.querySelector('#modal-barn')?.click()")
        settle(160)
        cdp.evaluate("document.querySelector('#btn-hud-inventory')?.click()")
        wait_for("Boolean(document.querySelector('#modal-inventory:not(.hidden)'))", 5.0)
        # Close Inventory modal via outside backdrop click
        cdp.evaluate("document.querySelector('#modal-inventory')?.click()")
        settle(180)
        if cdp.evaluate("Boolean(document.querySelector('#modal-inventory:not(.hidden)'))"):
            errors.append("#modal-inventory did not close when clicking outside on backdrop!")

        # 5. v1_05_traveling_cart.png — Click #btn-hud-cart -> unified single-view 3 trades (w/ Seed bundle, zero .insp-tabs,
        #    zero X close button, zero wt / +XP) -> claim 1st -> grays out (.is-claimed), other 2 untouched -> claim 2nd & 3rd -> refreshes batch 0 -> batch 1!
        cdp.evaluate("document.querySelector('#btn-hud-cart')?.click()")
        wait_for("document.querySelectorAll('.side-inspector [data-act=\"merchant-trade\"]').length >= 3", 10.0)
        cart_before = cdp.evaluate("""
          (() => {
            const insp = document.querySelector('.side-inspector');
            const card = insp?.querySelector('.insp-card');
            const cr = card ? card.getBoundingClientRect() : null;
            const rows = [...(insp?.querySelectorAll('.insp-cart-offer') || [])];
            const btns = [...(insp?.querySelectorAll('[data-act="merchant-trade"]') || [])];
            const oids = btns.map(b => b.getAttribute('data-offer') || b.getAttribute('data-oid') || '');
            const enabledCount = btns.filter(b => !b.disabled).length;
            const txt = insp?.innerText || '';
            const hasSeedTag = Boolean(insp?.querySelector('.insp-cart-seed-tag')) || /seeds/i.test(txt);
            return {
              cardW: cr ? Math.round(cr.width) : 0,
              cardH: cr ? Math.round(cr.height) : 0,
              closeBtns: insp ? insp.querySelectorAll('.insp-x, [data-close]').length : 0,
              inspTabs: insp ? insp.querySelectorAll('.insp-tabs, [data-insptab]').length : 0,
              hasWtWord: /\\bwt\\b/i.test(txt),
              hasXpTag: /\\+\\s*\\d[\\d,]*\\s*xp\\b/i.test(txt),
              rowCount: rows.length,
              count: btns.length,
              oids,
              enabledCount,
              hasSeeds: hasSeedTag,
              hasCartFooter: Boolean(insp?.querySelector('.insp-cart-footer')),
              subText: insp?.querySelector('.insp-sub')?.textContent || '',
            };
          })()
        """)
        inspector_dims["traveling_cart"] = (cart_before["cardW"], cart_before["cardH"])
        if (
            cart_before["inspTabs"] != 0
            or cart_before["closeBtns"] > 0
            or cart_before["hasWtWord"]
            or cart_before["hasXpTag"]
            or cart_before["rowCount"] != 3
            or cart_before["count"] != 3
            or not cart_before["hasSeeds"]
            or cart_before["enabledCount"] < 3
            or cart_before["hasCartFooter"]
            or "leaves in " not in cart_before["subText"]
        ):
            errors.append(f"Traveling Cart initial single-view 3-trade + Seed bundle check failed: {cart_before}")
        else:
            cdp.evaluate("""
              (() => {
                const btn = document.querySelector('.side-inspector [data-act="merchant-trade"]:not([disabled])');
                btn?.click();
              })()
            """)
            settle(420)
            cart_after = cdp.evaluate("""
              (() => {
                const insp = document.querySelector('.side-inspector');
                const rows = [...(insp?.querySelectorAll('.insp-cart-offer') || [])];
                const btns = [...(insp?.querySelectorAll('[data-act="merchant-trade"]') || [])];
                const activeBtns = btns.filter(b => !b.disabled);
                const activeOids = activeBtns.map(b => b.getAttribute('data-offer') || b.getAttribute('data-oid') || '');
                const claimedRows = insp ? insp.querySelectorAll('.insp-cart-offer.is-claimed, .is-claimed').length : 0;
                return {
                  rowCount: rows.length,
                  claimedRows,
                  activeCount: activeBtns.length,
                  activeOids,
                };
              })()
            """)
            expected_remaining = cart_before["oids"][1:]
            if (
                cart_after["rowCount"] != 3
                or cart_after["claimedRows"] != 1
                or cart_after["activeCount"] != 2
                or cart_after["activeOids"] != expected_remaining
            ):
                errors.append(
                    f"Traveling Cart partial-claim check failed (expected 1 .is-claimed + 2 untouched active trades, no early refresh): before={cart_before}, after={cart_after}"
                )
        shot("v1_05_traveling_cart.png")

        # Complete 2nd & 3rd trades in batch 0 -> assert batch 0 refreshes cleanly into batch 1 (3 fresh offers)
        if cart_before["rowCount"] == 3 and cart_before["enabledCount"] >= 3:
            for _ in range(2):
                cdp.evaluate("""
                  (() => {
                    const btn = document.querySelector('.side-inspector [data-act="merchant-trade"]:not([disabled])');
                    btn?.click();
                  })()
                """)
                settle(420)
            cart_batch1 = cdp.evaluate("""
              (() => {
                const insp = document.querySelector('.side-inspector');
                const rows = [...(insp?.querySelectorAll('.insp-cart-offer') || [])];
                const btns = [...(insp?.querySelectorAll('[data-act="merchant-trade"]') || [])];
                const activeBtns = btns.filter(b => !b.disabled);
                const oids = btns.map(b => b.getAttribute('data-offer') || b.getAttribute('data-oid') || '');
                const claimedRows = insp ? insp.querySelectorAll('.insp-cart-offer.is-claimed, .is-claimed').length : 0;
                return { rowCount: rows.length, claimedRows, activeCount: activeBtns.length, oids };
              })()
            """)
            if (
                cart_batch1["rowCount"] != 3
                or cart_batch1["claimedRows"] != 0
                or cart_batch1["activeCount"] != 3
                or not all("_1_" in oid for oid in cart_batch1["oids"])
            ):
                errors.append(
                    f"Traveling Cart 3rd-trade batch 0 -> batch 1 refresh check failed: before={cart_before}, batch1={cart_batch1}"
                )

        # 6. v1_06_barter_modal.png — Modernized Friends & Barter modal (left tab rail + right scrollable pane, constant primary dims, zero X button, Escape close!)
        cdp.evaluate("document.querySelector('#btn-hud-exchange')?.click()")
        wait_for("Boolean(document.querySelector('.modal-exchange')) && !document.querySelector('.modal-exchange')?.closest('.hidden')", 10.0)
        ex_check = cdp.evaluate("""
          (() => {
            const card = document.querySelector('.modal-backdrop:not(.hidden) .modal-exchange');
            const sidebar = card?.querySelector('.exchange-sidebar');
            const body = card?.querySelector('.modal-body');
            const r = card ? card.getBoundingClientRect() : null;
            const sr = sidebar ? sidebar.getBoundingClientRect() : null;
            const br = body ? body.getBoundingClientRect() : null;
            return {
              w: r ? Math.round(r.width) : 0,
              h: r ? Math.round(r.height) : 0,
              closeBtns: card ? card.querySelectorAll('.insp-x, [data-close]').length : 0,
              scrollbarWidth: body ? getComputedStyle(body).scrollbarWidth : '',
              tabCount: card ? card.querySelectorAll('.exchange-tabs .ex-tab').length : 0,
              leftTabsRightBody: Boolean(sr && br && sr.right <= br.left + 2 && br.width > 200),
              bodyOverflowY: body ? getComputedStyle(body).overflowY : '',
            };
          })()
        """)
        primary_modal_dims["exchange"] = (ex_check["w"], ex_check["h"])
        if (
            ex_check["closeBtns"] > 0
            or ex_check["scrollbarWidth"] != "none"
            or ex_check["tabCount"] != 3
            or not ex_check["leftTabsRightBody"]
            or ex_check["bodyOverflowY"] not in ("auto", "scroll")
        ):
            errors.append(f"Exchange modal modernized split / zero-X / hidden-scrollbar check failed: {ex_check}")
        shot("v1_06_barter_modal.png")
        press_escape()
        settle(180)
        if cdp.evaluate("Boolean(document.querySelector('.modal-backdrop:not(.hidden) .modal-exchange'))"):
            errors.append("ExchangeModal did not close on Escape key!")

        # 6b. Settings + Feedback modal check: Send Feedback lives inside Settings, launches #modal-feedback cleanly!
        cdp.evaluate("document.querySelector('#btn-hud-settings')?.click()")
        if not wait_for("Boolean(document.querySelector('#modal-settings:not(.hidden)'))", 10.0):
            errors.append("Settings modal (#modal-settings) did not open after clicking #btn-hud-settings")
        else:
            set_check = cdp.evaluate("""
              (() => {
                const modal = document.querySelector('#modal-settings');
                const card = modal?.querySelector('.modal-card');
                const body = modal?.querySelector('.modal-body');
                const cols = [...(modal?.querySelectorAll('.tf-split-col') || [])];
                const r = card ? card.getBoundingClientRect() : null;
                const c0 = cols[0] ? cols[0].getBoundingClientRect() : null;
                const c1 = cols[1] ? cols[1].getBoundingClientRect() : null;
                return {
                  hasFeedbackBtn: Boolean(modal?.querySelector('#btn-settings-feedback')),
                  isWideSplit: Boolean(card?.classList.contains('panel-wide-split')),
                  twoColSideBySide: Boolean(c0 && c1 && c0.right <= c1.left + 2),
                  zeroScroll: Boolean(body && body.scrollHeight <= body.clientHeight + 2),
                  w: r ? Math.round(r.width) : 0,
                  h: r ? Math.round(r.height) : 0,
                };
              })()
            """)
            if (
                not set_check["hasFeedbackBtn"]
                or not set_check["isWideSplit"]
                or not set_check["twoColSideBySide"]
                or not set_check["zeroScroll"]
            ):
                errors.append(f"Settings wide 2-column zero-scroll / Send Feedback check failed: {set_check}")
            shot("v1_06b_settings_modal.png")
            cdp.evaluate("document.querySelector('#btn-settings-feedback')?.click()")
            if not wait_for("Boolean(document.querySelector('#modal-feedback:not(.hidden)'))", 10.0):
                errors.append("Feedback modal (#modal-feedback) did not open after clicking #btn-settings-feedback")
            else:
                fb_check = cdp.evaluate("""
                  (() => {
                    const modal = document.querySelector('#modal-feedback');
                    const card = modal?.querySelector('.modal-card');
                    const body = modal?.querySelector('.modal-body');
                    const r = card ? card.getBoundingClientRect() : null;
                    return {
                      closeBtns: modal ? modal.querySelectorAll('.insp-x, [data-close]').length : 0,
                      scrollbarWidth: body ? getComputedStyle(body).scrollbarWidth : '',
                      w: r ? Math.round(r.width) : 0,
                      h: r ? Math.round(r.height) : 0,
                    };
                  })()
                """)
                primary_modal_dims["feedback"] = (fb_check["w"], fb_check["h"])
                if fb_check["closeBtns"] > 0 or fb_check["scrollbarWidth"] != "none":
                    errors.append(
                        f"Feedback modal zero-X / hidden-scrollbar check failed: {fb_check}"
                    )
                cdp.evaluate("document.querySelector('#modal-feedback')?.click()")
                settle(180)
                if cdp.evaluate("Boolean(document.querySelector('#modal-feedback:not(.hidden)'))"):
                    errors.append("#modal-feedback did not close when clicking outside on backdrop!")

        pmodal_sizes = list(primary_modal_dims.values())
        if len(pmodal_sizes) >= 2 and any(
            abs(w - pmodal_sizes[0][0]) > 1 or abs(h - pmodal_sizes[0][1]) > 1 for (w, h) in pmodal_sizes
        ):
            errors.append(
                f"Primary Center Modals do not share a single unified width & height: {primary_modal_dims}"
            )

        def focus_building_via_villagers(name_substr: str) -> None:
            cdp.evaluate("document.querySelector('#hud-villagers')?.click()")
            settle(240)
            cdp.evaluate(f"""
              (() => {{
                const rows = Array.from(document.querySelectorAll('.villagers-popover [data-vpop-focus]'));
                const btn = rows.find(el => (el.textContent || '').includes({json.dumps(name_substr)})) || rows[0];
                btn?.click();
              }})()
            """)
            settle(620)

        # 7a. v1_10_logging_camp.png & v1_11_upgrade_modal.png — Logging Camp fill-level progress bar, larger building icon,
        #     distinct Name vs .insp-lv-pill, header [data-act="open-upgrade"] -> UpgradeModal secondary menu, zero bottom footer, zero 'Ready' text!
        focus_building_via_villagers("Logging Camp")
        settle(320)
        camp_check = cdp.evaluate("""
          (() => {
            const insp = document.querySelector('.side-inspector');
            const card = insp?.querySelector('.insp-card');
            const badge = insp?.querySelector('.insp-badge');
            const titleEl = insp?.querySelector('.insp-title');
            const lvPill = insp?.querySelector('.insp-lv-pill');
            const headUpgradeBtn = insp?.querySelector('.insp-head-actions [data-act="open-upgrade"]');
            const bottomUpgradeFooter = insp?.querySelector('.insp-upgrade-footer');
            const campBar = insp?.querySelector('.insp-camp-bar[role="progressbar"]');
            const singleCol = insp?.querySelector('.insp-single-col');
            const cr = card ? card.getBoundingClientRect() : null;
            const br = badge ? badge.getBoundingClientRect() : null;
            const barR = campBar ? campBar.getBoundingClientRect() : null;
            const txt = insp?.innerText || '';
            return {
              cardW: cr ? Math.round(cr.width) : 0,
              cardH: cr ? Math.round(cr.height) : 0,
              isHalfHeight: Boolean(insp?.classList.contains('is-half-height')),
              badgeW: br ? Math.round(br.width) : 0,
              badgeH: br ? Math.round(br.height) : 0,
              titleText: (titleEl?.textContent || '').trim(),
              lvText: (lvPill?.textContent || '').trim(),
              hasHeadUpgradeBtn: Boolean(headUpgradeBtn),
              hasBottomUpgradeFooter: Boolean(bottomUpgradeFooter),
              hasCampBar: Boolean(campBar) && Boolean(barR && barR.width > 80 && barR.height >= 7),
              campFillNow: campBar ? Number(campBar.getAttribute('aria-valuenow') || '-1') : -1,
              colOverflowY: singleCol ? singleCol.scrollHeight - singleCol.clientHeight : 0,
              closeBtns: insp ? insp.querySelectorAll('.insp-x, [data-close]').length : 0,
              hasReadyWord: /\\bready\\b/i.test(txt),
              hasWtWord: /\\bwt\\b/i.test(txt),
            };
          })()
        """)
        inspector_dims["logging_camp"] = (camp_check["cardW"], camp_check["cardH"])
        if (
            camp_check["badgeW"] < 45
            or camp_check["badgeH"] < 45
            or camp_check["isHalfHeight"]
            or camp_check["titleText"] != "Logging Camp"
            or camp_check["lvText"] != "Lv.1"
            or not camp_check["hasHeadUpgradeBtn"]
            or camp_check["hasBottomUpgradeFooter"]
            or not camp_check["hasCampBar"]
            or camp_check["campFillNow"] <= 0
            or camp_check["colOverflowY"] > 2
            or camp_check["closeBtns"] > 0
            or camp_check["hasReadyWord"]
            or camp_check["hasWtWord"]
        ):
            errors.append(f"Logging Camp fill-bar / header-upgrade / larger-icon / distinct-level / no-Ready check failed: {camp_check}")
        shot("v1_10_logging_camp.png")

        # Open UpgradeModal secondary menu via header upgrade button -> verify details & Escape close!
        cdp.evaluate("document.querySelector('.side-inspector .insp-head-actions [data-act=\"open-upgrade\"]')?.click()")
        if not wait_for("Boolean(document.querySelector('#modal-upgrade:not(.hidden)'))", 5.0):
            errors.append("Tapping header [data-act='open-upgrade'] did not open #modal-upgrade!")
        else:
            upg_check = cdp.evaluate("""
              (() => {
                const modal = document.querySelector('#modal-upgrade:not(.hidden)');
                const card = modal?.querySelector('.modal-card');
                const body = modal?.querySelector('.upgrade-modal-body');
                const cr = card ? card.getBoundingClientRect() : null;
                const txt = modal?.innerText || '';
                return {
                  cardW: cr ? Math.round(cr.width) : 0,
                  cardH: cr ? Math.round(cr.height) : 0,
                  inspOpen: Boolean(document.querySelector('.side-inspector.is-open')),
                  closeBtns: modal ? modal.querySelectorAll('.insp-x, [data-close]').length : 0,
                  scrollbarWidth: body ? getComputedStyle(body).scrollbarWidth : '',
                  deltaRows: modal ? modal.querySelectorAll('.upg-delta-row').length : 0,
                  matChips: modal ? modal.querySelectorAll('.upg-mat-chip').length : 0,
                  hasDurPill: Boolean(modal?.querySelector('.upg-dur-pill')),
                  hasConfirmBtn: Boolean(modal?.querySelector('[data-upg-confirm]')),
                  hasWtWord: /\\bwt\\b/i.test(txt),
                };
              })()
            """)
            submenu_dims["upgrade_modal"] = (upg_check["cardW"], upg_check["cardH"])
            if (
                not upg_check["inspOpen"]
                or upg_check["closeBtns"] > 0
                or upg_check["scrollbarWidth"] != "none"
                or upg_check["deltaRows"] < 1
                or upg_check["matChips"] < 2
                or not upg_check["hasDurPill"]
                or not upg_check["hasConfirmBtn"]
                or upg_check["hasWtWord"]
            ):
                errors.append(f"UpgradeModal secondary menu check failed: {upg_check}")
            shot("v1_11_upgrade_modal.png")
            press_escape()
            settle(160)
            esc_upg_check = cdp.evaluate("""
              ({
                upgOpen: Boolean(document.querySelector('#modal-upgrade:not(.hidden)')),
                inspStillOpen: Boolean(document.querySelector('.side-inspector.is-open')),
              })
            """)
            if esc_upg_check["upgOpen"] or not esc_upg_check["inspStillOpen"]:
                errors.append(f"Escape on UpgradeModal should close ONLY UpgradeModal while keeping SideInspector open: {esc_upg_check}")

        # 7b. v1_07_farm_inspector.png & v1_07b_seed_picker.png — Clean Farm Bed Pills + Secondary SeedPickerModal
        focus_building_via_villagers("Farm Plot")
        settle(320)
        farm_check = cdp.evaluate("""
          (() => {
            const insp = document.querySelector('.side-inspector');
            const card = insp?.querySelector('.insp-card');
            const scrollBody = insp?.querySelector('.insp-scroll-body');
            const leftCol = insp?.querySelector('.insp-split-left');
            const rightPane = insp?.querySelector('.insp-split-right');
            const cr = card ? card.getBoundingClientRect() : null;
            const lr = leftCol ? leftCol.getBoundingClientRect() : null;
            const rr = rightPane ? rightPane.getBoundingClientRect() : null;
            const txt = insp?.innerText || '';
            const bedPills = insp ? insp.querySelectorAll('.farm-bed-pill').length : 0;
            const emptyBedPills = insp ? insp.querySelectorAll('.farm-bed-pill.is-empty[data-act="open-seed-picker"]').length : 0;
            const extraPlantCtas = insp ? insp.querySelectorAll('.farm-bed-cta').length : 0;
            const uprootBtns = insp ? insp.querySelectorAll('[data-act="uproot-bed"]').length : 0;
            const collectBtns = insp ? insp.querySelectorAll('[data-act="collect-all"], [data-act="collect-item"]').length : 0;
            const titleEl = insp?.querySelector('.insp-title');
            const lvPill = insp?.querySelector('.insp-lv-pill');
            return {
              cardW: cr ? Math.round(cr.width) : 0,
              cardH: cr ? Math.round(cr.height) : 0,
              isWideSplit: Boolean(insp?.classList.contains('is-wide-split')),
              splitSideBySide: Boolean(lr && rr && lr.right <= rr.left + 2 && rr.width > 200),
              titleText: (titleEl?.textContent || '').trim(),
              lvText: (lvPill?.textContent || '').trim(),
              scrollbarWidth: scrollBody ? getComputedStyle(scrollBody).scrollbarWidth : '',
              inspTabs: insp ? insp.querySelectorAll('.insp-tabs, [data-insptab]').length : 0,
              hasMove: Boolean(insp?.querySelector('[data-act="move"]')),
              hasDemolish: Boolean(insp?.querySelector('[data-act="demolish"]')),
              closeBtns: insp ? insp.querySelectorAll('.insp-x, [data-close]').length : 0,
              hasReadyWord: /\\bready\\b/i.test(txt),
              hasWtWord: /\\bwt\\b/i.test(txt),
              hasXpTag: /\\+\\s*\\d[\\d,]*\\s*xp\\b/i.test(txt),
              hasUpkeepRate: /-\\s*\\d[\\d,]*\\s*rations\\s*\\/\\s*h/i.test(txt),
              bedPills,
              emptyBedPills,
              extraPlantCtas,
              collectBtns,
              uprootBtns,
            };
          })()
        """)
        inspector_dims["farm_plot"] = (farm_check["cardW"], farm_check["cardH"])
        if (
            farm_check["inspTabs"] != 0
            or not farm_check["isWideSplit"]
            or not farm_check["splitSideBySide"]
            or farm_check["titleText"] != "Farm Plot"
            or farm_check["lvText"] != "Lv.3"
            or farm_check["scrollbarWidth"] != "none"
            or not farm_check["hasMove"]
            or not farm_check["hasDemolish"]
            or farm_check["closeBtns"] > 0
            or farm_check["hasReadyWord"]
            or farm_check["hasWtWord"]
            or farm_check["hasXpTag"]
            or farm_check["hasUpkeepRate"]
            or farm_check["bedPills"] != 4
            or farm_check["emptyBedPills"] != 2
            or farm_check["extraPlantCtas"] != 0
            or farm_check["collectBtns"] < 1
            or farm_check["uprootBtns"] != 2
        ):
            errors.append(f"Unified Farm Plot pill-per-bed inspector check failed: {farm_check}")
        shot("v1_07_farm_inspector.png")

        # Tap empty bed pill -> open second SeedPickerModal -> verify Escape closes ONLY SeedPickerModal -> reopen & plant seeds from Inventory!
        cdp.evaluate("document.querySelector('.side-inspector .farm-bed-pill.is-empty[data-act=\"open-seed-picker\"]')?.click()")
        if not wait_for("Boolean(document.querySelector('#modal-seed-picker:not(.hidden)'))", 5.0):
            errors.append("Tapping empty .farm-bed-pill did not open #modal-seed-picker!")
        else:
            picker_check = cdp.evaluate("""
              (() => {
                const picker = document.querySelector('#modal-seed-picker:not(.hidden)');
                const card = picker?.querySelector('.modal-card');
                const body = picker?.querySelector('.seed-picker-body');
                const cr = card ? card.getBoundingClientRect() : null;
                const inspOpen = Boolean(document.querySelector('.side-inspector.is-open'));
                return {
                  cardW: cr ? Math.round(cr.width) : 0,
                  cardH: cr ? Math.round(cr.height) : 0,
                  inspOpen,
                  closeBtns: picker ? picker.querySelectorAll('.insp-x, [data-close]').length : 0,
                  seedItems: picker ? picker.querySelectorAll('[data-pick-seed]').length : 0,
                  scrollbarWidth: body ? getComputedStyle(body).scrollbarWidth : '',
                };
              })()
            """)
            submenu_dims["seed_picker"] = (picker_check["cardW"], picker_check["cardH"])
            if (
                not picker_check["inspOpen"]
                or picker_check["closeBtns"] > 0
                or picker_check["seedItems"] < 2
                or picker_check["scrollbarWidth"] != "none"
            ):
                errors.append(f"SeedPickerModal check failed: {picker_check}")
            shot("v1_07b_seed_picker.png")
            press_escape()
            settle(160)
            esc_picker_check = cdp.evaluate("""
              ({
                pickerOpen: Boolean(document.querySelector('#modal-seed-picker:not(.hidden)')),
                inspStillOpen: Boolean(document.querySelector('.side-inspector.is-open')),
              })
            """)
            if esc_picker_check["pickerOpen"] or not esc_picker_check["inspStillOpen"]:
                errors.append(f"Escape on SeedPickerModal should close ONLY SeedPickerModal while keeping Farm Plot open: {esc_picker_check}")

            # Re-open SeedPickerModal, enable Fill All, and pick a seed from Inventory!
            cdp.evaluate("document.querySelector('.side-inspector .farm-bed-pill.is-empty[data-act=\"open-seed-picker\"]')?.click()")
            wait_for("Boolean(document.querySelector('#modal-seed-picker:not(.hidden)'))", 5.0)
            cdp.evaluate("document.querySelector('#modal-seed-picker [data-seed-toggle-all]')?.click()")
            settle(100)
            cdp.evaluate("document.querySelector('#modal-seed-picker [data-pick-seed]')?.click()")
            settle(350)
            # v1.0.2 Smart Auto-Exit: filling all empty beds closes both SeedPickerModal and Farm Plot inspector back to town
            after_plant_exit = cdp.evaluate("""
              ({
                pickerClosed: Boolean(document.querySelector('#modal-seed-picker.hidden')),
                inspClosed: !Boolean(document.querySelector('.side-inspector.is-open')),
              })
            """)
            if not after_plant_exit["pickerClosed"] or not after_plant_exit["inspClosed"]:
                errors.append(f"Fill All seed planting should auto-exit both SeedPickerModal and Farm Plot menu to town: {after_plant_exit}")
            focus_building_via_villagers("Farm Plot")
            settle(250)
            after_plant_check = cdp.evaluate("""
              (() => {
                const insp = document.querySelector('.side-inspector');
                return {
                  remainingEmpty: insp ? insp.querySelectorAll('.farm-bed-pill.is-empty').length : -1,
                  uprootAfter: insp ? insp.querySelectorAll('[data-act="uproot-bed"]').length : 0,
                };
              })()
            """)
            if after_plant_check["remainingEmpty"] != 0 or after_plant_check["uprootAfter"] < 4:
                errors.append(f"SeedPickerModal seed selection did not fill open beds cleanly: {after_plant_check}")

        # 8. v1_08_livestock_inspector.png — Unified single-view Sheep Pasture (constant dimensions, zero X, zero Ready, zero wt/Gold)
        focus_building_via_villagers("Sheep Pasture")
        settle(350)
        herd_check = cdp.evaluate("""
          (() => {
            const insp = document.querySelector('.side-inspector');
            const card = insp?.querySelector('.insp-card');
            const leftCol = insp?.querySelector('.insp-split-left');
            const rightPane = insp?.querySelector('.insp-split-right');
            const cr = card ? card.getBoundingClientRect() : null;
            const lr = leftCol ? leftCol.getBoundingClientRect() : null;
            const rr = rightPane ? rightPane.getBoundingClientRect() : null;
            const txt = insp?.innerText || '';
            const addBtn = insp?.querySelector('[data-act="buy-animal"], [data-act="buy-livestock"]');
            const rehomeBtn = insp?.querySelector('[data-act="sell-animal"], [data-act="sell-livestock"]');
            const breedBtn = insp?.querySelector('[data-act="breed-pen"], [data-act="breed-livestock"]');
            return {
              cardW: cr ? Math.round(cr.width) : 0,
              cardH: cr ? Math.round(cr.height) : 0,
              isWideSplit: Boolean(insp?.classList.contains('is-wide-split')),
              splitSideBySide: Boolean(lr && rr && lr.right <= rr.left + 2 && rr.width > 200),
              framedAnimalIcons: insp ? insp.querySelectorAll('.insp-animal-ico').length : 0,
              closeBtns: insp ? insp.querySelectorAll('.insp-x, [data-close]').length : 0,
              inspTabs: insp ? insp.querySelectorAll('.insp-tabs, [data-insptab]').length : 0,
              hasMove: Boolean(insp?.querySelector('[data-act="move"]')),
              hasDemolish: Boolean(insp?.querySelector('[data-act="demolish"]')),
              goldChips: insp ? insp.querySelectorAll('.is-gold').length : 0,
              hasAcquireCost: Boolean(insp?.querySelector('.insp-acquire-chips, .insp-acquire-cost')),
              hasAdd: Boolean(addBtn),
              hasRehome: Boolean(rehomeBtn) && /\\bRehome\\b/i.test(txt),
              hasBreed: Boolean(breedBtn) && /\\bBreed\\b/i.test(txt),
              hasReadyWord: /\\bready\\b/i.test(txt),
              hasGoldWord: /\\bgold\\b/i.test(txt),
              hasWtWord: /\\bwt\\b/i.test(txt),
              hasXpTag: /\\+\\s*\\d[\\d,]*\\s*xp\\b/i.test(txt),
              hasUpkeepRate: /-\\s*\\d[\\d,]*\\s*rations\\s*\\/\\s*h/i.test(txt),
            };
          })()
        """)
        inspector_dims["sheep_pasture"] = (herd_check["cardW"], herd_check["cardH"])
        if (
            herd_check["inspTabs"] != 0
            or not herd_check["isWideSplit"]
            or not herd_check["splitSideBySide"]
            or herd_check["framedAnimalIcons"] < 1
            or herd_check["closeBtns"] > 0
            or herd_check["hasReadyWord"]
            or not herd_check["hasMove"]
            or not herd_check["hasDemolish"]
            or herd_check["goldChips"] > 0
            or not herd_check["hasAcquireCost"]
            or herd_check["hasGoldWord"]
            or herd_check["hasWtWord"]
            or herd_check["hasXpTag"]
            or herd_check["hasUpkeepRate"]
            or not herd_check["hasAdd"]
            or not herd_check["hasRehome"]
            or not herd_check["hasBreed"]
        ):
            errors.append(f"Unified Sheep Pasture inspector zero-Gold / weight-free / no-Ready check failed: {herd_check}")
        shot("v1_08_livestock_inspector.png")

        # 9. v1_09_bakery_inspector.png — Unified single-view Bakery (constant dimensions, zero X, zero Ready, recipes + BOTH Feed & Bag buttons!)
        focus_building_via_villagers("Bakery")
        settle(350)
        bakery_check = cdp.evaluate("""
          (() => {
            const insp = document.querySelector('.side-inspector');
            const card = insp?.querySelector('.insp-card');
            const leftCol = insp?.querySelector('.insp-split-left');
            const rightPane = insp?.querySelector('.insp-split-right');
            const cr = card ? card.getBoundingClientRect() : null;
            const lr = leftCol ? leftCol.getBoundingClientRect() : null;
            const rr = rightPane ? rightPane.getBoundingClientRect() : null;
            const txt = insp?.innerText || '';
            const feedBtns = [...(insp?.querySelectorAll('[data-act="collect-feed"]') || [])];
            const bagBtns = [...(insp?.querySelectorAll('[data-act="collect-item"]') || [])];
            const queueBtns = insp ? insp.querySelectorAll('[data-act="queue-craft"]').length : 0;
            const feedLabels = feedBtns.map(b => (b.textContent || '').trim());
            const bagLabels = bagBtns.map(b => (b.textContent || '').trim());
            return {
              cardW: cr ? Math.round(cr.width) : 0,
              cardH: cr ? Math.round(cr.height) : 0,
              isWideSplit: Boolean(insp?.classList.contains('is-wide-split')),
              splitSideBySide: Boolean(lr && rr && lr.right <= rr.left + 2 && rr.width > 200),
              closeBtns: insp ? insp.querySelectorAll('.insp-x, [data-close]').length : 0,
              inspTabs: insp ? insp.querySelectorAll('.insp-tabs, [data-insptab]').length : 0,
              hasMove: Boolean(insp?.querySelector('[data-act="move"]')),
              hasDemolish: Boolean(insp?.querySelector('[data-act="demolish"]')),
              hasReadyWord: /\\bready\\b/i.test(txt),
              hasWtWord: /\\bwt\\b/i.test(txt),
              hasXpTag: /\\+\\s*\\d[\\d,]*\\s*xp\\b/i.test(txt),
              hasUpkeepRate: /-\\s*\\d[\\d,]*\\s*rations\\s*\\/\\s*h/i.test(txt),
              queueBtns,
              feedLabels,
              bagLabels,
              hasFeedBtn: feedBtns.length > 0 && feedLabels.some(t => /\\bFeed\\b/i.test(t)),
              hasBagBtn: bagBtns.length > 0 && bagLabels.some(t => /\\bBag\\b/i.test(t)),
            };
          })()
        """)
        inspector_dims["bakery"] = (bakery_check["cardW"], bakery_check["cardH"])
        if (
            bakery_check["inspTabs"] != 0
            or not bakery_check["isWideSplit"]
            or not bakery_check["splitSideBySide"]
            or bakery_check["closeBtns"] > 0
            or bakery_check["hasReadyWord"]
            or not bakery_check["hasMove"]
            or not bakery_check["hasDemolish"]
            or bakery_check["hasWtWord"]
            or bakery_check["hasXpTag"]
            or bakery_check["hasUpkeepRate"]
            or bakery_check["queueBtns"] < 1
            or not bakery_check["hasFeedBtn"]
            or not bakery_check["hasBagBtn"]
        ):
            errors.append(f"Unified Bakery inspector Dual Food Collection (Feed + Bag) check failed: {bakery_check}")
        shot("v1_09_bakery_inspector.png")

        cart_dim = inspector_dims.get("traveling_cart")
        camp_dim = inspector_dims.get("logging_camp")
        wide_keys = ("farm_plot", "sheep_pasture", "bakery")
        wide_sizes = [inspector_dims[k] for k in wide_keys if k in inspector_dims]
        if cart_dim and camp_dim:
            if abs(cart_dim[0] - camp_dim[0]) > 1 or abs(cart_dim[1] - camp_dim[1]) > 1:
                errors.append(
                    f"Tier-2 Medium cards (Traveling Cart & Logging Camp) should share exact unified width & height: {inspector_dims}"
                )
        if len(wide_sizes) >= 2 and any(
            abs(w - wide_sizes[0][0]) > 1 or abs(h - wide_sizes[0][1]) > 1 for (w, h) in wide_sizes
        ):
            errors.append(
                f"Wide-split SideInspector cards do not share a unified width & height: {inspector_dims}"
            )
        if cart_dim and wide_sizes and wide_sizes[0][0] <= cart_dim[0] + 150:
            errors.append(
                f"Wide-split SideInspector cards should be meaningfully wider than single-column cards: {inspector_dims}"
            )

        submenu_sizes = list(submenu_dims.values())
        if len(submenu_sizes) >= 2 and any(
            abs(w - submenu_sizes[0][0]) > 1 or abs(h - submenu_sizes[0][1]) > 1 for (w, h) in submenu_sizes
        ):
            errors.append(
                f"Secondary submenus (SeedPickerModal & UpgradeModal) do not share a single unified width & height: {submenu_dims}"
            )

        # Verify Escape closes SideInspector cleanly and zero .insp-x / [data-close] exist anywhere in DOM!
        press_escape()
        settle(160)
        if cdp.evaluate("Boolean(document.querySelector('.side-inspector.is-open'))"):
            errors.append("SideInspector did not close on Escape key!")
        global_close_btns = cdp.evaluate("document.querySelectorAll('.insp-x, [data-close]').length")
        if global_close_btns != 0:
            errors.append(f"Found {global_close_btns} remaining .insp-x / [data-close] close buttons in DOM (expected 0)!")

        # 10. v1_12_villager_cursor_dialogue.png — Live cursor hover over a 3D villager -> turns, looks up, waves & emits contextual dialogue box!
        villager_dlg_check = cdp.evaluate("""
          (async () => {
            const canvas = document.querySelector('canvas');
            if (!canvas) return { found: false, role: '', text: '', pt: null };
            const r = canvas.getBoundingClientRect();
            const waitFrames = (count) => new Promise((resolve) => {
              let n = 0;
              const step = () => (++n >= count ? resolve() : requestAnimationFrame(step));
              requestAnimationFrame(step);
            });
            const moveTo = (cx, cy) => {
              canvas.dispatchEvent(new PointerEvent('pointermove', {
                clientX: Math.round(cx),
                clientY: Math.round(cy),
                pointerType: 'mouse',
                bubbles: true,
              }));
            };

            // 1. Scan open meadow where canvas.dataset.hoveredVillager fires ONLY on an open-ground live villager (never buildings or rim plots)!
            const regions = [
              { x0: 0.56, x1: 0.90, y0: 0.44, y1: 0.78 },
              { x0: 0.14, x1: 0.56, y0: 0.44, y1: 0.80 },
            ];
            let hitPt = null;
            for (const reg of regions) {
              for (let fy = reg.y0; fy <= reg.y1 && !hitPt; fy += 0.04) {
                for (let fx = reg.x0; fx <= reg.x1 && !hitPt; fx += 0.03) {
                  const cx = r.left + r.width * fx;
                  const cy = r.top + r.height * fy;
                  moveTo(cx, cy);
                  await waitFrames(1);
                  if (canvas.dataset.hoveredVillager) {
                    hitPt = [Math.round(cx), Math.round(cy)];
                  }
                }
              }
              if (hitPt) break;
            }

            if (hitPt) {
              if (window.innerHeight <= 480) {
                // Mobile Landscape (915x412): exercise real touch Tap-to-Greet (instant Stage-2 wave + dialogue)!
                const [tx, ty] = hitPt;
                canvas.dispatchEvent(new PointerEvent('pointerleave', { pointerType: 'mouse', bubbles: true }));
                await waitFrames(1);
                canvas.dispatchEvent(new PointerEvent('pointerdown', {
                  pointerId: 7,
                  clientX: tx,
                  clientY: ty,
                  pointerType: 'touch',
                  isPrimary: true,
                  bubbles: true,
                }));
                canvas.dispatchEvent(new PointerEvent('pointerup', {
                  pointerId: 7,
                  clientX: tx,
                  clientY: ty,
                  pointerType: 'touch',
                  isPrimary: true,
                  bubbles: true,
                }));
                for (let k = 0; k < 6; k += 1) {
                  await waitFrames(1);
                  if (document.querySelector('.villager-dialogue-bubble')) break;
                }
              } else {
                // Desktop (1280x720): exercise sustained mouse hover across >= 0.65s Stage-1 -> Stage-2 transition!
                for (let k = 0; k < 24; k += 1) {
                  await waitFrames(1);
                  if (document.querySelector('.villager-dialogue-bubble')) break;
                }
              }
            }

            const dlg = document.querySelector('.villager-dialogue-bubble');
            return {
              found: Boolean(dlg),
              role: (dlg?.querySelector('.vdlg-role')?.textContent || '').trim(),
              text: (dlg?.querySelector('.vdlg-text')?.textContent || '').trim(),
              pt: hitPt,
            };
          })()
        """)
        if (
            not villager_dlg_check["found"]
            or not villager_dlg_check["role"]
            or len(villager_dlg_check["text"]) < 6
        ):
            errors.append(f"Cursor-hover villager reaction & dialogue box (.villager-dialogue-bubble) check failed: {villager_dlg_check}")
        shot("v1_12_villager_cursor_dialogue.png")
        cdp.evaluate("document.querySelector('canvas')?.dispatchEvent(new PointerEvent('pointerleave', { pointerType: 'mouse', bubbles: true }))")
        settle(120)

        # 11. v1_13_th1_guide_pill.png — Load Fresh TH1 via Dev Panel and verify collapsible TH1 Homestead Guide pill beneath Villagers!
        th1_guide_check = cdp.evaluate("""
          (async () => {
            const waitFrames = (count) => new Promise((resolve) => {
              let n = 0;
              const step = () => (++n >= count ? resolve() : requestAnimationFrame(step));
              requestAnimationFrame(step);
            });
            window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
            await waitFrames(1);
            const devBtn = document.querySelector('#btn-hud-dev');
            if (!devBtn) return { ok: false, reason: 'missing #btn-hud-dev' };
            devBtn.click();
            for (let i = 0; i < 20; i += 1) {
              await waitFrames(1);
              if (document.querySelector('#modal-dev:not(.hidden) [data-dev="preset"][data-preset="fresh_th1"]')) break;
            }
            const presetBtn = document.querySelector('#modal-dev [data-dev="preset"][data-preset="fresh_th1"]');
            if (!presetBtn) return { ok: false, reason: 'missing fresh_th1 preset button' };
            presetBtn.click();
            await waitFrames(3);
            if (document.querySelector('#modal-dev:not(.hidden)')) {
              window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
              await waitFrames(2);
            }
            const guide = document.querySelector('#hud-th1-guide');
            const thChip = document.querySelector('#hud-town-hall');
            const villagers = document.querySelector('#hud-villagers');
            if (!guide || guide.classList.contains('hidden') || !villagers || !thChip) {
              return { ok: false, reason: 'guide pill hidden or missing at TH1' };
            }
            const gr = guide.getBoundingClientRect();
            const thr = thChip.getBoundingClientRect();
            const vr = villagers.getBoundingClientRect();
            const stepTxt = (guide.querySelector('#th1-guide-step')?.textContent || '').trim();
            const titleTxt = (guide.querySelector('#th1-guide-title')?.textContent || '').trim();
            const toggleRemoved = !guide.querySelector('#btn-th1-guide-toggle');
            const chipsStayCompact = thr.width <= 170 && vr.width <= 170 && gr.width > vr.width + 20;
            const besideTownHall = gr.left >= thr.right + 2 && Math.abs(gr.top - thr.top) <= 2 && Math.abs(gr.height - thr.height) <= 2;
            return {
              ok: besideTownHall && gr.width > 120 && gr.height >= 36 && toggleRemoved && chipsStayCompact && /1\\/4/.test(stepTxt) && /Cottage/i.test(titleTxt),
              stepTxt,
              titleTxt,
              toggleRemoved,
              chipsStayCompact,
              besideTownHall,
              thWidth: Math.round(thr.width),
              vilWidth: Math.round(vr.width),
              guideWidth: Math.round(gr.width),
              leftGap: Math.round(gr.left - thr.right),
              topDiff: Math.round(gr.top - thr.top),
            };
          })()
        """)
        if not th1_guide_check.get("ok"):
            errors.append(f"TH1 Homestead Guide pill (#hud-th1-guide) check failed: {th1_guide_check}")
        shot("v1_13_th1_guide_pill.png")

        # Zero-buffs, zero-Gold & zero-wt UI copy check on rendered page
        body_txt = cdp.evaluate("document.body.innerText || ''") or ""
        body_lower = body_txt.lower()
        if "temporary buff" in body_lower or "speed boost" in body_lower:
            errors.append("Forbidden buff/boost copy detected in rendered UI!")
        if cdp.evaluate("/\\bwt\\b/i.test(document.body.innerText || '')"):
            errors.append("Forbidden 'wt' weight math string detected in rendered UI!")

        # Collect console, exception, WebGL & HTTP 404 errors
        for ev in cdp.events:
            m = ev.get("method", "")
            p = ev.get("params", {})
            if m == "Runtime.exceptionThrown":
                desc = p.get("exceptionDetails", {}).get("exception", {}).get("description", "")
                errors.append(f"EXCEPTION: {p.get('exceptionDetails', {}).get('text')} {desc[:240]}")
            elif m == "Runtime.consoleAPICalled" and p.get("type") in ("error", "assert"):
                args_txt = " ".join(str(a.get("value", a.get("description", ""))) for a in p.get("args", []))
                errors.append(f"CONSOLE_ERROR: {args_txt}")
            elif m == "Log.entryAdded" and p.get("entry", {}).get("level") == "error":
                errors.append(f"LOG_ERROR: {p['entry'].get('text', '')}")
            elif m == "Runtime.consoleAPICalled" and p.get("type") == "warning":
                txt = " ".join(str(a.get("value", "")) for a in p.get("args", []))
                if "WebGL" in txt or "GL_" in txt:
                    errors.append(f"WEBGL_WARN: {txt}")
            elif m == "Network.responseReceived":
                resp = p.get("response", {})
                if resp.get("status") == 404:
                    errors.append(f"HTTP_404: {resp.get('url', '')}")

        print(f"  [audit {width}x{height}] errors={len(errors)}", flush=True)
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=5)
        except Exception:
            proc.kill()
        shutil.rmtree(profile, ignore_errors=True)

    return errors


def main() -> int:
    ap = argparse.ArgumentParser(description="Trade Frontier v1.0 Gold-Free WebGL2 QA Runner")
    ap.add_argument("--url", default="", help="Optional running dev/preview URL; auto-starts vite preview if omitted")
    ap.add_argument("--out", default=".tmp/qa_v1", help="Output screenshot directory")
    ap.add_argument("--width", type=int, default=915)
    ap.add_argument("--height", type=int, default=412)
    ap.add_argument("--scale", type=float, default=1.0)
    ap.add_argument("--all-viewports", action="store_true", help="Run both Mobile Landscape (915x412) and Desktop (1280x720)")
    ap.add_argument("--landing-only", action="store_true", help="Capture and audit Title Screen + Log In / Create Town views only")
    args = ap.parse_args()

    print("[qa:v1] Building deterministic Gold-Free saveVersion 5 TH7 fixture from src/core/…", flush=True)
    fixtures = build_v1_fixtures()

    preview_proc: subprocess.Popen[bytes] | None = None
    url = args.url
    if not url:
        port = 4179
        preview_proc = subprocess.Popen(
            ["node", "./node_modules/vite/bin/vite.js", "preview", "--host", "127.0.0.1", "--port", str(port)],
            cwd=REPO_ROOT,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        url = f"http://127.0.0.1:{port}/"
        for _ in range(120):
            try:
                with urllib.request.urlopen(url, timeout=1):
                    break
            except Exception:
                time.sleep(0.25)

    all_errors: list[str] = []
    try:
        if args.all_viewports:
            all_errors.extend(run_viewport_qa(url, os.path.join(args.out, "mobile"), 915, 412, 1.0, fixtures, landing_only=args.landing_only))
            all_errors.extend(run_viewport_qa(url, os.path.join(args.out, "desktop"), 1280, 720, 1.0, fixtures, landing_only=args.landing_only))
        else:
            all_errors.extend(run_viewport_qa(url, args.out, args.width, args.height, args.scale, fixtures, landing_only=args.landing_only))
    finally:
        if preview_proc is not None:
            preview_proc.terminate()
            try:
                preview_proc.wait(timeout=5)
            except Exception:
                preview_proc.kill()

    if all_errors:
        print(f"[qa:v1] FAILED with {len(all_errors)} error(s):", flush=True)
        for err in all_errors:
            print("  !", err, flush=True)
        return 1

    print("[qa:v1] ALL CHECKS PASSED — 0 console/WebGL errors, 0 HTTP 404s, all Gold-Free saveVersion 5 assertions verified!", flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
