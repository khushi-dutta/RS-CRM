// =============================================================================
// IS 875 (Part 3) wind design + IS 800 member check tests
// =============================================================================

import { describe, it, expect } from 'vitest';
import {
  terrainHeightFactorK2, riskCoefficientK1, netPressureCoefficient,
  designWindPressure, sectionProperties, columnDesignStress,
  runStructuralDesign, requiredFoundationDepthM, requiredBallastKgPerSupport,
  solvePortalFrame, solveTableFrame3D,
  snowLoadEnvelope, designThermalExpansion,
} from '../StructuralDesignEngine';
import { generateStructure } from '../MountingStructureEngine';
import type { ModuleSpec, MountingConfig } from '../../store/types';

const SPEC: ModuleSpec = {
  id: 'test-550', brand: 'Test', model: 'T550', wattage: 550,
  lengthMm: 2278, widthMm: 1134,
  voc: 49.9, isc: 14.0, vmpp: 41.9, impp: 13.13,
  efficiency: 0.213, tempCoeffVoc: -0.0025, weightKg: 27.5,
};

function makeConfig(overrides: Partial<MountingConfig> = {}): MountingConfig {
  return {
    structureType: 'fixed_tilt_double', tilt: 15, azimuth: 180,
    groundClearanceM: 0.6, legSpacingM: 4.0, tableWidthM: 0, tableHeightM: 0,
    foundationType: 'pile', foundationDepthM: 1.5,
    columnSectionMm: 100, railSectionW: 60, railSectionH: 40,
    bracingEnabled: true, material: 'steel_galv',
    windZone: 'IV', basicWindSpeedMs: 47, snowLoadKPa: 0.75,
    ...overrides,
  };
}

describe('IS 875 wind factors', () => {
  it('k2 terrain/height factor matches Table 2 and interpolates', () => {
    expect(terrainHeightFactorK2(10, 2)).toBe(1.0);
    expect(terrainHeightFactorK2(5, 2)).toBe(1.0);   // below 10m uses 10m value
    expect(terrainHeightFactorK2(15, 2)).toBe(1.05);
    expect(terrainHeightFactorK2(12.5, 2)).toBeCloseTo(1.025, 3);
    expect(terrainHeightFactorK2(8, 4)).toBe(0.80);  // dense urban shields
    expect(terrainHeightFactorK2(10, 1)).toBe(1.05); // open sea-front exposes
  });

  it('k1 risk coefficient: 1.0 for 50-year life, reduced for 25-year', () => {
    expect(riskCoefficientK1(47, 50)).toBe(1.0);
    expect(riskCoefficientK1(47, 25)).toBe(0.90);
    expect(riskCoefficientK1(33, 25)).toBe(0.94);
  });

  it('net pressure coefficient rises with tilt, reduced for flush arrays', () => {
    expect(netPressureCoefficient(0, 'fixed_tilt_double')).toBe(1.2);
    expect(netPressureCoefficient(15, 'fixed_tilt_double')).toBe(1.6);
    expect(netPressureCoefficient(30, 'fixed_tilt_double')).toBe(2.2);
    expect(netPressureCoefficient(12.5, 'fixed_tilt_double')).toBeCloseTo(1.5, 2);
    expect(netPressureCoefficient(15, 'flush_roof')).toBe(1.1);
  });

  it('design pressure for Delhi ground mount at 10m: Vz=47, pz≈1325 Pa', () => {
    const w = designWindPressure({
      basicWindSpeedMs: 47, heightAboveGroundM: 2, tiltDeg: 15,
      structureType: 'fixed_tilt_double',
    });
    expect(w.VzMs).toBeCloseTo(47, 1);
    expect(w.pzPa).toBeCloseTo(1325.4, 0);
    expect(w.designWindPressurePa).toBeCloseTo(1325.4 * 1.6, 0);
  });

  it('tall rooftop structures see higher design pressure (k2 > 1)', () => {
    const low = designWindPressure({ basicWindSpeedMs: 47, heightAboveGroundM: 5, tiltDeg: 10, structureType: 'elevated_roof' });
    const high = designWindPressure({ basicWindSpeedMs: 47, heightAboveGroundM: 30, tiltDeg: 10, structureType: 'elevated_roof' });
    expect(high.pzPa).toBeGreaterThan(low.pzPa);
    expect(high.k2).toBeCloseTo(1.12, 2);
  });
});

