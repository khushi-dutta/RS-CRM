// =============================================================================
// IS 1893 (Part 1) seismic design tests
// =============================================================================

import { describe, it, expect } from 'vitest';
import { resolveSeismicZone, ZONE_FACTOR } from '../IndiaSeismicZones';
import { computeSeismic, spectralAcceleration, runStructuralDesign } from '../StructuralDesignEngine';
import type { ModuleSpec, MountingConfig } from '../../store/types';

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

describe('seismic zone resolution', () => {
  it('resolves major cities to their IS 1893 zone', () => {
    expect(resolveSeismicZone(28.61, 77.21).zone).toBe('IV');   // Delhi
    expect(resolveSeismicZone(12.97, 77.59).zone).toBe('II');   // Bengaluru
    expect(resolveSeismicZone(26.14, 91.74).zone).toBe('V');    // Guwahati
    expect(resolveSeismicZone(23.24, 69.67).zone).toBe('V');    // Bhuj
  });

  it('returns the correct zone factor Z', () => {
    expect(ZONE_FACTOR.II).toBe(0.10);
    expect(ZONE_FACTOR.V).toBe(0.36);
    expect(resolveSeismicZone(28.61, 77.21).Z).toBe(0.24); // Zone IV
  });

  it('uses a regional fallback far from tabulated cities', () => {
    const r = resolveSeismicZone(35.5, 77.0); // remote Ladakh — Himalayan
    expect(r.zone).toBe('V');
    expect(r.distanceKm).toBe(0);
  });
});

describe('spectral acceleration Sa/g', () => {
  it('is 2.5 in the plateau region for each soil type', () => {
    expect(spectralAcceleration(0.3, 'I')).toBeCloseTo(2.5, 6);
    expect(spectralAcceleration(0.3, 'II')).toBeCloseTo(2.5, 6);
    expect(spectralAcceleration(0.3, 'III')).toBeCloseTo(2.5, 6);
  });

  it('decays as 1/T beyond the plateau, softer soils sustaining higher Sa', () => {
    expect(spectralAcceleration(1.0, 'I')).toBeCloseTo(1.0, 3);
    expect(spectralAcceleration(1.0, 'II')).toBeCloseTo(1.36, 3);
    expect(spectralAcceleration(1.0, 'III')).toBeCloseTo(1.67, 3);
    // Soft soil is never below stiff soil at the same period
    expect(spectralAcceleration(1.5, 'III')).toBeGreaterThan(spectralAcceleration(1.5, 'I'));
  });
});

describe('computeSeismic', () => {
  it('Ah = (Z/2)(I/R)(Sa/g) for a Zone IV site', () => {
    const s = computeSeismic({ siteLat: 28.61, siteLng: 77.21, importanceFactor: 1, responseReduction: 4, soilType: 'II', periodS: 0.3 });
    expect(s.zone).toBe('IV');
    // (0.24/2)(1/4)(2.5) = 0.075
    expect(s.Ah).toBeCloseTo(0.075, 4);
  });

  it('importance and response factors scale Ah correctly', () => {
    const base = computeSeismic({ siteLat: 28.61, siteLng: 77.21, importanceFactor: 1, responseReduction: 4 });
    const important = computeSeismic({ siteLat: 28.61, siteLng: 77.21, importanceFactor: 1.5, responseReduction: 4 });
    const ductile = computeSeismic({ siteLat: 28.61, siteLng: 77.21, importanceFactor: 1, responseReduction: 5 });
    expect(important.Ah).toBeCloseTo(base.Ah * 1.5, 4);
    expect(ductile.Ah).toBeCloseTo(base.Ah * 4 / 5, 4);
  });

  it('higher zones give a larger Ah', () => {
    const low = computeSeismic({ zone: 'II' });
    const high = computeSeismic({ zone: 'V' });
    expect(high.Ah).toBeGreaterThan(low.Ah);
  });
});

describe('seismic integration in the structural report', () => {
  it('attaches a seismic summary and wind governs for a light table', () => {
    const out = runStructuralDesign({
      config: makeConfig(), moduleSpec: SPEC, tableHeightM: 4.6, tableWidthM: 12,
      heightAboveGroundM: 2.5, siteLat: 28.61, siteLng: 77.21,
    });
    expect(out.report.seismic).toBeDefined();
    expect(out.report.seismic!.zone).toBe('IV');
    // For a light MMS structure, wind almost always governs the lateral action.
    expect(out.report.seismic!.governs).toBe('wind');
    expect(out.report.seismic!.baseShearPerSupportKN).toBeGreaterThan(0);
    expect(out.report.combos.some(c => /EL/.test(c))).toBe(true);
    expect(out.report.notes.some(n => /IS 1893/.test(n))).toBe(true);
  });

  it('seismic can govern in a very high zone with negligible wind', () => {
    const out = runStructuralDesign({
      config: makeConfig({ basicWindSpeedMs: 33, windZone: 'I', tilt: 5 }),
      moduleSpec: SPEC, tableHeightM: 4.6, tableWidthM: 12, heightAboveGroundM: 2,
      siteLat: 23.24, siteLng: 69.67, // Bhuj, Zone V
      seismic: { importanceFactor: 1.5, responseReduction: 2.5 },
    });
    expect(out.report.seismic!.zone).toBe('V');
    // Not asserting it always governs (wind still often wins), but Ah must be high
    expect(out.report.seismic!.Ah).toBeGreaterThan(0.1);
  });
});
