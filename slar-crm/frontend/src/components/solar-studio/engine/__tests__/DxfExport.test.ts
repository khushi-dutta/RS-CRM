// =============================================================================
// DXF writer + layout export tests
// =============================================================================

import { describe, it, expect } from 'vitest';
import { DxfWriter } from '../DxfWriter';
import { exportLayoutDxf } from '../LayoutDxfExport';

const PX = 25;
const SPEC = { id: 'm1', widthMm: 1134, lengthMm: 2278, wattage: 550 };

describe('DxfWriter', () => {
  it('emits a well-formed R12 document with the required sections', () => {
    const w = new DxfWriter();
    w.addLayer('TEST', 3);
    w.line('TEST', { x: 0, y: 0 }, { x: 10, y: 5 });
    const dxf = w.toDxf();
    expect(dxf).toContain('AC1009');            // R12 version
    expect(dxf).toContain('SECTION');
    expect(dxf).toContain('ENTITIES');
    expect(dxf.trim().endsWith('EOF')).toBe(true);
    // Balanced section markers
    const sections = (dxf.match(/\nSECTION\n/g) || []).length;
    const endsecs = (dxf.match(/\nENDSEC\n/g) || []).length;
    expect(sections).toBe(endsecs);
  });

  it('tracks extents across entities into EXTMIN/EXTMAX', () => {
    const w = new DxfWriter().addLayer('L', 7);
    w.line('L', { x: -3, y: 2 }, { x: 8, y: -4 });
    w.circle('L', { x: 20, y: 20 }, 5);
    const dxf = w.toDxf();
    const lines = dxf.split('\n');
    const extMinIdx = lines.indexOf('$EXTMIN');
    const extMaxIdx = lines.indexOf('$EXTMAX');
    // $EXTMIN is followed by code 10 / value, code 20 / value
    expect(parseFloat(lines[extMinIdx + 2])).toBeCloseTo(-3, 5); // minX
    expect(parseFloat(lines[extMinIdx + 4])).toBeCloseTo(-4, 5); // minY
    expect(parseFloat(lines[extMaxIdx + 2])).toBeCloseTo(25, 5); // maxX (20+5)
    expect(parseFloat(lines[extMaxIdx + 4])).toBeCloseTo(25, 5); // maxY
  });

  it('closed polyline emits POLYLINE + N vertices + SEQEND with closed flag', () => {
    const w = new DxfWriter().addLayer('P', 5);
    w.polyline('P', [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }], true);
    const dxf = w.toDxf();
    expect((dxf.match(/\nVERTEX\n/g) || []).length).toBe(3);
    expect(dxf).toContain('SEQEND');
    expect(dxf).toContain('POLYLINE');
    // group 70 = 1 (closed) appears after POLYLINE
    const seg = dxf.slice(dxf.indexOf('POLYLINE'));
    expect(seg).toMatch(/70\n1/);
  });

  it('strips newlines from text (R12 single-line TEXT)', () => {
    const w = new DxfWriter().addLayer('T', 7);
    w.text('T', { x: 0, y: 0 }, 1, 'line1\nline2');
    const dxf = w.toDxf();
    expect(dxf).toContain('line1 line2');
    expect(dxf).not.toContain('line1\nline2');
  });
});

describe('exportLayoutDxf', () => {
  const store = {
    pxPerMeter: PX,
    projectConfig: { name: 'Test Plant' },
    roofs: [{
      id: 'r1', name: 'Main Roof', templateType: 'tilted_mount',
      parapetThickness: 0.3, setbackOutside: 0.1, setbackInside: 0.1,
      vertices: [
        { x: 0, y: 0 }, { x: 20 * PX, y: 0 },
        { x: 20 * PX, y: 10 * PX }, { x: 0, y: 10 * PX },
      ],
    }],
    subArrays: [{
      id: 'sa1', roofId: 'r1', moduleSpecId: 'm1', orientation: 'portrait', azimuth: 180,
      modules: [
        { id: 'a', x: 3 * PX, y: 3 * PX, row: 0, col: 0 },
        { id: 'b', x: 5 * PX, y: 3 * PX, row: 0, col: 1 },
      ],
    }],
    obstructions: [
      { id: 'o1', vertices: [{ x: 10 * PX, y: 4 * PX }, { x: 12 * PX, y: 4 * PX }, { x: 12 * PX, y: 6 * PX }] },
      { id: 'o2', center: { x: 15 * PX, y: 8 * PX }, radius: 1 * PX },
    ],
    inverters: [{ id: 'inv1', x: 2 * PX, y: 9 * PX }],
  };

  const opts = { pxPerMeter: PX, getModuleSpec: (id: string) => id === 'm1' ? SPEC : undefined, systemKwp: 1.1 };

  it('produces a valid DXF containing all layers and geometry', () => {
    const dxf = exportLayoutDxf(store, opts);
    expect(dxf).toContain('AC1009');
    for (const layer of ['ROOF_OUTLINE', 'SETBACK_LINE', 'PV_MODULES', 'OBSTRUCTIONS', 'INVERTERS', 'DIMENSIONS', 'TITLE_BLOCK', 'NORTH_ARROW']) {
      expect(dxf, `layer ${layer}`).toContain(layer);
    }
    // Two modules → at least two panel polylines (4 vertices each)
    const vertexCount = (dxf.match(/\nVERTEX\n/g) || []).length;
    expect(vertexCount).toBeGreaterThanOrEqual(8);
    // Circle for the round obstruction + inverter marker
    expect((dxf.match(/\nCIRCLE\n/g) || []).length).toBeGreaterThanOrEqual(2);
    // Title block text
    expect(dxf).toContain('Test Plant');
    expect(dxf).toContain('GENERAL ARRANGEMENT');
  });

  it('converts pixel coordinates to metres with Y flipped', () => {
    const dxf = exportLayoutDxf(store, opts);
    const lines = dxf.split('\n');
    // The roof spans 0..20m in X and 0..-10m in Y (flipped). EXTMAX X ≈ 20+ (title block widens it), min Y should be negative.
    const extMaxIdx = lines.indexOf('$EXTMAX');
    const extMinIdx = lines.indexOf('$EXTMIN');
    expect(parseFloat(lines[extMaxIdx + 2])).toBeGreaterThanOrEqual(20);
    expect(parseFloat(lines[extMinIdx + 4])).toBeLessThan(0); // flipped + title block below
  });

  it('does not throw on an empty design', () => {
    const empty = { pxPerMeter: PX, roofs: [], subArrays: [], obstructions: [], inverters: [] };
    expect(() => exportLayoutDxf(empty, opts)).not.toThrow();
    expect(exportLayoutDxf(empty, opts)).toContain('EOF');
  });
});
