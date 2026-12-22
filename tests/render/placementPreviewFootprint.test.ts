import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import {
  CELL_WORLD_SIZE,
  ZERO_TOWN_COST,
  applyDevFinishTimers,
  computeMapMicroBounds,
  confirmBuildPlacement,
  effectiveBuildingFootprintLevel,
  findExpandedOriginForBuilding,
  footprintHeightFor,
  footprintWidthFor,
  generateInitialTownState,
  placeTileItem,
  removeTileItem,
  setTownHallLevelDev,
  type BuildingType,
  type PlacementPreviewState,
  type TownState,
} from '../../src/core';
import {
  PlacementTerritoryGridOverlay,
  SheepFlockController,
  TerritoryBorderOverlay,
  TownRenderer,
  V2InterimVisualKit,
  createQuackSharedUniforms,
  type AssetRegistry,
  type BuildingCompletedInfo,
} from '../../src/render';
import { SideInspector } from '../../src/ui/sideInspector';

interface TestRendererHarness {
  v2Kit: V2InterimVisualKit;
  assets: AssetRegistry;
  sharedUniforms: ReturnType<typeof createQuackSharedUniforms>;
  overlayGroup: THREE.Group;
  previewGhost: {
    modelId: string;
    group: THREE.Group;
    materials: THREE.ShaderMaterial[];
  } | null;
  previewGrid: THREE.Mesh | null;
  previewGridXray: THREE.Mesh | null;
  previewGridKey: string;
  hiddenMovingBuildingId: string | null;
  swapPreviewGhost: THREE.Group | null;
  swapPreviewGhostKey: string;
  swapPreviewMats: THREE.ShaderMaterial[];
  hiddenSwapBuildingId: string | null;
  pathHoverGhost: {
    group: THREE.Group;
    materials: THREE.ShaderMaterial[];
    geometries: THREE.BufferGeometry[];
  } | null;
  pathHoverGhostKey: string;
  territoryBorderOverlay: TerritoryBorderOverlay;
  placementTerritoryGrid: PlacementTerritoryGridOverlay;
  objectByPickKey: Map<string, THREE.Object3D>;
  buildingsMap: Map<string, {
    buildingId: string;
    buildingType: BuildingType;
    sig: string;
    snap: {
      microRow: number;
      microCol: number;
      rotated: boolean;
      isUnderConstruction: boolean;
      level: number;
    };
    group: THREE.Group;
    extraInstancedMeshes: THREE.InstancedMesh[];
    proxy: THREE.Mesh;
    pickKey: string;
    rooftopHeight: number;
    rotors: unknown[];
    quarryHoist: unknown;
    sawmillMachine: unknown;
    stockEntry: unknown;
    smokeEmitter: unknown;
  }>;
  buildingsGroup: THREE.Group;
  proxyGroup: THREE.Group;
  layerRebuildCounts: { buildingUpdates: number };
  selectionKey: string;
  hoverKey: string;
  selection: { clear: () => void };
  hover: { clear: () => void };
  buildingJuiceAnims: Array<{ buildingId: string; kind: string; age: number; duration: number }>;
  animatedRotors: unknown[];
  quarryHoists: unknown[];
  sawmillMachines: unknown[];
  buildingStockEntries: unknown[];
  smokeEmitters: unknown[];
  vfx: {
    emitPlacementDust: ReturnType<typeof vi.fn>;
    emitCelebrationBurst: ReturnType<typeof vi.fn>;
    emitUpgradeCelebration: ReturnType<typeof vi.fn>;
  };
  sleepZzz: {
    clear: ReturnType<typeof vi.fn>;
    emitZzz: ReturnType<typeof vi.fn>;
  };
  villagers: {
    setReadOnly: ReturnType<typeof vi.fn>;
    setCallbacks: ReturnType<typeof vi.fn>;
  };
  isReadOnly: boolean;
  externalVillagerCallbacks: Record<string, unknown>;
  worldEventCallbacks: {
    onBuildingCompleted?: (x: number, z: number, info?: BuildingCompletedInfo) => void;
  };
  pipeline: { invalidateShadows: () => void };
  currentState: TownState | null;
  lastLayoutSignature: string;
  gridMat: THREE.Material;
  gridXrayMat: THREE.Material;
  setPlacementPreview: TownRenderer['setPlacementPreview'];
  setPathHoverGhost: TownRenderer['setPathHoverGhost'];
  setPlacementTerritoryGrid: TownRenderer['setPlacementTerritoryGrid'];
  setReadOnly: TownRenderer['setReadOnly'];
}

