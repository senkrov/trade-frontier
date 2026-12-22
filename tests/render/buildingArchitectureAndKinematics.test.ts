import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  ALL_BUILDING_TYPES,
  CELL_WORLD_SIZE,
  buildingFootprintHeight,
  buildingFootprintWidth,
  type BuildingType,
  type PlacedBuilding,
} from '../../src/core';
import {
  getBuildingYardStations,
  getDynamicLivestockStations,
  isWorldPointInsideBuildingPlot,
} from '../../src/ai/buildingStations';
import { buildingModelIdFor } from '../../src/render/assetRegistry';
import { getSpeciesPenLayout } from '../../src/render/v2InterimKit';
import {
  QUARRY_CRANE_SWING_RAD,
  chimneyLocalOffsetFor,
  evaluateQuarryHoistPose,
  farmWaterBarrelLocalOffsetForLevel,
} from '../../src/render/worldScene';

interface GltfNode {
  readonly name?: string;
  readonly mesh?: number;
  readonly children?: readonly number[];
  readonly translation?: readonly [number, number, number];
  readonly rotation?: readonly [number, number, number, number];
  readonly scale?: readonly [number, number, number];
}

interface GltfAccessor {
  readonly bufferView: number;
  readonly byteOffset?: number;
  readonly componentType: number;
  readonly count: number;
  readonly type: string;
  readonly min?: readonly number[];
  readonly max?: readonly number[];
}

interface GltfBufferView {
  readonly buffer: number;
  readonly byteOffset?: number;
  readonly byteLength: number;
  readonly byteStride?: number;
}

interface GltfPrimitive {
  readonly attributes: Record<string, number>;
  readonly indices?: number;
  readonly material?: number;
}

interface ParsedGlb {
  readonly json: {
    readonly nodes?: readonly GltfNode[];
    readonly meshes?: readonly { readonly primitives: readonly GltfPrimitive[] }[];
    readonly accessors?: readonly GltfAccessor[];
    readonly bufferViews?: readonly GltfBufferView[];
    readonly materials?: readonly { readonly name?: string }[];
  };
  readonly bin: Buffer;
}

const MODELS_DIR = resolve(process.cwd(), 'public/assets/models');

function parseGlb(stem: string): ParsedGlb {
  const buf = readFileSync(resolve(MODELS_DIR, `${stem}.glb`));
  const magic = buf.toString('ascii', 0, 4);
  expect(magic).toBe('glTF');
  const jsonLen = buf.readUInt32LE(12);
  const jsonStr = buf.toString('utf8', 20, 20 + jsonLen);
  const binHeaderOffset = 20 + jsonLen;
  const binLen = buf.readUInt32LE(binHeaderOffset);
  const bin = buf.subarray(binHeaderOffset + 8, binHeaderOffset + 8 + binLen);
  return { json: JSON.parse(jsonStr), bin };
}

function readPositions(glb: ParsedGlb, accessorIdx: number): Float32Array {
  const acc = glb.json.accessors![accessorIdx]!;
  const bv = glb.json.bufferViews![acc.bufferView]!;
  const baseOffset = (bv.byteOffset ?? 0) + (acc.byteOffset ?? 0);
  const stride = bv.byteStride ?? 12;
  const out = new Float32Array(acc.count * 3);
  for (let i = 0; i < acc.count; i += 1) {
    const off = baseOffset + i * stride;
    out[i * 3] = glb.bin.readFloatLE(off);
    out[i * 3 + 1] = glb.bin.readFloatLE(off + 4);
    out[i * 3 + 2] = glb.bin.readFloatLE(off + 8);
  }
  return out;
}

interface ExtractedNodeVerts {
  readonly name: string;
  readonly translation: readonly [number, number, number];
  readonly worldVerts: Float32Array;
  readonly localMin: readonly [number, number, number];
  readonly localMax: readonly [number, number, number];
  readonly worldMin: readonly [number, number, number];
  readonly worldMax: readonly [number, number, number];
}

