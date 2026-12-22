import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  ALL_BUILDING_TYPES,
  applyDevFinishTimers,
  assignWorkers,
  confirmBuildPlacement,
  generateInitialTownState,
} from '../../src/core';
import {
  AssetRegistry,
  BOOT_ESSENTIAL_MODEL_IDS,
  HERO_SLICE_MODEL_IDS,
  PER_LEVEL_BUILDING_TYPES,
  buildingModelIdFor,
  buildingTierForLevel,
  isBuildingModelId,
  isDynamicNodeName,
  resolveFallbackModelId,
} from '../../src/render/assetRegistry';
import {
  SELECTION_PALETTES,
  SelectionHighlighter,
  collectWorldActionBubbles,
} from '../../src/render/interactionOverlays';
import { createQuackMaterial, createQuackSharedUniforms } from '../../src/render/quackShader';
import { ROAD_REACTIVE_APRON_BUILDINGS } from '../../src/render/roadRibbonBuilder';
import {
  QUARRY_CRANE_SWING_RAD,
  QUARRY_HOIST_CYCLE_SECONDS,
  SAWMILL_CARRIAGE_CYCLE_SECONDS,
  applyAdditiveStockStages,
  applyFarmBarrelWaterFill,
  computeAdditiveStockStage,
  evaluateFarmBarrelWaterFill,
  evaluateQuarryHoistPose,
  evaluateSawmillCarriageOffset,
} from '../../src/render/worldScene';
import {
  buildingThumbUrl,
  obstacleThumbUrl,
  pathThumbUrl,
  treeThumbUrl,
} from '../../src/ui/icons';

const MODELS_MANIFEST_PATH = path.resolve(
  __dirname,
  '../../public/assets/models/manifest.json',
);
const THUMBS_DIR = path.resolve(__dirname, '../../public/assets/thumbs');

