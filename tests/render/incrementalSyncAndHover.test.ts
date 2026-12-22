import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import {
  CELL_WORLD_SIZE,
  RIM_TERRACE_ELEVATION,
  SUBDIVISIONS_PER_PLOT,
  applyDevFinishTimers,
  computeMapMicroBounds,
  confirmBuildPlacement,
  expandTownMapForLevel,
  generateInitialTownState,
  getGroundObstacleAtMicro,
  getPathAt,
  getPondAtMicro,
  getTileAt,
  getWildTreeAtMicro,
  isCellOccupiedByBuilding,
  placeTileItem,
  removeTileItem,
  type TownState,
} from '../../src/core';
import {
  IsometricCameraController,
  PlacementTerritoryGridOverlay,
  SELECTION_PALETTES,
  SelectionHighlighter,
  TerritoryBorderOverlay,
  buildMeadowOccupancyGrid,
  computeWorldDirtyKeys,
  createQuackSharedUniforms,
  evaluatePondFieldForPond,
  evaluateRimTerraceElevation,
  isCellOpenInOccupancyGrid,
  tryBlitWebGL2DepthFramebuffer,
} from '../../src/render';
import { RoadRibbonSystem } from '../../src/render/roadRibbonBuilder';
import {
  buildContourGlowGeometry,
  buildContourRingGeometry,
  buildPlacementGridGeometry,
} from '../../src/render/interactionOverlays';

/** Ground-truth brute-force cell check matching the legacy wildlife O(N²) helper. */
function bruteForceIsOpenMeadowCell(
  state: TownState,
  microRow: number,
  microCol: number,
  clearance = 0,
): boolean {
  for (let dr = -clearance; dr <= clearance; dr += 1) {
    for (let dc = -clearance; dc <= clearance; dc += 1) {
      const r = microRow + dr;
      const c = microCol + dc;
      if (r < 0 || c < 0) return false;
      const tile = getTileAt(
        state,
        Math.floor(r / SUBDIVISIONS_PER_PLOT),
        Math.floor(c / SUBDIVISIONS_PER_PLOT),
      );
      if (!tile || tile.terrain !== 'GRASS') return false;
      if (isCellOccupiedByBuilding(state, r, c)) return false;
      if (getWildTreeAtMicro(state, r, c)) return false;
      if (getGroundObstacleAtMicro(state, r, c)) return false;
      if (getPondAtMicro(state, r, c)) return false;
      if (getPathAt(state, r, c)) return false;
    }
  }
  return true;
}

function buildRichTestTown(): TownState {
  let st = generateInitialTownState({ worldSeed: 2026 });
  st = {
    ...st,
    pantryRations: 5_000,
    inventory: {
      WOOD: 5000,
      STONE: 5000,
      WHEAT: 5000,
      WOOL: 5000,
      MILLED_LUMBER: 5000,
      CUT_STONE: 5000,
    },
  };
  // Expand step-by-step to TH5 so we have ponds, dense wild trees, obstacles, and plenty of room
  for (let lv = 2; lv <= 5; lv += 1) {
    const exp = expandTownMapForLevel(st, lv, true);
    st = {
      ...st,
      tiles: exp.tiles.map((t) =>
        t.building?.type === 'TOWN_HALL'
          ? { ...t, building: { ...t.building, level: lv } }
          : t,
      ),
      wildTrees: exp.wildTrees,
      groundObstacles: exp.groundObstacles,
      ponds: exp.ponds,
    };
  }
  // Clear a small central strip (with margin for 3×3 wild tree footprints) for controlled building + rotated 2x1 gate/bench placement
  st = {
    ...st,
    wildTrees: st.wildTrees.filter(
      (t) => !(t.microRow >= 49 && t.microRow <= 69 && t.microCol >= 29 && t.microCol <= 57),
    ),
    groundObstacles: st.groundObstacles.filter(
      (o) => !(o.microRow >= 49 && o.microRow <= 69 && o.microCol >= 29 && o.microCol <= 57),
    ),
    ponds: st.ponds.filter(
      (p) => !p.cells.some((c) => c.row >= 52 && c.row <= 66 && c.col >= 32 && c.col <= 54),
    ),
  };
  // Place 1 completed Cottage first so the town has 2 idle villagers to construct both the Cottage & Farm Plot below
  const helperCot = confirmBuildPlacement(st, 'COTTAGE', 60, 34);
  if (helperCot.ok) {
    const fin = applyDevFinishTimers(helperCot.newState, 'BUILDS');
    if (fin.ok) st = fin.newState;
  }
  // Place a rotated Cottage, a Farm Plot, a flat road, a fence, and both unrotated & rotated 2x1 gates/benches
  const cottageRes = confirmBuildPlacement(st, 'COTTAGE', 54, 34, true);
  if (cottageRes.ok) st = cottageRes.newState;
  const farmRes = confirmBuildPlacement(st, 'FARM_PLOT', 54, 42, false);
  if (farmRes.ok) st = farmRes.newState;

  const r1 = placeTileItem(st, 53, 34, 'DIRT_PATH');
  if (r1.ok) st = r1.newState;
  const r2 = placeTileItem(st, 53, 36, 'WOOD_FENCE');
  if (r2.ok) st = r2.newState;
  const g1 = placeTileItem(st, 53, 38, 'WOOD_GATE', false); // 2 cols wide
  if (g1.ok) st = g1.newState;
  const b1 = placeTileItem(st, 53, 41, 'WOOD_BENCH', true); // 2 rows tall (rotated)
  if (b1.ok) st = b1.newState;

  return st;
}

describe('O(1) Wildlife Meadow Occupancy Grid & Pond AABB Field', () => {
  it('matches brute-force isOpenMeadowCell 1:1 across every grass cell for clearance=0 and clearance=1', () => {
    const state = buildRichTestTown();
    const bounds = computeMapMicroBounds(state);
    const grid = buildMeadowOccupancyGrid(state, bounds);

    let openCount0 = 0;
    let openCount1 = 0;
    for (let r = bounds.grassMinMicroRow - 1; r <= bounds.grassMaxMicroRow + 1; r += 1) {
      for (let c = bounds.grassMinMicroCol - 1; c <= bounds.grassMaxMicroCol + 1; c += 1) {
        const fast0 = isCellOpenInOccupancyGrid(grid, r, c, 0);
        const slow0 = bruteForceIsOpenMeadowCell(state, r, c, 0);
        expect(fast0, `clearance=0 mismatch at (${r}, ${c})`).toBe(slow0);
        if (fast0) openCount0 += 1;

        const fast1 = isCellOpenInOccupancyGrid(grid, r, c, 1);
        const slow1 = bruteForceIsOpenMeadowCell(state, r, c, 1);
        expect(fast1, `clearance=1 mismatch at (${r}, ${c})`).toBe(slow1);
        if (fast1) openCount1 += 1;
      }
    }

    // Confirm both open & blocked cells were tested (including rotated 2x1 path second cell)
    expect(openCount0).toBeGreaterThan(100);
    expect(openCount1).toBeGreaterThan(50);
    expect(isCellOpenInOccupancyGrid(grid, 53, 39, 0)).toBe(false); // 2nd cell of horizontal WOOD_GATE
    expect(isCellOpenInOccupancyGrid(grid, 54, 41, 0)).toBe(false); // 2nd cell of vertical WOOD_BENCH
  });

  it('pond AABB early-exit returns exact 0 far from pond, >0.4 at shoreline cells, and >1.0 at pond center', () => {
    const state = buildRichTestTown();
    const pond = state.ponds[0];
    expect(pond).toBeDefined();
    if (!pond) return;

    const firstCell = pond.cells[0]!;
    const cx = (firstCell.col + 0.5) * CELL_WORLD_SIZE;
    const cz = (firstCell.row + 0.5) * CELL_WORLD_SIZE;
    expect(evaluatePondFieldForPond(pond, cx, cz)).toBeGreaterThan(0.4);
    if (pond.shape) {
      expect(evaluatePondFieldForPond(pond, pond.shape.centerX, pond.shape.centerZ)).toBeGreaterThan(1.0);
    }
    expect(evaluatePondFieldForPond(pond, -100, -100)).toBe(0);
    expect(evaluatePondFieldForPond(pond, cx + 25, cz + 25)).toBe(0);
  });
});

