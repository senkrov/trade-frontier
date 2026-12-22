#!/usr/bin/env python3
"""
Trade Frontier — Real Chromium WebGL2 Before/After Performance Benchmark
Runs directly against Vite dev/preview server via raw CDP WebSocket (zero repo mutations).
Measures:
  1. 1 Hz syncTownState (unchanged layout) ms
  2. Single tree-chop syncTownState rebuild ms
  3. Single building-completion syncTownState rebuild ms
  4. Single road-placement syncTownState rebuild ms
  5. Hover sweep (building -> tree -> empty forest rim -> fence -> grass): ms, invalidateShadows calls,
     GLB instantiations, BufferGeometry allocations, getBoundingClientRect calls
  6. HD renderFrame time (ms) + WebGL draw calls + triangles + console/WebGL errors
"""

from __future__ import annotations

import argparse
import base64
import json
import os
import shutil
import socket
import struct
import subprocess
import sys
import tempfile
import time
import urllib.request
from typing import Any

REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))


class CdpClient:
    def __init__(self, ws_url: str, timeout: float = 120.0) -> None:
        assert ws_url.startswith("ws://")
        rest = ws_url[5:]
        host_port, path = rest.split("/", 1)
        path = "/" + path
        host, port_str = host_port.split(":")
        self.sock = socket.create_connection((host, int(port_str)), timeout=timeout)
        self.sock.settimeout(timeout)
        key = base64.b64encode(os.urandom(16)).decode("ascii")
        req = (
            f"GET {path} HTTP/1.1\r\n"
            f"Host: {host_port}\r\n"
            f"Upgrade: websocket\r\n"
            f"Connection: Upgrade\r\n"
            f"Sec-WebSocket-Key: {key}\r\n"
            f"Sec-WebSocket-Version: 13\r\n\r\n"
        )
        self.sock.sendall(req.encode("ascii"))
        buf = b""
        while b"\r\n\r\n" not in buf:
            chunk = self.sock.recv(4096)
            if not chunk:
                raise RuntimeError("WebSocket handshake closed")
            buf += chunk
        header, self._leftover = buf.split(b"\r\n\r\n", 1)
        if b"101 " not in header.split(b"\r\n", 1)[0]:
            raise RuntimeError(f"WebSocket upgrade failed: {header!r}")
        self._id = 0
        self.events: list[dict[str, Any]] = []

    def _read_exact(self, n: int) -> bytes:
        while len(self._leftover) < n:
            chunk = self.sock.recv(max(4096, n - len(self._leftover)))
            if not chunk:
                raise RuntimeError("WebSocket closed")
            self._leftover += chunk
        out = self._leftover[:n]
        self._leftover = self._leftover[n:]
        return out

    def _send_frame(self, payload: bytes) -> None:
        mask = os.urandom(4)
        length = len(payload)
        hdr = bytearray([0x81])
        if length < 126:
            hdr.append(0x80 | length)
        elif length < 65536:
            hdr.append(0x80 | 126)
            hdr.extend(struct.pack("!H", length))
        else:
            hdr.append(0x80 | 127)
            hdr.extend(struct.pack("!Q", length))
        hdr.extend(mask)
        masked = bytes(b ^ mask[i & 3] for i, b in enumerate(payload))
        self.sock.sendall(bytes(hdr) + masked)

    def _recv_message(self) -> dict[str, Any]:
        chunks: list[bytes] = []
        while True:
            b1, b2 = self._read_exact(2)
            fin = (b1 & 0x80) != 0
            opcode = b1 & 0x0F
            length = b2 & 0x7F
            if length == 126:
                length = struct.unpack("!H", self._read_exact(2))[0]
            elif length == 127:
                length = struct.unpack("!Q", self._read_exact(8))[0]
            if b2 & 0x80:
                mask = self._read_exact(4)
                raw = self._read_exact(length)
                data = bytes(b ^ mask[i & 3] for i, b in enumerate(raw))
            else:
                data = self._read_exact(length)
            if opcode == 0x8:
                raise RuntimeError("WebSocket closed by peer")
            if opcode == 0x9:
                # pong
                continue
            chunks.append(data)
            if fin:
                return json.loads(b"".join(chunks).decode("utf-8"))

    def send(self, method: str, params: dict[str, Any] | None = None, on_event=None) -> dict[str, Any]:
        self._id += 1
        req_id = self._id
        self._send_frame(json.dumps({"id": req_id, "method": method, "params": params or {}}).encode("utf-8"))
        while True:
            msg = self._recv_message()
            if msg.get("id") == req_id:
                if "error" in msg:
                    raise RuntimeError(f"CDP error on {method}: {msg['error']}")
                return msg.get("result", {})
            self.events.append(msg)
            if on_event:
                on_event(msg)

    def pump_events(self, duration_sec: float, on_event=None) -> None:
        end = time.time() + duration_sec
        prev_timeout = self.sock.gettimeout()
        try:
            while time.time() < end:
                rem = max(0.05, end - time.time())
                self.sock.settimeout(min(0.2, rem))
                try:
                    msg = self._recv_message()
                    self.events.append(msg)
                    if on_event:
                        on_event(msg)
                except socket.timeout:
                    pass
        finally:
            self.sock.settimeout(prev_timeout)

    def close(self) -> None:
        try:
            self.sock.close()
        except Exception:
            pass