describe('load-path refinements', () => {
  it('creates balanced, unbalanced and local drift snow cases', () => {
    const cases = snowLoadEnvelope(1, 0, 2.5, 0.5);
    expect(cases.map(c => c.name)).toEqual(['balanced', 'unbalanced_high', 'unbalanced_low', 'local_drift']);
    expect(cases.find(c => c.name === 'local_drift')!.pressurePa).toBe(2500);
    expect(cases.some(c => c.governing)).toBe(true);
  });

  it('snow drift factor changes the governing local member design envelope', () => {
    const low = runStructuralDesign({
      config: makeConfig({ snowLoadKPa: 1, snowDriftFactor: 1 }),
      moduleSpec: SPEC, tableHeightM: 4.6, tableWidthM: 12, heightAboveGroundM: 2.5,
    });
    const high = runStructuralDesign({
      config: makeConfig({ snowLoadKPa: 1, snowDriftFactor: 3 }),
      moduleSpec: SPEC, tableHeightM: 4.6, tableWidthM: 12, heightAboveGroundM: 2.5,
    });
    expect(Math.max(...high.report.snowCases!.map(c => c.pressurePa)))
      .toBeGreaterThan(Math.max(...low.report.snowCases!.map(c => c.pressurePa)));
  });

  it('adds thermal joints when uninterrupted length exceeds the material limit', () => {
    const short = designThermalExpansion('aluminum', 20, 60, 24);
    const long = designThermalExpansion('aluminum', 50, 60, 24);
    expect(short.expansionJointCount).toBe(0);
    expect(long.expansionJointCount).toBe(2);
    expect(long.movementMm).toBeGreaterThan(short.movementMm);
    expect(long.minimumJointGapMm).toBeGreaterThan(0);
  });
});

describe('section properties & column buckling', () => {
  it('SHS 100×100×3 properties match steel tables (~177-185 cm⁴)', () => {
    const s = sectionProperties({
      profile: 'shs', dimensionsMm: { width: 100, height: 100 }, thicknessMm: 3,
      material: 'steel_galv', source: 'preset',
    });
    expect(s.areaM2 * 1e4).toBeCloseTo(11.64, 1);          // cm² ≈ 11.4-11.6
    expect(s.ixxM4 * 1e8).toBeGreaterThan(170);            // cm⁴
    expect(s.ixxM4 * 1e8).toBeLessThan(195);
    expect(s.zxxM3 * 1e6).toBeGreaterThan(34);             // cm³ ≈ 36
  });

  it('column design stress: stocky ≈ fy/γm0, slender far less', () => {
    const stocky = columnDesignStress(250e6, 200e9, 0.5, 0.04);
    const slender = columnDesignStress(250e6, 200e9, 4.0, 0.015);
    expect(stocky).toBeGreaterThan(0.85 * 250e6 / 1.1);
    expect(slender).toBeLessThan(0.5 * 250e6 / 1.1);
  });
});

