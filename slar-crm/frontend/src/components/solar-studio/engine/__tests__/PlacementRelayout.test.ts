// =============================================================================
// Re-layout tests — changing orientation/spacing must re-pack panels without
// overlaps, stay inside the roof, and honor the vertical spacing setting.
// =============================================================================

import { describe, it, expect } from 'vitest';
import { relayoutSubArrayModules } from '../PlacementEngine';
import type { DesignModule, DesignSubArray, ModuleSpec } from '../../store/types';

const PX_PER_METER = 25;
const LAT = 28.6;

const SPEC: ModuleSpec = {
  id: 'test-550', brand: 'Test', model: 'T550', wattage: 550,
  lengthMm: 2278, widthMm: 1134,
  voc: 49.9, isc: 14.0, vmpp: 41.9, impp: 13.13,
  efficiency: 21.3, tempCoeffVoc: -0.0025, weightKg: 27.5,
};

// 20m × 14m flat roof (uniform-inset path uses parapet + setbacks ≈ 0.5m)
const ROOF: any = {
  id: 'roof1', name: 'Test Roof',
  vertices: [
    { x: 0, y: 0 }, { x: 20 * PX_PER_METER, y: 0 },
    { x: 20 * PX_PER_METER, y: 14 * PX_PER_METER }, { x: 0, y: 14 * PX_PER_METER },
  ],
  templateType: 'tilted_mount', structureType: 'default',
  parapetThickness: 0.3, setbackOutside: 0.1, setbackInside: 0.1,
  setbacks: { n: 0.5, e: 0.5, s: 0.5, w: 0.5 },
  height: 0.2, baseHeight: 3, tilt: 0, azimuth: 180, parapetHeight: 0.3,
};

function makeSubArray(overrides: Partial<DesignSubArray> = {}): DesignSubArray {
  return {
    id: 'sa1', roofId: 'roof1', moduleSpecId: SPEC.id, modules: [],
    tilt: 10, azimuth: 180, mountHeight: 0.15,
    rowSpacing: 0.5, rowSpacingMode: 'manual',
    orientation: 'portrait',
    tableRows: 2, tableCols: 4,
    vSpacing: 0.02, hSpacing: 0.02, tableSpacing: 0.5,
    templateType: 'tilted_mount', structureType: 'default',
    autoFilled: true,
    ...overrides,
  };
}

/** Assert no two modules' rectangles overlap (centers + module footprint). */
function expectNoOverlap(mods: DesignModule[], orientation: 'portrait' | 'landscape') {
  const wPx = ((orientation === 'landscape' ? SPEC.lengthMm : SPEC.widthMm) / 1000) * PX_PER_METER;
  const hPx = ((orientation === 'landscape' ? SPEC.widthMm : SPEC.lengthMm) / 1000) * PX_PER_METER;
  for (let i = 0; i < mods.length; i++) {
    for (let j = i + 1; j < mods.length; j++) {
      const dx = Math.abs(mods[i].x - mods[j].x);
      const dy = Math.abs(mods[i].y - mods[j].y);
      const overlaps = dx < wPx - 0.01 && dy < hPx - 0.01;
      expect(overlaps, `modules ${i} and ${j} overlap (dx=${dx.toFixed(1)}, dy=${dy.toFixed(1)})`).toBe(false);
    }
  }
}

