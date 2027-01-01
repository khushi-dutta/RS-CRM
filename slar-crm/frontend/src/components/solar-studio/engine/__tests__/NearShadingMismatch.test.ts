import { describe, expect, it } from 'vitest';
import { calculateNearShadingMismatch } from '../NearShadingMismatch';

describe('NearShadingMismatch Engine', () => {
  it('calculates 0 mismatch for an unshaded string', () => {
    const res = calculateNearShadingMismatch({
      submoduleShades: [0, 0, 0, 0, 0, 0], // 6 unshaded submodules
    });
    expect(res.mismatchLossWatts).toBe(0);
    expect(res.mismatchLossPct).toBe(0);
    expect(res.activeBypassDiodes).toBe(0);
    expect(res.pmpWatts).toBeCloseTo(res.idealUnshadedWatts, 1);
  });

  it('calculates mismatch loss and diode activation when one submodule is heavily shaded', () => {
    // 5 unshaded submodules, 1 submodule 80% shaded
    const res = calculateNearShadingMismatch({
      submoduleShades: [0, 0, 0, 0, 0, 0.8],
    });

    // Linear shade loss would be 0.8 / 6 = 13.3% loss
    // But due to bypass diode conduction, the shaded submodule is bypassed,
    // so power loss is approx 1/6 (16.7%) plus diode voltage drop.
    expect(res.mismatchLossPct).toBeGreaterThan(0);
    expect(res.activeBypassDiodes).toBe(1);
    expect(res.pmpWatts).toBeLessThan(res.linearShadedWatts);
  });

  it('scales with irradiance and temperature', () => {
    const resSTC = calculateNearShadingMismatch({
      submoduleShades: [0, 0, 0.5],
      irradianceRatio: 1.0,
      cellTempC: 25,
    });
    const resHot = calculateNearShadingMismatch({
      submoduleShades: [0, 0, 0.5],
      irradianceRatio: 1.0,
      cellTempC: 65,
    });

    expect(resHot.vmpVolts).toBeLessThan(resSTC.vmpVolts);
    expect(resHot.pmpWatts).toBeLessThan(resSTC.pmpWatts);
  });
});