describe('runStructuralDesign', () => {
  it('produces checks for every member role of a ground mount', () => {
    const out = runStructuralDesign({
      config: makeConfig(), moduleSpec: SPEC, tableHeightM: 4.6, heightAboveGroundM: 2.5,
    });
    const roles = new Set(out.report.checks.map(c => c.role));
    expect(roles.has('purlin')).toBe(true);
    expect(roles.has('rafter')).toBe(true);
    expect(roles.has('column')).toBe(true);
    for (const c of out.report.checks) {
      expect(Number.isFinite(c.utilization)).toBe(true);
      expect(c.capacity).toBeGreaterThan(0);
      expect(['PASS', 'FAIL']).toContain(c.status);
    }
    expect(out.report.upliftPerSupportKN).toBeGreaterThan(0);
  });

  it('auto-upsizes overloaded sections (or flags FAIL transparently)', () => {
    // 4m leg spacing at Zone V with snow is severe — engine must react
    const out = runStructuralDesign({
      config: makeConfig({ basicWindSpeedMs: 50 }), moduleSpec: SPEC,
      tableHeightM: 4.6, heightAboveGroundM: 2.5,
    });
    const purlinChecks = out.report.checks.filter(c => c.role === 'purlin');
    const reacted = purlinChecks.some(c => c.upsized) || purlinChecks.some(c => c.status === 'FAIL');
    expect(reacted).toBe(true);
    // If it still fails, the report must say so in notes
    if (out.report.checks.some(c => c.status === 'FAIL')) {
      expect(out.report.notes.length).toBeGreaterThan(0);
    }
  });

  it('higher wind zone → higher uplift and never smaller sections', () => {
    const calm = runStructuralDesign({
      config: makeConfig({ basicWindSpeedMs: 33, windZone: 'I' }),
      moduleSpec: SPEC, tableHeightM: 4.6, heightAboveGroundM: 2.5,
    });
    const cyclonic = runStructuralDesign({
      config: makeConfig({ basicWindSpeedMs: 55, windZone: 'VI' }),
      moduleSpec: SPEC, tableHeightM: 4.6, heightAboveGroundM: 2.5,
    });
    expect(cyclonic.report.upliftPerSupportKN).toBeGreaterThan(calm.report.upliftPerSupportKN);
    expect(cyclonic.report.designWindPressurePa).toBeGreaterThan(calm.report.designWindPressurePa);
  });

  it('respects explicit user component overrides (checks but never replaces)', () => {
    const out = runStructuralDesign({
      config: makeConfig({
        basicWindSpeedMs: 55,
        components: { purlin: { profile: 'hat_channel', dimensionsMm: { topWidth: 40, height: 30, bottomLip: 20 }, thicknessMm: 1.5, material: 'steel_galv', source: 'custom' } },
      }),
      moduleSpec: SPEC, tableHeightM: 4.6, heightAboveGroundM: 2.5,
    });
    const purlin = out.components['purlin'];
    expect(purlin.thicknessMm).toBe(1.5); // untouched
    const purlinCheck = out.report.checks.find(c => c.role === 'purlin' && c.check === 'bending')!;
    expect(purlinCheck.upsized).toBe(false);
  });

  it('runs tracker stow, modal and fatigue checks only for trackers', () => {
    const tracker = runStructuralDesign({
      config: makeConfig({ structureType: 'sat_single_axis', trackerStowAngleDeg: 0 }),
      moduleSpec: SPEC, tableHeightM: 2.3, tableWidthM: 24, heightAboveGroundM: 2,
    });
    expect(tracker.report.trackerDynamics).toBeDefined();
    expect(tracker.report.trackerDynamics!.windCases.some(c => c.label === 'stow')).toBe(true);
    expect(tracker.report.trackerDynamics!.torsionalFrequencyHz).toBeGreaterThan(0);

    const fixed = runStructuralDesign({
      config: makeConfig({ structureType: 'fixed_tilt_double' }),
      moduleSpec: SPEC, tableHeightM: 4.6, tableWidthM: 12, heightAboveGroundM: 2.5,
    });
    expect(fixed.report.trackerDynamics).toBeUndefined();
  });
});

describe('portal frame integration', () => {
  it('solves a bent and returns finite column axial, knee moment and sway', () => {
    const f = solvePortalFrame(makeConfig({ tilt: 20 }), 4.6, 1500, 1500);
    expect(f.solved).toBe(true);
    expect(Number.isFinite(f.columnAxialN)).toBe(true);
    expect(f.columnAxialN).toBeGreaterThan(0);
    expect(f.rafterMomentNm).toBeGreaterThan(0);
    expect(f.columnMomentNm).toBeGreaterThan(0); // sway induces knee moment
    expect(f.swayMm).toBeGreaterThanOrEqual(0);
  });

  it('higher net pressure produces proportionally larger frame forces', () => {
    const low = solvePortalFrame(makeConfig(), 4.6, 800, 800);
    const high = solvePortalFrame(makeConfig(), 4.6, 2400, 2400);
    expect(high.columnAxialN).toBeGreaterThan(low.columnAxialN);
    expect(high.rafterMomentNm).toBeGreaterThan(low.rafterMomentNm);
  });

  it('portal types report a frame-analysis note; roof types do not', () => {
    const ground = runStructuralDesign({ config: makeConfig({ structureType: 'fixed_tilt_double' }), moduleSpec: SPEC, tableHeightM: 4.6, tableWidthM: 12, heightAboveGroundM: 2.5 });
    expect(ground.report.notes.some(n => /table analysis|frame analysis/i.test(n))).toBe(true);

    const roof = runStructuralDesign({ config: makeConfig({ structureType: 'flush_roof' }), moduleSpec: SPEC, tableHeightM: 2.3, heightAboveGroundM: 5 });
    expect(roof.report.notes.some(n => /table analysis|frame analysis/i.test(n))).toBe(false);
  });
});

