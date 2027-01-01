import { describe, expect, it } from 'vitest';
import { calculateAuxPowerSizing } from '../AuxPowerUpsEngine';

describe('AuxPowerUpsEngine Sizing and Schedule Calculations', () => {
  it('correctly sizes UPS battery (Ah) and auxiliary transformer (kVA)', () => {
    const res = calculateAuxPowerSizing({
      systemKwp: 1200,
      trackerCount: 50,
      autonomyHours: 8,
      batteryVoltage: 48,
      inverterCount: 8,
      structureType: 'sat_single_axis',
      moduleCount: 2000,
    });

    // Continuous UPS load = 500W + 250W + 150W + 8 * 10W = 980 W
    expect(res.upsContinuousLoadW).toBe(980);
    // Ah = 980 * 8 / (0.90 * 48 * 0.80) = 7840 / 34.56 ≈ 227 Ah
    expect(res.upsBatteryAh).toBe(227);
    // Continuous W = 980 * 1.5 + (3500 + 2000) + 50 * 150 = 1470 + 5500 + 7500 = 14470 W
    // Peak start W = 14470 - 7500 + (4 * 600 + 46 * 150) + 3700 * 2.5 = 6970 + 9300 + 9250 = 25520 W
    // transformer kVA = 1.25 * 25520 / 0.85 / 1000 ≈ 38 kVA
    expect(res.auxTransformerKva).toBeGreaterThanOrEqual(30);
    expect(res.auxTransformerKva).toBeLessThanOrEqual(50);
  });

  it('calculates cleaning water volumes for wash cycles', () => {
    const res = calculateAuxPowerSizing({
      systemKwp: 500,
      trackerCount: 0,
      inverterCount: 4,
      structureType: 'fixed_tilt_single',
      moduleCount: 1000,
      litersPerModule: 5.0,
    });

    expect(res.waterPerWashL).toBe(5000);
    expect(res.waterTankL).toBe(10000); // 2 wash cycles storage
  });

  it('generates mandatory safety signages based on voltage and component count', () => {
    const res = calculateAuxPowerSizing({
      systemKwp: 100,
      trackerCount: 0,
      inverterCount: 2,
      structureType: 'fixed_tilt_single',
      moduleCount: 200,
      gridVoltageKv: 33.0,
    });

    expect(res.signages.length).toBeGreaterThan(5);
    const hvSign = res.signages.find(s => s.tag === 'SIGN-HV');
    expect(hvSign).toBeDefined();
    expect(hvSign?.description).toContain('33kV');
    expect(hvSign?.quantity).toBe(4);

    const earthSign = res.signages.find(s => s.tag === 'SIGN-EARTH');
    expect(earthSign?.quantity).toBe(8); // 4 pits + 2 inverters * 2
  });
});
