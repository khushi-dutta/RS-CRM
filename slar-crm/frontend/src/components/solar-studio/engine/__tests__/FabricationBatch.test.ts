// =============================================================================
// Fabrication batch generation — worker-shared pure build + async front.
// (Node has no Worker, so this exercises the synchronous fallback, which is
// the exact function the worker runs.)
// =============================================================================

import { describe, it, expect } from 'vitest';
import { generateFabricationBatch } from '../FabricationBatchClient';
import { type FabricationBatchItem } from '../FabricationBatch';
import type { DesignSubArray, ModuleSpec, MountingStructureType } from '../../store/types';

const PX = 25;
const SPEC: ModuleSpec = {
  id: 'm1', brand: 'Arka', model: 'ARC-550', wattage: 550,
  lengthMm: 2278, widthMm: 1134, voc: 49.7, isc: 14, vmpp: 41.5, impp: 13.3,
  efficiency: 0.213, tempCoeffVoc: -0.0025, weightKg: 27.5,
};

function makeItem(structureType: MountingStructureType): FabricationBatchItem {
  const rows = 2, cols = 4;
  const modules = Array.from({ length: rows * cols }, (_, i) => {
    const row = Math.floor(i / cols), col = i % cols;
    return { id: `mod${i}`, subArrayId: 'sa1', x: (5 + col * 1.5) * PX, y: (5 + row * 2.5) * PX, row, col };
  });
  const subArray = {
    id: 'sa1', roofId: 'r1', moduleSpecId: 'm1', modules,
    tilt: 15, azimuth: 180, mountHeight: 0, rowSpacing: 2, rowSpacingMode: 'auto',
    orientation: 'portrait', tableRows: rows, tableCols: cols,
    vSpacing: 20, hSpacing: 20, tableSpacing: 500,
    templateType: 'ground_mount', structureType: 'default',
    mountingConfig: { structureType } as any,
  } as DesignSubArray;
  return { subArray, moduleSpec: SPEC, baseElevationM: 0, siteLat: 28.6, siteLng: 77.2, pxPerMeter: PX };
}

describe('generateFabricationBatch', () => {
  it('builds one combined PDF document for multiple arrays', async () => {
    const html = await generateFabricationBatch({
      items: [makeItem('fixed_tilt_double'), makeItem('sat_single_axis')],
      meta: { projectName: 'Batch Plant' },
      format: 'pdf',
    });
    expect(html).toContain('<!doctype html>');
    // Each array's set opens with its own cover / drawing-register sheet.
    expect((html.match(/FABRICATION DRAWING PACKAGE/g) || []).length).toBe(2);
    expect((html.match(/DRAWING REGISTER/g) || []).length).toBe(2);
    expect(html).toContain('GROUND MOUNT — DOUBLE ROW FIXED TILT MMS');
    expect(html).toContain('SINGLE-AXIS TRACKER MMS');
    expect(html).not.toContain('NaN');
  });

  it('builds one combined editable DXF for multiple arrays', async () => {
    const dxf = await generateFabricationBatch({
      items: [makeItem('fixed_tilt_double'), makeItem('flush_roof')],
      meta: {},
      format: 'cad',
    });
    expect(dxf).toContain('AC1009');
    expect(dxf.trim().endsWith('EOF')).toBe(true);
    // mm units + both arrays' GA sheets present.
    expect(dxf).toContain('$INSUNITS');
    expect((dxf.match(/GENERAL ARRANGEMENT/g) || []).length).toBe(2);
  });
});