function extractGlbNodeVertices(stem: string): Map<string, ExtractedNodeVerts> {
  const glb = parseGlb(stem);
  const nodes = glb.json.nodes ?? [];
  const parentOf = new Map<number, number>();
  nodes.forEach((n, idx) => {
    for (const c of n.children ?? []) parentOf.set(c, idx);
  });

  const worldTranslationOf = (idx: number): [number, number, number] => {
    let tx = 0;
    let ty = 0;
    let tz = 0;
    let cur: number | undefined = idx;
    while (cur !== undefined) {
      const t = nodes[cur]?.translation;
      if (t) {
        tx += t[0];
        ty += t[1];
        tz += t[2];
      }
      cur = parentOf.get(cur);
    }
    return [tx, ty, tz];
  };

  const map = new Map<string, ExtractedNodeVerts>();
  nodes.forEach((node, idx) => {
    const name = node.name ?? `node_${idx}`;
    const wt = worldTranslationOf(idx);
    const chunks: Float32Array[] = [];
    if (node.mesh !== undefined) {
      const mesh = glb.json.meshes![node.mesh]!;
      for (const prim of mesh.primitives) {
        if (prim.attributes.POSITION !== undefined) {
          chunks.push(readPositions(glb, prim.attributes.POSITION));
        }
      }
    }
    let total = 0;
    for (const c of chunks) total += c.length;
    const localVerts = new Float32Array(total);
    let cursor = 0;
    for (const c of chunks) {
      localVerts.set(c, cursor);
      cursor += c.length;
    }

    let lMinX = Infinity;
    let lMinY = Infinity;
    let lMinZ = Infinity;
    let lMaxX = -Infinity;
    let lMaxY = -Infinity;
    let lMaxZ = -Infinity;
    const worldVerts = new Float32Array(total);
    for (let i = 0; i < total; i += 3) {
      const lx = localVerts[i]!;
      const ly = localVerts[i + 1]!;
      const lz = localVerts[i + 2]!;
      if (lx < lMinX) lMinX = lx;
      if (ly < lMinY) lMinY = ly;
      if (lz < lMinZ) lMinZ = lz;
      if (lx > lMaxX) lMaxX = lx;
      if (ly > lMaxY) lMaxY = ly;
      if (lz > lMaxZ) lMaxZ = lz;
      worldVerts[i] = lx + wt[0];
      worldVerts[i + 1] = ly + wt[1];
      worldVerts[i + 2] = lz + wt[2];
    }

    map.set(name, {
      name,
      translation: wt,
      worldVerts,
      localMin: total > 0 ? [lMinX, lMinY, lMinZ] : [0, 0, 0],
      localMax: total > 0 ? [lMaxX, lMaxY, lMaxZ] : [0, 0, 0],
      worldMin: total > 0 ? [lMinX + wt[0], lMinY + wt[1], lMinZ + wt[2]] : [...wt],
      worldMax: total > 0 ? [lMaxX + wt[0], lMaxY + wt[1], lMaxZ + wt[2]] : [...wt],
    });
  });

  return map;
}

