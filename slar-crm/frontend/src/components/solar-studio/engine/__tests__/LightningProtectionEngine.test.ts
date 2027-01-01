import { describe, expect, it } from 'vitest';
import { calculateLightningProtection } from '../LightningProtectionEngine';

describe('LightningProtectionEngine', () => {
  it('performs IEC 62305-2 risk assessment and rolling sphere protection radius', () => {
    const config = {
      thunderstormDaysPerYear: 40,
      lpsClass: 'III' as const,
      mastHeightM: 5.0,
      protectionAngleMode: false,
    };

    const res = calculateLightningProtection(config, 50, 30, 8.0);

    expect(res.groundFlashDensityNg).toBeGreaterThan(0);
    expect(res.collectionAreaAdM2).toBeGreaterThan(1500); // 50x30 = 1500
    expect(res.annualFlashesNd).toBeGreaterThan(0);
    expect(res.calculatedRiskR1).toBeLessThan(1.0);
    expect(res.rollingSphereRadiusM).toBe(45);
    expect(res.protectionRadiusAtGroundM).toBeCloseTo(20.6, 1);
  });
});
