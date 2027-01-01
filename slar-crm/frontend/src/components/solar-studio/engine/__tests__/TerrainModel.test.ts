// =============================================================================
// Terrain / pile-schedule tests
// =============================================================================

import { describe, it, expect } from 'vitest';
import { groundElevationAt, computePileSchedule } from '../TerrainModel';
import { generateStructure } from '../MountingStructureEngine';
import type { ModuleSpec } from '../../store/types';

describe('groundElevationAt', () => {
  const terrain = { slopePercent: 10, slopeAzimuthDeg: 90, referenceElevationM: 100 }; // falls east

  it('flat terrain returns the reference elevation everywhere', () => {
    const flat = { slopePercent: 0, slopeAzimuthDeg: 0, referenceElevationM: 50 };
    expect(groundElevationAt(5, 5, 0, 0, flat)).toBe(50);
    expect(groundElevationAt(-20, 99, 0, 0, flat)).toBe(50);
  });

  it('elevation drops in the downhill (slope azimuth) direction', () => {
    // Slope falls east (az 90 → +X). 10% over 10m east ⇒ −1.0m.
    expect(groundElevationAt(10, 0, 0, 0, terrain)).toBeCloseTo(99, 5);
    // West (uphill) rises.
    expect(groundElevationAt(-10, 0, 0, 0, terrain)).toBeCloseTo(101, 5);
    // Perpendicular (north) — no change.
    expect(groundElevationAt(0, 10, 0, 0, terrain)).toBeCloseTo(100, 5);
  });
});

describe('computePileSchedule', () => {
  const terrain = { slopePercent: 10, slopeAzimuthDeg: 90, referenceElevationM: 0 };

  it('flat site → all piles equal (reveal + embedment)', () => {
    const flat = { slopePercent: 0, slopeAzimuthDeg: 0 };
    const r = computePileSchedule({
      positions: [{ x: 0, z: 0 }, { x: 5, z: 0 }, { x: 10, z: 0 }],
      originX: 5, originZ: 0, terrain: flat, minRevealM: 0.8, embedmentM: 1.5,
    });
    expect(r.minLengthM).toBe(r.maxLengthM);
    expect(r.minLengthM).toBeCloseTo(2.3, 2); // 0.8 + 1.5
    expect(r.groundReliefM).toBe(0);
    expect(r.cutFillVolumeM3).toBe(0);
  });

  it('sloped site → downhill piles longer, uphill shorter, min reveal preserved', () => {
    const positions = [{ x: -10, z: 0 }, { x: 0, z: 0 }, { x: 10, z: 0 }];
    const r = computePileSchedule({
      positions, originX: 0, originZ: 0, terrain, minRevealM: 0.8, embedmentM: 1.5,
    });
    // Ground: +1 (west/uphill), 0, -1 (east/downhill). Design plane = maxGround(+1)+0.8 = 1.8.
    // Lengths = (1.8 - ground) + 1.5: west 2.3, mid 3.3, east 4.3.
    expect(r.pileLengths[0]).toBeCloseTo(2.3, 2); // uphill = shortest = min reveal
    expect(r.pileLengths[1]).toBeCloseTo(3.3, 2);
    expect(r.pileLengths[2]).toBeCloseTo(4.3, 2);
    expect(r.minLengthM).toBeCloseTo(2.3, 2);
    expect(r.maxLengthM).toBeCloseTo(4.3, 2);
    expect(r.groundReliefM).toBeCloseTo(2.0, 2);
    expect(r.totalLengthM).toBeCloseTo(9.9, 1);
    expect(r.cutFillVolumeM3).toBeGreaterThan(0);
  });

  it('empty positions returns a safe zero schedule', () => {
    const r = computePileSchedule({ positions: [], originX: 0, originZ: 0, terrain, minRevealM: 0.8, embedmentM: 1.5 });
    expect(r.totalLengthM).toBe(0);
    expect(r.pileLengths).toEqual([]);
  });
});

describe('generateStructure terrain integration', () => {
  const SPEC: ModuleSpec = {
    id: 'm', brand: 'T', model: 'X', wattage: 550, lengthMm: 2278, widthMm: 1134,
    voc: 49.9, isc: 14, vmpp: 41.9, impp: 13.1, efficiency: 0.21, tempCoeffVoc: -0.0025, weightKg: 27.5,
  };
  const modules = [];
  for (let r = 0; r < 2; r++) for (let c = 0; c < 8; c++) modules.push({ id: `m${r}${c}`, subArrayId: 'sa', x: c * 30, y: r * 60, row: r, col: c });
  const sa: any = {
    id: 'sa', roofId: 'r', moduleSpecId: 'm', modules, tilt: 20, azimuth: 180, mountHeight: 0.8,
    rowSpacing: 2, rowSpacingMode: 'auto', orientation: 'portrait', tableRows: 2, tableCols: 8,
    vSpacing: 0.02, hSpacing: 0.02, tableSpacing: 0.5, templateType: 'ground_mount', structureType: 'default',
    mountingConfig: { structureType: 'fixed_tilt_double' },
  };

  it('flat site produces no terrain schedule', () => {
    const a = generateStructure({ subArray: sa, moduleSpec: SPEC, pxPerMeter: 25, baseElevationM: 0, siteLat: 28.6, siteLng: 77.2 });
    expect(a.structuralReport?.terrain).toBeUndefined();
  });

  it('sloped site attaches a terrain schedule and a terrain pile BOM line', () => {
    const a = generateStructure({
      subArray: sa, moduleSpec: SPEC, pxPerMeter: 25, baseElevationM: 0, siteLat: 28.6, siteLng: 77.2,
      terrain: { slopePercent: 8, slopeAzimuthDeg: 90 },
    });
    expect(a.structuralReport?.terrain).toBeDefined();
    expect(a.structuralReport!.terrain!.maxPileLengthM).toBeGreaterThan(a.structuralReport!.terrain!.minPileLengthM);
    const pileLine = a.bom.find(i => /terrain-adjusted/i.test(i.description));
    expect(pileLine).toBeDefined();
    expect(pileLine!.quantity).toBeGreaterThan(0);
  });

  it('roof-mounted structures ignore terrain', () => {
    const roofSa = { ...sa, mountingConfig: { structureType: 'flush_roof' } };
    const a = generateStructure({
      subArray: roofSa, moduleSpec: SPEC, pxPerMeter: 25, baseElevationM: 0, siteLat: 28.6, siteLng: 77.2,
      terrain: { slopePercent: 8, slopeAzimuthDeg: 90 },
    });
    expect(a.structuralReport?.terrain).toBeUndefined();
  });
});
