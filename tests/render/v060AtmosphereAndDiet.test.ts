import { readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  TRADE_FRONTIER_VERSION,
  residentCapacityForCottageLevel,
  unlockTownHallLevel,
} from '../../src/core';
import { BUILDING_ROLE_SUMMARY, TAB_BUILDINGS } from '../../src/ui/modals';
import { attachMaterialPropsAttribute } from '../../src/render/assetRegistry';
import {
  createQuackSharedUniforms,
  evaluateCloudShadowCover,
} from '../../src/render/quackShader';
import { MAX_SHARD_PARTICLES, WorldVfxSystem } from '../../src/render/vfxSystem';

interface GlbManifest {
  readonly count: number;
  readonly models: Readonly<
    Record<
      string,
      {
        readonly file: string;
        readonly category: string;
        readonly triangles: number;
        readonly vertices: number;
      }
    >
  >;
}

function readGlbJsonAndBin(absPath: string): {
  readonly gltf: {
    readonly meshes?: ReadonlyArray<{
      readonly primitives?: ReadonlyArray<{
        readonly attributes?: Readonly<Record<string, number>>;
      }>;
    }>;
    readonly accessors?: ReadonlyArray<{
      readonly bufferView: number;
      readonly byteOffset?: number;
      readonly componentType: number;
      readonly count: number;
      readonly type: string;
      readonly normalized?: boolean;
    }>;
    readonly bufferViews?: ReadonlyArray<{
      readonly byteOffset?: number;
      readonly byteStride?: number;
    }>;
  };
  readonly bin: Uint8Array;
} {
  const buf = readFileSync(absPath);
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const jsonLen = view.getUint32(12, true);
  const gltfText = new TextDecoder().decode(buf.subarray(20, 20 + jsonLen));
  const gltf = JSON.parse(gltfText);
  const binStart = 20 + jsonLen + 8;
  return { gltf, bin: buf.subarray(binStart) };
}

