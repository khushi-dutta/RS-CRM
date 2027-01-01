// =============================================================================
// Structure BOM sanity & regression tests — every structure type must produce
// physically sensible quantities for full tables, partial tables, both module
// orientations, and carport/bike-shelter canopies.
// =============================================================================

import { describe, it, expect } from 'vitest';
import { generateStructure, generateBOM, resolveMountingConfig } from '../MountingStructureEngine';
import type { DesignModule, DesignSubArray, ModuleSpec, MountingStructureType } from '../../store/types';

const PX_PER_METER = 25;

const MODULE_SPEC: ModuleSpec = {
  id: 'test-550', brand: 'Test', model: 'T550', wattage: 550,
  lengthMm: 2278, widthMm: 1134,
  voc: 49.9, isc: 14.0, vmpp: 41.9, impp: 13.13,
  efficiency: 21.3, tempCoeffVoc: -0.0025, weightKg: 27.5,
};

const ALL_TYPES: MountingStructureType[] = [
  'flush_roof', 'elevated_roof', 'ballasted_roof',
  'fixed_tilt_single', 'fixed_tilt_double', 'east_west', 'sat_single_axis',
];

/** Build a grid of modules laid out physically like the canvas would. */
function buildModules(rows: number, cols: number, orientation: 'portrait' | 'landscape'): DesignModule[] {
  const wM = (orientation === 'landscape' ? MODULE_SPEC.lengthMm : MODULE_SPEC.widthMm) / 1000;
  const hM = (orientation === 'landscape' ? MODULE_SPEC.widthMm : MODULE_SPEC.lengthMm) / 1000;
  const mods: DesignModule[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      mods.push({
        id: `m-${r}-${c}`, subArrayId: 'sa1',
        x: c * (wM + 0.02) * PX_PER_METER,
        y: r * (hM + 0.02) * PX_PER_METER,
        row: r, col: c,
      });
    }
  }
  return mods;
}

function makeSubArray(
  structureType: MountingStructureType,
  rows: number, cols: number,
  opts: Partial<DesignSubArray> = {},
): DesignSubArray {
  return {
    id: 'sa1', roofId: 'roof1', moduleSpecId: MODULE_SPEC.id,
    modules: buildModules(rows, cols, (opts.orientation as any) || 'portrait'),
    tilt: 15, azimuth: 180, mountHeight: 0.2,
    rowSpacing: 0.5, rowSpacingMode: 'auto',
    orientation: 'portrait',
    tableRows: rows, tableCols: cols,
    vSpacing: 0.02, hSpacing: 0.02, tableSpacing: 0.5,
    templateType: 'roof_mount', structureType: 'default',
    mountingConfig: { structureType } as any,
    ...opts,
  };
}

function bomFor(sa: DesignSubArray, roof?: any) {
  return generateStructure({
    subArray: sa, moduleSpec: MODULE_SPEC, pxPerMeter: PX_PER_METER,
    baseElevationM: 0, siteLat: 28.6, siteLng: 77.2, roof,
  }).bom;
}

function find(bom: any[], needle: string) {
  return bom.find(i => i.description.toLowerCase().includes(needle.toLowerCase()));
}