describe('Layered World Dirty Keys (computeWorldDirtyKeys)', () => {
  it('keeps all dirty keys identical on resource/clock-only 1 Hz ticks', () => {
    const base = buildRichTestTown();
    const k0 = computeWorldDirtyKeys(base);

    const ticked: TownState = {
      ...base,
      worldClockSeconds: base.worldClockSeconds + 1,
      inventory: { ...base.inventory, WOOD: (base.inventory.WOOD ?? 0) + 5 },
      pantryRations: base.pantryRations - 1,
      tiles: base.tiles.map((t) =>
        t.building
          ? {
              ...t,
              building: {
                ...t.building,
                storedItems: { ...t.building.storedItems, WOOD: (t.building.storedItems.WOOD ?? 0) + 2 },
              },
            }
          : t,
      ),
    };
    const k1 = computeWorldDirtyKeys(ticked);
    expect(k1).toEqual(k0);
  });

  it('isolates inland wild tree felling without invalidating terrain, horizon, rim, floraBase, or roads', () => {
    const base = buildRichTestTown();
    expect(base.wildTrees.length).toBeGreaterThan(0);
    const k0 = computeWorldDirtyKeys(base);

    const chopped: TownState = {
      ...base,
      wildTrees: base.wildTrees.slice(1),
    };
    const k1 = computeWorldDirtyKeys(chopped);

    expect(k1.layoutSignature).not.toBe(k0.layoutSignature);
    expect(k1.terrainKey).toBe(k0.terrainKey);
    expect(k1.pondsKey).toBe(k0.pondsKey);
    expect(k1.horizonKey).toBe(k0.horizonKey);
    expect(k1.rimKey).toBe(k0.rimKey);
    expect(k1.floraBaseKey).toBe(k0.floraBaseKey);
    expect(k1.flatRoadsKey).toBe(k0.flatRoadsKey);
    expect(k1.pathConstructsKey).toBe(k0.pathConstructsKey);
  });

  it('isolates flat road placement strictly to flatRoadsKey without touching pathConstructs or terrain', () => {
    const base = buildRichTestTown();
    const k0 = computeWorldDirtyKeys(base);

    const placed = placeTileItem(base, 53, 35, 'COBBLE_PATH');
    expect(placed.ok).toBe(true);
    if (!placed.ok) return;
    const k1 = computeWorldDirtyKeys(placed.newState);

    expect(k1.flatRoadsKey).not.toBe(k0.flatRoadsKey);
    expect(k1.pathConstructsKey).toBe(k0.pathConstructsKey);
    expect(k1.terrainKey).toBe(k0.terrainKey);
    expect(k1.horizonKey).toBe(k0.horizonKey);
    expect(k1.rimKey).toBe(k0.rimKey);
    expect(k1.floraBaseKey).toBe(k0.floraBaseKey);
  });

  it('isolates fence/torch placement strictly to pathConstructsKey without touching flatRoads or terrain', () => {
    const base = buildRichTestTown();
    const k0 = computeWorldDirtyKeys(base);

    const placed = placeTileItem(base, 53, 37, 'WOOD_TORCH');
    expect(placed.ok).toBe(true);
    if (!placed.ok) return;
    const k1 = computeWorldDirtyKeys(placed.newState);

    expect(k1.pathConstructsKey).not.toBe(k0.pathConstructsKey);
    expect(k1.flatRoadsKey).toBe(k0.flatRoadsKey);
    expect(k1.terrainKey).toBe(k0.terrainKey);
    expect(k1.horizonKey).toBe(k0.horizonKey);
    expect(k1.rimKey).toBe(k0.rimKey);
  });

  it('isolates Cottage completion/upgrade without touching terrain, horizon, rim, roads, or fences', () => {
    const base = buildRichTestTown();
    const cottage = base.tiles.find((t) => t.building?.type === 'COTTAGE' && t.building.isUnderConstruction)?.building;
    expect(cottage).toBeDefined();
    if (!cottage) return;
    const k0 = computeWorldDirtyKeys(base);

    const finished: TownState = {
      ...base,
      tiles: base.tiles.map((t) =>
        t.building?.id === cottage.id
          ? {
              ...t,
              building: {
                ...t.building,
                isUnderConstruction: false,
                constructionSecondsRemaining: 0,
              },
            }
          : t,
      ),
    };
    const k1 = computeWorldDirtyKeys(finished);

    expect(k1.layoutSignature).not.toBe(k0.layoutSignature);
    expect(k1.terrainKey).toBe(k0.terrainKey);
    expect(k1.horizonKey).toBe(k0.horizonKey);
    expect(k1.rimKey).toBe(k0.rimKey);
    expect(k1.floraBaseKey).toBe(k0.floraBaseKey);
    expect(k1.flatRoadsKey).toBe(k0.flatRoadsKey);
    expect(k1.pathConstructsKey).toBe(k0.pathConstructsKey);
  });

  it('invalidates pathConstructsKey when a Farm Plot finishes so adjacent fences snap to its wall sockets', () => {
    const base = buildRichTestTown();
    const farm = base.tiles.find((t) => t.building?.type === 'FARM_PLOT')?.building;
    expect(farm?.isUnderConstruction).toBe(true);
    if (!farm) return;
    const k0 = computeWorldDirtyKeys(base);

    const finished: TownState = {
      ...base,
      tiles: base.tiles.map((t) =>
        t.building?.id === farm.id
          ? {
              ...t,
              building: {
                ...t.building,
                isUnderConstruction: false,
                constructionSecondsRemaining: 0,
              },
            }
          : t,
      ),
    };
    const k1 = computeWorldDirtyKeys(finished);

    expect(k1.pathConstructsKey).not.toBe(k0.pathConstructsKey);
    expect(k1.terrainKey).toBe(k0.terrainKey);
    expect(k1.horizonKey).toBe(k0.horizonKey);
    expect(k1.rimKey).toBe(k0.rimKey);
  });

  it('invalidates only terrainKey & rimKey when placing a flat rim Logging Camp (keeping horizonKey & floraBaseKey cached)', () => {
    let base = buildRichTestTown();
    // Finish active builds so an idle villager can build the Logging Camp
    const fin0 = applyDevFinishTimers(base, 'BUILDS');
    if (fin0.ok) base = fin0.newState;
    const forestTile = base.tiles.find((t) => t.terrain === 'FOREST' && !t.building);
    expect(forestTile).toBeDefined();
    if (!forestTile) return;
    const k0 = computeWorldDirtyKeys(base);

    const placed = confirmBuildPlacement(
      base,
      'LOGGING_CAMP',
      forestTile.row * SUBDIVISIONS_PER_PLOT,
      forestTile.col * SUBDIVISIONS_PER_PLOT,
    );
    expect(placed.ok).toBe(true);
    if (!placed.ok) return;
    const fin1 = applyDevFinishTimers(placed.newState, 'BUILDS');
    const finalState = fin1.ok ? fin1.newState : placed.newState;
    const k1 = computeWorldDirtyKeys(finalState);

    expect(k1.terrainKey).not.toBe(k0.terrainKey);
    expect(k1.rimKey).not.toBe(k0.rimKey);
    expect(k1.horizonKey).toBe(k0.horizonKey);
    expect(k1.floraBaseKey).toBe(k0.floraBaseKey);
    expect(k1.pondsKey).toBe(k0.pondsKey);
    expect(k1.flatRoadsKey).toBe(k0.flatRoadsKey);
    expect(k1.pathConstructsKey).toBe(k0.pathConstructsKey);
  });

  it('invalidates terrain, ponds, horizon, rim, and floraBase on pond fill and TH expansion', () => {
    const base = buildRichTestTown();
    const k0 = computeWorldDirtyKeys(base);

    // Pond fill
    const pondFilled: TownState = { ...base, ponds: base.ponds.slice(1) };
    const kPond = computeWorldDirtyKeys(pondFilled);
    expect(kPond.pondsKey).not.toBe(k0.pondsKey);
    expect(kPond.terrainKey).not.toBe(k0.terrainKey);
    expect(kPond.horizonKey).not.toBe(k0.horizonKey);
    expect(kPond.floraBaseKey).not.toBe(k0.floraBaseKey);

    // TH5 -> TH6 expansion
    const exp6 = expandTownMapForLevel(base, 6, true);
    const expanded: TownState = {
      ...base,
      tiles: exp6.tiles,
      wildTrees: exp6.wildTrees,
      groundObstacles: exp6.groundObstacles,
      ponds: exp6.ponds,
    };
    const kExp = computeWorldDirtyKeys(expanded);
    expect(kExp.boundsKey).not.toBe(k0.boundsKey);
    expect(kExp.terrainKey).not.toBe(k0.terrainKey);
    expect(kExp.horizonKey).not.toBe(k0.horizonKey);
    expect(kExp.rimKey).not.toBe(k0.rimKey);
    expect(kExp.floraBaseKey).not.toBe(k0.floraBaseKey);
  });
});

