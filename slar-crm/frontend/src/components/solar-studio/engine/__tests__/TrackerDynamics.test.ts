import { describe, expect, it } from 'vitest';
import { analyzeTrackerDynamics, generalizedFrequenciesHz, symmetricEigenvalues } from '../TrackerDynamics';

const BASE = {
  axisLengthM: 24,
  chordM: 2.3,
  supportSpacingM: 5,
  columnHeightM: 1.55,
  moduleMassKgM2: 11,
  tubeDiameterM: 0.168,
  tubeThicknessM: 0.006,
  designWindSpeedMs: 47,
  designPressurePa: 1325,
};

describe('tracker modal and aeroelastic design', () => {
  it('solves symmetric and generalized eigenvalues', () => {
    expect(symmetricEigenvalues([[2, 0], [0, 8]])).toEqual([2, 8]);
    const f = generalizedFrequenciesHz([[100, 0], [0, 400]], [1, 4]);
    expect(f[0]).toBeCloseTo(Math.sqrt(100) / (2 * Math.PI), 5);
    expect(f[1]).toBeCloseTo(f[0], 5);
  });

  it('returns finite bending and torsional natural frequencies', () => {
    const result = analyzeTrackerDynamics(BASE);
    expect(result.bendingFrequencyHz).toBeGreaterThan(0);
    expect(result.torsionalFrequencyHz).toBeGreaterThan(0);
    expect(Number.isFinite(result.flutterScreenWindMs)).toBe(true);
    expect(result.windCases.some(c => c.label === 'stow')).toBe(true);
  });

  it('a thicker torque tube does not reduce the torsional frequency', () => {
    const thin = analyzeTrackerDynamics({ ...BASE, tubeThicknessM: 0.003 });
    const thick = analyzeTrackerDynamics({ ...BASE, tubeThicknessM: 0.010 });
    expect(thick.torsionalFrequencyHz).toBeGreaterThanOrEqual(thin.torsionalFrequencyHz);
  });

  it('explicit stow angle appears in the wind case schedule', () => {
    const result = analyzeTrackerDynamics({ ...BASE, currentAngleDeg: 35, stowAngleDeg: -5 });
    const stow = result.windCases.find(c => c.label === 'stow');
    expect(stow?.angleDeg).toBe(-5);
    expect(result.windCases.some(c => c.angleDeg === 35)).toBe(true);
  });

  it('higher OEM torque ratings reduce Miner fatigue damage', () => {
    const low = analyzeTrackerDynamics({ ...BASE, bearingRatedTorqueKNm: 5, driveRatedTorqueKNm: 10 });
    const high = analyzeTrackerDynamics({ ...BASE, bearingRatedTorqueKNm: 50, driveRatedTorqueKNm: 100 });
    expect(high.bearingFatigueUtilization).toBeLessThan(low.bearingFatigueUtilization);
    expect(high.driveFatigueUtilization).toBeLessThan(low.driveFatigueUtilization);
  });
});
