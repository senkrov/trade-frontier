import { describe, expect, it } from 'vitest';
import {
  DAY_DURATION_SECONDS,
  MAYOR_NAME_RULE_TEXT,
  buildingFootprintHeight,
  buildingFootprintWidth,
  createLandingShowcaseTownState,
  getTownHallLevel,
} from '../../src/core';
import { describeMayorNameError } from '../../src/ui/landingOverlay';

describe('Living Showcase Homestead & Landing Validation', () => {
  it('builds a deterministic, zero-overlap TH3 showcase village with lush crops and active workshops', () => {
    const nowMs = 1_770_000_000_000;
    const a = createLandingShowcaseTownState(nowMs);
    const b = createLandingShowcaseTownState(nowMs);

    expect(getTownHallLevel(a)).toBe(3);
    expect(a.worldSeed).toBe(b.worldSeed);
    expect(a.worldClockSeconds).toBeGreaterThan(200);
    expect(a.worldClockSeconds).toBeLessThan(DAY_DURATION_SECONDS - 200);
    expect(a.pantryRations).toBeGreaterThan(0);

    const buildings = a.tiles.flatMap((t) => (t.building ? [t.building] : []));
    const types = new Set(buildings.map((bld) => bld.type));
    expect(types.has('TOWN_HALL')).toBe(true);
    expect(types.has('COTTAGE')).toBe(true);
    expect(types.has('FARM_PLOT')).toBe(true);
    expect(types.has('WINDMILL')).toBe(true);
    expect(types.has('BAKERY')).toBe(true);
    expect(types.has('SAWMILL')).toBe(true);
    expect(types.has('CHICKEN_COOP')).toBe(true);

    // Every Farm Plot bed is planted and visibly growing for the sunlit title screen
    const farms = buildings.filter((bld) => bld.type === 'FARM_PLOT');
    expect(farms.length).toBeGreaterThanOrEqual(2);
    for (const farm of farms) {
      expect(farm.cropBeds?.length).toBeGreaterThanOrEqual(2);
      for (const bed of farm.cropBeds ?? []) {
        expect(bed.seedId).not.toBeNull();
        expect(bed.elapsedSeconds).toBeGreaterThan(0);
      }
    }

    // Windmill, Bakery & Sawmill each carry an active craft slot so rotors & chimney smoke animate immediately
    for (const workshopType of ['WINDMILL', 'BAKERY', 'SAWMILL'] as const) {
      const ws = buildings.find((bld) => bld.type === workshopType);
      expect(ws).toBeDefined();
      expect(ws!.craftQueue?.length).toBeGreaterThanOrEqual(1);
    }

    // Strict zero-overlap micro-cell invariant across all showcase buildings
    const occupied = new Set<string>();
    for (const bld of buildings) {
      const w = buildingFootprintWidth(bld);
      const h = buildingFootprintHeight(bld);
      for (let dr = 0; dr < h; dr += 1) {
        for (let dc = 0; dc < w; dc += 1) {
          const key = `${bld.microRow + dr},${bld.microCol + dc}`;
          expect(occupied.has(key)).toBe(false);
          occupied.add(key);
        }
      }
    }
  });

  it('produces clear, specific inline Mayor Name validation feedback', () => {
    expect(describeMayorNameError('')).toBe(MAYOR_NAME_RULE_TEXT);
    expect(describeMayorNameError('Al')).toMatch(/At least 3 letters/i);
    expect(describeMayorNameError('Alden123')).toMatch(/Letters A–Z only/i);
    expect(describeMayorNameError('Alden Mayor')).toMatch(/Letters A–Z only/i);
    expect(describeMayorNameError('Abcdefghijklm')).toMatch(/Maximum 12 letters/i);
  });
});