describe('SelectionHighlighter Zero-Allocation Pre-Allocated Buffers', () => {
  it('reuses identical grounded ring & glow BufferGeometry instances with ZERO X-ray GreaterDepth meshes', () => {
    const hl = new SelectionHighlighter({ enableBounce: false });
    const meshes = hl.group.children.filter((c): c is THREE.Mesh => (c as THREE.Mesh).isMesh);
    expect(meshes.length).toBe(2);
    // Regression guard: selection highlight MUST stay solid/depth-tested and never show behind buildings
    for (const m of meshes) {
      const mat = m.material as THREE.Material;
      expect(mat.depthTest).toBe(true);
      expect(mat.depthFunc).not.toBe(THREE.GreaterDepth);
    }

    const initialGeos = meshes.map((m) => m.geometry);
    expect(hl.hasSelection).toBe(false);
    expect(meshes.every((m) => !m.visible)).toBe(true);

    const flatTerrain = () => 0;
    for (let i = 0; i < 20; i += 1) {
      if (i % 2 === 0) {
        hl.show({
          shape: {
            type: 'rect',
            cx: 20 + i,
            cz: 20 + i,
            halfW: 1.5 + (i % 3) * 0.6,
            halfH: 1.5 + (i % 2) * 0.5,
            cornerRadius: 0.3,
          },
          palette: SELECTION_PALETTES.building,
          terrain: flatTerrain,
          ringWidth: 0.18,
          bounce: false,
        });
      } else {
        hl.show({
          shape: { type: 'circle', cx: 18 + i, cz: 22, radius: 0.6 + (i % 4) * 0.15 },
          palette: SELECTION_PALETTES.tree,
          terrain: flatTerrain,
          ringWidth: 0.14,
          bounce: false,
        });
      }

      expect(hl.hasSelection).toBe(true);
      expect(meshes.every((m) => m.visible)).toBe(true);
      for (let mIdx = 0; mIdx < meshes.length; mIdx += 1) {
        expect(meshes[mIdx]!.geometry).toBe(initialGeos[mIdx]);
        expect(meshes[mIdx]!.geometry.drawRange.count).toBeGreaterThan(0);
      }

      hl.clear();
      expect(hl.hasSelection).toBe(false);
      expect(meshes.every((m) => !m.visible)).toBe(true);
    }

    hl.dispose();
  });
});

describe('WebGL2 Shadow Depth Blit State Safety & Automatic Fallback', () => {
  function makeMockGl(opts: { scissorEnabled?: boolean; errorAfterBlit?: number } = {}) {
    let scissor = Boolean(opts.scissorEnabled);
    let blitted = false;
    const bindings = new Map<number, WebGLFramebuffer | null>();
    const calls: string[] = [];

    const gl = {
      READ_FRAMEBUFFER: 0x8ca8,
      DRAW_FRAMEBUFFER: 0x8ca9,
      DEPTH_BUFFER_BIT: 0x00000100,
      NEAREST: 0x2600,
      SCISSOR_TEST: 0x0c11,
      NO_ERROR: 0,
      isEnabled: vi.fn((cap: number) => (cap === 0x0c11 ? scissor : false)),
      disable: vi.fn((cap: number) => {
        if (cap === 0x0c11) {
          scissor = false;
          calls.push('disable:SCISSOR');
        }
      }),
      enable: vi.fn((cap: number) => {
        if (cap === 0x0c11) {
          scissor = true;
          calls.push('enable:SCISSOR');
        }
      }),
      bindFramebuffer: vi.fn((target: number, fb: WebGLFramebuffer | null) => {
        bindings.set(target, fb);
        calls.push(`bind:${target === 0x8ca8 ? 'READ' : 'DRAW'}:${fb === null ? 'null' : 'fbo'}`);
      }),
      blitFramebuffer: vi.fn(() => {
        blitted = true;
        calls.push('blit');
      }),
      getError: vi.fn(() => {
        if (blitted && opts.errorAfterBlit) return opts.errorAfterBlit;
        return 0;
      }),
    };

    return {
      gl,
      calls,
      getScissor: () => scissor,
      getBinding: (t: number) => bindings.get(t),
    };
  }

  it('blits depth cleanly while saving/restoring SCISSOR_TEST and resetting READ_FRAMEBUFFER to null', () => {
    const mock = makeMockGl({ scissorEnabled: true });
    const srcFbo = { id: 'src' } as unknown as WebGLFramebuffer;
    const dstFbo = { id: 'dst' } as unknown as WebGLFramebuffer;

    const res = tryBlitWebGL2DepthFramebuffer({
      gl: mock.gl,
      srcFbo,
      dstFbo,
      srcWidth: 4096,
      srcHeight: 4096,
      dstWidth: 4096,
      dstHeight: 4096,
      verifyGlError: true,
    });

    expect(res.blitted).toBe(true);
    expect(mock.gl.blitFramebuffer).toHaveBeenCalledWith(
      0,
      0,
      4096,
      4096,
      0,
      0,
      4096,
      4096,
      mock.gl.DEPTH_BUFFER_BIT,
      mock.gl.NEAREST,
    );
    expect(mock.getScissor()).toBe(true);
    expect(mock.getBinding(mock.gl.READ_FRAMEBUFFER)).toBeNull();
    expect(mock.getBinding(mock.gl.DRAW_FRAMEBUFFER)).toBe(dstFbo);
    expect(mock.calls).toEqual([
      'disable:SCISSOR',
      'bind:READ:fbo',
      'bind:DRAW:fbo',
      'blit',
      'bind:READ:null',
      'bind:DRAW:fbo',
      'enable:SCISSOR',
    ]);
  });

  it('returns fallback reason and STILL restores WebGL2 bindings & scissor when gl.getError() reports format mismatch', () => {
    const mock = makeMockGl({ scissorEnabled: true, errorAfterBlit: 0x0502 });
    const srcFbo = { id: 'src' } as unknown as WebGLFramebuffer;
    const dstFbo = { id: 'dst' } as unknown as WebGLFramebuffer;

    const res = tryBlitWebGL2DepthFramebuffer({
      gl: mock.gl,
      srcFbo,
      dstFbo,
      srcWidth: 2048,
      srcHeight: 2048,
      dstWidth: 2048,
      dstHeight: 2048,
      verifyGlError: true,
    });

    expect(res.blitted).toBe(false);
    expect(res.fallbackReason).toBe('gl_error_1282');
    expect(mock.getScissor()).toBe(true);
    expect(mock.getBinding(mock.gl.READ_FRAMEBUFFER)).toBeNull();
    expect(mock.getBinding(mock.gl.DRAW_FRAMEBUFFER)).toBe(dstFbo);
  });

  it('rejects self-blit (feedback-loop guard) and mismatched dimensions without calling blitFramebuffer', () => {
    const mock = makeMockGl();
    const sameFbo = { id: 'same' } as unknown as WebGLFramebuffer;
    const otherFbo = { id: 'other' } as unknown as WebGLFramebuffer;

    const r1 = tryBlitWebGL2DepthFramebuffer({
      gl: mock.gl,
      srcFbo: sameFbo,
      dstFbo: sameFbo,
      srcWidth: 2048,
      srcHeight: 2048,
      dstWidth: 2048,
      dstHeight: 2048,
      verifyGlError: true,
    });
    expect(r1.blitted).toBe(false);
    expect(r1.fallbackReason).toBe('invalid_fbo');

    const r2 = tryBlitWebGL2DepthFramebuffer({
      gl: mock.gl,
      srcFbo: sameFbo,
      dstFbo: otherFbo,
      srcWidth: 4096,
      srcHeight: 4096,
      dstWidth: 2048,
      dstHeight: 2048,
      verifyGlError: true,
    });
    expect(r2.blitted).toBe(false);
    expect(r2.fallbackReason).toBe('size_mismatch');
    expect(mock.gl.blitFramebuffer).not.toHaveBeenCalled();
  });
});

