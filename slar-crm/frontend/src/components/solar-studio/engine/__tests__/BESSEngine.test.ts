import { describe, expect, it } from 'vitest';
import { sizeBESS, simulateBESSDispatch, BESSDispatchHourInput } from '../BESSEngine';

describe('BESSEngine (Battery Storage Sizing & Dispatch)', () => {
  describe('BESS Sizing & BOM', () => {
    it('sizes a 500 kW / 4-hour LFP battery storage system with BOM', () => {
      const res = sizeBESS({
        application: 'peak-shaving',
        targetPowerKw: 500,
        targetDurationHours: 4.0,
        chemistry: 'lfp-lifepo4',
        maxDepthOfDischarge: 0.90,
        oneWayEfficiency: 0.96,
        eolRetentionLimit: 0.70,
        modularBlockSizeKwh: 100,
      });

      expect(res.requiredUsableEnergyKwh).toBe(2000);
      expect(res.nominalInstalledEnergyKwh).toBeGreaterThan(2000);
      expect(res.roundTripEfficiencyPct).toBeCloseTo(92.2, 1);
      expect(res.estimatedCycleLife).toBeGreaterThan(5000);
      expect(res.bom.length).toBeGreaterThan(0);
      expect(res.bom[0].category).toBe('Battery Enclosure');
    });
  });

  describe('24-Hour BESS Dispatch Profile', () => {
    it('charges during excess solar hours and discharges during evening peak demand', () => {
      const profiles: BESSDispatchHourInput[] = [];
      for (let h = 0; h < 24; h++) {
        let solar = 0;
        let load = 100; // constant base load
        if (h >= 9 && h <= 15) {
          solar = 400; // excess solar midday
        }
        if (h >= 18 && h <= 21) {
          load = 300; // evening peak load
        }
        profiles.push({
          hour: h,
          solarGenerationKw: solar,
          siteLoadKw: load,
          electricityPricePerKwh: (h >= 18 && h <= 21) ? 0.35 : 0.12,
        });
      }

      const res = simulateBESSDispatch({
        hourlyProfiles: profiles,
        nominalEnergyKwh: 1000,
        pcsPowerKw: 250,
        oneWayEfficiency: 0.95,
        maxDod: 0.85,
        initialSocPct: 50.0,
      });

      expect(res.totalChargedKwh).toBeGreaterThan(0);
      expect(res.totalDischargedKwh).toBeGreaterThan(0);
      expect(res.peakDemandReductionKw).toBeGreaterThan(0);
      expect(res.hourlyResults[10].batteryPowerKw).toBeLessThan(0); // charging midday
      expect(res.hourlyResults[19].batteryPowerKw).toBeGreaterThan(0); // discharging evening peak
    });
  });
});