describe('v0.6.0 GLB mesh diet, packed BVH AO & living-world atmosphere', () => {
  it('keeps TRADE_FRONTIER_VERSION aligned with the 1.1.x Homestead Overhaul release line', () => {
    expect(TRADE_FRONTIER_VERSION).toMatch(/^1\.1\.\d+$/);
  });

  it('keeps Build Drawer role summaries aligned with Lv.1 Cottage residents and weightless v6 crafts, and orders every tab by unlock TH level', () => {
    const lv1Residents = residentCapacityForCottageLevel(1);
    expect(BUILDING_ROLE_SUMMARY.COTTAGE).toBe(
      `+${lv1Residents} Resident${lv1Residents === 1 ? '' : 's'}`,
    );
    for (const summary of Object.values(BUILDING_ROLE_SUMMARY)) {
      expect(summary).not.toMatch(/garments|woodcraft|masonry/i);
    }
    for (const buildings of Object.values(TAB_BUILDINGS)) {
      const unlockLevels = buildings.map((type) => unlockTownHallLevel(type));
      for (let i = 1; i < unlockLevels.length; i += 1) {
        expect(unlockLevels[i]).toBeGreaterThanOrEqual(unlockLevels[i - 1]!);
      }
    }
  });

  it('extracts 24-ray BVH AO from packed normalized RGBA8 COLOR_0.a in attachMaterialPropsAttribute', () => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), 3));
    // Vertex 0: AO=255 (1.0 -> occ=0.0), Vertex 1: AO=128 (~0.502 -> occ~0.498), Vertex 2: AO=0 (0.0 -> clamped occ=0.70)
    const rgba8 = new Uint8Array([
      200, 150, 100, 255,
      200, 150, 100, 128,
      200, 150, 100, 0,
    ]);
    geo.setAttribute('color', new THREE.BufferAttribute(rgba8, 4, true));

    attachMaterialPropsAttribute(geo, 0.25, 0.04, 2.5);
    const props = geo.getAttribute('aMaterialProps');
    expect(props).toBeDefined();
    expect(props.getX(0)).toBeCloseTo(0.0, 3);
    expect(props.getX(1)).toBeCloseTo(1 - 128 / 255, 3);
    expect(props.getX(2)).toBeCloseTo(0.70, 3);
    expect(props.getY(0)).toBeCloseTo(0.25, 4);
    expect(props.getZ(0)).toBeCloseTo(0.04, 4);
    expect(props.getW(0)).toBeCloseTo(2.5, 4);
  });

  it('verifies exported GLB models meet payload/triangle diet with packed RGBA8 BVH AO', () => {
    const modelsDir = resolve(process.cwd(), 'public/assets/models');
    const manifest = JSON.parse(
      readFileSync(resolve(modelsDir, 'manifest.json'), 'utf-8'),
    ) as GlbManifest;

    const stems = Object.keys(manifest.models);
    expect(manifest.count).toBeGreaterThanOrEqual(143);
    expect(stems.length).toBe(manifest.count);

    let totalBytes = 0;
    let totalTris = 0;
    for (const stem of stems) {
      const rec = manifest.models[stem]!;
      totalTris += rec.triangles;
      totalBytes += statSync(resolve(modelsDir, rec.file)).size;
    }

    // Enforce per-GLB payload and triangle diet across all exported models (357-model Lv.1-10 expanded library)
    expect(totalBytes / stems.length).toBeLessThan(235 * 1024);
    expect(totalTris / stems.length).toBeLessThan(4_000);

    // Hero T5 buildings must pack COLOR_0 as normalized VEC4 UNSIGNED_BYTE (5121) with real 24-ray AO contrast
    for (const stem of ['town_hall_t5', 'cottage_t5', 'wheat_farm_t5', 'stone_quarry_t5', 'wood_storage_t5']) {
      const { gltf, bin } = readGlbJsonAndBin(resolve(modelsDir, `${stem}.glb`));
      let colorPrimitives = 0;
      let minAlpha = 255;
      let maxAlpha = 0;

      for (const mesh of gltf.meshes ?? []) {
        for (const prim of mesh.primitives ?? []) {
          const attrs = prim.attributes ?? {};
          expect(attrs._AO).toBeUndefined();
          expect(attrs._ao).toBeUndefined();
          if (attrs.COLOR_0 !== undefined) {
            colorPrimitives += 1;
            const acc = gltf.accessors![attrs.COLOR_0]!;
            expect(acc.type).toBe('VEC4');
            expect(acc.componentType).toBe(5121);
            expect(acc.normalized).toBe(true);
            const bv = gltf.bufferViews![acc.bufferView]!;
            const base = (bv.byteOffset ?? 0) + (acc.byteOffset ?? 0);
            const stride = bv.byteStride ?? 4;
            for (let i = 0; i < acc.count; i += 1) {
              const a = bin[base + i * stride + 3]!;
              if (a < minAlpha) minAlpha = a;
              if (a > maxAlpha) maxAlpha = a;
            }
          }
        }
      }
      expect(colorPrimitives).toBeGreaterThan(0);
      expect(maxAlpha - minAlpha).toBeGreaterThanOrEqual(30);
    }
  });

  it('evaluates soft drifting daytime cloud shadows and fades cleanly at dusk/night', () => {
    // Strictly zero at night
    for (let x = 0; x <= 60; x += 10) {
      expect(evaluateCloudShadowCover(x, x * 0.7, 12.0, 0.0, 0.0)).toBe(0);
      expect(evaluateCloudShadowCover(x, x * 0.7, 12.0, 0.25, 0.2)).toBe(0);
    }

    // Dappled bounded coverage during bright daytime with real spatial variation
    let minDay = 1;
    let maxDay = 0;
    let changedOverTime = 0;
    for (let x = 0; x <= 72; x += 6) {
      for (let z = 0; z <= 72; z += 6) {
        const c0 = evaluateCloudShadowCover(x, z, 0, 1.0, 0.0);
        const c1 = evaluateCloudShadowCover(x, z, 24.0, 1.0, 0.0);
        expect(c0).toBeGreaterThanOrEqual(0);
        expect(c0).toBeLessThanOrEqual(1);
        if (c0 < minDay) minDay = c0;
        if (c0 > maxDay) maxDay = c0;
        if (Math.abs(c1 - c0) > 0.02) changedOverTime += 1;
      }
    }
    expect(minDay).toBe(0);
    expect(maxDay).toBeGreaterThan(0.25);
    expect(changedOverTime).toBeGreaterThan(10);

    // Twilight attenuates cloud cover cleanly
    let peakX = 0;
    let peakZ = 0;
    let peakVal = 0;
    for (let x = 0; x <= 72; x += 3) {
      for (let z = 0; z <= 72; z += 3) {
        const v = evaluateCloudShadowCover(x, z, 5, 1.0, 0.0);
        if (v > peakVal) {
          peakVal = v;
          peakX = x;
          peakZ = z;
        }
      }
    }
    const duskVal = evaluateCloudShadowCover(peakX, peakZ, 5, 1.0, 1.0);
    expect(duskVal).toBeCloseTo(peakVal * 0.45, 4);
  });

  it('spawns pooled dusk/night fireflies with zero extra draw calls and headroom guard', () => {
    const uniforms = createQuackSharedUniforms();
    const vfx = new WorldVfxSystem(uniforms);
    // Group contains exactly the 2 existing pooled InstancedMeshes (shards + puffs)
    expect(vfx.group.children.length).toBe(2);

    expect(vfx.emitFirefly(12, 0.6, 14)).toBe(true);
    expect(vfx.activeShardCount).toBe(1);

    // Steps smoothly during lifetime and expires cleanly after maxAge (<= 6.0s)
    vfx.update(0.05, 1.0);
    expect(vfx.activeShardCount).toBe(1);
    for (let s = 0; s < 80; s += 1) {
      vfx.update(0.1, 1.0 + s * 0.1);
    }
    expect(vfx.activeShardCount).toBe(0);

    // Respects headroom guard so fireflies never starve gameplay burst particles
    let spawned = 0;
    for (let i = 0; i < MAX_SHARD_PARTICLES; i += 1) {
      if (vfx.emitFirefly(10 + i * 0.05, 0.5, 10)) {
        spawned += 1;
      }
    }
    expect(spawned).toBe(MAX_SHARD_PARTICLES - 28);
    expect(vfx.activeShardCount).toBe(MAX_SHARD_PARTICLES - 28);

    vfx.dispose();
  });
});