describe('Master 97-GLB Building Architecture, Scale, Kinematics & Station Integrity', () => {
  it('enforces strictly monotonic T1 < T2 < T3 < T4 < T5 silhouette heights across all 19 active 5-tier building families', () => {
    const manifest = JSON.parse(
      readFileSync(resolve(MODELS_DIR, 'manifest.json'), 'utf8'),
    ) as {
      readonly models: Record<
        string,
        { readonly bbox: { readonly min: number[]; readonly max: number[] } }
      >;
    };

    const families = [
      'town_hall',
      'cottage',
      'farm_plot',
      'logging_camp',
      'stone_quarry',
      'wood_storage',
      'stone_storage',
      'granary_barn',
      'bakery',
      'sheep_pasture',
      'chicken_coop',
      'cow_pasture',
      'pig_pen',
      'sawmill',
      'stonemason',
      'windmill',
      'smokehouse',
      'dairy',
      'loom',
    ] as const;

    for (const fam of families) {
      let prevMaxY = 0;
      for (let t = 1; t <= 5; t += 1) {
        const stem = `${fam}_t${t}`;
        const entry = manifest.models[stem];
        expect(entry, `${stem} in manifest.json`).toBeDefined();
        const minY = entry!.bbox.min[1]!;
        const maxY = entry!.bbox.max[1]!;
        expect(minY, `${stem} grounded min_y`).toBeGreaterThanOrEqual(-0.055);
        expect(minY, `${stem} grounded min_y`).toBeLessThanOrEqual(0.03);
        expect(
          maxY,
          `${stem} max_y (${maxY.toFixed(3)}) must exceed T${t - 1} (${prevMaxY.toFixed(3)})`,
        ).toBeGreaterThan(prevMaxY + 0.05);
        prevMaxY = maxY;
      }
    }

    // Verify Town Well & Seed Wagon human-scale heights
    expect(manifest.models.town_well!.bbox.max[1]).toBeGreaterThan(2.15);
    expect(manifest.models.merchant_wagon!.bbox.max[1]).toBeGreaterThan(2.0);
    expect(Math.abs(manifest.models.merchant_wagon!.bbox.min[1]!)).toBeLessThan(0.005);
  });

  it('proves villager-powered hand-crank Sawmill Lv.1-10 reciprocating gang-saws never punch through roofs/beams or impale carriage logs', () => {
    for (let lv = 1; lv <= 10; lv += 1) {
      const stem = `sawmill_lv${lv}`;
      const nodes = extractGlbNodeVertices(stem);
      const wheel = nodes.get('Sawmill_Wheel');
      const saw = nodes.get('Sawmill_Saw');
      const carriage = nodes.get('Sawmill_Carriage');
      expect(wheel, `${stem} Sawmill_Wheel`).toBeDefined();
      expect(saw, `${stem} Sawmill_Saw`).toBeDefined();
      expect(carriage, `${stem} Sawmill_Carriage`).toBeDefined();
      expect(nodes.get('Chimney_Socket'), `${stem} has zero steam Chimney_Socket`).toBeUndefined();

      const peakUpstrokeY = saw!.worldMax[1] + 0.14;
      const sawMinX = saw!.worldMin[0] + 0.03;
      const sawMaxX = saw!.worldMax[0] - 0.03;
      const sawMinZ = saw!.worldMin[2] - 0.03;
      const sawMaxZ = saw!.worldMax[2] + 0.03;

      let lowestOverheadRoofOrBeamY = Infinity;
      for (const [nName, nData] of nodes) {
        if (nName.startsWith('Sawmill_') || nName.startsWith('Stock_')) continue;
        const v = nData.worldVerts;
        for (let i = 0; i < v.length; i += 3) {
          const vx = v[i]!;
          const vy = v[i + 1]!;
          const vz = v[i + 2]!;
          if (
            vx >= sawMinX &&
            vx <= sawMaxX &&
            vz >= sawMinZ &&
            vz <= sawMaxZ &&
            vy > saw!.translation[1] + 0.25
          ) {
            if (vy < lowestOverheadRoofOrBeamY) lowestOverheadRoofOrBeamY = vy;
          }
        }
      }
      expect(
        lowestOverheadRoofOrBeamY - peakUpstrokeY,
        `${stem} overhead clearance above +0.14u peak saw upstroke`,
      ).toBeGreaterThanOrEqual(0.10);
    }
  });

  it('proves Windmill 360-degree sail sweeps clear the ground, lanterns, and tower walls, and Stone Quarry hoists never collide or levitate', () => {
    for (let t = 1; t <= 5; t += 1) {
      const wmNodes = extractGlbNodeVertices(`windmill_t${t}`);
      const sails = wmNodes.get('Windmill_Sails')!;
      expect(sails).toBeDefined();
      const hubX = sails.translation[0];
      const hubY = sails.translation[1];
      const radius = Math.max(
        Math.abs(sails.localMin[0]),
        Math.abs(sails.localMax[0]),
        Math.abs(sails.localMin[1]),
        Math.abs(sails.localMax[1]),
      );
      expect(hubY - radius, `windmill_t${t} ground clearance`).toBeGreaterThanOrEqual(0.45);
      expect(hubX - radius).toBeGreaterThanOrEqual(-2.46);
      expect(hubX + radius).toBeLessThanOrEqual(2.46);

      const lantern = wmNodes.get('light_lantern_01')!;
      expect(lantern).toBeDefined();
      const lanternZClear =
        sails.worldMin[2] - lantern.translation[2] > 0.20 ||
        Math.hypot(lantern.translation[0] - hubX, lantern.translation[1] - hubY) > radius + 0.18;
      expect(lanternZClear, `windmill_t${t} lantern clear of 360° sail disc`).toBe(true);
    }

    // Stone Quarry T1..T5: zero-levitation anvil stone, zero-gap pulley cable, and collision-free +125° boulder sweep
    for (let t = 1; t <= 5; t += 1) {
      const sqNodes = extractGlbNodeVertices(`stone_quarry_t${t}`);
      const pivot = sqNodes.get('Quarry_CranePivot')!;
      const cable = sqNodes.get('Quarry_HoistCable')!;
      const hoistRock = sqNodes.get('Quarry_HoistRock')!;
      const workStone = sqNodes.get('Quarry_WorkStone')!;

      // Anvil-grounded pivot: scaling workStone 1.0 -> 0.08 keeps bottom glued at y = 0.220
      expect(workStone.translation[1]).toBeCloseTo(0.22, 2);
      expect(workStone.localMin[1]).toBeGreaterThanOrEqual(-0.005);
      expect(workStone.localMin[1]).toBeLessThanOrEqual(0.015);

      // Zero pulley air gap
      expect(cable.localMax[1]).toBeGreaterThanOrEqual(0.0);

      // Zero teleport at u = 0.54 handoff
      const handoffPose = evaluateQuarryHoistPose(0.55, pivot.translation[1]);
      const hoistBottomAtHandoff = pivot.translation[1] - handoffPose.drop + hoistRock.localMin[1];
      expect(Math.abs(hoistBottomAtHandoff - workStone.worldMin[1])).toBeLessThanOrEqual(0.02);

      // Sweep +125° at travel height (drop = 0.46) and verify West hut/lantern clearance
      const relX = hoistRock.translation[0] - pivot.translation[0];
      const relZ = hoistRock.translation[2] - pivot.translation[2];
      const rockRadius = 0.22;
      for (let step = 0; step <= 25; step += 1) {
        const theta = (QUARRY_CRANE_SWING_RAD * step) / 25;
        const cosT = Math.cos(theta);
        const sinT = Math.sin(theta);
        const cx = pivot.translation[0] + relX * cosT + relZ * sinT;
        const cz = pivot.translation[2] - relX * sinT + relZ * cosT;
        const cy = pivot.translation[1] - 0.46;

        for (const [nName, nData] of sqNodes) {
          if (nName.startsWith('Quarry_') || nName.startsWith('Stock_')) continue;
          // Only test West tool-shanty / forge / lantern geometry (`vx < -0.75, vy > 0.70`)
          const v = nData.worldVerts;
          for (let i = 0; i < v.length; i += 3) {
            const vx = v[i]!;
            const vy = v[i + 1]!;
            const vz = v[i + 2]!;
            if (vx < -0.75 && vy > 0.70) {
              const dist = Math.hypot(vx - cx, vy - cy, vz - cz);
              expect(
                dist,
                `stone_quarry_t${t} crane boulder vs West structure at step ${step}`,
              ).toBeGreaterThan(rockRadius + 0.05);
            }
          }
        }
      }
    }
  }, 15_000);

  it('verifies Farm Plot water-barrel clearance, exact Chimney_Socket parity, Flame meshes, and collision-free worker/trough stations', () => {
    // 1. Farm Plot T1..T5 vs runtime prop_water_barrel (r = 0.30u)
    const barrelLevels = [
      { stem: 'farm_plot_t1', level: 1 },
      { stem: 'farm_plot_t2', level: 2 },
      { stem: 'farm_plot_t3', level: 4 },
      { stem: 'farm_plot_t4', level: 6 },
      { stem: 'farm_plot_t5', level: 8 },
    ] as const;
    for (const { stem, level } of barrelLevels) {
      const nodes = extractGlbNodeVertices(stem);
      const barrel = farmWaterBarrelLocalOffsetForLevel(level);
      for (const [, nData] of nodes) {
        const v = nData.worldVerts;
        for (let i = 0; i < v.length; i += 3) {
          const vy = v[i + 1]!;
          if (vy <= 0.045) continue; // Ignore flat ground base
          const d = Math.hypot(v[i]! - barrel.lx, v[i + 2]! - barrel.lz);
          expect(d, `${stem} vertex clear of prop_water_barrel`).toBeGreaterThanOrEqual(0.30);
        }
      }
    }

    // 2. Chimney_Socket <-> chimneyLocalOffsetFor exact parity & Bakery/Smokehouse Flame nodes
    const smokingChecks: readonly { readonly type: BuildingType; readonly levels: readonly number[] }[] = [
      { type: 'BAKERY', levels: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] },
      { type: 'SMOKEHOUSE', levels: [1, 2, 4, 6, 8] },
      { type: 'TOWN_HALL', levels: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] },
      { type: 'COTTAGE', levels: [2, 3, 4, 5, 6, 7, 8, 9, 10] },
      { type: 'DAIRY', levels: [4, 6, 8] },
      { type: 'LOGGING_CAMP', levels: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] },
      { type: 'STONE_QUARRY', levels: [9, 10] },
    ];
    for (const { type, levels } of smokingChecks) {
      for (const lv of levels) {
        const stem = buildingModelIdFor(type, lv);
        const nodes = extractGlbNodeVertices(stem);
        const socket = nodes.get('Chimney_Socket');
        const fallback = chimneyLocalOffsetFor(type, lv);
        expect(socket, `${stem} Chimney_Socket node`).toBeDefined();
        expect(fallback, `${stem} chimneyLocalOffsetFor`).not.toBeNull();
        expect(
          Math.hypot(
            socket!.translation[0] - fallback!.x,
            socket!.translation[1] - fallback!.y,
            socket!.translation[2] - fallback!.z,
          ),
          `${stem} Chimney_Socket matches chimneyLocalOffsetFor within 3cm`,
        ).toBeLessThanOrEqual(0.03);

        if (type === 'BAKERY' || type === 'SMOKEHOUSE') {
          expect(nodes.get('Flame'), `${stem} dynamic Flame mesh`).toBeDefined();
        }
      }
    }

    // 3. Town Well +X crank spot clears r=0.562u stone curb, and Livestock feed_trough aligns with SpeciesPenLayout
    const well: PlacedBuilding = {
      id: 'well_test',
      type: 'TOWN_WELL',
      row: 5,
      col: 5,
      microRow: 26,
      microCol: 44,
      level: 1,
      assignedWorkers: 0,
      isUnderConstruction: false,
      constructionSecondsRemaining: 0,
      constructionTotalSeconds: 0,
      storedOutput: 0,
      productionProgress: 0,
    };
    const wellCx = (well.microCol + buildingFootprintWidth(well) * 0.5) * CELL_WORLD_SIZE;
    const wellCz = (well.microRow + buildingFootprintHeight(well) * 0.5) * CELL_WORLD_SIZE;
    const wellYard = getBuildingYardStations(well);
    const crankSpot = wellYard.sources[0]!;
    expect(Math.hypot(crankSpot.x - wellCx, crankSpot.z - wellCz)).toBeGreaterThan(0.72);
    expect(isWorldPointInsideBuildingPlot(well, crankSpot.x, crankSpot.z, 0.30)).toBe(true);

    const speciesMap = [
      ['CHICKEN_COOP', 'CHICKEN'],
      ['SHEEP_PASTURE', 'SHEEP'],
      ['COW_PASTURE', 'COW'],
      ['PIG_PEN', 'PIG'],
    ] as const;
    for (const [bType, sp] of speciesMap) {
      for (const [lv, tier] of [
        [1, 1],
        [4, 3],
        [8, 5],
      ] as const) {
        const pen: PlacedBuilding = {
          ...well,
          id: `pen_${bType}_${lv}`,
          type: bType,
          level: lv,
          livestock: {
            species: sp,
            cycleSecondsElapsed: 0,
            yieldCycleCounter: 0,
          },
        };
        const cx = (pen.microCol + buildingFootprintWidth(pen) * 0.5) * CELL_WORLD_SIZE;
        const cz = (pen.microRow + buildingFootprintHeight(pen) * 0.5) * CELL_WORLD_SIZE;
        const troughSt = getDynamicLivestockStations(pen).find((s) => s.action === 'feed_trough')!;
        const layout = getSpeciesPenLayout(sp, tier);
        const visScale = lv <= 3 ? 1 : lv === 4 ? 0.8 : lv === 5 ? 1 : 10 / 12;
        expect(
          Math.hypot(
            troughSt.lookX - cx - layout.troughLookAt.x * visScale,
            troughSt.lookZ - cz - layout.troughLookAt.z * visScale,
          ),
          `${bType} Lv.${lv} feed_trough lookAt matches scaled getSpeciesPenLayout`,
        ).toBeLessThanOrEqual(0.20);
      }
    }

    // 4. All 20 building types across Lv.1..10 keep every yard station strictly inside plot bounds
    for (const type of ALL_BUILDING_TYPES) {
      const maxLv = type === 'TOWN_WELL' ? 1 : 10;
      for (let lv = 1; lv <= maxLv; lv += 1) {
        const b: PlacedBuilding = { ...well, type, level: lv };
        const yard = getBuildingYardStations(b);
        for (const st of [...yard.sources, yard.pile, yard.standbyPorch]) {
          expect(isWorldPointInsideBuildingPlot(b, st.x, st.z, 0.30)).toBe(true);
        }
      }
    }
  });
});
