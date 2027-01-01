import { describe, expect, it } from 'vitest';
import { calculateEnclosureThermalSizing } from '../ThermalEnclosureEngine';

describe('ThermalEnclosureEngine (Inverter & Transformer Heating)', () => {
  it('sizes forced-air ventilation for a 500 kW inverter station', () => {
    const res = calculateEnclosureThermalSizing({
      enclosure: {
        widthM: 2.0,
        depthM: 1.0,
        heightM: 2.2,
        solarAbsorptanceAlpha: 0.40,
      },
      heatSources: [
        { id: 'inv-1', name: '500 kW Central Inverter', powerRatingKw: 500, efficiency: 0.985 },
      ],
      ambientTemperatureC: 35.0,
      maxAllowableInternalTempC: 45.0, // 10 degree rise
    });

    expect(res.internalElectricalLossW).toBe(7500); // 500kW * 1.5%
    expect(res.solarRadiationGainW).toBeGreaterThan(0);
    expect(res.totalHeatLoadW).toBeGreaterThan(7500);
    expect(res.naturalConvectionDissipationW).toBeGreaterThan(0);
    expect(res.recommendedCoolingMethod).toBe('forced-air-ventilation');
    expect(res.requiredAirflowM3PerHour).toBeGreaterThan(1500);
    expect(res.requiredAirflowCfm).toBeGreaterThan(900);
  });

  it('recommends active HVAC refrigeration when ambient temperature is too close to max limit', () => {
    const res = calculateEnclosureThermalSizing({
      enclosure: { widthM: 2.0, depthM: 1.0, heightM: 2.0 },
      heatSources: [{ id: 'tx-1', name: '1 MVA Transformer', powerRatingKw: 1000, efficiency: 0.99 }],
      ambientTemperatureC: 48.0,
      maxAllowableInternalTempC: 50.0, // only 2 degree difference!
    });

    expect(res.recommendedCoolingMethod).toBe('active-hvac-refrigeration');
    expect(res.recommendedHvacCapacityKw).toBeGreaterThan(10);
    expect(res.summaryReport).toContain('Active HVAC refrigeration required');
  });
});