describe('IsometricCameraController Cached Rect & Immediate Post-Scroll Hover Recovery', () => {
  it('caches canvas getBoundingClientRect across repeated raycasts and immediately restores hover on cursor movement after wheel pan', () => {
    const winListeners = new Map<string, Set<EventListener>>();
    const canvasListeners = new Map<string, Set<EventListener>>();
    const prevWindow = globalThis.window;

    const fakeWindow = {
      addEventListener: (type: string, fn: EventListener) => {
        if (!winListeners.has(type)) winListeners.set(type, new Set());
        winListeners.get(type)!.add(fn);
      },
      removeEventListener: (type: string, fn: EventListener) => {
        winListeners.get(type)?.delete(fn);
      },
    };
    (globalThis as unknown as { window: unknown }).window = fakeWindow;

    let rectCalls = 0;
    const fakeCanvas = {
      addEventListener: (type: string, fn: EventListener) => {
        if (!canvasListeners.has(type)) canvasListeners.set(type, new Set());
        canvasListeners.get(type)!.add(fn);
      },
      removeEventListener: (type: string, fn: EventListener) => {
        canvasListeners.get(type)?.delete(fn);
      },
      getBoundingClientRect: () => {
        rectCalls += 1;
        return { left: 0, top: 0, width: 1440, height: 660 };
      },
      setPointerCapture: () => {},
    } as unknown as HTMLCanvasElement;

    try {
      const cam = new IsometricCameraController(fakeCanvas);
      cam.setViewportSize(1440, 660);
      const rectCallsAfterInit = rectCalls;

      // 25 hover raycasts must trigger ZERO additional getBoundingClientRect() reflows
      for (let i = 0; i < 25; i += 1) {
        cam.getRaycasterForClientPoint(200 + i * 10, 300);
      }
      expect(rectCalls).toBe(rectCallsAfterInit);

      const wheelPanStates: boolean[] = [];
      const hoverCalls: [number, number][] = [];
      cam.onWheelPanStateChange = (p) => wheelPanStates.push(p);
      cam.onPointerHover = (x, y) => hoverCalls.push([x, y]);

      // Simulate active 2-finger trackpad scroll
      const wheelHandler = Array.from(canvasListeners.get('wheel') ?? [])[0]!;
      wheelHandler({
        preventDefault: () => {},
        deltaX: 12,
        deltaY: 0,
        deltaMode: 0,
        ctrlKey: false,
        metaKey: false,
        shiftKey: false,
        clientX: 400,
        clientY: 300,
      } as unknown as WheelEvent);
      expect(cam.isWheelPanning).toBe(true);
      expect(wheelPanStates).toEqual([true]);

      // Immediately move cursor >= 2px: hover suppression must drop immediately and fire onPointerHover!
      const moveHandler = Array.from(winListeners.get('pointermove') ?? [])[0]!;
      moveHandler({
        pointerId: 1,
        pointerType: 'mouse',
        target: fakeCanvas,
        clientX: 420,
        clientY: 310,
      } as unknown as PointerEvent);

      expect(cam.isWheelPanning).toBe(false);
      expect(wheelPanStates).toEqual([true, false]);
      expect(hoverCalls).toEqual([[420, 310]]);

      cam.dispose();
    } finally {
      (globalThis as unknown as { window: unknown }).window = prevWindow;
    }
  });

  it('routes single-finger brush drag before preview drag, keeps crosshair cursor, yields cleanly on 2nd finger pinch, and clears on blur', () => {
    const winListeners = new Map<string, Set<EventListener>>();
    const canvasListeners = new Map<string, Set<EventListener>>();
    const prevWindow = globalThis.window;

    const fakeWindow = {
      addEventListener: (type: string, fn: EventListener) => {
        if (!winListeners.has(type)) winListeners.set(type, new Set());
        winListeners.get(type)!.add(fn);
      },
      removeEventListener: (type: string, fn: EventListener) => {
        winListeners.get(type)?.delete(fn);
      },
    };
    (globalThis as unknown as { window: unknown }).window = fakeWindow;

    const fakeCanvas = {
      addEventListener: (type: string, fn: EventListener) => {
        if (!canvasListeners.has(type)) canvasListeners.set(type, new Set());
        canvasListeners.get(type)!.add(fn);
      },
      removeEventListener: (type: string, fn: EventListener) => {
        canvasListeners.get(type)?.delete(fn);
      },
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 1280, height: 720 }),
      setPointerCapture: () => {},
    } as unknown as HTMLCanvasElement;

    try {
      const cam = new IsometricCameraController(fakeCanvas);
      cam.setViewportSize(1280, 720);
      const startTargetX = cam.target.x;
      const startTargetZ = cam.target.z;

      const brushMoves: [number, number][] = [];
      let brushStarts = 0;
      let brushEnds = 0;
      let previewStarts = 0;
      let taps = 0;
      const dragStates: boolean[] = [];

      cam.onBrushDragStart = () => {
        brushStarts += 1;
        return true;
      };
      cam.onBrushDragMove = (x, y) => brushMoves.push([x, y]);
      cam.onBrushDragEnd = () => {
        brushEnds += 1;
      };
      cam.onPreviewDragStart = () => {
        previewStarts += 1;
        return true;
      };
      cam.onTap = () => {
        taps += 1;
      };
      cam.onDragStateChange = (d) => dragStates.push(d);

      const downHandler = Array.from(canvasListeners.get('pointerdown') ?? [])[0]!;
      const moveHandler = Array.from(winListeners.get('pointermove') ?? [])[0]!;
      const upHandler = Array.from(winListeners.get('pointerup') ?? [])[0]!;
      const blurHandler = Array.from(winListeners.get('blur') ?? [])[0]!;

      // 1. Primary left-drag brush suppresses preview drag, pan, tap, and setDraggingState(true)
      downHandler({
        pointerId: 1,
        pointerType: 'mouse',
        button: 0,
        clientX: 300,
        clientY: 300,
      } as unknown as PointerEvent);
      expect(brushStarts).toBe(1);
      expect(previewStarts).toBe(0);
      expect(dragStates).toEqual([]);

      moveHandler({
        pointerId: 1,
        pointerType: 'mouse',
        target: fakeCanvas,
        clientX: 380,
        clientY: 340,
      } as unknown as PointerEvent);
      expect(brushMoves).toEqual([[380, 340]]);
      expect(cam.target.x).toBeCloseTo(startTargetX, 5);
      expect(cam.target.z).toBeCloseTo(startTargetZ, 5);
      expect(dragStates).toEqual([]);

      upHandler({
        type: 'pointerup',
        pointerId: 1,
        pointerType: 'mouse',
        target: fakeCanvas,
        clientX: 380,
        clientY: 340,
      } as unknown as PointerEvent);
      expect(brushEnds).toBe(1);
      expect(taps).toBe(0);

      // 2. Second finger down transitions cleanly out of brush drag into 2-finger pinch
      downHandler({
        pointerId: 10,
        pointerType: 'touch',
        button: 0,
        clientX: 400,
        clientY: 300,
      } as unknown as PointerEvent);
      expect(brushStarts).toBe(2);
      downHandler({
        pointerId: 11,
        pointerType: 'touch',
        button: 0,
        clientX: 500,
        clientY: 300,
      } as unknown as PointerEvent);
      expect(brushEnds).toBe(2);
      expect(dragStates).toEqual([true]);

      // 3. Window blur clears active brush drag safely
      upHandler({ type: 'pointerup', pointerId: 10, pointerType: 'touch', clientX: 400, clientY: 300 } as unknown as PointerEvent);
      upHandler({ type: 'pointerup', pointerId: 11, pointerType: 'touch', clientX: 500, clientY: 300 } as unknown as PointerEvent);
      downHandler({ pointerId: 20, pointerType: 'mouse', button: 0, clientX: 320, clientY: 280 } as unknown as PointerEvent);
      expect(brushStarts).toBe(3);
      blurHandler(new Event('blur'));
      expect(brushEnds).toBe(3);

      cam.dispose();
    } finally {
      (globalThis as unknown as { window: unknown }).window = prevWindow;
    }
  });
});