function makeMockQuackShaderMat(sharedUniforms: ReturnType<typeof createQuackSharedUniforms>): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      ...sharedUniforms,
      uOverlayTint: { value: new THREE.Vector4(0, 0, 0, 0) },
    },
    vertexShader: 'void main() { gl_Position = vec4(0.0); }',
    fragmentShader: 'void main() { gl_FragColor = vec4(1.0); }',
  });
}

function createPreviewHarness(state: TownState): TestRendererHarness {
  const sharedUniforms = createQuackSharedUniforms();
  const baseMat = makeMockQuackShaderMat(sharedUniforms);
  const mockAssets = {
    hasTemplate: () => true,
    hasRealTemplate: () => true,
    instantiate: (id: string) => {
      const g = new THREE.Group();
      g.name = id;
      const m = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), baseMat);
      m.name = `${id}_Mesh`;
      g.add(m);
      return g;
    },
    collectWorldLightSockets: () => [],
  } as unknown as AssetRegistry;

  const harness = Object.create(TownRenderer.prototype) as TestRendererHarness;
  harness.sharedUniforms = sharedUniforms;
  harness.v2Kit = new V2InterimVisualKit(sharedUniforms);
  harness.assets = mockAssets;
  harness.overlayGroup = new THREE.Group();
  harness.previewGhost = null;
  harness.previewGrid = null;
  harness.previewGridXray = null;
  harness.previewGridKey = '';
  harness.hiddenMovingBuildingId = null;
  harness.swapPreviewGhost = null;
  harness.swapPreviewGhostKey = '';
  harness.swapPreviewMats = [];
  harness.hiddenSwapBuildingId = null;
  harness.pathHoverGhost = null;
  harness.pathHoverGhostKey = '';
  harness.territoryBorderOverlay = new TerritoryBorderOverlay();
  harness.placementTerritoryGrid = new PlacementTerritoryGridOverlay();
  harness.objectByPickKey = new Map();
  harness.buildingsMap = new Map();
  harness.buildingsGroup = new THREE.Group();
  harness.proxyGroup = new THREE.Group();
  harness.layerRebuildCounts = { buildingUpdates: 0 };
  harness.selectionKey = '';
  harness.hoverKey = '';
  harness.selection = { clear: () => {} };
  harness.hover = { clear: () => {} };
  harness.buildingJuiceAnims = [];
  harness.animatedRotors = [];
  harness.quarryHoists = [];
  harness.sawmillMachines = [];
  harness.buildingStockEntries = [];
  harness.smokeEmitters = [];
  harness.vfx = {
    emitPlacementDust: vi.fn(),
    emitCelebrationBurst: vi.fn(),
    emitUpgradeCelebration: vi.fn(),
  };
  harness.sleepZzz = {
    clear: vi.fn(),
    emitZzz: vi.fn(),
  };
  harness.villagers = {
    setReadOnly: vi.fn(),
    setCallbacks: vi.fn(),
  };
  harness.isReadOnly = false;
  harness.externalVillagerCallbacks = {};
  harness.worldEventCallbacks = {};
  harness.pipeline = { invalidateShadows: () => {} };
  harness.currentState = state;
  harness.lastLayoutSignature = 'sig_v1_test';
  harness.gridMat = new THREE.MeshBasicMaterial();
  harness.gridXrayMat = new THREE.MeshBasicMaterial();
  return harness;
}

function makePreview(
  type: BuildingType,
  microRow: number,
  microCol: number,
  isValid = true,
): PlacementPreviewState {
  return {
    type,
    microRow,
    microCol,
    rotated: false,
    isValid,
    cost: ZERO_TOWN_COST,
  };
}

function measureGridBounds(mesh: THREE.Mesh): THREE.Box3 {
  mesh.geometry.computeBoundingBox();
  return mesh.geometry.boundingBox!.clone();
}

