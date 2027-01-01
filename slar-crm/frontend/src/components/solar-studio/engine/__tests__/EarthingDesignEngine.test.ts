import { describe, expect, it } from 'vitest';
import { calculateEarthingDesign } from '../EarthingDesignEngine';

const baseConfig = {
  soilResistivityOm: 100,
  faultCurrentKa: 10,
  faultDurationS: 1.0,
  electrodeType: 'gi' as const,
  electrodeLengthM: 3.0,
  electrodeDiameterMm: 17.2,
  surfaceLayerType: 'gravel' as const,
  surfaceLayerResistivityOm: 2500,
  surfaceLayerThicknessM: 0.1,
};

describe('EarthingDesignEngine', () => {
  it('sizes GI conductor per IEEE 80 Eq. 37 (10 kA, 1 s → ~124 mm²)', () => {
    const res = calculateEarthingDesign(baseConfig, 2500, 200, 240, 10);

    // A = I / sqrt((TCAP·1e2)/(t·αr·ρr) · ln((K0+Tm)/(K0+Ta)))
    //   = 10000 / sqrt(3.28e2/(1·0.0016·20.1) · ln(1227/647)) ≈ 123.8 mm²
    expect(res.conductorMinAreaMm2).toBeCloseTo(123.8, 0);
    expect(res.selectedConductorLabel).toBe('25x6 mm GI Strip (150 mm²)');
  });

  it('sizes copper conductor per IEEE 80 Eq. 37 (10 kA, 1 s → ~35.5 mm²)', () => {
    const res = calculateEarthingDesign(
      { ...baseConfig, electrodeType: 'copper' as const },
      2500, 200, 240, 10,
    );

    // 10000 / sqrt(3.42e2/(1·0.00393·1.72) · ln(1318/274)) ≈ 35.5 mm²
    expect(res.conductorMinAreaMm2).toBeCloseTo(35.5, 0);
    expect(res.selectedConductorLabel).toBe('50 mm² Cu Cable');
  });

  it('checks earthing resistance and touch/step potentials', () => {
    const res = calculateEarthingDesign(baseConfig, 2500, 200, 240, 10);

    expect(res.singleElectrodeResistanceOhms).toBeGreaterThan(0);
    expect(res.totalSystemResistanceOhms).toBeLessThan(5.0);
    expect(res.isResistanceCompliant).toBe(true);
    expect(res.tolerableTouchVoltageV).toBeGreaterThan(0);
    expect(res.tolerableStepVoltageV).toBeGreaterThan(res.tolerableTouchVoltageV);
    expect(res.calculatedMeshVoltageV).toBeGreaterThan(0);
    expect(res.calculatedStepVoltageV).toBeGreaterThan(0);
  });

  it('applies the stricter 1 Ω target for plants with an MV yard', () => {
    const res = calculateEarthingDesign(baseConfig, 2500, 200, 240, 10, 1.0);

    // This geometry lands at 1.00 Ω (report precision), so it just meets the target
    expect(res.totalSystemResistanceOhms).toBeCloseTo(1.0, 2);
    expect(res.isResistanceCompliant).toBe(true);
    expect(res.complianceNotes.join(' ')).toContain('≤ 1.0 Ω');

    // Halving the rod count pushes the resistance above 1 Ω → non-compliant
    const worse = calculateEarthingDesign(baseConfig, 2500, 200, 240, 4, 1.0);
    expect(worse.totalSystemResistanceOhms).toBeGreaterThan(1.0);
    expect(worse.isResistanceCompliant).toBe(false);
  });

  it('states the mesh/step calculation assumptions in the compliance notes', () => {
    const res = calculateEarthingDesign(baseConfig, 2500, 200, 240, 10);
    const notes = res.complianceNotes.join(' ');

    expect(notes).toContain('Assumptions');
    expect(notes).toContain('burial depth');
    expect(notes).toContain('mesh spacing');
  });
});
