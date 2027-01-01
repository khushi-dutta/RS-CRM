// =============================================================================
// Structural calculation report (HTML) generator tests
// =============================================================================

import { describe, it, expect } from 'vitest';
import { buildCalcReportHtml } from '../StructuralCalcReport';
import { runStructuralDesign } from '../StructuralDesignEngine';
import type { ModuleSpec, MountingConfig, StructuralReport } from '../../store/types';

const SPEC: ModuleSpec = {
  id: 'm', brand: 'T', model: 'X', wattage: 550, lengthMm: 2278, widthMm: 1134,
  voc: 49.9, isc: 14, vmpp: 41.9, impp: 13.1, efficiency: 0.21, tempCoeffVoc: -0.0025, weightKg: 27.5,
};

function makeConfig(overrides: Partial<MountingConfig> = {}): MountingConfig {
  return {
    structureType: 'fixed_tilt_double', tilt: 15, azimuth: 180,
    groundClearanceM: 0.6, legSpacingM: 4.0, tableWidthM: 0, tableHeightM: 0,
    foundationType: 'pile', foundationDepthM: 1.5,
    columnSectionMm: 100, railSectionW: 60, railSectionH: 40,
    bracingEnabled: true, material: 'steel_galv',
    windZone: 'IV', basicWindSpeedMs: 47, snowLoadKPa: 0,
    ...overrides,
  };
}

function sampleReport(): StructuralReport {
  return runStructuralDesign({
    config: makeConfig(), moduleSpec: SPEC, tableHeightM: 4.6, tableWidthM: 12,
    heightAboveGroundM: 2.5, siteLat: 28.61, siteLng: 77.21,
  }).report;
}

describe('buildCalcReportHtml', () => {
  it('produces a complete standalone HTML document', () => {
    const html = buildCalcReportHtml(sampleReport(), { projectName: 'Test Plant', systemKwp: 100 });
    expect(html).toContain('<!DOCTYPE html>');
    expect(html.trim().endsWith('</html>')).toBe(true);
    expect(html).toContain('Structural Design Calculation');
    expect(html).toContain('Test Plant');
    expect(html).toContain('100.00 kWp');
  });

  it('includes all standards and calculation sections', () => {
    const html = buildCalcReportHtml(sampleReport());
    for (const s of ['IS 875', 'IS 800', 'IS 1893']) expect(html).toContain(s);
    for (const heading of ['Wind Load', 'Seismic', 'Design Loads', 'Load Combinations', 'Member Capacity Checks']) {
      expect(html, heading).toContain(heading);
    }
  });

  it('renders every member check as a table row with status', () => {
    const report = sampleReport();
    const html = buildCalcReportHtml(report);
    const checkNames: Record<string, string> = {
      buckling: 'Buckling Check (IS 800:2007 Clause 7.5)',
      tension: 'Tension Check (IS 800:2007 Clause 6)',
      bending: 'Bending Check (IS 800:2007 Clause 8.2)',
      deflection: 'Deflection Limit Check (IS 800:2007 Clause 5.6.1 / Table 6)',
    };
    for (const c of report.checks) {
      const expected = checkNames[c.check.toLowerCase()] || c.check;
      expect(html).toContain(`>${expected}<`);
    }
    expect(html).toMatch(/class="status (pass|fail)"/);
  });

  it('shows a PASS verdict when all checks pass and FAIL otherwise', () => {
    const ok = sampleReport();
    const okHtml = buildCalcReportHtml(ok);
    if (ok.checks.every(c => c.status === 'PASS')) {
      expect(okHtml).toContain('All member capacity checks PASS');
    }

    const failing: StructuralReport = {
      ...ok,
      checks: [{ role: 'column', profileLabel: 'SHS 100', check: 'buckling', demand: 200, capacity: 50, unit: 'kN', utilization: 4, status: 'FAIL', upsized: true }],
    };
    const failHtml = buildCalcReportHtml(failing);
    expect(failHtml).toContain('CHECKS FAIL');
    expect(failHtml).toContain('class="status fail"');
  });

  it('includes the seismic zone, Ah and governing action', () => {
    const html = buildCalcReportHtml(sampleReport());
    expect(html).toContain('Seismic zone');
    expect(html).toMatch(/Zone|IV/);
    expect(html).toContain('Governing lateral action');
  });

  it('escapes HTML in user-provided fields', () => {
    const html = buildCalcReportHtml(sampleReport(), { projectName: '<script>alert(1)</script>' });
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).toContain('&lt;script&gt;');
  });

  it('renders the terrain section only when a schedule is present', () => {
    const base = sampleReport();
    expect(buildCalcReportHtml(base)).not.toContain('Pile Schedule');
    const withTerrain: StructuralReport = {
      ...base,
      terrain: { slopePercent: 8, slopeAzimuthDeg: 90, minPileLengthM: 2.3, maxPileLengthM: 3.8, avgPileLengthM: 3.0, totalPileLengthM: 45, groundReliefM: 1.5, cutFillVolumeM3: 12 },
    };
    const html = buildCalcReportHtml(withTerrain);
    expect(html).toContain('Pile Schedule');
    expect(html).toContain('12 m³');
  });
});
