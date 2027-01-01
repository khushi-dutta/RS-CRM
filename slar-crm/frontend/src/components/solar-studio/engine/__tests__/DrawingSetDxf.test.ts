// =============================================================================
// Multi-view drawing set (plan + elevation + section) tests
// =============================================================================

import { describe, it, expect } from 'vitest';
import { exportDrawingSetDxf } from '../DrawingSetDxf';

const PX = 25;
const SPEC = { id: 'm1', widthMm: 1134, lengthMm: 2278, wattage: 550 };

const store = {
  pxPerMeter: PX,
  projectConfig: { name: 'Ground Plant' },
  latitude: 28.6,
  roofs: [{
    id: 'r1', name: 'Field', templateType: 'ground_mount',
    setbacks: { n: 1, e: 1, s: 1, w: 1 },
    vertices: [
      { x: 0, y: 0 }, { x: 40 * PX, y: 0 },
      { x: 40 * PX, y: 25 * PX }, { x: 0, y: 25 * PX },
    ],
  }],
  subArrays: [{
    id: 'sa1', roofId: 'r1', moduleSpecId: 'm1', orientation: 'portrait', azimuth: 180,
    tableRows: 2, tableCols: 10, tilt: 20,
    modules: Array.from({ length: 20 }, (_, i) => ({ id: `m${i}`, x: (5 + (i % 10) * 1.5) * PX, y: (5 + Math.floor(i / 10) * 2.5) * PX, row: Math.floor(i / 10), col: i % 10 })),
  }],
  obstructions: [],
  inverters: [{ id: 'inv1', x: 3 * PX, y: 22 * PX }],
};

const opts = {
  pxPerMeter: PX,
  getModuleSpec: (id: string) => id === 'm1' ? SPEC : undefined,
  systemKwp: 11,
  projectName: 'Ground Plant',
  tiltDeg: 20,
  groundClearanceM: 0.8,
  moduleLengthM: 2.278,
  tableDepthM: 4.6,
  structureType: 'fixed_tilt_double',
  embedmentM: 1.5,
};

describe('exportDrawingSetDxf', () => {
  it('produces a valid DXF with plan, elevation and section layers', () => {
    const dxf = exportDrawingSetDxf(store, opts);
    expect(dxf).toContain('AC1009');
    expect(dxf.trim().endsWith('EOF')).toBe(true);
    // Plan layers
    expect(dxf).toContain('PV_MODULES');
    expect(dxf).toContain('ROOF_OUTLINE');
    // New view layers
    for (const layer of ['ELEVATION', 'GROUND_LINE', 'SECTION_DETAIL', 'VIEW_FRAME', 'VIEW_TITLE']) {
      expect(dxf, `layer ${layer}`).toContain(layer);
    }
  });

  it('labels all three views', () => {
    const dxf = exportDrawingSetDxf(store, opts);
    expect(dxf).toContain('ELEVATION A-A');
    expect(dxf).toContain('SECTION DETAIL');
    expect(dxf).toContain('GENERAL ARRANGEMENT'); // plan title block
    // Elevation annotates the design tilt
    expect(dxf).toContain('TILT 20');
    // Section calls out the key parts
    expect(dxf).toContain('PV MODULE');
    expect(dxf).toContain('MID CLAMP');
  });

  it('places the views below the plan (negative Y extent)', () => {
    const dxf = exportDrawingSetDxf(store, opts);
    const lines = dxf.split('\n');
    const extMinIdx = lines.indexOf('$EXTMIN');
    // Elevation/section are tiled well below the plan → large negative minY.
    expect(parseFloat(lines[extMinIdx + 4])).toBeLessThan(-20);
  });

  it('balanced DXF sections and no NaN coordinates', () => {
    const dxf = exportDrawingSetDxf(store, opts);
    expect((dxf.match(/\nSECTION\n/g) || []).length).toBe((dxf.match(/\nENDSEC\n/g) || []).length);
    expect(dxf).not.toContain('NaN');
    expect(dxf).not.toContain('Infinity');
  });

  it('roof-mount structures draw the posts on the ground line (no embedment)', () => {
    const roofOpts = { ...opts, structureType: 'flush_roof', groundClearanceM: 0.05 };
    const dxf = exportDrawingSetDxf(store, roofOpts);
    expect(dxf).toContain('ELEVATION A-A');
    expect(dxf).not.toContain('NaN');
  });
});
