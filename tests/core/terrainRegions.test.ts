import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { generateInitialTownState } from '../../src/core';
import {
  MASK8_E,
  MASK8_W,
  analyzeTerrainRegions,
  buildSandboxInputFromTownState,
  packMicroKey,
  unpackMicroCol,
  unpackMicroRow,
  type RoadSurfaceKind,
  type TerrainSandboxInput,
} from '../../src/core/terrainRegions';
import { AdaptiveTerrainRenderer } from '../../src/render/adaptiveTerrainSystem';
import { createQuackSharedUniforms } from '../../src/render/quackShader';

function makeEmptyInput(
  gridRows = 24,
  gridCols = 24,
  worldSeed = 20260501,
): {
  gridRows: number;
  gridCols: number;
  worldSeed: number;
  roads: Map<number, RoadSurfaceKind>;
  borders: Set<number>;
  gates: Set<number>;
  trees: { row: number; col: number }[];
  pondCells: Set<number>;
  buildings: {
    row: number;
    col: number;
    width: number;
    height: number;
    kind?: string;
  }[];
} {
  return {
    gridRows,
    gridCols,
    worldSeed,
    roads: new Map<number, RoadSurfaceKind>(),
    borders: new Set<number>(),
    gates: new Set<number>(),
    trees: [],
    pondCells: new Set<number>(),
    buildings: [],
  };
}

function paintRoadRect(
  roads: Map<number, RoadSurfaceKind>,
  r0: number,
  c0: number,
  height: number,
  width: number,
  kind: RoadSurfaceKind,
): void {
  for (let dr = 0; dr < height; dr += 1) {
    for (let dc = 0; dc < width; dc += 1) {
      roads.set(packMicroKey(r0 + dr, c0 + dc), kind);
    }
  }
}

function eraseRoadRect(
  roads: Map<number, RoadSurfaceKind>,
  r0: number,
  c0: number,
  height: number,
  width: number,
): void {
  for (let dr = 0; dr < height; dr += 1) {
    for (let dc = 0; dc < width; dc += 1) {
      roads.delete(packMicroKey(r0 + dr, c0 + dc));
    }
  }
}