describe('Flat North Rim & Territory Overlays', () => {
  it('keeps playable NW/NE rim plots strictly flat at y = 0 while rising outer hills strictly beyond the rim', () => {
    expect(RIM_TERRACE_ELEVATION).toBe(0);
    const state = generateInitialTownState({ populateWilderness: false });
    const bounds = computeMapMicroBounds(state);
    const grassMinX = bounds.grassMinMicroCol * CELL_WORLD_SIZE;
    const grassMinZ = bounds.grassMinMicroRow * CELL_WORLD_SIZE;

    // Playable meadow and playable NW/NE rim (0..5u outside meadow) sit identically flat at y = 0
    expect(evaluateRimTerraceElevation(bounds, grassMinX + 5, grassMinZ + 5)).toBe(0);
    expect(evaluateRimTerraceElevation(bounds, grassMinX - 2.5, grassMinZ + 10)).toBe(0);
    expect(evaluateRimTerraceElevation(bounds, grassMinX + 10, grassMinZ - 2.5)).toBe(0);
    expect(evaluateRimTerraceElevation(bounds, grassMinX - 4.9, grassMinZ - 4.9)).toBe(0);

    // Outer backcountry behind the playable rim gently climbs into forested hills
    expect(evaluateRimTerraceElevation(bounds, grassMinX - 10, grassMinZ - 10)).toBeGreaterThan(0.2);
  });

  it('syncs TerritoryBorderOverlay and toggles PlacementTerritoryGridOverlay visibility/sub-grid cleanly', () => {
    const state = generateInitialTownState({ populateWilderness: false });
    const border = new TerritoryBorderOverlay();
    border.sync(state);
    expect(border.group.children.length).toBe(2);
    // Syncing again with identical bounds is a no-op
    const firstMesh = border.group.children[0];
    border.sync(state);
    expect(border.group.children[0]).toBe(firstMesh);
    border.dispose();

    const grid = new PlacementTerritoryGridOverlay();
    expect(grid.group.visible).toBe(false);
    grid.syncBounds(state);
    expect(grid.group.children.length).toBe(1);
    grid.setMode(true, false);
    expect(grid.group.visible).toBe(true);
    grid.setMode(true, true);
    expect(grid.group.visible).toBe(true);
    grid.setMode(false, false);
    expect(grid.group.visible).toBe(false);
    grid.dispose();
  });

  it('RoadRibbonSystem incrementally rebuilds only touched 8x8 sectors and reuses a single persistent ShaderMaterial', () => {
    let state = buildRichTestTown();
    // Place roads across multiple distinct 8x8 micro-cell sectors
    for (const [r, c] of [
      [22, 22],
      [22, 24],
      [34, 34],
      [48, 22],
      [48, 48],
      [58, 58],
    ] as const) {
      const res = placeTileItem(state, r, c, 'DIRT_PATH');
      if (res.ok) state = res.newState;
    }

    const rrs = new RoadRibbonSystem(createQuackSharedUniforms());
    rrs.sync(state, true);
    const initialSectorCount = rrs.rebuiltSectorCount;
    expect(initialSectorCount).toBeGreaterThanOrEqual(4);
    const firstMesh = rrs.group.children[0] as THREE.Mesh;
    const sharedMat = firstMesh.material;
    const untouchedMesh = rrs.group.children.find(
      (m) => m.name !== firstMesh.name,
    ) as THREE.Mesh | undefined;

    // No-op sync rebuilds 0 sectors
    rrs.sync(state, false);
    expect(rrs.rebuiltSectorCount).toBe(0);

    // Adding 1 road at (56, 56) touches only local sector(s) and keeps persistent material + distant sectors
    const added = placeTileItem(state, 56, 56, 'COBBLE_PATH');
    expect(added.ok).toBe(true);
    if (!added.ok) return;
    rrs.sync(added.newState, false);
    expect(rrs.rebuiltSectorCount).toBeGreaterThanOrEqual(1);
    expect(rrs.rebuiltSectorCount).toBeLessThanOrEqual(4);
    for (const child of rrs.group.children) {
      expect((child as THREE.Mesh).material).toBe(sharedMat);
    }
    if (untouchedMesh && !untouchedMesh.name.includes('_')) {
      expect(rrs.group.children).toContain(untouchedMesh);
    }

    // Removing that single road also rebuilds only local sector(s)
    const removed = removeTileItem(added.newState, 56, 56);
    expect(removed.ok).toBe(true);
    if (!removed.ok) return;
    rrs.sync(removed.newState, false);
    expect(rrs.rebuiltSectorCount).toBeGreaterThanOrEqual(1);
    expect(rrs.rebuiltSectorCount).toBeLessThanOrEqual(4);

    rrs.dispose();
  });

  it('Exact-bounds Dirt Path fills full 1.0x1.0u bounds and incrementally melds flush against newly placed adjacent resources/buildings', () => {
    let state = generateInitialTownState({ worldSeed: 404 });
    state = { ...state, wildTrees: [], groundObstacles: [], ponds: [] };
    // Place an isolated 2x2 micro-cell Dirt Path at micro (44, 24) -> exact [12.0, 13.0] x [22.0, 23.0] on open TH1 meadow
    const p = placeTileItem(state, 44, 24, 'DIRT_PATH');
    expect(p.ok).toBe(true);
    if (!p.ok) return;
    state = p.newState;

    const rrs = new RoadRibbonSystem(createQuackSharedUniforms());
    rrs.sync(state, true);
    // Sector (5, 3) = (5 << 12) | 3 = 20483 holds the isolated test Dirt Path at (44, 24),
    // alongside Town Hall Lv.1's 4 seamless civic dirt-square sectors ((3..4, 3..4)).
    const testSectorName = `RoadRibbon_Dirt_${(5 << 12) | 3}`;
    const mesh0 = rrs.group.children.find((m) => m.name === testSectorName) as THREE.Mesh | undefined;
    expect(mesh0).toBeDefined();
    if (!mesh0) return;
    mesh0.geometry.computeBoundingBox();
    const bb0 = mesh0.geometry.boundingBox!;
    expect(bb0.min.x).toBeCloseTo(12.0, 4);
    expect(bb0.max.x).toBeCloseTo(13.0, 4);
    expect(bb0.min.z).toBeCloseTo(22.0, 4);
    expect(bb0.max.z).toBeCloseTo(23.0, 4);

    // Placing a Cottage directly North of the Dirt Path (rows 38..43, cols 22..27) must trigger incremental sector meld
    const b = confirmBuildPlacement(state, 'COTTAGE', 38, 22);
    expect(b.ok).toBe(true);
    if (!b.ok) return;
    rrs.sync(b.newState, false);
    expect(rrs.rebuiltSectorCount).toBeGreaterThanOrEqual(1);

    const mesh1 = rrs.group.children.find((m) => m.name === testSectorName) as THREE.Mesh | undefined;
    expect(mesh1).toBeDefined();
    if (!mesh1) return;
    mesh1.geometry.computeBoundingBox();
    const bb1 = mesh1.geometry.boundingBox!;
    // North edge tucks cleanly (-0.06u) under the Cottage skirt for a zero-crack seam while open sides remain exact!
    expect(bb1.min.z).toBeLessThan(22.0);
    expect(bb1.min.z).toBeGreaterThan(21.92);
    expect(bb1.max.z).toBeCloseTo(23.0, 4);
    expect(bb1.min.x).toBeCloseTo(12.0, 4);
    expect(bb1.max.x).toBeCloseTo(13.0, 4);

    rrs.dispose();
  });

  it('Option 3B Cobblestone Path emits exact 1.0x1.0u Voronoi flagstones with upward +Y winding and flush building meld', () => {
    let state = generateInitialTownState({ worldSeed: 405 });
    state = {
      ...state,
      wildTrees: [],
      groundObstacles: [],
      ponds: [],
      inventory: {
        WOOD: 500,
        STONE: 500,
        WHEAT: 500,
        MILLED_LUMBER: 500,
        CUT_STONE: 500,
      },
      tiles: state.tiles.map((t) =>
        t.building?.type === 'TOWN_HALL'
          ? { ...t, building: { ...t.building, level: 5 } }
          : t,
      ),
    };
    // Place an isolated 2x2 micro-cell Cobblestone Path at micro (44, 24) -> exact [12.0, 13.0] x [22.0, 23.0]
    const p = placeTileItem(state, 44, 24, 'COBBLE_PATH');
    expect(p.ok).toBe(true);
    if (!p.ok) return;
    state = p.newState;

    const rrs = new RoadRibbonSystem(createQuackSharedUniforms());
    rrs.sync(state, true);
    const testCobbleSectorName = `RoadRibbon_Cobble_${(5 << 12) | 3}`;
    const mesh0 = rrs.group.children.find((m) => m.name === testCobbleSectorName) as THREE.Mesh | undefined;
    expect(mesh0).toBeDefined();
    if (!mesh0) return;
    expect(mesh0.name).toContain('RoadRibbon_Cobble_');
    mesh0.geometry.computeBoundingBox();
    const bb0 = mesh0.geometry.boundingBox!;
    expect(bb0.min.x).toBeCloseTo(12.0, 4);
    expect(bb0.max.x).toBeCloseTo(13.0, 4);
    expect(bb0.min.z).toBeCloseTo(22.0, 4);
    expect(bb0.max.z).toBeCloseTo(23.0, 4);
    // Flagstones rise gently above COBBLE_BASE_Y = 0.0155
    expect(bb0.max.y).toBeGreaterThan(0.018);

    // Verify ALL triangles in the Option 3B cobble road have upward (+Y) geometric winding (never backface-culled!)
    const pos = mesh0.geometry.getAttribute('position') as THREE.BufferAttribute;
    const idx = mesh0.geometry.getIndex()!;
    let horizontalTris = 0;
    for (let i = 0; i < idx.count; i += 3) {
      const ia = idx.getX(i);
      const ib = idx.getX(i + 1);
      const ic = idx.getX(i + 2);
      const ax = pos.getX(ia);
      const ay = pos.getY(ia);
      const az = pos.getZ(ia);
      const abx = pos.getX(ib) - ax;
      const aby = pos.getY(ib) - ay;
      const abz = pos.getZ(ib) - az;
      const acx = pos.getX(ic) - ax;
      const acy = pos.getY(ic) - ay;
      const acz = pos.getZ(ic) - az;
      const ny = abz * acx - abx * acz;
      expect(ny).toBeGreaterThanOrEqual(-1e-9);
      if (Math.abs(aby) < 1e-6 && Math.abs(acy) < 1e-6) {
        expect(ny).toBeGreaterThan(0);
        horizontalTris += 1;
      }
    }
    expect(horizontalTris).toBeGreaterThan(40);

    // Placing a Cottage directly North triggers incremental meld tuck (-0.06u) on COBBLE_PATH too!
    const b = confirmBuildPlacement(state, 'COTTAGE', 38, 22);
    expect(b.ok).toBe(true);
    if (!b.ok) return;
    rrs.sync(b.newState, false);
    expect(rrs.rebuiltSectorCount).toBeGreaterThanOrEqual(1);

    const mesh1 = rrs.group.children.find((m) => m.name === testCobbleSectorName) as THREE.Mesh | undefined;
    expect(mesh1).toBeDefined();
    if (!mesh1) return;
    mesh1.geometry.computeBoundingBox();
    const bb1 = mesh1.geometry.boundingBox!;
    expect(bb1.min.z).toBeLessThan(22.0);
    expect(bb1.min.z).toBeGreaterThan(21.92);
    expect(bb1.max.z).toBeCloseTo(23.0, 4);
    expect(bb1.min.x).toBeCloseTo(12.0, 4);
    expect(bb1.max.x).toBeCloseTo(13.0, 4);

    rrs.dispose();
  });

  it('Paths emit zero green-verge vertices, fill 100% area with flagstones, and seamlessly pave through adjacent gates & corner-pocket lamps', () => {
    let state = generateInitialTownState({ worldSeed: 406 });
    state = {
      ...state,
      wildTrees: [],
      groundObstacles: [],
      ponds: [],
      inventory: {
        WOOD: 1000,
        STONE: 1000,
        MILLED_LUMBER: 1000,
        CUT_STONE: 1000,
      },
      tiles: state.tiles.map((t) =>
        t.building?.type === 'TOWN_HALL'
          ? { ...t, building: { ...t.building, level: 6 } }
          : t,
      ),
    };

    // Place a Dirt Path at (44, 24) and Cobble Path L-bend at (44, 26), (46, 26), (46, 28)
    for (const [r, c, kind] of [
      [44, 24, 'DIRT_PATH'],
      [44, 26, 'COBBLE_PATH'],
      [46, 26, 'COBBLE_PATH'],
      [46, 28, 'COBBLE_PATH'],
    ] as const) {
      const p = placeTileItem(state, r, c, kind);
      expect(p.ok).toBe(true);
      if (p.ok) state = p.newState;
    }

    // Place a Cobblestone Gate touching the North edge of Cobble (44, 26) at (43, 26) (2x1)
    const gateRes = placeTileItem(state, 43, 26, 'STONE_GATE', false);
    expect(gateRes.ok).toBe(true);
    if (gateRes.ok) state = gateRes.newState;

    // Place a corner-pocket Street Lamp at (45, 28) (bounded on West by (45, 27) Cobble and South by (46, 28) Cobble!)
    const lampRes = placeTileItem(state, 45, 28, 'STREET_LAMP');
    expect(lampRes.ok).toBe(true);
    if (lampRes.ok) state = lampRes.newState;

    const rrs = new RoadRibbonSystem(createQuackSharedUniforms());
    rrs.sync(state, true);

    const testSectorSk = (5 << 12) | 3;
    let dirtMesh: THREE.Mesh | null = null;
    let cobbleMesh: THREE.Mesh | null = null;
    for (const child of rrs.group.children) {
      const m = child as THREE.Mesh;
      if (m.name === `RoadRibbon_Dirt_${testSectorSk}`) dirtMesh = m;
      if (m.name === `RoadRibbon_Cobble_${testSectorSk}`) cobbleMesh = m;
    }
    expect(dirtMesh).not.toBeNull();
    expect(cobbleMesh).not.toBeNull();

    // Verify ZERO green-verge vertices on BOTH Dirt and Cobble meshes
    for (const mesh of [dirtMesh!, cobbleMesh!]) {
      const col = mesh.geometry.getAttribute('color') as THREE.BufferAttribute;
      for (let i = 0; i < col.count; i += 1) {
        const r = col.getX(i);
        const g = col.getY(i);
        const b = col.getZ(i);
        // Never grass-green (where g substantially dominates r)
        expect(g - r).toBeLessThan(0.02);
        expect(b).toBeLessThanOrEqual(1);
      }
    }

    // Cobble mesh must seamlessly extend North through STONE_GATE at row 43 (z = 21.5) and East into pocket lamp at col 28 (x = 14.5)
    cobbleMesh!.geometry.computeBoundingBox();
    const cbb = cobbleMesh!.geometry.boundingBox!;
    expect(cbb.min.z).toBeCloseTo(43 * 0.5, 3);
    expect(cbb.max.x).toBeCloseTo(30 * 0.5, 3);

    // Flagstone top vertices (y > 0.017) must cover all the way to the outer edges (within 0.015u of bounds)
    const cpos = cobbleMesh!.geometry.getAttribute('position') as THREE.BufferAttribute;
    let minStoneZ = Infinity;
    let maxStoneX = -Infinity;
    for (let i = 0; i < cpos.count; i += 1) {
      if (cpos.getY(i) > 0.017) {
        minStoneZ = Math.min(minStoneZ, cpos.getZ(i));
        maxStoneX = Math.max(maxStoneX, cpos.getX(i));
      }
    }
    expect(minStoneZ).toBeLessThan(43 * 0.5 + 0.025);
    expect(maxStoneX).toBeGreaterThan(30 * 0.5 - 0.025);

    rrs.dispose();
  });

  it('Exact-bounds inset hover/selection outlines snap 100% flush to exact plot & tile edges with zero outward overhang', () => {
    const flat = () => 0;
    const cases = [
      { label: '1x1 fence', cx: 10.25, cz: 10.25, halfW: 0.25, halfH: 0.25, width: 0.068 },
      { label: '2x2 dirt road', cx: 10.5, cz: 10.5, halfW: 0.5, halfH: 0.5, width: 0.09 },
      { label: '3x3 cottage', cx: 21.5, cz: 21.5, halfW: 1.5, halfH: 1.5, width: 0.14 },
      { label: '5x5 rim plot', cx: 2.5, cz: 2.5, halfW: 2.5, halfH: 2.5, width: 0.16 },
    ] as const;

    const hl = new SelectionHighlighter({ enableBounce: false, glowOutset: 0.35 });
    for (const c of cases) {
      const shape = {
        type: 'rect' as const,
        cx: c.cx,
        cz: c.cz,
        halfW: c.halfW,
        halfH: c.halfH,
        cornerRadius: 0,
        align: 'inset' as const,
      };
      const ringGeo = buildContourRingGeometry(shape, flat, c.width);
      ringGeo.computeBoundingBox();
      const rbb = ringGeo.boundingBox!;
      expect(rbb.min.x).toBeCloseTo(c.cx - c.halfW, 5);
      expect(rbb.max.x).toBeCloseTo(c.cx + c.halfW, 5);
      expect(rbb.min.z).toBeCloseTo(c.cz - c.halfH, 5);
      expect(rbb.max.z).toBeCloseTo(c.cz + c.halfH, 5);
      ringGeo.dispose();

      const glowGeo = buildContourGlowGeometry(shape, flat, 0.4);
      glowGeo.computeBoundingBox();
      const gbb = glowGeo.boundingBox!;
      expect(gbb.min.x).toBeCloseTo(c.cx - c.halfW, 5);
      expect(gbb.max.x).toBeCloseTo(c.cx + c.halfW, 5);
      expect(gbb.min.z).toBeCloseTo(c.cz - c.halfH, 5);
      expect(gbb.max.z).toBeCloseTo(c.cz + c.halfH, 5);
      glowGeo.dispose();

      // Verify pooled SelectionHighlighter writes identical exact bounds, ground-hugged lift, and crisp L-corners
      hl.show({ shape, palette: SELECTION_PALETTES.building, terrain: flat, ringWidth: c.width, bounce: false });
      const meshes = hl.group.children.filter((ch): ch is THREE.Mesh => (ch as THREE.Mesh).isMesh);
      for (const m of meshes) {
        const pos = m.geometry.getAttribute('position') as THREE.BufferAttribute;
        const idx = m.geometry.getIndex()!;
        const count = m.geometry.drawRange.count;
        let minX = Infinity;
        let maxX = -Infinity;
        let minY = Infinity;
        let maxY = -Infinity;
        let minZ = Infinity;
        let maxZ = -Infinity;
        for (let i = 0; i < count; i += 1) {
          const vi = idx.getX(i);
          minX = Math.min(minX, pos.getX(vi));
          maxX = Math.max(maxX, pos.getX(vi));
          minY = Math.min(minY, pos.getY(vi));
          maxY = Math.max(maxY, pos.getY(vi));
          minZ = Math.min(minZ, pos.getZ(vi));
          maxZ = Math.max(maxZ, pos.getZ(vi));
        }
        expect(minX).toBeCloseTo(c.cx - c.halfW, 5);
        expect(maxX).toBeCloseTo(c.cx + c.halfW, 5);
        expect(minZ).toBeCloseTo(c.cz - c.halfH, 5);
        expect(maxZ).toBeCloseTo(c.cz + c.halfH, 5);
        // Clears 0.021u cobble/building pads while staying ground-hugged (<= 0.04u) to avoid floating parallax
        expect(minY).toBeGreaterThanOrEqual(0.025);
        expect(maxY).toBeLessThanOrEqual(0.04);
      }

      // Multi-cell building/rim plots (>= 1.6u) thicken inward at corners into architectural L-brackets
      if (Math.min(c.halfW, c.halfH) * 2 >= 1.6) {
        const ringMesh = meshes[1]!;
        const cornerAttr = ringMesh.geometry.getAttribute('aCorner') as THREE.BufferAttribute;
        const idx = ringMesh.geometry.getIndex()!;
        const count = ringMesh.geometry.drawRange.count;
        let cornerSamples = 0;
        let edgeSamples = 0;
        for (let i = 0; i < count; i += 1) {
          const vi = idx.getX(i);
          if (cornerAttr.getX(vi) >= 0.99) cornerSamples += 1;
          if (cornerAttr.getX(vi) <= 0.01) edgeSamples += 1;
        }
        expect(cornerSamples).toBeGreaterThan(0);
        expect(edgeSamples).toBeGreaterThan(0);
      }
    }
    hl.dispose();
  });

  it('TerritoryBorderOverlay switches opacity with placement mode and clips built NW/NE rim-to-road seams', () => {
    let state = generateInitialTownState({ populateWilderness: false });
    state = {
      ...state,
      wildTrees: [],
      groundObstacles: [],
      ponds: [],
      pantryRations: 2_000,
      inventory: {
        WOOD: 2_000,
        STONE: 2_000,
        WHEAT: 2_000,
        WOOL: 0,
        MILLED_LUMBER: 0,
        CUT_STONE: 0,
      },
    };
    const bounds = computeMapMicroBounds(state);
    const border = new TerritoryBorderOverlay();

    // 1. Default normal gameplay: softened opacity, 2 meshes, no-op repeat sync
    border.sync(state);
    expect(border.group.children.length).toBe(2);
    const meadowMeshNormal = border.group.children[0] as THREE.Mesh;
    const rimMeshNormal = border.group.children[1] as THREE.Mesh;
    expect((meadowMeshNormal.material as THREE.ShaderMaterial).uniforms.uOpacity!.value).toBeCloseTo(0.20, 3);
    expect((rimMeshNormal.material as THREE.ShaderMaterial).uniforms.uOpacity!.value).toBeCloseTo(0.18, 3);
    const baseNormalVerts = meadowMeshNormal.geometry.getAttribute('position').count;
    const baseRimVerts = rimMeshNormal.geometry.getAttribute('position').count;
    border.sync(state);
    expect(border.group.children[0]).toBe(meadowMeshNormal);

    // 2. Placement mode: full unbroken 4-side meadow outline + full rim dividers at high opacity
    border.setPlacementMode(true);
    expect(border.group.children.length).toBe(2);
    const meadowMeshPlace = border.group.children[0] as THREE.Mesh;
    const rimMeshPlace = border.group.children[1] as THREE.Mesh;
    expect((meadowMeshPlace.material as THREE.ShaderMaterial).uniforms.uOpacity!.value).toBeCloseTo(0.78, 3);
    expect((rimMeshPlace.material as THREE.ShaderMaterial).uniforms.uOpacity!.value).toBeCloseTo(0.46, 3);
    // 4 full sides vs 2 NW/NE sides in normal mode
    expect(meadowMeshPlace.geometry.getAttribute('position').count).toBeGreaterThan(baseNormalVerts);

    // 3. Place a DIRT_PATH on the NE grass seam AND a LOGGING_CAMP on a NE FOREST rim tile
    const seamRoad = placeTileItem(state, bounds.grassMinMicroRow, bounds.grassMinMicroCol + 4, 'DIRT_PATH');
    expect(seamRoad.ok).toBe(true);
    if (seamRoad.ok) state = seamRoad.newState;

    const neRimForest = state.tiles.find(
      (t) =>
        t.terrain === 'FOREST' &&
        t.row === Math.floor(bounds.grassMinMicroRow / SUBDIVISIONS_PER_PLOT) - 1 &&
        t.col >= Math.floor(bounds.grassMinMicroCol / SUBDIVISIONS_PER_PLOT),
    );
    expect(neRimForest).toBeDefined();
    if (neRimForest) {
      const camp = confirmBuildPlacement(
        state,
        'LOGGING_CAMP',
        neRimForest.row * SUBDIVISIONS_PER_PLOT,
        neRimForest.col * SUBDIVISIONS_PER_PLOT,
      );
      expect(camp.ok).toBe(true);
      if (camp.ok) state = camp.newState;
    }

    // Back to normal mode: built NE seam intervals are clipped and built rim dividers are omitted!
    border.setPlacementMode(false);
    border.sync(state);
    expect(border.group.children.length).toBe(2);
    const clippedMeadow = border.group.children[0] as THREE.Mesh;
    const clippedRim = border.group.children[1] as THREE.Mesh;
    expect(clippedRim.geometry.getAttribute('position').count).toBeLessThan(baseRimVerts);

    // Confirm no meadow border quad spans across the built NE road interval (grassMinMicroCol + 4..5)
    const roadX0 = (bounds.grassMinMicroCol + 4) * CELL_WORLD_SIZE;
    const roadX1 = (bounds.grassMinMicroCol + 6) * CELL_WORLD_SIZE;
    const seamZ = bounds.grassMinMicroRow * CELL_WORLD_SIZE;
    const pos = clippedMeadow.geometry.getAttribute('position') as THREE.BufferAttribute;
    const idx = clippedMeadow.geometry.getIndex()!;
    let roadOverlapQuads = 0;
    for (let t = 0; t < idx.count; t += 6) {
      const i0 = idx.getX(t);
      const i1 = idx.getX(t + 1);
      const i2 = idx.getX(t + 5);
      const minX = Math.min(pos.getX(i0), pos.getX(i1), pos.getX(i2));
      const maxX = Math.max(pos.getX(i0), pos.getX(i1), pos.getX(i2));
      const avgZ = (pos.getZ(i0) + pos.getZ(i1) + pos.getZ(i2)) / 3;
      if (Math.abs(avgZ - seamZ) < 0.1 && maxX > roadX0 + 0.05 && minX < roadX1 - 0.05) {
        roadOverlapQuads += 1;
      }
    }
    expect(roadOverlapQuads).toBe(0);

    border.dispose();
  });

  it('buildPlacementGridGeometry renders sky-cyan swap cells distinctly from ok, refund_road, and blocked states', () => {
    const flat = () => 0;
    const geo = buildPlacementGridGeometry(
      [
        { row: 10, col: 10, blocked: false, state: 'ok' },
        { row: 10, col: 11, blocked: false, state: 'refund_road' },
        { row: 11, col: 10, blocked: false, state: 'swap' },
        { row: 11, col: 11, blocked: true, state: 'blocked' },
      ],
      { minRow: 10, minCol: 10, maxRow: 11, maxCol: 11 },
      true,
      flat,
    );
    const pos = geo.getAttribute('position') as THREE.BufferAttribute;
    const tint = geo.getAttribute('aTint') as THREE.BufferAttribute;
    const idx = geo.getIndex()!;
    expect(pos.count).toBe(4 * 9);
    expect(idx.count).toBe(4 * 4 * 6);

    const expectedSwap = new THREE.Color(0x4cc9f0);
    // Cell 2 (index 18..26) is 'swap' -> sky-cyan linear RGB
    expect(tint.getX(18)).toBeCloseTo(expectedSwap.r, 4);
    expect(tint.getY(18)).toBeCloseTo(expectedSwap.g, 4);
    expect(tint.getZ(18)).toBeCloseTo(expectedSwap.b, 4);
    // Distinct from green ('ok', vert 0) and amber ('refund_road', vert 9)
    expect(tint.getZ(18)).toBeGreaterThan(tint.getZ(0));
    expect(tint.getZ(18)).toBeGreaterThan(tint.getZ(9));

    geo.dispose();
  });
});