def find_free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


BENCH_HARNESS_HTML = """<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <link rel="icon" href="data:," />
  <style>
    html, body { margin: 0; padding: 0; width: 100%; height: 100%; overflow: hidden; background: #121617; }
    #bench-canvas { width: 100vw; height: 100vh; display: block; }
  </style>
</head>
<body>
  <canvas id="bench-canvas"></canvas>
</body>
</html>
"""

BENCH_JS = r"""
(async () => {
  const core = await import('/src/core/index.ts');
  const render = await import('/src/render/index.ts');

  const canvas = document.getElementById('bench-canvas');
  const renderer = new render.TownRenderer({
    canvas,
    initialQuality: 'hd',
  });
  renderer.resize(1440, 660, 1.5);
  await renderer.preloadAssets();

  // Build a realistic populated TH5 town (10x10 island = 100x100 micro-cells, ~14 buildings, 20 wild trees, 10 obstacles, ponds, 30 paths/fences, 12 villagers)
  const baseNow = 1796420000000;
  let state = core.generateInitialTownState({
    worldSeed: 7741,
    populateWilderness: true,
    initialTrueTimestampMillis: baseNow,
    clockSource: 'Server Clock',
    isNtpSynced: true,
  });
  state = {
    ...state,
    resources: core.makeCost({
      wood: 250000,
      stone: 250000,
      wheat: 250000,
      food: 250000,
      wool: 120000,
      milledLumber: 120000,
      cutStone: 120000,
    }),
  };

  const placeAny = (type, instant = true) => {
    const bounds = core.computeMapMicroBounds(state);
    if (core.isMacroPlotAlignedBuilding(type)) {
      const targetTerrain = type === 'LOGGING_CAMP' ? 'FOREST' : 'ROCK';
      for (const t of state.tiles) {
        if (t.terrain === targetTerrain && !t.building) {
          const res = core.placeBuildingMicro(state, type, t.row * 10, t.col * 10, { instant });
          if (res.ok) { state = res.newState; return true; }
        }
      }
      return false;
    }
    for (let r = bounds.grassMinMicroRow + 2; r <= bounds.grassMaxMicroRow - 10; r += 2) {
      for (let c = bounds.grassMinMicroCol + 2; c <= bounds.grassMaxMicroCol - 10; c += 2) {
        const res = core.placeBuildingMicro(state, type, r, c, { instant });
        if (res.ok) { state = res.newState; return true; }
      }
    }
    return false;
  };

  // Place cottages & upgrade Town Hall to TH5 (expands island to 10x10!)
  for (let i = 0; i < 4; i++) placeAny('COTTAGE', true);
  for (let lv = 1; lv < 5; lv++) {
    for (const t of state.tiles) {
      if (t.building?.type === 'COTTAGE') {
        while (true) {
          const cur = core.getTileAt(state, t.row, t.col)?.building;
          if (!cur || cur.level >= lv + 1) break;
          const u = core.upgradeBuilding(state, t.row, t.col, { instant: true });
          if (!u.ok) break;
          state = u.newState;
        }
      }
    }
    const thTile = state.tiles.find((t) => t.building?.type === 'TOWN_HALL');
    const up = core.upgradeBuilding(state, thTile.row, thTile.col, { instant: true });
    if (up.ok) state = up.newState;
    placeAny('COTTAGE', true);
  }

  // Place rich mix of production, storage, workshop & rim buildings
  for (const bt of [
    'WHEAT_FARM', 'WHEAT_FARM', 'BAKERY', 'LOGGING_CAMP', 'STONE_QUARRY',
    'WOOD_STORAGE', 'STONE_STORAGE', 'WHEAT_STORAGE', 'SHEEP_PASTURE', 'SAWMILL', 'STONEMASON',
  ]) {
    placeAny(bt, true);
  }

  // Assign workers to several buildings
  for (const t of state.tiles) {
    if (t.building && core.buildingMaxWorkers(t.building) > 0 && t.building.assignedWorkers === 0) {
      const aw = core.assignWorker(state, t.row, t.col, 1);
      if (aw.ok) state = aw.newState;
    }
  }

  // Place 24 paths & 10 fences
  const bounds = core.computeMapMicroBounds(state);
  let placedRoads = 0;
  for (let r = bounds.grassMinMicroRow + 2; r < bounds.grassMaxMicroRow - 2 && placedRoads < 24; r += 1) {
    for (let c = bounds.grassMinMicroCol + 2; c < bounds.grassMaxMicroCol - 2 && placedRoads < 24; c += 1) {
      const pr = core.placePath(state, r, c, placedRoads % 2 === 0 ? 'DIRT_PATH' : 'COBBLE_PATH');
      if (pr.ok) { state = pr.newState; placedRoads += 1; }
    }
  }
  let placedFences = 0;
  for (let r = bounds.grassMinMicroRow + 4; r < bounds.grassMaxMicroRow - 2 && placedFences < 10; r += 1) {
    for (let c = bounds.grassMinMicroCol + 14; c < bounds.grassMaxMicroCol - 2 && placedFences < 10; c += 1) {
      const pr = core.placePath(state, r, c, 'WOOD_FENCE');
      if (pr.ok) { state = pr.newState; placedFences += 1; }
    }
  }

  // Initial sync & warm up shaders/GPU
  renderer.syncTownState(state, { forceRebuild: true });
  renderer.applyCameraPreset('hero', true);
  const gl = renderer.pipeline.renderer.getContext();
  for (let i = 0; i < 6; i++) {
    renderer.renderFrame(0.016, 480 + i * 0.016, 1);
  }
  gl.finish();

  const stats = (arr) => {
    const s = [...arr].sort((a, b) => a - b);
    const mean = s.reduce((a, b) => a + b, 0) / s.length;
    const p50 = s[Math.floor(s.length * 0.5)];
    const p95 = s[Math.min(s.length - 1, Math.floor(s.length * 0.95))];
    const max = s[s.length - 1];
    return {
      n: s.length,
      mean: Number(mean.toFixed(2)),
      p50: Number(p50.toFixed(2)),
      p95: Number(p95.toFixed(2)),
      max: Number(max.toFixed(2)),
    };
  };

  // --- 1. 1 Hz syncTownState (unchanged layout) ---
  const hz1Times = [];
  let simState = state;
  for (let i = 1; i <= 15; i++) {
    const tickRes = core.applyElapsedTrueTime(simState, baseNow + i * 1000, 'Server Clock', true);
    simState = tickRes.newState;
    const t0 = performance.now();
    renderer.syncTownState(simState);
    hz1Times.push(performance.now() - t0);
  }
  state = simState;

  // --- 2. Single tree-chop syncTownState ---
  const treeChopTimes = [];
  for (let i = 0; i < 5 && state.wildTrees.length > 1; i++) {
    const removed = state.wildTrees[0];
    state = { ...state, wildTrees: state.wildTrees.slice(1) };
    const t0 = performance.now();
    renderer.syncTownState(state);
    treeChopTimes.push(performance.now() - t0);
  }

  // --- 3. Single building-completion syncTownState ---
  // Pick 5 inland buildings, toggle under construction -> complete, measure completion sync
  const buildingFinishTimes = [];
  const candidateBuildings = state.tiles
    .filter((t) => t.building && t.terrain === 'GRASS' && t.building.type !== 'TOWN_HALL')
    .slice(0, 5);
  for (const tile of candidateBuildings) {
    const bid = tile.building.id;
    state = {
      ...state,
      tiles: state.tiles.map((t) =>
        t.building?.id === bid
          ? { ...t, building: { ...t.building, isUnderConstruction: true, isUpgrading: false, constructionSecondsRemaining: 1, constructionSecondsTotal: 10 } }
          : t,
      ),
    };
    renderer.syncTownState(state);

    state = {
      ...state,
      tiles: state.tiles.map((t) =>
        t.building?.id === bid
          ? { ...t, building: { ...t.building, isUnderConstruction: false, isUpgrading: false, constructionSecondsRemaining: 0 } }
          : t,
      ),
    };
    const t0 = performance.now();
    renderer.syncTownState(state);
    buildingFinishTimes.push(performance.now() - t0);
  }

  // --- 4. Single road placement syncTownState ---
  const roadPlaceTimes = [];
  let roadCursor = 0;
  for (let r = bounds.grassMinMicroRow + 6; r < bounds.grassMaxMicroRow - 2 && roadCursor < 5; r += 1) {
    for (let c = bounds.grassMinMicroCol + 6; c < bounds.grassMaxMicroCol - 2 && roadCursor < 5; c += 1) {
      const pr = core.placePath(state, r, c, 'COBBLE_PATH');
      if (!pr.ok) continue;
      state = pr.newState;
      const t0 = performance.now();
      renderer.syncTownState(state);
      roadPlaceTimes.push(performance.now() - t0);
      roadCursor += 1;
    }
  }

  // --- 5. Hover sweep (building -> tree -> empty forest rim -> fence -> grass) ---
  // Instrument invalidateShadows, assets.instantiate, BufferGeometry creation, and getBoundingClientRect
  let shadowInvalidations = 0;
  const origInv = renderer.pipeline.invalidateShadows.bind(renderer.pipeline);
  renderer.pipeline.invalidateShadows = () => {
    shadowInvalidations += 1;
    origInv();
  };

  let glbInstantiations = 0;
  const origInst = renderer.assets.instantiate.bind(renderer.assets);
  renderer.assets.instantiate = (...args) => {
    glbInstantiations += 1;
    return origInst(...args);
  };

  let rectCalls = 0;
  const origRect = canvas.getBoundingClientRect.bind(canvas);
  canvas.getBoundingClientRect = () => {
    rectCalls += 1;
    return origRect();
  };

  const bldgSample = state.tiles.find((t) => t.building?.type === 'WHEAT_FARM')?.building;
  const treeSample = state.wildTrees[0];
  const rimSample = state.tiles.find((t) => t.terrain === 'FOREST' && !t.building);
  const fenceKey = Object.entries(state.paths).find(([, v]) => v === 'WOOD_FENCE')?.[0];
  const [fenceR, fenceC] = fenceKey ? fenceKey.split('_').map(Number) : [20, 20];

  const hoverSpecs = [
    bldgSample ? { kind: 'building', buildingId: bldgSample.id } : null,
    treeSample ? { kind: 'tree', treeId: treeSample.id } : null,
    rimSample ? { kind: 'rim_plot', row: rimSample.row, col: rimSample.col } : null,
    { kind: 'path', microRow: fenceR, microCol: fenceC },
    null,
  ];

  // Collect real projected screen points for pickWorldAtClientPoint
  const pickPoints = [];
  if (bldgSample) {
    const p = renderer.projectWorldToScreen((bldgSample.microCol + 3) * 0.5, 0.8, (bldgSample.microRow + 3) * 0.5);
    pickPoints.push({ x: p.x, y: p.y });
  }
  if (treeSample) {
    const p = renderer.projectWorldToScreen((treeSample.microCol + 1) * 0.5, 1.0, (treeSample.microRow + 1) * 0.5);
    pickPoints.push({ x: p.x, y: p.y });
  }
  if (rimSample) {
    const p = renderer.projectWorldToScreen(rimSample.col * 5 + 2.5, 1.2, rimSample.row * 5 + 2.5);
    pickPoints.push({ x: p.x, y: p.y });
  }
  pickPoints.push({ x: 720, y: 330 }, { x: 400, y: 260 }, { x: 980, y: 420 });

  // Measure geometries before/after hover sweeps via renderer.pipeline.renderer.info.memory.geometries
  const geoBefore = renderer.pipeline.renderer.info.memory.geometries;
  const hoverPickTimes = [];
  const hoverHighlightTimes = [];
  let createdGeosDuringHover = 0;
  // Track unique geometry uuids across overlayGroup + standInGroup
  const seenGeoIds = new Set();
  const recordGeos = () => {
    renderer.scene.traverse((obj) => {
      if (obj.isMesh && obj.geometry && !seenGeoIds.has(obj.geometry.uuid)) {
        seenGeoIds.add(obj.geometry.uuid);
        createdGeosDuringHover += 1;
      }
    });
  };
  recordGeos();
  createdGeosDuringHover = 0;

  for (let pass = 0; pass < 10; pass++) {
    for (const pt of pickPoints) {
      const t0 = performance.now();
      renderer.pickWorldAtClientPoint(pt.x, pt.y, 'mouse');
      hoverPickTimes.push(performance.now() - t0);
    }
    for (const sp of hoverSpecs) {
      const t0 = performance.now();
      renderer.setHoverHighlight(sp);
      hoverHighlightTimes.push(performance.now() - t0);
      recordGeos();
    }
  }
  renderer.setHoverHighlight(null);
  const geoAfter = renderer.pipeline.renderer.info.memory.geometries;

  // Restore hooks
  renderer.pipeline.invalidateShadows = origInv;
  renderer.assets.instantiate = origInst;
  canvas.getBoundingClientRect = origRect;

  // --- 6. HD renderFrame steady-state timing (including real GPU gl.finish()) ---
  // Count foliage vs static shadow casters
  let foliageShadowMeshes = 0;
  let foliageShadowInstances = 0;
  let staticShadowMeshes = 0;
  let staticShadowInstances = 0;
  renderer.scene.traverse((obj) => {
    if (!obj.isMesh) return;
    const count = obj.isInstancedMesh ? obj.count : 1;
    if (obj.layers.isEnabled(render.FOLIAGE_SHADOW_LAYER)) {
      foliageShadowMeshes += 1;
      foliageShadowInstances += count;
    }
    if (obj.layers.isEnabled(render.SHADOW_CASTER_LAYER)) {
      staticShadowMeshes += 1;
      staticShadowInstances += count;
    }
  });

  // Warm 2 frames then time 20 steady-state HD frames
  renderer.renderFrame(0.016, 500, 1);
  renderer.renderFrame(0.016, 500.016, 1);
  gl.finish();

  const hdFrameCpuTimes = [];
  const hdFrameTotalTimes = [];
  let lastDrawCalls = 0;
  let lastTriangles = 0;
  for (let f = 0; f < 20; f++) {
    const t0 = performance.now();
    renderer.renderFrame(0.016, 501 + f * 0.016, 1);
    const tCpu = performance.now() - t0;
    gl.finish();
    const tTot = performance.now() - t0;
    hdFrameCpuTimes.push(tCpu);
    hdFrameTotalTimes.push(tTot);
    lastDrawCalls = renderer.pipeline.renderer.info.render.calls;
    lastTriangles = renderer.pipeline.renderer.info.render.triangles;
  }

  return {
    townMeta: {
      thLevel: core.getTownHallLevel(state),
      tiles: state.tiles.length,
      buildings: state.tiles.filter((t) => t.building).length,
      wildTrees: state.wildTrees.length,
      obstacles: state.groundObstacles.length,
      ponds: state.ponds.length,
      paths: Object.keys(state.paths).length,
      shadowMapRes: renderer.graphicsProfile.shadowMapRes,
      tier: renderer.graphicsProfile.tier,
      isShadowBlitActive: Boolean(renderer.pipeline.isShadowBlitActive),
      glErrorAfterFrames: gl.getError(),
      foliageShadowMeshes,
      foliageShadowInstances,
      staticShadowMeshes,
      staticShadowInstances,
      lastDrawCalls,
      lastTriangles,
      layerRebuildCounts: typeof renderer.getLayerRebuildCounts === 'function' ? renderer.getLayerRebuildCounts() : null,
    },
    hz1SyncMs: stats(hz1Times),
    treeChopRebuildMs: stats(treeChopTimes),
    buildingCompleteRebuildMs: stats(buildingFinishTimes),
    roadPlaceRebuildMs: stats(roadPlaceTimes),
    hoverPickMs: stats(hoverPickTimes),
    hoverHighlightMs: stats(hoverHighlightTimes),
    hoverCounters: {
      shadowInvalidations,
      glbInstantiations,
      rectCalls,
      newGeosObserved: createdGeosDuringHover,
      rendererGeoDelta: geoAfter - geoBefore,
    },
    hdFrameCpuMs: stats(hdFrameCpuTimes),
    hdFrameGpuSyncMs: stats(hdFrameTotalTimes),
  };
})()
"""


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--label", default="bench")
    parser.add_argument("--out", default="")
    args = parser.parse_args()

    vite_port = find_free_port()
    cdp_port = find_free_port()
    user_data_dir = tempfile.mkdtemp(prefix="tf_perf_cdp_")

    vite_proc = subprocess.Popen(
        ["node", "node_modules/vite/bin/vite.js", "--host", "127.0.0.1", "--port", str(vite_port), "--strictPort"],
        cwd=REPO_ROOT,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
    )
    chrome_proc = None
    cdp = None
    console_errors: list[str] = []

    try:
        # Wait for Vite
        url = f"http://127.0.0.1:{vite_port}/"
        for _ in range(100):
            if vite_proc.poll() is not None:
                out = vite_proc.stdout.read().decode("utf-8", errors="replace") if vite_proc.stdout else ""
                raise RuntimeError(f"Vite exited early ({vite_proc.returncode}): {out}")
            try:
                with urllib.request.urlopen(url, timeout=1.0) as r:
                    if r.status == 200:
                        break
            except Exception:
                time.sleep(0.25)
        else:
            raise RuntimeError("Vite dev server failed to start")

        chrome_bin = shutil.which("chromium") or shutil.which("chromium-browser") or shutil.which("google-chrome")
        if not chrome_bin:
            raise RuntimeError("Chromium not found")

        chrome_proc = subprocess.Popen(
            [
                chrome_bin,
                "--headless=new",
                f"--remote-debugging-port={cdp_port}",
                f"--user-data-dir={user_data_dir}",
                "--no-sandbox",
                "--disable-setuid-sandbox",
                "--disable-dev-shm-usage",
                "--use-gl=angle",
                "--use-angle=swiftshader",
                "--enable-unsafe-swiftshader",
                "--enable-webgl",
                "--ignore-gpu-blocklist",
                "--window-size=1440,660",
                "about:blank",
            ],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )

        # Wait for CDP
        ws_url = ""
        for _ in range(60):
            try:
                with urllib.request.urlopen(f"http://127.0.0.1:{cdp_port}/json/list", timeout=1.0) as r:
                    targets = json.loads(r.read().decode("utf-8"))
                    for t in targets:
                        if t.get("type") == "page" and t.get("webSocketDebuggerUrl"):
                            ws_url = t["webSocketDebuggerUrl"]
                            break
                if ws_url:
                    break
            except Exception:
                time.sleep(0.2)
        if not ws_url:
            raise RuntimeError("CDP page target not found")

        cdp = CdpClient(ws_url, timeout=180.0)
        cdp.send("Page.enable")
        cdp.send("Runtime.enable")
        cdp.send("Log.enable")
        cdp.send("Emulation.setDeviceMetricsOverride", {
            "width": 1440,
            "height": 660,
            "deviceScaleFactor": 1.5,
            "mobile": False,
        })

        # Intercept only /__bench.html to avoid booting main.ts auto-auth while loading real Vite ESM modules
        cdp.send("Fetch.enable", {
            "patterns": [{"urlPattern": f"http://127.0.0.1:{vite_port}/__bench.html"}]
        })

        def handle_event(ev: dict[str, Any]) -> None:
            m = ev.get("method")
            p = ev.get("params", {})
            if m == "Fetch.requestPaused":
                rid = p["requestId"]
                body_b64 = base64.b64encode(BENCH_HARNESS_HTML.encode("utf-8")).decode("ascii")
                cdp.send("Fetch.fulfillRequest", {
                    "requestId": rid,
                    "responseCode": 200,
                    "responseHeaders": [{"name": "Content-Type", "value": "text/html; charset=utf-8"}],
                    "body": body_b64,
                })
            elif m == "Runtime.consoleAPICalled":
                if p.get("type") in ("error", "warning"):
                    txt = " ".join(str(a.get("value", a.get("description", ""))) for a in p.get("args", []))
                    if "WebGL" in txt or p.get("type") == "error":
                        console_errors.append(f"[{p.get('type')}] {txt}")
            elif m == "Runtime.exceptionThrown":
                desc = p.get("exceptionDetails", {}).get("exception", {}).get("description", str(p))
                console_errors.append(f"[exception] {desc}")
            elif m == "Log.entryAdded":
                entry = p.get("entry", {})
                if entry.get("level") in ("error", "warning"):
                    txt = entry.get("text", "")
                    if "WebGL" in txt or entry.get("level") == "error":
                        console_errors.append(f"[log:{entry.get('level')}] {txt}")

        cdp.send("Page.navigate", {"url": f"http://127.0.0.1:{vite_port}/__bench.html"}, on_event=handle_event)
        cdp.pump_events(1.0, on_event=handle_event)

        res = cdp.send(
            "Runtime.evaluate",
            {
                "expression": BENCH_JS,
                "awaitPromise": True,
                "returnByValue": True,
            },
            on_event=handle_event,
        )
        if "exceptionDetails" in res:
            raise RuntimeError(f"Benchmark JS exception: {res['exceptionDetails']}")
        payload = res.get("result", {}).get("value", {})
        payload["label"] = args.label
        payload["consoleErrors"] = console_errors

        out_text = json.dumps(payload, indent=2)
        print(out_text)
        if args.out:
            with open(args.out, "w", encoding="utf-8") as f:
                f.write(out_text + "\n")
        return 0
    finally:
        if cdp:
            cdp.close()
        if chrome_proc:
            chrome_proc.terminate()
            try:
                chrome_proc.wait(timeout=5)
            except Exception:
                chrome_proc.kill()
        if vite_proc:
            vite_proc.terminate()
            try:
                vite_proc.wait(timeout=5)
            except Exception:
                vite_proc.kill()
        shutil.rmtree(user_data_dir, ignore_errors=True)


if __name__ == "__main__":
    sys.exit(main())