describe('Intelligent Adaptive Paths & Emergent Grouped Terrain Regions', () => {
  it('packs and unpacks 12-bit micro-grid keys losslessly', () => {
    const coords: readonly [number, number][] = [
      [0, 0],
      [7, 19],
      [128, 255],
      [4095, 4095],
    ];
    for (const [r, c] of coords) {
      const key = packMicroKey(r, c);
      expect(unpackMicroRow(key)).toBe(r);
      expect(unpackMicroCol(key)).toBe(c);
    }
  });

  it('classifies 2-wide straight roads as TRAIL_STRAIGHT / TRAIL_END without false plazas', () => {
    const input = makeEmptyInput(20, 24);
    // 2-subunits-wide horizontal Cobble Path spanning cols 4..17, rows 8..9 (area = 28 >= 12)
    paintRoadRect(input.roads, 8, 4, 2, 14, 2);

    const res = analyzeTerrainRegions(input);
    expect(res.roadComponentCount).toBe(1);
    expect(res.plazaComponentCount).toBe(0);
    expect(res.roadCells.size).toBe(28);

    for (const cell of res.roadCells.values()) {
      expect(cell.interiorDepth).toBe(1);
      expect(cell.maxInteriorDepth).toBe(1);
      expect(cell.role).not.toBe('PLAZA_CORE');
      expect(cell.role).not.toBe('PLAZA_EDGE');
      expect(Math.hypot(cell.flowX, cell.flowZ)).toBeCloseTo(1, 5);
      expect(Math.abs(cell.flowX)).toBeCloseTo(1, 5);
      expect(cell.flowZ).toBeCloseTo(0, 5);
    }

    // Outer end caps at col 4 and col 17 are TRAIL_END; interior run cols 5..16 are TRAIL_STRAIGHT
    expect(res.roadCells.get(packMicroKey(8, 4))?.role).toBe('TRAIL_END');
    expect(res.roadCells.get(packMicroKey(9, 17))?.role).toBe('TRAIL_END');
    for (let c = 5; c <= 16; c += 1) {
      expect(res.roadCells.get(packMicroKey(8, c))?.role).toBe('TRAIL_STRAIGHT');
      expect(res.roadCells.get(packMicroKey(9, c))?.role).toBe('TRAIL_STRAIGHT');
    }
  });

  it('classifies 2-wide L-curves as TRAIL_CURVE and T/cross intersections as JUNCTION (not plazas)', () => {
    const curveInput = makeEmptyInput(20, 20);
    // 2-wide L-bend: East arm (rows 6..7, cols 6..13) + South arm (rows 6..13, cols 6..7)
    paintRoadRect(curveInput.roads, 6, 6, 2, 8, 1);
    paintRoadRect(curveInput.roads, 6, 6, 8, 2, 1);

    const curveRes = analyzeTerrainRegions(curveInput);
    expect(curveRes.plazaComponentCount).toBe(0);
    for (const [r, c] of [
      [6, 6],
      [6, 7],
      [7, 6],
      [7, 7],
    ] as const) {
      const corner = curveRes.roadCells.get(packMicroKey(r, c))!;
      expect(corner.role).toBe('TRAIL_CURVE');
      expect(corner.interiorDepth).toBe(1);
      expect(Math.hypot(corner.flowX, corner.flowZ)).toBeCloseTo(1, 5);
      // Diagonal arc tangent has non-zero X and Z components
      expect(Math.abs(corner.flowX)).toBeGreaterThan(0.2);
      expect(Math.abs(corner.flowZ)).toBeGreaterThan(0.2);
    }
    expect(curveRes.roadCells.get(packMicroKey(6, 10))?.role).toBe('TRAIL_STRAIGHT');
    expect(curveRes.roadCells.get(packMicroKey(10, 6))?.role).toBe('TRAIL_STRAIGHT');

    // Add North & West arms to turn (6..7, 6..7) into a 4-way 2-wide crossroad
    paintRoadRect(curveInput.roads, 2, 6, 4, 2, 1);
    paintRoadRect(curveInput.roads, 6, 2, 2, 4, 1);
    const crossRes = analyzeTerrainRegions(curveInput);
    expect(crossRes.plazaComponentCount).toBe(0);
    expect(crossRes.roadCells.get(packMicroKey(6, 6))?.role).toBe('JUNCTION');
    expect(crossRes.roadCells.get(packMicroKey(7, 7))?.role).toBe('JUNCTION');
  });

  it('promotes grouped 4x4 and 6x6 road blocks into PLAZA_EDGE + PLAZA_CORE and reverts cleanly when erased back to a 2-wide trail', () => {
    const input = makeEmptyInput(24, 24);
    // Start with a 2x6 straight cobble lane (rows 10..11, cols 8..13)
    paintRoadRect(input.roads, 10, 8, 2, 6, 2);
    expect(analyzeTerrainRegions(input).plazaComponentCount).toBe(0);

    // Widen center into a 4x4 square (rows 10..13, cols 9..12) + connected trail stubs
    paintRoadRect(input.roads, 12, 9, 2, 4, 2);
    const plaza4 = analyzeTerrainRegions(input);
    expect(plaza4.plazaComponentCount).toBe(1);

    // Inner 2x2 of the 4x4 block (rows 11..12, cols 10..11) has interiorDepth = 2 -> PLAZA_CORE
    for (const [r, c] of [
      [11, 10],
      [11, 11],
      [12, 10],
      [12, 11],
    ] as const) {
      const core = plaza4.roadCells.get(packMicroKey(r, c))!;
      expect(core.interiorDepth).toBe(2);
      expect(core.role).toBe('PLAZA_CORE');
    }
    // Outer ring of the 4x4 block is PLAZA_EDGE
    expect(plaza4.roadCells.get(packMicroKey(10, 10))?.role).toBe('PLAZA_EDGE');
    expect(plaza4.roadCells.get(packMicroKey(13, 11))?.role).toBe('PLAZA_EDGE');

    // Expand to a full 6x6 grand square (rows 9..14, cols 8..13) -> deep core hits interiorDepth = 3
    paintRoadRect(input.roads, 9, 8, 6, 6, 2);
    const plaza6 = analyzeTerrainRegions(input);
    expect(plaza6.plazaComponentCount).toBe(1);
    const deepCenter = plaza6.roadCells.get(packMicroKey(11, 10))!;
    expect(deepCenter.interiorDepth).toBe(3);
    expect(deepCenter.maxInteriorDepth).toBe(3);
    expect(deepCenter.role).toBe('PLAZA_CORE');
    expect(plaza6.roadCells.get(packMicroKey(9, 8))?.role).toBe('PLAZA_EDGE');

    // Erase rows 9 and 12..14, leaving the original 2x6 lane (rows 10..11, cols 8..13)
    eraseRoadRect(input.roads, 9, 8, 1, 6);
    eraseRoadRect(input.roads, 12, 8, 3, 6);
    const reverted = analyzeTerrainRegions(input);
    expect(reverted.plazaComponentCount).toBe(0);
    for (const cell of reverted.roadCells.values()) {
      expect(cell.role === 'TRAIL_STRAIGHT' || cell.role === 'TRAIL_END').toBe(true);
    }
  });

  it('updates plaza centroidRow and centroidCol deterministically as tiles are added or deleted regardless of insertion order', () => {
    const inputA = makeEmptyInput(24, 24);
    // 4x4 plaza at rows 8..11, cols 8..11 -> exact centroid (9.5, 9.5)
    paintRoadRect(inputA.roads, 8, 8, 4, 4, 2);
    const res1 = analyzeTerrainRegions(inputA);
    const sample1 = res1.roadCells.get(packMicroKey(9, 9))!;
    expect(sample1.centroidRow).toBeCloseTo(9.5, 5);
    expect(sample1.centroidCol).toBeCloseTo(9.5, 5);

    // Expand East by 2 cols (4x6 plaza at rows 8..11, cols 8..13) -> centroidCol shifts East to 10.5
    paintRoadRect(inputA.roads, 8, 12, 4, 2, 2);
    const res2 = analyzeTerrainRegions(inputA);
    const sample2 = res2.roadCells.get(packMicroKey(9, 9))!;
    expect(sample2.centroidRow).toBeCloseTo(9.5, 5);
    expect(sample2.centroidCol).toBeCloseTo(10.5, 5);

    // Build exact same 4x6 plaza in reverse insertion order -> identical topology & seeds
    const inputReverse = makeEmptyInput(24, 24);
    for (let r = 11; r >= 8; r -= 1) {
      for (let c = 13; c >= 8; c -= 1) {
        inputReverse.roads.set(packMicroKey(r, c), 2);
      }
    }
    const resRev = analyzeTerrainRegions(inputReverse);
    const revSample = resRev.roadCells.get(packMicroKey(9, 9))!;
    expect(revSample.centroidRow).toBe(sample2.centroidRow);
    expect(revSample.centroidCol).toBe(sample2.centroidCol);
    expect(revSample.patternSeed).toBe(sample2.patternSeed);

    // Delete West 2 cols (leaving 4x4 at cols 10..13) -> centroidCol shifts to 11.5
    eraseRoadRect(inputA.roads, 8, 8, 4, 2);
    const res3 = analyzeTerrainRegions(inputA);
    expect(res3.roadCells.get(packMicroKey(9, 11))?.centroidCol).toBeCloseTo(11.5, 5);
  });

  it('bridges contiguous same-kind roads across walkable gates and distinguishes sameKindMask8 vs anyRoadMask8', () => {
    const input = makeEmptyInput(20, 20);
    // Dirt road West of gate (rows 8..9, cols 4..7) & East of gate (rows 8..9, cols 9..12)
    paintRoadRect(input.roads, 8, 4, 2, 4, 1);
    paintRoadRect(input.roads, 8, 9, 2, 4, 1);
    // Walkable gate at col 8, rows 8..9
    input.gates.add(packMicroKey(8, 8));
    input.gates.add(packMicroKey(9, 8));

    const bridged = analyzeTerrainRegions(input);
    expect(bridged.roadComponentCount).toBe(1);
    const westOfGate = bridged.roadCells.get(packMicroKey(8, 7))!;
    const eastOfGate = bridged.roadCells.get(packMicroKey(8, 9))!;
    expect(westOfGate.componentId).toBe(eastOfGate.componentId);
    expect(westOfGate.role).toBe('TRAIL_STRAIGHT');
    expect((westOfGate.anyRoadMask8 & MASK8_E) !== 0).toBe(true);
    expect((westOfGate.meldMask8 & MASK8_E) !== 0).toBe(true);

    // Adjacent Cobble segment touching Dirt at col 13 separates componentId & sameKindMask8,
    // while setting anyRoadMask8 for seamless edge welding.
    paintRoadRect(input.roads, 8, 13, 2, 4, 2);
    const mixed = analyzeTerrainRegions(input);
    expect(mixed.roadComponentCount).toBe(2);
    const dirtEnd = mixed.roadCells.get(packMicroKey(8, 12))!;
    const cobbleStart = mixed.roadCells.get(packMicroKey(8, 13))!;
    expect(dirtEnd.componentId).not.toBe(cobbleStart.componentId);
    expect((dirtEnd.sameKindMask8 & MASK8_E) === 0).toBe(true);
    expect((dirtEnd.anyRoadMask8 & MASK8_E) !== 0).toBe(true);
    expect((cobbleStart.sameKindMask8 & MASK8_W) === 0).toBe(true);
    expect((cobbleStart.anyRoadMask8 & MASK8_W) !== 0).toBe(true);
    expect((dirtEnd.cobbleNeighborMask8 & MASK8_E) !== 0).toBe(true);
    expect((cobbleStart.dirtNeighborMask8 & MASK8_W) !== 0).toBe(true);
    // Walkable gate cells touching road are emitted in contextualRoadCells
    expect(mixed.contextualRoadCells.has(packMicroKey(8, 8))).toBe(true);
    expect(mixed.contextualRoadCells.get(packMicroKey(8, 8))?.kind).toBe(1);
  });

  it('synthesizes building front doorstep spurs and heals 1-cell trapped grass pinholes in contextualRoadCells', () => {
    const input = makeEmptyInput(26, 26);
    // 6x6 Cottage at rows 6..11, cols 10..15 -> centered 2-wide South stoop at row 12, cols 12..13
    input.buildings.push({
      row: 6,
      col: 10,
      width: 6,
      height: 6,
      kind: 'COTTAGE',
    });
    // Cobble street running East-West 1 micro-cell South of the stoop (rows 13..14, cols 8..18)
    paintRoadRect(input.roads, 13, 8, 2, 11, 2);

    // Also create a 1x1 grass pinhole at (18, 10) surrounded on N, S, W, E by Dirt road
    paintRoadRect(input.roads, 17, 9, 3, 3, 1);
    input.roads.delete(packMicroKey(18, 10));

    const res = analyzeTerrainRegions(input);
    // 2-wide front doorstep spur synthesized at (12, 12) and (12, 13) matching Cobble kind = 2
    expect(res.contextualRoadCells.get(packMicroKey(12, 12))?.kind).toBe(2);
    expect(res.contextualRoadCells.get(packMicroKey(12, 13))?.kind).toBe(2);
    // 1x1 trapped grass pinhole at (18, 10) healed to Dirt kind = 1
    expect(res.contextualRoadCells.get(packMicroKey(18, 10))?.kind).toBe(1);

    // Erase the street -> contextual doorstep spur disappears cleanly
    input.roads.clear();
    expect(analyzeTerrainRegions(input).contextualRoadCells.size).toBe(0);
  });

  it('creates an ENCLOSED_GARDEN when a fence + gate loop closes and adapts back to open meadow when fence segments are deleted', () => {
    const input = makeEmptyInput(24, 24);

    // Build 3 sides of an 8x8 fence enclosure (rows 6..13, cols 6..13), leaving South side open
    for (let c = 6; c <= 13; c += 1) {
      input.borders.add(packMicroKey(6, c)); // North fence
    }
    for (let r = 7; r <= 13; r += 1) {
      input.borders.add(packMicroKey(r, 6)); // West fence
      input.borders.add(packMicroKey(r, 13)); // East fence
    }

    const whileOpen = analyzeTerrainRegions(input);
    expect(whileOpen.zoneCounts.ENCLOSED_GARDEN).toBe(0);
    expect(whileOpen.naturalZones.get(packMicroKey(9, 9))?.zone).not.toBe(
      'ENCLOSED_GARDEN',
    );

    // Close the South side with fences + a 2-cell walkable WOOD_GATE at cols 9..10
    for (let c = 7; c <= 12; c += 1) {
      if (c === 9 || c === 10) {
        input.gates.add(packMicroKey(13, c));
      } else {
        input.borders.add(packMicroKey(13, c));
      }
    }

    const closed = analyzeTerrainRegions(input);
    // Interior is 6x6 = 36 open grass cells -> all bloom into ENCLOSED_GARDEN!
    expect(closed.zoneCounts.ENCLOSED_GARDEN).toBe(36);
    const centerGarden = closed.naturalZones.get(packMicroKey(9, 9))!;
    expect(centerGarden.zone).toBe('ENCLOSED_GARDEN');
    expect(centerGarden.clusterArea).toBe(36);
    expect(centerGarden.intensity).toBeGreaterThan(0.85);
    expect(centerGarden.interiorDepth).toBeGreaterThanOrEqual(2);
    expect(centerGarden.enclosureWallMask8).toBe(0);

    const fenceBorderCell = closed.naturalZones.get(packMicroKey(7, 9))!;
    expect(fenceBorderCell.interiorDepth).toBe(1);
    expect(fenceBorderCell.enclosureWallMask8).not.toBe(0);
    // Gate threshold cell (12, 9) touches walkable gate on South (zero cardinal solid wall; SW diagonal is gatepost)
    const gateInnerCell = closed.naturalZones.get(packMicroKey(12, 9))!;
    expect(gateInnerCell.enclosureWallMask8 & 0x0f).toBe(0);

    // Delete a 3-segment section of the North fence to open the yard back up
    input.borders.delete(packMicroKey(6, 8));
    input.borders.delete(packMicroKey(6, 9));
    input.borders.delete(packMicroKey(6, 10));

    const reopened = analyzeTerrainRegions(input);
    expect(reopened.zoneCounts.ENCLOSED_GARDEN).toBe(0);
    expect(reopened.naturalZones.get(packMicroKey(9, 9))?.zone).not.toBe(
      'ENCLOSED_GARDEN',
    );
  });

  it('merges 2+ nearby wild trees into a connected WOODLAND_GROVE and shrinks/clears when trees are chopped', () => {
    const input = makeEmptyInput(26, 26);

    // Single isolated tree -> small local halo only
    input.trees.push({ row: 10, col: 8 });
    const loneRes = analyzeTerrainRegions(input);
    const loneCount = loneRes.zoneCounts.WOODLAND_GROVE;
    expect(loneCount).toBeGreaterThan(0);
    expect(loneCount).toBeLessThanOrEqual(16);

    // Add a second tree 6 micro-cells East (within <= 7 clustering distance) + third tree forming a grove
    input.trees.push({ row: 10, col: 14 });
    input.trees.push({ row: 14, col: 11 });

    const groveRes = analyzeTerrainRegions(input);
    expect(groveRes.zoneCounts.WOODLAND_GROVE).toBeGreaterThan(loneCount * 3);

    // Midpoint grass cell (11, 12) right between the 3 trees is inside the single merged grove cluster!
    const bridgeCell = groveRes.naturalZones.get(packMicroKey(11, 12))!;
    expect(bridgeCell).toBeDefined();
    expect(bridgeCell.zone).toBe('WOODLAND_GROVE');
    const treeAnchorCell = groveRes.naturalZones.get(packMicroKey(10, 8))!;
    expect(bridgeCell.clusterId).toBe(treeAnchorCell.clusterId);

    // Chop two trees -> shrinks back to lone halo
    input.trees.splice(1, 2);
    const shrunkRes = analyzeTerrainRegions(input);
    expect(shrunkRes.zoneCounts.WOODLAND_GROVE).toBe(loneCount);

    // Chop final tree -> clears completely to 0
    input.trees.length = 0;
    const clearedRes = analyzeTerrainRegions(input);
    expect(clearedRes.zoneCounts.WOODLAND_GROVE).toBe(0);
  });

  it('generates PONDSIDE_BANK halos around pondCells with radial falloff and clears when pond is filled', () => {
    const input = makeEmptyInput(22, 22);
    for (let r = 9; r <= 12; r += 1) {
      for (let c = 9; c <= 12; c += 1) {
        input.pondCells.add(packMicroKey(r, c));
      }
    }

    const res = analyzeTerrainRegions(input);
    expect(res.zoneCounts.PONDSIDE_BANK).toBeGreaterThan(24);
    // Pond cells themselves are water, not grass bank
    expect(res.naturalZones.has(packMicroKey(10, 10))).toBe(false);

    // Shoreline cell (dist = 1) has higher intensity than outer bank cell (dist = 2)
    const shore = res.naturalZones.get(packMicroKey(8, 10))!;
    const outerBank = res.naturalZones.get(packMicroKey(7, 10))!;
    expect(shore.zone).toBe('PONDSIDE_BANK');
    expect(outerBank.zone).toBe('PONDSIDE_BANK');
    expect(shore.intensity).toBeGreaterThan(outerBank.intensity);

    // Cell at distance 4 is outside <= 2.6 bank radius
    expect(res.naturalZones.get(packMicroKey(5, 10))?.zone).not.toBe(
      'PONDSIDE_BANK',
    );

    // Fill pond -> bank adapts immediately to 0
    input.pondCells.clear();
    expect(analyzeTerrainRegions(input).zoneCounts.PONDSIDE_BANK).toBe(0);
  });

  it('generates HOMESTEAD_VERGE between nearby buildings and WILDFLOWER_GLADE across sunny open meadow', () => {
    const input = makeEmptyInput(26, 26);
    // Open 26x26 sunny meadow starts as one large WILDFLOWER_GLADE
    const pureMeadow = analyzeTerrainRegions(input);
    expect(pureMeadow.zoneCounts.WILDFLOWER_GLADE).toBe(26 * 26);

    // Place two cottages 3 cells apart in the NW quadrant: (4..7, 4..7) and (4..7, 11..14)
    input.buildings.push(
      { row: 4, col: 4, width: 4, height: 4, kind: 'COTTAGE' },
      { row: 4, col: 11, width: 4, height: 4, kind: 'BAKERY' },
    );

    const withHomestead = analyzeTerrainRegions(input);
    expect(withHomestead.zoneCounts.HOMESTEAD_VERGE).toBeGreaterThan(15);

    // Alleyway cell (5, 9) nestled between both buildings (dist 2 to left, dist 2 to right) is HOMESTEAD_VERGE
    const alley = withHomestead.naturalZones.get(packMicroKey(5, 9))!;
    expect(alley.zone).toBe('HOMESTEAD_VERGE');
    expect(alley.intensity).toBeGreaterThan(0.5);

    // Open SE meadow far from buildings remains a sunny WILDFLOWER_GLADE, while cells adjacent to buildings parted
    expect(withHomestead.naturalZones.get(packMicroKey(20, 20))?.zone).toBe(
      'WILDFLOWER_GLADE',
    );
    expect(
      withHomestead.naturalZones.get(packMicroKey(8, 5))?.zone,
    ).not.toBe('WILDFLOWER_GLADE');

    // Slice a road near the SE corner isolating a tiny 2x3 grass pocket (< 20 cells) -> pocket dissolves from glade
    paintRoadRect(input.roads, 20, 18, 2, 8, 1);
    paintRoadRect(input.roads, 20, 18, 6, 2, 1);
    const parted = analyzeTerrainRegions(input);
    expect(parted.naturalZones.get(packMicroKey(24, 24))?.zone).toBeUndefined();
  });

  it('extracts valid TerrainSandboxInput from authoritative TownState via buildSandboxInputFromTownState', () => {
    const baseState = generateInitialTownState({ worldSeed: 2026_0501 });
    const state = {
      ...baseState,
      paths: {
        ...baseState.paths,
        '24_24': 'DIRT_PATH' as const,
        '24_26': 'COBBLE_PATH' as const,
        '23_24': 'WOOD_FENCE' as const,
        '23_25': 'WOOD_GATE' as const,
      },
    };

    const sandboxInput: TerrainSandboxInput = buildSandboxInputFromTownState(state);
    expect(sandboxInput.gridRows).toBeGreaterThanOrEqual(40);
    expect(sandboxInput.gridCols).toBeGreaterThanOrEqual(40);
    expect(sandboxInput.buildings.length).toBeGreaterThanOrEqual(1);
    expect(sandboxInput.trees.length).toBe(state.wildTrees.length);
    expect(sandboxInput.roads.size).toBe(8);
    expect(sandboxInput.borders.has(packMicroKey(23, 24))).toBe(true);
    expect(sandboxInput.gates.has(packMicroKey(23, 25))).toBe(true);
    expect(sandboxInput.gates.has(packMicroKey(23, 26))).toBe(true);

    const analysis = analyzeTerrainRegions(sandboxInput);
    expect(analysis.roadCells.size).toBe(sandboxInput.roads.size);
    expect(analysis.zoneCounts.PONDSIDE_BANK).toBeGreaterThan(0);
    expect(analysis.zoneCounts.WILDFLOWER_GLADE).toBeGreaterThan(0);
  });

  it('builds valid sector-chunked Three.js geometry across all 3 AdaptivePatternStyles with fast incremental dirty-sector updates', () => {
    const sharedUniforms = createQuackSharedUniforms();
    const renderer = new AdaptiveTerrainRenderer(
      sharedUniforms,
      'STORYBOOK_CLASSIC',
    );

    const input = makeEmptyInput(32, 32, 777);
    // Cobble 6x6 plaza + 2-wide cobble lane + dirt L-curve + pond + tree grove + fenced garden
    paintRoadRect(input.roads, 8, 8, 6, 6, 2);
    paintRoadRect(input.roads, 10, 14, 2, 8, 2);
    paintRoadRect(input.roads, 18, 6, 2, 8, 1);
    paintRoadRect(input.roads, 20, 12, 4, 2, 1);
    input.pondCells.add(packMicroKey(4, 24));
    input.pondCells.add(packMicroKey(4, 25));
    input.pondCells.add(packMicroKey(5, 24));
    input.pondCells.add(packMicroKey(5, 25));
    input.trees.push({ row: 22, col: 22 }, { row: 22, col: 27 });

    for (let c = 2; c <= 6; c += 1) {
      input.borders.add(packMicroKey(2, c));
      input.borders.add(packMicroKey(6, c));
    }
    for (let r = 3; r <= 5; r += 1) {
      input.borders.add(packMicroKey(r, 2));
      input.borders.add(packMicroKey(r, 6));
    }

    for (const style of [
      'STORYBOOK_CLASSIC',
      'ORGANIC_WOODLAND',
      'GUILD_MEDALLION',
    ] as const) {
      renderer.setStyle(style);
      const analysis = renderer.update(input);
      expect(analysis.plazaComponentCount).toBe(1);
      expect(renderer.activeSectorCount).toBeGreaterThan(0);
      expect(renderer.group.children.length).toBeGreaterThan(0);

      for (const child of renderer.group.children) {
        const mesh = child as THREE.Mesh;
        const pos = mesh.geometry.getAttribute('position');
        const norm = mesh.geometry.getAttribute('normal');
        const col = mesh.geometry.getAttribute('color');
        const matProps = mesh.geometry.getAttribute('aMaterialProps');
        expect(pos.count).toBeGreaterThan(0);
        expect(norm.count).toBe(pos.count);
        expect(col.count).toBe(pos.count);
        expect(matProps.count).toBe(pos.count);
        expect(Number.isNaN(pos.getX(0))).toBe(false);
      }
    }

    // No-op update rebuilds 0 sectors
    renderer.update(input);
    expect(renderer.rebuiltSectorCount).toBe(0);

    // Painting one new 2x2 dirt stamp far from the plaza only rebuilds its local dirty sector(s)
    paintRoadRect(input.roads, 28, 4, 2, 2, 1);
    renderer.update(input);
    expect(renderer.rebuiltSectorCount).toBeGreaterThan(0);
    expect(renderer.rebuiltSectorCount).toBeLessThanOrEqual(4);
    expect(renderer.lastRebuildMs).toBeLessThan(25);

    renderer.dispose();
    expect(renderer.activeSectorCount).toBe(0);
    expect(renderer.group.children.length).toBe(0);
  });
});
