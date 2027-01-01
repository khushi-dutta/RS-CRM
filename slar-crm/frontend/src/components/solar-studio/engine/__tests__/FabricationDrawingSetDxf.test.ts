// =============================================================================
// Fabrication drawing set — DXF twin tests (all 7 types + round-trip into the
// in-app CAD editor's own reader).
// =============================================================================

import { describe, it, expect } from 'vitest';
import { generateStructure, resolveMountingConfig } from '../MountingStructureEngine';
import { deriveFabricationParts } from '../fabricationParts';
import { exportFabricationDrawingSetDxf, exportFabricationDrawingSetDxfForAll } from '../FabricationDrawingSetDxf';
import type { FabDrawingSubject } from '../FabricationDrawingSet';
import { parseDxf } from '../DxfReader';
import type { DesignSubArray, ModuleSpec, MountingStructureType } from '../../store/types';

const PX = 25;
const SPEC: ModuleSpec = {
  id: 'm1', brand: 'Arka', model: 'ARC-550', wattage: 550,
  lengthMm: 2278, widthMm: 1134, voc: 49.7, isc: 14, vmpp: 41.5, impp: 13.3,
  efficiency: 0.213, tempCoeffVoc: -0.0025, weightKg: 27.5,
};

function makeSubArray(structureType: MountingStructureType): DesignSubArray {
  const rows = 2, cols = 6;
  const modules = Array.from({ length: rows * cols }, (_, i) => {
    const row = Math.floor(i / cols), col = i % cols;
    return { id: `mod${i}`, subArrayId: 'sa1', x: (5 + col * 1.5) * PX, y: (5 + row * 2.5) * PX, row, col };
  });
  return {
    id: 'sa1', roofId: 'r1', moduleSpecId: 'm1', modules,
    tilt: 15, azimuth: 180, mountHeight: 0, rowSpacing: 2, rowSpacingMode: 'auto',
    orientation: 'portrait', tableRows: rows, tableCols: cols,
    vSpacing: 20, hSpacing: 20, tableSpacing: 500,
    templateType: 'ground_mount', structureType: 'default',
    mountingConfig: { structureType } as any,
  } as DesignSubArray;
}

const ALL_TYPES: MountingStructureType[] = [
  'flush_roof', 'elevated_roof', 'ballasted_roof',
  'fixed_tilt_single', 'fixed_tilt_double', 'east_west', 'sat_single_axis',
];

function build(structureType: MountingStructureType): FabDrawingSubject & { dxf: string } {
  const subArray = makeSubArray(structureType);
  const assembly = generateStructure({ subArray, moduleSpec: SPEC, pxPerMeter: PX, siteLat: 28.6, siteLng: 77.2 });
  const config = resolveMountingConfig(subArray, { lat: 28.6, lng: 77.2 });
  const dxf = exportFabricationDrawingSetDxf(assembly, config, SPEC, subArray, { projectName: 'Test' });
  return { assembly, config, moduleSpec: SPEC, subArray, dxf };
}

describe('exportFabricationDrawingSetDxf', () => {
  it.each(ALL_TYPES)('emits a valid, balanced R12 DXF for %s', (type) => {
    const { dxf } = build(type);
    expect(dxf).toContain('AC1009');
    expect(dxf.trim().endsWith('EOF')).toBe(true);
    expect((dxf.match(/\nSECTION\n/g) || []).length).toBe((dxf.match(/\nENDSEC\n/g) || []).length);
    expect(dxf).not.toContain('NaN');
    expect(dxf).not.toContain('Infinity');
    expect(dxf).not.toContain('undefined');
    // Colour-coded fabrication layers are declared.
    for (const layer of ['FAB_FRAME', 'FAB_PART', 'FAB_SECTION', 'FAB_HOLE', 'FAB_DIM', 'FAB_BOM']) {
      expect(dxf, `layer ${layer}`).toContain(layer);
    }
  });

  it.each(ALL_TYPES)('is editable in the in-app CAD editor (parseDxf round-trip) for %s', (type) => {
    const { dxf } = build(type);
    const doc = parseDxf(dxf);
    // Reader recovers real geometry and the fabrication layers.
    expect(doc.entities.length).toBeGreaterThan(50);
    expect(doc.bounds).not.toBeNull();
    const layerNames = new Set(doc.layers.map(l => l.name));
    expect(layerNames.has('FAB_PART')).toBe(true);
    expect(layerNames.has('FAB_HOLE')).toBe(true);
    // Hole circles survive as editable CIRCLE entities.
    expect(doc.entities.some(e => e.type === 'circle')).toBe(true);
    // Part titles survive as editable TEXT.
    expect(doc.entities.some(e => e.type === 'text' && /PART 1/.test(e.value))).toBe(true);
  });

  it('labels every sheet and part, and prints real bolt sizes', () => {
    const { dxf, assembly, config, subArray } = build('fixed_tilt_double');
    const parts = deriveFabricationParts(assembly, config, SPEC, subArray);
    const sheets = 4 + parts.length;
    expect(dxf).toContain(`SHEET 1 OF ${sheets}`);
    expect(dxf).toContain(`SHEET ${sheets} OF ${sheets}`);
    expect(dxf).toContain('PART 1');
    expect(dxf).toContain('GENERAL ARRANGEMENT');
    expect(dxf).toContain('BILL OF MATERIAL');
    for (const b of assembly.structuralReport?.connections?.boltGroups || []) {
      expect(dxf).toContain(`M${b.diameterMm}`);
    }
  });

  it('batches every sub-array into one editable DXF, tiled apart', () => {
    const subjects = ALL_TYPES.map(t => build(t) as FabDrawingSubject);
    const dxf = exportFabricationDrawingSetDxfForAll(subjects, { projectName: 'Batch' });
    expect(dxf).toContain('AC1009');
    expect(dxf.trim().endsWith('EOF')).toBe(true);
    expect(dxf).not.toContain('NaN');
    const doc = parseDxf(dxf);
    // Exactly one General Arrangement sheet title per array.
    expect(doc.entities.filter(e => e.type === 'text' && e.value === 'GENERAL ARRANGEMENT').length).toBe(ALL_TYPES.length);
    // Arrays are tiled apart horizontally (wide X extent).
    expect(doc.bounds!.maxX - doc.bounds!.minX).toBeGreaterThan(40000);
  });
});