describe('P1-U1 Expanding Footprint Placement & Move Ghost (10x10 & 12x12)', () => {
  it('centers ghost mesh and spans full 10x10 / 12x12 per-cell placement grid for Lv.3+ Farm Plots and Lv.4+ Livestock Pens', () => {
    const state = generateInitialTownState({
      worldSeed: 4242,
      populateWilderness: false,
      initialTrueTimestampMillis: 1_700_000_000_000,
    });
    const harness = createPreviewHarness(state);

    const microRow = 20;
    const microCol = 22;

    // 1. Lv.1 Farm Plot -> 8x8
    harness.setPlacementPreview(makePreview('FARM_PLOT', microRow, microCol), 1, 0, null);
    expect(harness.previewGhost).not.toBeNull();
    expect(harness.previewGrid).not.toBeNull();
    expect(harness.previewGhost!.group.position.x).toBeCloseTo((microCol + 4) * CELL_WORLD_SIZE, 5);
    expect(harness.previewGhost!.group.position.z).toBeCloseTo((microRow + 4) * CELL_WORLD_SIZE, 5);
    const boxLv1 = measureGridBounds(harness.previewGrid!);
    expect(boxLv1.max.x - boxLv1.min.x).toBeCloseTo(8 * CELL_WORLD_SIZE, 2);
    expect(boxLv1.max.z - boxLv1.min.z).toBeCloseTo(8 * CELL_WORLD_SIZE, 2);
    const keyLv1 = harness.previewGridKey;

    // 2. Lv.3 Farm Plot -> 10x10 (must invalidate previewGridKey even at identical origin!)
    harness.setPlacementPreview(makePreview('FARM_PLOT', microRow, microCol), 3, 0, 'b_farm_3');
    expect(harness.previewGridKey).not.toBe(keyLv1);
    expect(harness.previewGridKey).toContain(':3:');
    expect(harness.previewGhost!.group.position.x).toBeCloseTo((microCol + 5) * CELL_WORLD_SIZE, 5);
    expect(harness.previewGhost!.group.position.z).toBeCloseTo((microRow + 5) * CELL_WORLD_SIZE, 5);
    const boxLv3 = measureGridBounds(harness.previewGrid!);
    expect(boxLv3.max.x - boxLv3.min.x).toBeCloseTo(10 * CELL_WORLD_SIZE, 2);
    expect(boxLv3.max.z - boxLv3.min.z).toBeCloseTo(10 * CELL_WORLD_SIZE, 2);
    // SE corner of 10x10 footprint must extend to microCol+10 / microRow+10 (not shrunk to +8!)
    expect(boxLv3.max.x).toBeGreaterThan((microCol + 9.5) * CELL_WORLD_SIZE);
    expect(boxLv3.max.z).toBeGreaterThan((microRow + 9.5) * CELL_WORLD_SIZE);

    // 3. Lv.6 Farm Plot -> 12x12
    harness.setPlacementPreview(makePreview('FARM_PLOT', microRow, microCol), 6, 0, 'b_farm_6');
    expect(harness.previewGridKey).toContain(':6:');
    expect(harness.previewGhost!.group.position.x).toBeCloseTo((microCol + 6) * CELL_WORLD_SIZE, 5);
    expect(harness.previewGhost!.group.position.z).toBeCloseTo((microRow + 6) * CELL_WORLD_SIZE, 5);
    const boxLv6 = measureGridBounds(harness.previewGrid!);
    expect(boxLv6.max.x - boxLv6.min.x).toBeCloseTo(12 * CELL_WORLD_SIZE, 2);
    expect(boxLv6.max.z - boxLv6.min.z).toBeCloseTo(12 * CELL_WORLD_SIZE, 2);

    // 4. Lv.4+ Livestock Pens -> 10x10 across all 4 pen types
    for (const penType of ['CHICKEN_COOP', 'SHEEP_PASTURE', 'COW_PASTURE', 'PIG_PEN'] as const) {
      expect(footprintWidthFor(penType, false, 4)).toBe(10);
      expect(footprintHeightFor(penType, false, 4)).toBe(10);
      harness.setPlacementPreview(makePreview(penType, microRow, microCol), 4, 0, `b_${penType}`);
      expect(harness.previewGhost!.group.position.x).toBeCloseTo((microCol + 5) * CELL_WORLD_SIZE, 5);
      expect(harness.previewGhost!.group.position.z).toBeCloseTo((microRow + 5) * CELL_WORLD_SIZE, 5);
      const penBox = measureGridBounds(harness.previewGrid!);
      expect(penBox.max.x - penBox.min.x).toBeCloseTo(10 * CELL_WORLD_SIZE, 2);
      expect(penBox.max.z - penBox.min.z).toBeCloseTo(10 * CELL_WORLD_SIZE, 2);
    }

    // 5. Upgrading Lv.2 -> Lv.3 Farm Plot reserves 10x10 via effectiveBuildingFootprintLevel
    const effectiveLv = effectiveBuildingFootprintLevel({
      type: 'FARM_PLOT',
      level: 2,
      isUpgrading: true,
    });
    expect(effectiveLv).toBe(3);
    harness.setPlacementPreview(makePreview('FARM_PLOT', microRow, microCol), effectiveLv, 0, 'b_farm_upg');
    const upgBox = measureGridBounds(harness.previewGrid!);
    expect(upgBox.max.x - upgBox.min.x).toBeCloseTo(10 * CELL_WORLD_SIZE, 2);
    expect(upgBox.max.z - upgBox.min.z).toBeCloseTo(10 * CELL_WORLD_SIZE, 2);

    // Cleanup cleanly clears ghost & grid
    harness.setPlacementPreview(null);
    expect(harness.previewGhost).toBeNull();
    expect(harness.previewGrid).toBeNull();
    harness.territoryBorderOverlay.dispose();
    harness.placementTerritoryGrid.dispose();
    harness.v2Kit.dispose();
  });

  it('uses footprint-matched construction scaffold ghosts when useConstructionScaffold is true', () => {
    const state = generateInitialTownState({
      worldSeed: 4243,
      populateWilderness: false,
      initialTrueTimestampMillis: 1_700_000_000_000,
    });
    const harness = createPreviewHarness(state);

    harness.setPlacementPreview(makePreview('FARM_PLOT', 20, 20), 1, 0, null, true);
    expect(harness.previewGhost?.modelId).toBe('scaffold:scaffold_4x4');

    harness.setPlacementPreview(makePreview('FARM_PLOT', 20, 20), 3, 0, 'b_farm', true);
    expect(harness.previewGhost?.modelId).toBe('scaffold:scaffold_5x5');

    harness.setPlacementPreview(makePreview('FARM_PLOT', 20, 20), 6, 0, 'b_farm', true);
    expect(harness.previewGhost?.modelId).toBe('scaffold:scaffold_6x6');

    // Switching back to normal visual swaps out scaffold cleanly
    harness.setPlacementPreview(makePreview('FARM_PLOT', 20, 20), 6, 0, 'b_farm', false);
    expect(harness.previewGhost?.modelId).not.toContain('scaffold:');

    harness.setPlacementPreview(null);
    expect(harness.previewGhost).toBeNull();
    harness.territoryBorderOverlay.dispose();
    harness.placementTerritoryGrid.dispose();
    harness.v2Kit.dispose();
  });

  it('renders dual sky-cyan swap ghosts, hides both buildings, and cleans up on swap exit', () => {
    let state = generateInitialTownState({
      worldSeed: 4244,
      populateWilderness: false,
      initialTrueTimestampMillis: 1_700_000_000_000,
    });
    state = {
      ...state,
      inventory: { ...state.inventory, WOOD: 5000, STONE: 5000, WHEAT: 200 },
    };
    const resA = confirmBuildPlacement(state, 'COTTAGE', 20, 20, false);
    expect(resA.ok).toBe(true);
    if (!resA.ok) return;
    state = applyDevFinishTimers(resA.newState, 'BUILDS').ok
      ? (applyDevFinishTimers(resA.newState, 'BUILDS') as { ok: true; newState: TownState }).newState
      : resA.newState;
    const resB = confirmBuildPlacement(state, 'COTTAGE', 20, 30, true);
    expect(resB.ok).toBe(true);
    if (!resB.ok) return;
    state = applyDevFinishTimers(resB.newState, 'BUILDS').ok
      ? (applyDevFinishTimers(resB.newState, 'BUILDS') as { ok: true; newState: TownState }).newState
      : resB.newState;

    const bA = state.tiles.find((t) => t.building?.microRow === 20 && t.building?.microCol === 20)!.building!;
    const bB = state.tiles.find((t) => t.building?.microRow === 20 && t.building?.microCol === 30)!.building!;

    const harness = createPreviewHarness(state);
    const objA = new THREE.Group();
    const objB = new THREE.Group();
    harness.objectByPickKey.set(`building:${bA.id}`, objA);
    harness.objectByPickKey.set(`building:${bB.id}`, objB);

    const swapPreview: PlacementPreviewState = {
      ...makePreview(bA.type, bB.microRow, bB.microCol, true),
      swapBuildingId: bB.id,
      swapBuildingType: bB.type,
    };
    harness.setPlacementPreview(swapPreview, bA.level, 0, bA.id, false);

    // Both A and B original scene meshes are hidden
    expect(objA.visible).toBe(false);
    expect(objB.visible).toBe(false);
    expect(harness.hiddenMovingBuildingId).toBe(bA.id);
    expect(harness.hiddenSwapBuildingId).toBe(bB.id);

    // Primary ghost (A at B's spot) tinted luminous sky-cyan (0x4cc9f0)
    expect(harness.previewGhost).not.toBeNull();
    const tintA = harness.previewGhost!.materials[0]!.uniforms.uOverlayTint!.value as THREE.Vector4;
    expect(tintA.x).toBeCloseTo(0x4c / 255, 3);
    expect(tintA.y).toBeCloseTo(0xc9 / 255, 3);
    expect(tintA.z).toBeCloseTo(0xf0 / 255, 3);
    expect(tintA.w).toBeCloseTo(0.35, 3);

    // Swap ghost (B at A's original spot with B's rotation) tinted luminous sky-cyan
    expect(harness.swapPreviewGhost).not.toBeNull();
    expect(harness.swapPreviewGhost!.position.x).toBeCloseTo((bA.microCol + 3) * CELL_WORLD_SIZE, 5);
    expect(harness.swapPreviewGhost!.position.z).toBeCloseTo((bA.microRow + 3) * CELL_WORLD_SIZE, 5);
    expect(harness.swapPreviewGhost!.rotation.y).toBeCloseTo(bB.rotated ? Math.PI * 0.5 : 0, 5);
    const tintB = harness.swapPreviewMats[0]!.uniforms.uOverlayTint!.value as THREE.Vector4;
    expect(tintB.x).toBeCloseTo(0x4c / 255, 3);
    expect(tintB.y).toBeCloseTo(0xc9 / 255, 3);
    expect(tintB.z).toBeCloseTo(0xf0 / 255, 3);

    // Placement grid vertices carry sky-cyan GRID_SWAP color (0x4cc9f0)
    const tintAttr = harness.previewGrid!.geometry.getAttribute('aTint') as THREE.BufferAttribute;
    const expectedCyan = new THREE.Color(0x4cc9f0);
    expect(tintAttr.getX(0)).toBeCloseTo(expectedCyan.r, 3);
    expect(tintAttr.getY(0)).toBeCloseTo(expectedCyan.g, 3);
    expect(tintAttr.getZ(0)).toBeCloseTo(expectedCyan.b, 3);

    // Clearing swapBuildingId restores B visibility & removes swapPreviewGhost while keeping A hidden
    harness.setPlacementPreview(makePreview(bA.type, 20, 20, true), bA.level, 0, bA.id, false);
    expect(objB.visible).toBe(true);
    expect(objA.visible).toBe(false);
    expect(harness.swapPreviewGhost).toBeNull();
    expect(harness.hiddenSwapBuildingId).toBeNull();

    // Clearing preview completely restores A visibility
    harness.setPlacementPreview(null);
    expect(objA.visible).toBe(true);
    expect(harness.hiddenMovingBuildingId).toBeNull();
    harness.territoryBorderOverlay.dispose();
    harness.placementTerritoryGrid.dispose();
    harness.v2Kit.dispose();
  });

  it('renders erase-brush red hover preview for resolved roads/constructs even when pathType is null', () => {
    let state = generateInitialTownState({
      worldSeed: 4245,
      populateWilderness: false,
      initialTrueTimestampMillis: 1_700_000_000_000,
    });
    state = { ...state, inventory: { ...state.inventory, WOOD: 5000, STONE: 5000 } };
    // Expand TH level check isn't needed for DIRT_PATH & WOOD_FENCE
    const roadRes = placeTileItem(state, 20, 20, 'DIRT_PATH');
    expect(roadRes.ok).toBe(true);
    if (!roadRes.ok) return;
    state = roadRes.newState;
    const fenceRes = placeTileItem(state, 24, 20, 'WOOD_FENCE');
    expect(fenceRes.ok).toBe(true);
    if (!fenceRes.ok) return;
    state = fenceRes.newState;

    const harness = createPreviewHarness(state);

    // Hovering any cell of the 2x2 road in Erase mode with pathType === null highlights the full 2x2 road
    harness.setPathHoverGhost(state, 21, 21, null, false, false, true);
    expect(harness.pathHoverGhost).not.toBeNull();
    expect(harness.pathHoverGhostKey).toContain('isEraseMode:1:20:20:DIRT_PATH');
    expect(harness.pathHoverGhost!.group.children.length).toBe(2);
    expect(harness.pathHoverGhost!.materials.length).toBe(2);
    expect(harness.pathHoverGhost!.geometries.length).toBe(2);
    const roadBox = measureGridBounds(harness.pathHoverGhost!.group.children[0] as THREE.Mesh);
    expect(roadBox.max.x - roadBox.min.x).toBeCloseTo(2 * CELL_WORLD_SIZE, 2);
    expect(roadBox.max.z - roadBox.min.z).toBeCloseTo(2 * CELL_WORLD_SIZE, 2);

    // Hovering the 1x1 fence highlights exact 1x1 bounds
    harness.setPathHoverGhost(state, 24, 20, null, false, false, true);
    expect(harness.pathHoverGhostKey).toContain('isEraseMode:1:24:20:WOOD_FENCE');
    const fenceBox = measureGridBounds(harness.pathHoverGhost!.group.children[0] as THREE.Mesh);
    expect(fenceBox.max.x - fenceBox.min.x).toBeCloseTo(1 * CELL_WORLD_SIZE, 2);
    expect(fenceBox.max.z - fenceBox.min.z).toBeCloseTo(1 * CELL_WORLD_SIZE, 2);

    // Hovering empty grass clears the erase hover ghost cleanly
    harness.setPathHoverGhost(state, 30, 30, null, false, false, true);
    expect(harness.pathHoverGhost).toBeNull();

    harness.territoryBorderOverlay.dispose();
    harness.placementTerritoryGrid.dispose();
    harness.v2Kit.dispose();
  });

  it('wires TerritoryBorderOverlay placement mode, read-only SleepZzz clearing, baked dirt patch toggling, and richer upgrade celebrations', () => {
    let state = generateInitialTownState({
      worldSeed: 4246,
      populateWilderness: false,
      initialTrueTimestampMillis: 1_700_000_000_000,
    });
    state = { ...state, inventory: { ...state.inventory, WOOD: 5000, STONE: 5000 } };
    const cotRes = confirmBuildPlacement(state, 'COTTAGE', 22, 22, false);
    expect(cotRes.ok).toBe(true);
    if (!cotRes.ok) return;
    const finRes = applyDevFinishTimers(cotRes.newState, 'BUILDS');
    expect(finRes.ok).toBe(true);
    if (!finRes.ok) return;
    state = finRes.newState;
    const cot = state.tiles.find((t) => t.building?.microRow === 22 && t.building?.microCol === 22)!.building!;

    const harness = createPreviewHarness(state);

    // 1. TerritoryBorderOverlay syncs placement mode toggle immediately
    harness.setPlacementTerritoryGrid(true, false);
    const borderMats = harness.territoryBorderOverlay as unknown as {
      meadowMat: THREE.ShaderMaterial;
    };
    expect(borderMats.meadowMat.uniforms.uOpacity!.value).toBeCloseTo(0.78, 3);
    harness.setPlacementTerritoryGrid(false, false);
    expect(borderMats.meadowMat.uniforms.uOpacity!.value).toBeCloseTo(0.20, 3);

    // 2. setReadOnly(true) clears SleepZzzSystem and guards onSleepZzzEmit
    (harness as unknown as { bindVillagerCallbacks: () => void }).bindVillagerCallbacks();
    const cbArg = harness.villagers.setCallbacks.mock.calls[0]![0] as {
      onSleepZzzEmit: (x: number, y: number, z: number, beat: number, seed: number) => void;
    };
    cbArg.onSleepZzzEmit(1, 2, 3, 0, 1);
    expect(harness.sleepZzz.emitZzz).toHaveBeenCalledTimes(1);
    harness.setReadOnly(true);
    expect(harness.sleepZzz.clear).toHaveBeenCalledTimes(1);
    expect(harness.villagers.setReadOnly).toHaveBeenCalledWith(true);
    cbArg.onSleepZzzEmit(1, 2, 3, 1, 2);
    expect(harness.sleepZzz.emitZzz).toHaveBeenCalledTimes(1);

    // 3. Road-reactive baked dirt patch visibility toggles cleanly when a road touches a Cottage
    const bakedDirtMesh = new THREE.Mesh(new THREE.BoxGeometry(1, 0.05, 1));
    bakedDirtMesh.userData.isBakedDirtPatch = true;
    const cotGroup = new THREE.Group();
    cotGroup.add(bakedDirtMesh);
    harness.buildingsMap.set(cot.id, {
      buildingId: cot.id,
      buildingType: cot.type,
      sig: 'test',
      snap: {
        microRow: cot.microRow,
        microCol: cot.microCol,
        rotated: cot.rotated,
        isUnderConstruction: false,
        level: cot.level,
      },
      group: cotGroup,
      extraInstancedMeshes: [],
      proxy: new THREE.Mesh(),
      pickKey: `building:${cot.id}`,
      rooftopHeight: 2.4,
      rotors: [],
      quarryHoist: null,
      sawmillMachine: null,
      stockEntry: null,
      smokeEmitter: null,
    });
    const syncDirt = (harness as unknown as { syncBakedDirtPatches: (s: TownState) => void })
      .syncBakedDirtPatches.bind(harness);
    syncDirt(state);
    expect(bakedDirtMesh.visible).toBe(true);

    const roadAdj = placeTileItem(state, 20, 22, 'DIRT_PATH');
    expect(roadAdj.ok).toBe(true);
    if (!roadAdj.ok) return;
    syncDirt(roadAdj.newState);
    expect(bakedDirtMesh.visible).toBe(false);

    const roadRemoved = removeTileItem(roadAdj.newState, 20, 22);
    expect(roadRemoved.ok).toBe(true);
    if (!roadRemoved.ok) return;
    syncDirt(roadRemoved.newState);
    expect(bakedDirtMesh.visible).toBe(true);

    // 4. Upgrade completion fires emitUpgradeCelebration & BuildingCompletedInfo (tier evolve Lv.1 -> Lv.2)
    const completedEvents: Array<{ x: number; z: number; info?: BuildingCompletedInfo }> = [];
    harness.worldEventCallbacks = {
      onBuildingCompleted: (x, z, info) => {
        completedEvents.push({ x, z, info });
      },
    };
    const bounds = computeMapMicroBounds(state);
    const syncBuildings = (
      harness as unknown as {
        syncBuildingsLayer: (
          s: TownState,
          b: ReturnType<typeof computeMapMicroBounds>,
          diff: boolean,
          terrainChanged: boolean,
        ) => unknown;
      }
    ).syncBuildingsLayer.bind(harness);

    // Simulate prevSnap as under-construction Lv.1 upgrading -> completed Lv.2
    harness.buildingsMap.get(cot.id)!.snap = {
      microRow: cot.microRow,
      microCol: cot.microCol,
      rotated: cot.rotated,
      isUnderConstruction: true,
      level: 1,
    };
    harness.buildingsMap.get(cot.id)!.sig = 'stale_sig';
    const upgradedState: TownState = {
      ...state,
      tiles: state.tiles.map((t) =>
        t.building?.id === cot.id
          ? { ...t, building: { ...t.building, level: 2, isUnderConstruction: false, isUpgrading: false } }
          : t,
      ),
    };
    syncBuildings(upgradedState, bounds, true, false);
    expect(harness.vfx.emitUpgradeCelebration).toHaveBeenCalledTimes(1);
    expect(harness.vfx.emitUpgradeCelebration.mock.calls[0]![5]).toBe(true); // isTierEvolve: t1 -> t2
    expect(completedEvents).toHaveLength(1);
    expect(completedEvents[0]!.info).toMatchObject({
      buildingId: cot.id,
      buildingType: 'COTTAGE',
      isUpgrade: true,
      isTierEvolve: true,
      newLevel: 2,
    });
    expect(completedEvents[0]!.info!.y).toBeGreaterThanOrEqual(1.2);

    harness.territoryBorderOverlay.dispose();
    harness.placementTerritoryGrid.dispose();
    harness.v2Kit.dispose();
  });

  it('enforces downward/down-left/down-right expansion, renders target-size under-construction scaffolds while hiding pasture livestock, and renders single-line tappable Traveling Cart cards', () => {
    let state = setTownHallLevelDev(
      generateInitialTownState({
        worldSeed: 7771,
        populateWilderness: false,
        initialTrueTimestampMillis: 1_700_000_000_000,
      }),
      7,
    );
    state = {
      ...state,
      wildTrees: [],
      groundObstacles: [],
      ponds: [],
      inventory: {
        WOOD: 5_000,
        STONE: 5_000,
        WHEAT: 500,
        MILLED_LUMBER: 1_000,
        CUT_STONE: 1_000,
        WOOL: 500,
      },
    };
    const placed = confirmBuildPlacement(state, 'SHEEP_PASTURE', 30, 42, false);
    expect(placed.ok).toBe(true);
    if (!placed.ok) return;
    const fin = applyDevFinishTimers(placed.newState, 'BUILDS');
    expect(fin.ok).toBe(true);
    if (!fin.ok) return;
    state = fin.newState;
    const pasture = state.tiles.find((t) => t.building?.type === 'SHEEP_PASTURE')!.building!;
    const lv3Pasture = { ...pasture, level: 3 };
    const lv6Pasture = { ...pasture, level: 6 };

    // Livestock Pens expand 8x8 -> 10x10 at Lv.4 and 10x10 -> 12x12 at Lv.7.
    // Down-left (+microRow), down-right (+microCol), and straight-down (+microRow & +microCol) all block expansion;
    // open upward cells (-microRow / -microCol) are never shifted into.
    for (const [br, bc] of [
      [38, 42], // down-left edge (+microRow)
      [30, 50], // down-right edge (+microCol)
      [39, 51], // straight-down corner (+microRow, +microCol)
    ] as const) {
      const blocked: TownState = {
        ...state,
        paths: { [`${br}_${bc}`]: 'WOOD_FENCE' },
      };
      expect(findExpandedOriginForBuilding(blocked, lv3Pasture, 4)).toBeNull();
    }
    // Open downward region expands in place at fixed top anchor (30, 42) for both 8->10 (Lv.4) and 10->12 (Lv.7)
    expect(findExpandedOriginForBuilding(state, lv3Pasture, 4)).toEqual({ microRow: 30, microCol: 42 });
    expect(findExpandedOriginForBuilding(state, lv6Pasture, 7)).toEqual({ microRow: 30, microCol: 42 });

    // Relocate-upgrade preview switches appearance to target-size under-construction scaffold (scaffold_5x5 / scaffold_6x6)
    const harness = createPreviewHarness(state);
    const sheepFlocks = new SheepFlockController(harness.v2Kit);
    sheepFlocks.syncTownState(state, computeMapMicroBounds(state), true);
    (harness as unknown as { sheepFlocks: SheepFlockController }).sheepFlocks = sheepFlocks;
    expect(sheepFlocks.group.children.length).toBeGreaterThanOrEqual(2);
    expect(sheepFlocks.group.children.every((ch) => ch.visible)).toBe(true);

    harness.setPlacementPreview(
      { ...makePreview('SHEEP_PASTURE', 30, 42, false), upgradeTargetLevel: 4 },
      4,
      0,
      pasture.id,
      true,
    );
    expect(harness.previewGhost?.modelId).toBe('scaffold:scaffold_5x5');
    expect(sheepFlocks.group.children.every((ch) => !ch.visible)).toBe(true);

    harness.setPlacementPreview(
      { ...makePreview('SHEEP_PASTURE', 30, 42, false), upgradeTargetLevel: 7 },
      7,
      0,
      pasture.id,
      true,
    );
    expect(harness.previewGhost?.modelId).toBe('scaffold:scaffold_6x6');

    // Cancelling preview restores pasture livestock visibility
    harness.setPlacementPreview(null);
    expect(sheepFlocks.group.children.every((ch) => ch.visible)).toBe(true);

    // Seed Wagon renders 3 spacious tappable single-line <button class="insp-cart-offer"> with zero inner Trade buttons + header Page 1/3 pill & Skip button
    const inspProto = Object.create(SideInspector.prototype) as {
      renderMerchant: (s: TownState) => string;
    };
    const cartHtml = inspProto.renderMerchant(state);
    const cardButtons = cartHtml.match(/<button\b[^>]*class="insp-cart-offer\b/g) ?? [];
    expect(cardButtons).toHaveLength(3);
    expect(cartHtml).toContain('Seed Wagon');
    expect(cartHtml).toContain('Page 1/3');
    expect(cartHtml).toContain('data-offer="skip_page"');
    expect(cartHtml).not.toContain('insp-xs-btn');
    expect(cartHtml).not.toContain('>Trade<');
    expect(cartHtml).toContain('insp-cart-give');
    expect(cartHtml).toContain('insp-cart-arrow');
    expect(cartHtml).toContain('insp-cart-recv');

    // Final page (`Page 3/3`) hides the `Skip ->` header button cleanly so players cannot skip the final page
    const page3CartHtml = inspProto.renderMerchant({
      ...state,
      travelingMerchant: {
        ...state.travelingMerchant!,
        batchSerial: 2,
      },
    });
    expect(page3CartHtml).toContain('Page 3/3');
    expect(page3CartHtml).not.toContain('data-offer="skip_page"');

    sheepFlocks.dispose();
    harness.territoryBorderOverlay.dispose();
    harness.placementTerritoryGrid.dispose();
    harness.v2Kit.dispose();
  });
});