describe('Phase 3 5-tier assets, dynamic stockpiles, and 3D UI thumbnails', () => {
  it('registers every exported GLB in manifest.json inside HERO_SLICE_MODEL_IDS', () => {
    const raw = fs.readFileSync(MODELS_MANIFEST_PATH, 'utf8');
    const manifest = JSON.parse(raw) as {
      count: number;
      models: Record<string, { file: string; category: string }>;
    };
    const manifestKeys = Object.keys(manifest.models);
    const sliceSet = new Set<string>(HERO_SLICE_MODEL_IDS);

    expect(manifest.count).toBeGreaterThanOrEqual(143);
    expect(manifestKeys.length).toBe(manifest.count);
    for (const k of manifestKeys) {
      expect(sliceSet.has(k), `Manifest GLB "${k}" missing from HERO_SLICE_MODEL_IDS`).toBe(true);
    }
  });

  it('maps levels 1-10 to 5 visual tiers across all 20 building types and resolves all UI WebP thumbnails on disk', () => {
    expect(ALL_BUILDING_TYPES.length).toBe(20);
    for (const type of ALL_BUILDING_TYPES) {
      expect(buildingTierForLevel(1)).toBe(1);
      expect(buildingTierForLevel(2)).toBe(2);
      expect(buildingTierForLevel(3)).toBe(2);
      expect(buildingTierForLevel(4)).toBe(3);
      expect(buildingTierForLevel(5)).toBe(3);
      expect(buildingTierForLevel(6)).toBe(4);
      expect(buildingTierForLevel(7)).toBe(4);
      expect(buildingTierForLevel(8)).toBe(5);
      expect(buildingTierForLevel(9)).toBe(5);
      expect(buildingTierForLevel(10)).toBe(5);
      if (type === 'TOWN_WELL') {
        expect(buildingModelIdFor(type, 1)).toBe('town_well');
        expect(buildingModelIdFor(type, 2)).toBe('town_well');
        expect(buildingModelIdFor(type, 8)).toBe('town_well');
        expect(buildingModelIdFor(type, 10)).toBe('town_well');
      } else if (PER_LEVEL_BUILDING_TYPES.has(type)) {
        for (let lv = 1; lv <= 10; lv += 1) {
          const expectedStem = `${type.toLowerCase()}_lv${lv}`;
          expect(buildingModelIdFor(type, lv)).toBe(expectedStem);
          const glbPath = path.resolve(__dirname, '../../public/assets/models', `${expectedStem}.glb`);
          expect(fs.existsSync(glbPath), `Missing promoted GLB ${glbPath}`).toBe(true);
        }
      } else {
        expect(buildingModelIdFor(type, 1)).toBe(`${type.toLowerCase()}_t1`);
        expect(buildingModelIdFor(type, 2)).toBe(`${type.toLowerCase()}_t2`);
        expect(buildingModelIdFor(type, 8)).toBe(`${type.toLowerCase()}_t5`);
        expect(buildingModelIdFor(type, 10)).toBe(`${type.toLowerCase()}_t5`);
      }

      for (let lv = 1; lv <= 10; lv += 1) {
        const url = buildingThumbUrl(type, lv);
        const filePath = path.join(THUMBS_DIR, path.basename(url));
        expect(fs.existsSync(filePath), `Missing thumb ${filePath}`).toBe(true);
      }
    }

    const extraUrls = [
      pathThumbUrl('DIRT_PATH'),
      pathThumbUrl('COBBLE_PATH'),
      pathThumbUrl('WOOD_FENCE'),
      pathThumbUrl('STONE_WALL'),
      pathThumbUrl('WOOD_GATE'),
      pathThumbUrl('STONE_GATE'),
      pathThumbUrl('STONE_ARCH_GATE'),
      pathThumbUrl('TRIMMED_HEDGE'),
      pathThumbUrl('WOOD_BENCH'),
      pathThumbUrl('WOOD_TORCH'),
      pathThumbUrl('STREET_LAMP'),
      obstacleThumbUrl('BRAMBLES'),
      obstacleThumbUrl('DENSE_SHRUB'),
      obstacleThumbUrl('FIELD_STONE'),
      obstacleThumbUrl('MOSSY_BOULDER'),
      treeThumbUrl('OAK'),
      treeThumbUrl('PINE'),
      treeThumbUrl('BIRCH'),
      '/assets/thumbs/rock_slab_a.webp',
      '/assets/thumbs/lily_pad.webp',
    ];
    for (const u of extraUrls) {
      const filePath = path.join(THUMBS_DIR, path.basename(u));
      expect(fs.existsSync(filePath), `Missing thumb ${filePath}`).toBe(true);
    }
  });

  it('recognizes dynamic stockpile/rotor/quarry/sawmill/flame node names and computes additive 4-stage stockpile visibility', () => {
    expect(isDynamicNodeName('Stock_Primary_1')).toBe(true);
    expect(isDynamicNodeName('Stock_Secondary_4')).toBe(true);
    expect(isDynamicNodeName('Quarry_CranePivot')).toBe(true);
    expect(isDynamicNodeName('Quarry_HoistCable')).toBe(true);
    expect(isDynamicNodeName('Quarry_HoistRock')).toBe(true);
    expect(isDynamicNodeName('Quarry_WorkStone')).toBe(true);
    expect(isDynamicNodeName('Sawmill_Wheel')).toBe(true);
    expect(isDynamicNodeName('Sawmill_Saw')).toBe(true);
    expect(isDynamicNodeName('Sawmill_Blade')).toBe(true);
    expect(isDynamicNodeName('Sawmill_Carriage')).toBe(true);
    expect(isDynamicNodeName('Flame')).toBe(true);
    expect(isDynamicNodeName('Bucket_WaterFill')).toBe(true);
    expect(isDynamicNodeName('Barrel_WaterFill')).toBe(true);
    expect(isDynamicNodeName('Well_Windlass')).toBe(true);
    expect(isDynamicNodeName('TownHall_T1_Body')).toBe(false);
    expect(isDynamicNodeName('TownWell_Body')).toBe(false);

    expect(isBuildingModelId('town_well')).toBe(true);
    expect(BOOT_ESSENTIAL_MODEL_IDS).toContain('town_well');
    expect(BOOT_ESSENTIAL_MODEL_IDS).toContain('tool_water_bucket');
    expect(BOOT_ESSENTIAL_MODEL_IDS).toContain('prop_water_barrel');
    expect(ROAD_REACTIVE_APRON_BUILDINGS.has('TOWN_WELL')).toBe(true);

    // Procedural headless AssetRegistry fallbacks include dynamic Well/Barrel/Bucket child nodes
    const uniforms = createQuackSharedUniforms();
    const reg = new AssetRegistry(uniforms);
    const wellFallback = reg.instantiate('town_well');
    expect(wellFallback.getObjectByName('Well_Windlass')).toBeTruthy();
    const bucketFallback = reg.instantiate('tool_water_bucket');
    expect(bucketFallback.getObjectByName('Bucket_WaterFill')).toBeTruthy();
    const barrelFallback = reg.instantiate('prop_water_barrel');
    const barrelFill = barrelFallback.getObjectByName('Barrel_WaterFill')!;
    expect(barrelFill).toBeTruthy();
    expect(evaluateFarmBarrelWaterFill(0, 1)).toEqual({ visible: false, y: 0.08, ratio: 0 });
    expect(evaluateFarmBarrelWaterFill(20, 1).visible).toBe(true);
    expect(evaluateFarmBarrelWaterFill(20, 1).y).toBeCloseTo(0.08 + 0.31 * 0.5, 5);
    expect(evaluateFarmBarrelWaterFill(40, 1).y).toBeCloseTo(0.39, 5);
    applyFarmBarrelWaterFill(barrelFill, 0, 1);
    expect(barrelFill.visible).toBe(false);
    applyFarmBarrelWaterFill(barrelFill, 40, 1);
    expect(barrelFill.visible).toBe(true);
    expect(barrelFill.position.y).toBeCloseTo(0.39, 5);
    reg.dispose();

    // Suppresses plantable sprout bubble when Farm Plot water is below minimum owned seed water cost
    let st: ReturnType<typeof generateInitialTownState> = {
      ...generateInitialTownState({ populateWilderness: false }),
      wildTrees: [],
      groundObstacles: [],
      ponds: [],
      mayorLevel: 50,
      inventory: { WOOD: 50_000, STONE: 50_000 },
      pantryRations: 200,
      seedPouch: { SEED_WHEAT: 5 },
    };
    const placedFarm = confirmBuildPlacement(st, 'FARM_PLOT', 42, 20);
    expect(placedFarm.ok).toBe(true);
    const finished = applyDevFinishTimers(placedFarm.newState, 'BUILDS');
    st = finished.ok ? finished.newState : placedFarm.newState;
    const farmTile = st.tiles.find((t) => t.building?.type === 'FARM_PLOT')!;
    const staffed = assignWorkers(st, farmTile.row, farmTile.col, 1);
    expect(staffed.ok).toBe(true);
    st = {
      ...staffed.newState,
      tiles: staffed.newState.tiles.map((t) =>
        t.building?.id === farmTile.building!.id
          ? { ...t, building: { ...t.building!, workerArrived: true, waterCurrent: 30 } }
          : t,
      ),
    };
    expect(collectWorldActionBubbles(st, null).some((b) => b.kind === 'plantable')).toBe(true);
    const drySt = {
      ...st,
      tiles: st.tiles.map((t) =>
        t.building?.id === farmTile.building!.id
          ? { ...t, building: { ...t.building!, waterCurrent: 0 } }
          : t,
      ),
    };
    expect(collectWorldActionBubbles(drySt, null).some((b) => b.kind === 'plantable')).toBe(false);
    expect(isDynamicNodeName('StoneQuarry_T1_Body')).toBe(false);
    expect(isDynamicNodeName('Sawmill_T1_Body')).toBe(false);

    expect(computeAdditiveStockStage(0)).toBe(0);
    expect(computeAdditiveStockStage(0, 0)).toBe(0);
    expect(computeAdditiveStockStage(0.4, 0)).toBe(0);
    expect(computeAdditiveStockStage(0.5, 0)).toBe(0);
    expect(computeAdditiveStockStage(1 / 3400, 1)).toBe(1);
    expect(computeAdditiveStockStage(0, 1)).toBe(1);
    expect(computeAdditiveStockStage(0.05, 5)).toBe(1);
    expect(computeAdditiveStockStage(0.45, 20)).toBe(2);
    expect(computeAdditiveStockStage(0.75, 40)).toBe(3);
    expect(computeAdditiveStockStage(0.95, 60)).toBe(4);

    const nodes = [new THREE.Group(), new THREE.Group(), new THREE.Group(), new THREE.Group()];
    expect(applyAdditiveStockStages(nodes, 2)).toBe(true);
    expect(nodes.map((n) => n.visible)).toEqual([true, true, false, false]);
    expect(applyAdditiveStockStages(nodes, 2)).toBe(false);
    expect(applyAdditiveStockStages(nodes, 4)).toBe(true);
    expect(nodes.map((n) => n.visible)).toEqual([true, true, true, true]);
  });

  it('SelectionHighlighter binds rim-glow clones onto initially hidden Stock_* meshes', () => {
    const uniforms = createQuackSharedUniforms();
    const sharedMat = createQuackMaterial({
      kind: 'prop',
      sharedUniforms: uniforms,
      baseColor: 0xc99c58,
    });
    const geo = new THREE.BoxGeometry(0.4, 0.3, 0.4);

    const buildingGroup = new THREE.Group();
    const bodyMesh = new THREE.Mesh(geo, sharedMat);
    const hiddenStock = new THREE.Mesh(geo, sharedMat);
    hiddenStock.name = 'Stock_Primary_3';
    hiddenStock.visible = false;
    buildingGroup.add(bodyMesh, hiddenStock);

    const hl = new SelectionHighlighter();
    hl.show({
      shape: { type: 'rect', cx: 2, cz: 2, halfW: 1.5, halfH: 1.5 },
      palette: SELECTION_PALETTES.building,
      terrain: () => 0,
      target: buildingGroup,
    });
    hl.update(0.05);

    expect(hiddenStock.material).not.toBe(sharedMat);
    expect(bodyMesh.material).toBe(hiddenStock.material);

    hl.clear();
    expect(hiddenStock.material).toBe(sharedMat);
    hl.dispose();
    geo.dispose();
    sharedMat.dispose();
  });

  it('evaluates smooth Stone Quarry pit-to-workbench 7.6s hoist phases and Sawmill 5.0s log-carriage strokes', () => {
    expect(QUARRY_HOIST_CYCLE_SECONDS).toBeCloseTo(7.6, 5);
    expect(QUARRY_CRANE_SWING_RAD).toBeCloseTo((125 * Math.PI) / 180, 6);
    expect(SAWMILL_CARRIAGE_CYCLE_SECONDS).toBeCloseTo(5.0, 5);

    const pivotY = 2.2;
    const dropPit = pivotY - 0.26;
    const dropTravel = 0.46;
    const dropAnvil = pivotY - 0.44;

    // 1. Start of pit hoist (u = 0.0): crane at 0 rad over pit, hoist rock at pit bottom
    const p0 = evaluateQuarryHoistPose(0.0, pivotY);
    expect(p0.rotY).toBeCloseTo(0, 5);
    expect(p0.drop).toBeCloseTo(dropPit, 5);
    expect(p0.hoistRockVisible).toBe(true);

    // 2. Top of pit hoist (u = 0.26): at dropTravel, workStone hidden
    const pRiseEnd = evaluateQuarryHoistPose(0.26, pivotY);
    expect(pRiseEnd.rotY).toBeCloseTo(0, 5);
    expect(pRiseEnd.drop).toBeCloseTo(dropTravel, 5);
    expect(pRiseEnd.hoistRockVisible).toBe(true);
    expect(pRiseEnd.workStoneVisible).toBe(false);

    // 3. End of 125-deg swing (u = 0.44): directly above breaking slab
    const pSwingEnd = evaluateQuarryHoistPose(0.44, pivotY);
    expect(pSwingEnd.rotY).toBeCloseTo(QUARRY_CRANE_SWING_RAD, 5);
    expect(pSwingEnd.drop).toBeCloseTo(dropTravel, 5);
    expect(pSwingEnd.hoistRockVisible).toBe(true);
    expect(pSwingEnd.workStoneVisible).toBe(false);

    // 4. Mid handoff onto breaking slab (u = 0.56): hoist rock released, workStone pops up ~1.05x
    const pHandoff = evaluateQuarryHoistPose(0.56, pivotY);
    expect(pHandoff.rotY).toBeCloseTo(QUARRY_CRANE_SWING_RAD, 5);
    expect(pHandoff.drop).toBeCloseTo(dropAnvil, 5);
    expect(pHandoff.hoistRockVisible).toBe(false);
    expect(pHandoff.workStoneVisible).toBe(true);
    expect(pHandoff.workStoneScale).toBeCloseTo(1.05, 3);

    // 5. After empty return over pit (u = 0.72): crane back at 0 rad, full workStone
    const pReturnEnd = evaluateQuarryHoistPose(0.72, pivotY);
    expect(pReturnEnd.rotY).toBeCloseTo(0, 5);
    expect(pReturnEnd.drop).toBeCloseTo(dropTravel, 5);
    expect(pReturnEnd.hoistRockVisible).toBe(false);
    expect(pReturnEnd.workStoneVisible).toBe(true);
    expect(pReturnEnd.workStoneScale).toBeCloseTo(1.0, 4);

    // 6. Three Miner pickaxe-chip beats while empty sling lowers into pit
    expect(evaluateQuarryHoistPose(0.80, pivotY).workStoneScale).toBeCloseTo(0.88, 3);
    expect(evaluateQuarryHoistPose(0.89, pivotY).workStoneScale).toBeCloseTo(0.74, 3);
    const pEnd = evaluateQuarryHoistPose(0.99, pivotY);
    expect(pEnd.workStoneScale).toBeCloseTo(0.56, 3);
    expect(pEnd.drop).toBeGreaterThan(dropTravel + 0.8 * (dropPit - dropTravel));

    // Sawmill 5.0s sawtooth log-feed carriage (-0.24 -> +0.24 over 80%, +0.24 -> -0.24 over 20%)
    expect(evaluateSawmillCarriageOffset(0.0)).toBeCloseTo(-0.24, 5);
    expect(evaluateSawmillCarriageOffset(2.0)).toBeCloseTo(0.0, 5);
    expect(evaluateSawmillCarriageOffset(4.0)).toBeCloseTo(0.24, 5);
    expect(evaluateSawmillCarriageOffset(4.5)).toBeCloseTo(0.0, 5);
    expect(evaluateSawmillCarriageOffset(4.9999)).toBeCloseTo(-0.24, 3);
  });

  it('caches manifest-missing fallback aliases so hasRealTemplate becomes true without microtask refresh loops', async () => {
    const uniforms = createQuackSharedUniforms();
    const reg = new AssetRegistry(uniforms);
    const fb = resolveFallbackModelId('chicken_coop_t1');
    expect(fb).toBe('sheep_pasture_t1');

    // Inject manifest containing only the fallback model + preloaded real fallback template
    const fakeRealTpl = {
      id: fb!,
      root: new THREE.Group(),
      isFallback: false,
      lightSockets: [],
      instancedParts: [],
    };
    (reg as unknown as { manifestIds: Set<string>; templates: Map<string, unknown> }).manifestIds =
      new Set([fb!]);
    (reg as unknown as { templates: Map<string, unknown> }).templates.set(fb!, fakeRealTpl);

    // Both alias lookup and loadModel immediately report real template readiness
    expect(reg.hasRealTemplate('chicken_coop_t1')).toBe(true);
    const resolved = await reg.loadModel('chicken_coop_t1', '/assets/models');
    expect(resolved.isFallback).toBe(false);
    expect(reg.hasTemplate('chicken_coop_t1')).toBe(true);
    expect(reg.hasRealTemplate('chicken_coop_t1')).toBe(true);
    reg.dispose();
  });
});