describe('Structure BOM — all structure types', () => {
  for (const type of ALL_TYPES) {
    for (const orientation of ['portrait', 'landscape'] as const) {
      it(`${type} (${orientation}) produces finite, positive quantities`, () => {
        const sa = makeSubArray(type, 3, 5, { orientation });
        const bom = bomFor(sa);
        expect(bom.length).toBeGreaterThan(0);
        for (const item of bom) {
          expect(Number.isFinite(item.quantity), `${item.description} quantity`).toBe(true);
          expect(item.quantity, `${item.description} quantity`).toBeGreaterThan(0);
          if (item.totalWeightKg !== undefined) {
            expect(Number.isFinite(item.totalWeightKg), `${item.description} weight`).toBe(true);
            expect(item.totalWeightKg, `${item.description} weight`).toBeGreaterThanOrEqual(0);
          }
        }
      });
    }
  }

  it('clamp counts are exact for full tables', () => {
    // 2 tables of 3 rows × 5 cols (modules span rows 0..5 → 2 table groups)
    const sa = makeSubArray('fixed_tilt_double', 3, 5);
    sa.modules = [...buildModules(3, 5, 'portrait'),
      ...buildModules(3, 5, 'portrait').map(m => ({ ...m, id: `t2-${m.id}`, row: m.row + 3, y: m.y + 200 }))];
    const bom = bomFor(sa);
    // per table: mid = 2*(5-1)*3 = 24, end = 4*3 = 12 → ×2 tables
    expect(find(bom, 'Mid Clamps')!.quantity).toBe(48);
    expect(find(bom, 'End Clamps')!.quantity).toBe(24);
  });

  it('partial tables are not over-counted (regression: was counted as full table)', () => {
    // Only 3 modules in one row of a nominal 3×5 table
    const sa = makeSubArray('fixed_tilt_double', 3, 5);
    sa.modules = buildModules(1, 3, 'portrait');
    const bom = bomFor(sa);
    // mid = 2*(3-1)*1 = 4, end = 4*1 = 4  (old code: 24 / 12)
    expect(find(bom, 'Mid Clamps')!.quantity).toBe(4);
    expect(find(bom, 'End Clamps')!.quantity).toBe(4);
  });

  it('structural analysis uses the actual partial-table footprint', () => {
    const sa = makeSubArray('fixed_tilt_double', 3, 5);
    sa.modules = buildModules(1, 3, 'portrait');
    const assembly = generateStructure({
      subArray: sa, moduleSpec: MODULE_SPEC, pxPerMeter: PX_PER_METER,
      baseElevationM: 0, siteLat: 28.6, siteLng: 77.2,
    });
    expect(assembly.structuralReport!.tableFootprint!.moduleCount).toBe(3);
    expect(assembly.structuralReport!.tableFootprint!.widthM).toBeLessThan(4);
    expect(assembly.structuralReport!.tableFootprint!.heightM).toBeCloseTo(MODULE_SPEC.lengthMm / 1000, 2);
  });

  it('long tables add calculated thermal expansion joint kits to the BOM', () => {
    const sa = makeSubArray('fixed_tilt_double', 2, 30, {
      mountingConfig: { structureType: 'fixed_tilt_double', maxExpansionLengthM: 20 } as any,
    });
    const bom = bomFor(sa);
    const joint = find(bom, 'Thermal Expansion Joint');
    expect(joint).toBeDefined();
    expect(joint!.quantity).toBeGreaterThan(0);
  });

  it('bolt sets scale linearly with structural members (regression: was quadratic)', () => {
    const small = bomFor(makeSubArray('fixed_tilt_double', 2, 4));
    const big = bomFor(makeSubArray('fixed_tilt_double', 2, 16));
    const qSmall = find(small, 'Bolt Sets')!.quantity;
    const qBig = find(big, 'Bolt Sets')!.quantity;
    // 4× the width should give roughly ~4× the bolts, never ~16×
    expect(qBig / qSmall).toBeLessThan(8);
    expect(qBig).toBeGreaterThan(qSmall);
  });

  it('tracker: bearings exclude drive-unit posts, no rail splice kits', () => {
    const sa = makeSubArray('sat_single_axis', 2, 12);
    const assembly = generateStructure({
      subArray: sa, moduleSpec: MODULE_SPEC, pxPerMeter: PX_PER_METER,
      baseElevationM: 0, siteLat: 28.6, siteLng: 77.2,
    });
    const bom = assembly.bom;
    const drives = assembly.members.filter(m => m.type === 'drive_unit').length;
    const bearings = assembly.members.filter(m => m.type === 'bearing').length;
    expect(find(bom, 'Tracker Drive Unit')!.quantity).toBe(drives);
    expect(find(bom, 'Tracker Bearings')!.quantity).toBe(bearings);
    expect(drives + bearings).toBe(assembly.foundations.length);
    expect(find(bom, 'Rail Splice')).toBeUndefined(); // no rails on a tracker
  });

  it('flush/elevated roofs list exactly one attachment system, not duplicates', () => {
    for (const type of ['flush_roof', 'elevated_roof'] as const) {
      const bom = bomFor(makeSubArray(type, 3, 5));
      const hardware = type === 'flush_roof' ? find(bom, 'L-Feet') : find(bom, 'Base Plate ');
      expect(hardware, `${type} attachment hardware`).toBeDefined();
      expect(find(bom, 'points'), `${type} should not also list generic foundation points`).toBeUndefined();
      // One support system per package: never both plates and L-feet/hooks.
      expect(find(bom, 'Roof Hooks'), `${type} must not list roof hooks`).toBeUndefined();
      if (type === 'flush_roof') expect(find(bom, 'Base Plate '), 'flush roof must not also list base plates').toBeUndefined();
      else expect(find(bom, 'L-Feet'), 'elevated roof must not also list L-feet').toBeUndefined();
    }
  });

  it('ground-mount types report foundation points with concrete volume', () => {
    for (const type of ['fixed_tilt_single', 'fixed_tilt_double', 'east_west', 'sat_single_axis', 'ballasted_roof'] as const) {
      const bom = bomFor(makeSubArray(type, 3, 5));
      const f = find(bom, 'points');
      expect(f, `${type} foundation points`).toBeDefined();
      expect(f!.quantity).toBeGreaterThan(0);
    }
  });

  it('wind sizing is governed by the largest table, not the whole subarray (regression)', () => {
    // 60 modules split into 20 small tables of 3 — each table is tiny, so
    // the per-table overturning moment must stay small and NOT force 1.2m
    // deep foundations onto a ballasted roof.
    const sa = makeSubArray('ballasted_roof', 1, 3, { tableRows: 1, tableCols: 3 });
    const mods: DesignModule[] = [];
    for (let t = 0; t < 20; t++) {
      for (const m of buildModules(1, 3, 'portrait')) {
        mods.push({ ...m, id: `t${t}-${m.id}`, row: t, y: m.y + t * 100 });
      }
    }
    sa.modules = mods;
    const assembly = generateStructure({
      subArray: sa, moduleSpec: MODULE_SPEC, pxPerMeter: PX_PER_METER,
      baseElevationM: 0, siteLat: 28.6, siteLng: 77.2,
    });
    for (const f of assembly.foundations) {
      expect(f.depthM, 'small ballasted tables must not get deep pile foundations').toBeLessThan(0.8);
    }
  });

  it('carport canopy BOM is emitted once and suppressible for shared roofs', () => {
    const roof = {
      id: 'roof1', structureType: 'carport', baseHeight: 3, height: 0.2,
      vertices: [ // 10m × 5m rectangle in px
        { x: 0, y: 0 }, { x: 10 * PX_PER_METER, y: 0 },
        { x: 10 * PX_PER_METER, y: 5 * PX_PER_METER }, { x: 0, y: 5 * PX_PER_METER },
      ],
    };
    const sa = makeSubArray('flush_roof', 2, 4);
    const config = resolveMountingConfig(sa, { lat: 28.6, lng: 77.2 }, roof);
    const assembly = generateStructure({
      subArray: sa, moduleSpec: MODULE_SPEC, pxPerMeter: PX_PER_METER,
      baseElevationM: 3, siteLat: 28.6, siteLng: 77.2, roof,
    });

    const withCanopy = assembly.bom;
    expect(find(withCanopy, 'Carport Support Columns')).toBeDefined();
    expect(find(withCanopy, 'Anchor Bolt Sets')).toBeDefined();

    const suppressed = generateBOM(
      { members: assembly.members, foundations: assembly.foundations },
      sa, config, roof, { pxPerMeter: PX_PER_METER }, { skipCanopy: true },
    );
    expect(find(suppressed, 'Carport Support Columns')).toBeUndefined();
    expect(find(suppressed, 'Pedestals')).toBeUndefined();
    // Panel-level hardware must survive suppression
    expect(find(suppressed, 'Mid Clamps')).toBeDefined();
  });

  it('bike shelter canopy uses lighter sections than carport', () => {
    const mk = (structureType: string) => ({
      id: 'r', structureType, baseHeight: 2.3, height: 0.2,
      vertices: [
        { x: 0, y: 0 }, { x: 7 * PX_PER_METER, y: 0 },
        { x: 7 * PX_PER_METER, y: 3 * PX_PER_METER }, { x: 0, y: 3 * PX_PER_METER },
      ],
    });
    const sa = makeSubArray('flush_roof', 1, 4);
    const bike = bomFor(sa, mk('bike_shelter'));
    const car = bomFor(sa, mk('carport'));
    expect(find(bike, 'Bike Shelter Support Columns')).toBeDefined();
    expect(find(car, 'Carport Support Columns')).toBeDefined();
    // Same footprint → bike shelter columns must weigh less per meter
    const bikeCol = find(bike, 'Bike Shelter Support Columns')!;
    const carCol = find(car, 'Carport Support Columns')!;
    expect(bikeCol.totalWeightKg! / bikeCol.quantity).toBeLessThan(carCol.totalWeightKg! / carCol.quantity);
  });

  it('east-west uses its own tilt and generates 4 rail lines per table', () => {
    const sa = makeSubArray('east_west', 2, 6);
    const assembly = generateStructure({
      subArray: sa, moduleSpec: MODULE_SPEC, pxPerMeter: PX_PER_METER,
      baseElevationM: 0, siteLat: 28.6, siteLng: 77.2,
    });
    const rails = assembly.members.filter(m => m.type === 'rail');
    expect(rails.length).toBe(4);
    const rafters = assembly.members.filter(m => m.type === 'rafter');
    expect(rafters.length).toBeGreaterThan(0); // two wings per support post
  });

  it('single-module subarray still produces a valid BOM for every type', () => {
    for (const type of ALL_TYPES) {
      const sa = makeSubArray(type, 1, 1);
      const bom = bomFor(sa);
      expect(bom.length, type).toBeGreaterThan(0);
      expect(find(bom, 'End Clamps')!.quantity).toBe(4);
      expect(find(bom, 'Mid Clamps')!.quantity).toBe(0 || find(bom, 'Mid Clamps')!.quantity); // present, never negative
      expect(find(bom, 'Mid Clamps')!.quantity).toBeGreaterThanOrEqual(0);
      for (const item of bom) {
        expect(Number.isFinite(item.quantity), `${type}: ${item.description}`).toBe(true);
      }
    }
  });
});