describe('3D table frame integration', () => {
  it('solves a multi-bent table and reports torsion + biaxial forces', () => {
    const f = solveTableFrame3D(makeConfig({ tilt: 20 }), 4.6, 12, 1500);
    expect(f.solved).toBe(true);
    expect(f.columnAxialN).toBeGreaterThan(0);
    expect(f.rafterMomentNm).toBeGreaterThan(0);
    // Edge-zone wind amplification makes the purlins carry real torsion.
    expect(f.purlinTorsionNm).toBeGreaterThan(0);
    expect(Number.isFinite(f.swayMm)).toBe(true);
  });

  it('a wider table (more bents) still solves and stays finite', () => {
    const narrow = solveTableFrame3D(makeConfig(), 4.6, 4, 1500);
    const wide = solveTableFrame3D(makeConfig(), 4.6, 30, 1500);
    expect(narrow.solved).toBe(true);
    expect(wide.solved).toBe(true);
    expect(Number.isFinite(wide.columnAxialN)).toBe(true);
  });

  it('the 3D table note surfaces purlin torsion in the report', () => {
    const out = runStructuralDesign({ config: makeConfig({ structureType: 'fixed_tilt_double' }), moduleSpec: SPEC, tableHeightM: 4.6, tableWidthM: 16, heightAboveGroundM: 2.5 });
    expect(out.report.notes.some(n => /3D table analysis/i.test(n) && /torsion/i.test(n))).toBe(true);
  });
});

describe('foundation uplift design', () => {
  it('pile depth grows with uplift, capped at 3m; ballast keeps min depth', () => {
    expect(requiredFoundationDepthM(0, 'pile', 0.25, 1.5)).toBe(1.5);
    const d1 = requiredFoundationDepthM(20, 'pile', 0.25, 1.5);
    const d2 = requiredFoundationDepthM(40, 'pile', 0.25, 1.5);
    expect(d2).toBeGreaterThan(d1);
    expect(requiredFoundationDepthM(500, 'pile', 0.25, 1.5)).toBe(3.0);
    expect(requiredFoundationDepthM(50, 'ballast', 0.4, 0)).toBe(0);
    expect(requiredFoundationDepthM(50, 'l_foot', 0.2, 0)).toBe(0);
  });

  it('screw piles need less embedment than driven piles for the same uplift', () => {
    const pile = requiredFoundationDepthM(30, 'pile', 0.2, 0.5);
    const screw = requiredFoundationDepthM(30, 'screw_pile', 0.2, 0.5);
    expect(screw).toBeLessThan(pile);
  });

  it('ballast mass covers uplift with 1.1 factor', () => {
    expect(requiredBallastKgPerSupport(5)).toBeCloseTo(5 * 1000 * 1.1 / 9.81, -1);
  });
});

describe('generateStructure integration', () => {
  it('attaches a structural report and consistent foundation depths', () => {
    const modules = [];
    for (let r = 0; r < 2; r++) for (let c = 0; c < 6; c++) {
      modules.push({ id: `m${r}${c}`, subArrayId: 'sa1', x: c * 29, y: r * 58, row: r, col: c });
    }
    const assembly = generateStructure({
      subArray: {
        id: 'sa1', roofId: 'r1', moduleSpecId: SPEC.id, modules,
        tilt: 20, azimuth: 180, mountHeight: 0.6, rowSpacing: 2, rowSpacingMode: 'auto',
        orientation: 'portrait', tableRows: 2, tableCols: 6, vSpacing: 0.02, hSpacing: 0.02,
        tableSpacing: 0.5, templateType: 'ground_mount', structureType: 'default',
        mountingConfig: { structureType: 'fixed_tilt_double' } as any,
      },
      moduleSpec: SPEC, pxPerMeter: 25, baseElevationM: 0, siteLat: 28.6, siteLng: 77.2,
    });
    const rep = assembly.structuralReport!;
    expect(rep).toBeDefined();
    expect(rep.designWindSpeedMs).toBeGreaterThan(40);
    expect(rep.checks.length).toBeGreaterThan(0);
    // Foundation descriptors carry the uplift-designed depth
    for (const f of assembly.foundations) {
      expect(f.depthM).toBeGreaterThan(0);
      expect(f.depthM).toBeLessThanOrEqual(3.0);
    }
  });
});
