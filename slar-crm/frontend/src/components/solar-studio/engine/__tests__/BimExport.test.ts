// =============================================================================
// 3D BIM export tests — IFC4 STEP and 3D DXF solid model
// =============================================================================

import { describe, it, expect } from 'vitest';
import { exportStructureIfc } from '../IfcExport';
import { exportStructure3DDxf } from '../Structure3DExport';
import { generateStructure } from '../MountingStructureEngine';
import type { ModuleSpec, DesignSubArray, StructuralAssembly } from '../../store/types';

const SPEC: ModuleSpec = {
  id: 'm', brand: 'T', model: 'X', wattage: 550, lengthMm: 2278, widthMm: 1134,
  voc: 49.9, isc: 14, vmpp: 41.9, impp: 13.1, efficiency: 0.21, tempCoeffVoc: -0.0025, weightKg: 27.5,
};

function makeSubArray(structureType: string, rows = 2, cols = 6): DesignSubArray {
  const mods = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    mods.push({ id: `m${r}${c}`, subArrayId: 'sa', x: c * 30, y: r * 60, row: r, col: c });
  }
  return {
    id: 'sa', roofId: 'r', moduleSpecId: 'm', modules: mods,
    tilt: 20, azimuth: 180, mountHeight: 0.8, rowSpacing: 2, rowSpacingMode: 'auto',
    orientation: 'portrait', tableRows: rows, tableCols: cols, vSpacing: 0.02, hSpacing: 0.02,
    tableSpacing: 0.5, templateType: 'ground_mount', structureType: 'default',
    mountingConfig: { structureType } as any,
  };
}

function assemblyFor(structureType: string): StructuralAssembly {
  return generateStructure({
    subArray: makeSubArray(structureType), moduleSpec: SPEC, pxPerMeter: 25,
    baseElevationM: 0, siteLat: 28.6, siteLng: 77.2,
  });
}

describe('IFC4 export', () => {
  const ifc = exportStructureIfc(assemblyFor('fixed_tilt_double'), { projectName: 'Test Plant', author: 'Eng' });

  it('produces a well-formed ISO-10303-21 STEP file', () => {
    expect(ifc.startsWith('ISO-10303-21;')).toBe(true);
    expect(ifc.trim().endsWith('END-ISO-10303-21;')).toBe(true);
    expect(ifc).toContain('FILE_SCHEMA((\'IFC4\'))');
    expect(ifc).toContain('HEADER;');
    expect(ifc).toContain('DATA;');
    expect(ifc).toContain('ENDSEC;');
  });

  it('contains the spatial hierarchy and project metadata', () => {
    expect(ifc).toContain('IFCPROJECT(');
    expect(ifc).toContain('IFCSITE(');
    expect(ifc).toContain('IFCBUILDING(');
    expect(ifc).toContain('IFCBUILDINGSTOREY(');
    expect(ifc).toContain('IFCRELAGGREGATES(');
    expect(ifc).toContain('Test Plant');
    expect(ifc).toContain('IFCUNITASSIGNMENT');
    expect(ifc).toContain('.METRE.');
  });

  it('emits structural elements with extruded-solid geometry and materials', () => {
    expect(ifc).toMatch(/IFCCOLUMN\(/);
    expect(ifc).toMatch(/IFCBEAM\(/);
    expect(ifc).toContain('IFCEXTRUDEDAREASOLID(');
    expect(ifc).toContain('IFCRECTANGLEPROFILEDEF(');
    expect(ifc).toContain('IFCFOOTING(');
    expect(ifc).toContain('IFCMATERIAL(');
    expect(ifc).toContain('IFCRELASSOCIATESMATERIAL(');
    expect(ifc).toContain('IFCRELCONTAINEDINSPATIALSTRUCTURE(');
  });

  it('every entity line is numbered and terminated', () => {
    const dataLines = ifc.split('\n').filter(l => l.startsWith('#'));
    expect(dataLines.length).toBeGreaterThan(20);
    for (const l of dataLines) {
      expect(l).toMatch(/^#\d+=[A-Z2]/);
      expect(l.endsWith(';')).toBe(true);
    }
  });

  it('all real numbers carry a decimal point (valid STEP reals)', () => {
    // Coordinates inside IFCCARTESIANPOINT must not be bare integers.
    const pts = ifc.match(/IFCCARTESIANPOINT\(\(([^)]*)\)\)/g) || [];
    expect(pts.length).toBeGreaterThan(0);
    for (const p of pts) {
      const nums = p.match(/-?\d+\.?\d*/g) || [];
      for (const n of nums) expect(n).toContain('.');
    }
  });

  it('handles every ground-mount structure type without throwing', () => {
    for (const t of ['fixed_tilt_single', 'fixed_tilt_double', 'east_west', 'sat_single_axis']) {
      const out = exportStructureIfc(assemblyFor(t));
      expect(out).toContain('END-ISO-10303-21;');
      expect(out).not.toContain('NaN');
      expect(out).not.toContain('undefined');
    }
  });
});

describe('3D DXF solid export', () => {
  const dxf = exportStructure3DDxf({ assembly: assemblyFor('fixed_tilt_double') });

  it('produces a valid DXF with 3DFACE solids and structural layers', () => {
    expect(dxf).toContain('AC1009');
    expect(dxf.trim().endsWith('EOF')).toBe(true);
    expect(dxf).toContain('3DFACE');
    for (const layer of ['STRUCT_COLUMN', 'STRUCT_BEAM', 'FOUNDATION']) {
      expect(dxf).toContain(layer);
    }
  });

  it('members become boxes (6 faces each) with real Z extent', () => {
    const faces = (dxf.match(/\n3DFACE\n/g) || []).length;
    expect(faces).toBeGreaterThan(12); // several members × 6 faces + foundations
    // 3D: at least one face has a non-zero Z group (code 30/31/32/33)
    const lines = dxf.split('\n');
    const zvals: number[] = [];
    for (let i = 0; i < lines.length - 1; i++) {
      if (['30', '31', '32', '33'].includes(lines[i].trim())) zvals.push(Math.abs(parseFloat(lines[i + 1])));
    }
    expect(Math.max(...zvals)).toBeGreaterThan(0.3);
  });

  it('optionally includes PV module plates when a sub-array is supplied', () => {
    const sa = makeSubArray('fixed_tilt_double');
    const withPanels = exportStructure3DDxf({
      assembly: assemblyFor('fixed_tilt_double'), subArray: sa, moduleSpec: SPEC, pxPerMeter: 25, tiltDeg: 20,
    });
    expect(withPanels).toContain('PV_MODULE_3D');
    // 12 modules → at least 12 module faces beyond the structure
    const base = (dxf.match(/PV_MODULE_3D/g) || []).length;
    const withP = (withPanels.match(/PV_MODULE_3D/g) || []).length;
    expect(withP).toBeGreaterThan(base);
  });

  it('no NaN/Infinity coordinates', () => {
    expect(dxf).not.toContain('NaN');
    expect(dxf).not.toContain('Infinity');
  });
});