describe('relayoutSubArrayModules', () => {
  it('portrait layout fills the roof with non-overlapping panels and grid indices', () => {
    const mods = relayoutSubArrayModules(makeSubArray(), ROOF, [], SPEC, PX_PER_METER, LAT)!;
    expect(mods.length).toBeGreaterThan(0);
    expectNoOverlap(mods, 'portrait');
    // Grid indices must be real (not all 0:0)
    const distinctCols = new Set(mods.map(m => m.col)).size;
    expect(distinctCols).toBeGreaterThan(1);
    for (const m of mods) expect(m.subArrayId).toBe('sa1');
  });

  it('switching to landscape re-packs without overlap at the wider pitch', () => {
    const portrait = relayoutSubArrayModules(makeSubArray(), ROOF, [], SPEC, PX_PER_METER, LAT)!;
    const landscape = relayoutSubArrayModules(
      makeSubArray({ orientation: 'landscape' }), ROOF, [], SPEC, PX_PER_METER, LAT)!;
    expect(landscape.length).toBeGreaterThan(0);
    expectNoOverlap(landscape, 'landscape');
    // Landscape panels are ~2× wider — fewer fit per row than portrait
    expect(landscape.length).not.toBe(portrait.length);
  });

  it('all panels stay inside the roof bounds after re-layout', () => {
    for (const orientation of ['portrait', 'landscape'] as const) {
      const mods = relayoutSubArrayModules(
        makeSubArray({ orientation }), ROOF, [], SPEC, PX_PER_METER, LAT)!;
      const wPx = ((orientation === 'landscape' ? SPEC.lengthMm : SPEC.widthMm) / 1000) * PX_PER_METER;
      const hPx = ((orientation === 'landscape' ? SPEC.widthMm : SPEC.lengthMm) / 1000) * PX_PER_METER;
      for (const m of mods) {
        expect(m.x - wPx / 2).toBeGreaterThanOrEqual(0);
        expect(m.x + wPx / 2).toBeLessThanOrEqual(20 * PX_PER_METER);
        expect(m.y - hPx / 2).toBeGreaterThanOrEqual(0);
        expect(m.y + hPx / 2).toBeLessThanOrEqual(14 * PX_PER_METER);
      }
    }
  });

  it('vertical spacing (height gap) changes the packed row pitch', () => {
    const rowPitchPx = (mods: DesignModule[], tableRows = 2) => {
      // Distance between two adjacent module rows within the same table
      const byRow = new Map<number, number>();
      for (const m of mods) byRow.set(m.row, Math.min(byRow.get(m.row) ?? Infinity, m.y));
      const rows = [...byRow.keys()].sort((a, b) => a - b);
      for (let i = 0; i < rows.length - 1; i++) {
        const sameTable = Math.floor(rows[i] / tableRows) === Math.floor(rows[i + 1] / tableRows);
        if (rows[i + 1] === rows[i] + 1 && sameTable) {
          return byRow.get(rows[i + 1])! - byRow.get(rows[i])!;
        }
      }
      return NaN;
    };
    const tight = relayoutSubArrayModules(makeSubArray({ vSpacing: 0.02 }), ROOF, [], SPEC, PX_PER_METER, LAT)!;
    const loose = relayoutSubArrayModules(makeSubArray({ vSpacing: 0.6 }), ROOF, [], SPEC, PX_PER_METER, LAT)!;
    const moduleHPx = (SPEC.lengthMm / 1000) * PX_PER_METER;
    expect(rowPitchPx(tight)).toBeCloseTo(moduleHPx + 0.02 * PX_PER_METER, 1);
    expect(rowPitchPx(loose)).toBeCloseTo(moduleHPx + 0.6 * PX_PER_METER, 1);
    expectNoOverlap(loose, 'portrait');
  });

  it('panels avoid obstructions after re-layout', () => {
    const obstruction: any = {
      id: 'obs1', roofId: 'roof1', type: 'rectangle',
      vertices: [ // 4m × 4m block in the middle of the roof
        { x: 8 * PX_PER_METER, y: 5 * PX_PER_METER }, { x: 12 * PX_PER_METER, y: 5 * PX_PER_METER },
        { x: 12 * PX_PER_METER, y: 9 * PX_PER_METER }, { x: 8 * PX_PER_METER, y: 9 * PX_PER_METER },
      ],
    };
    const clear = relayoutSubArrayModules(makeSubArray(), ROOF, [], SPEC, PX_PER_METER, LAT)!;
    const blocked = relayoutSubArrayModules(makeSubArray(), ROOF, [obstruction], SPEC, PX_PER_METER, LAT)!;
    expect(blocked.length).toBeLessThan(clear.length);
    // No panel center may fall inside the obstruction
    for (const m of blocked) {
      const inside = m.x > 8 * PX_PER_METER && m.x < 12 * PX_PER_METER
        && m.y > 5 * PX_PER_METER && m.y < 9 * PX_PER_METER;
      expect(inside, 'panel placed inside obstruction').toBe(false);
    }
  });

  it('returns null when the subarray has no roof to fill into', () => {
    expect(relayoutSubArrayModules(makeSubArray(), undefined, [], SPEC, PX_PER_METER, LAT)).toBeNull();
  });
});
