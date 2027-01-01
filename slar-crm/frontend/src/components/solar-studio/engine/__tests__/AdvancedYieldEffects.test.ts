import { describe, expect, it } from 'vitest';
import {
  calculateBifacialViewFactor,
  calculateSoilingTimeSeries,
  calculateLifecycleDegradation,
} from '../AdvancedYieldEffects';

describe('AdvancedYieldEffects Engine', () => {
  describe('Bifacial View-Factor Model', () => {
    it('calculates higher rear irradiance and gain with higher albedo', () => {
      const resLow = calculateBifacialViewFactor({ albedo: 0.15, frontPoaWm2: 1000 });
      const resHigh = calculateBifacialViewFactor({ albedo: 0.60, frontPoaWm2: 1000 });

      expect(resHigh.effectiveRearPoaWm2).toBeGreaterThan(resLow.effectiveRearPoaWm2);
      expect(resHigh.bifacialGainFraction).toBeGreaterThan(resLow.bifacialGainFraction);
      expect(resHigh.totalEquivalentPoaWm2).toBeGreaterThan(1000);
    });

    it('decreases rear gain when clearance height is very low', () => {
      const resHighClear = calculateBifacialViewFactor({ clearanceHeightM: 2.0 });
      const resLowClear = calculateBifacialViewFactor({ clearanceHeightM: 0.2 });

      expect(resHighClear.vfGroundToRear).toBeGreaterThan(resLowClear.vfGroundToRear);
    });
  });

  describe('Soiling Time-Series Model', () => {
    it('accumulates soiling during dry periods and cleans during heavy rain', () => {
      const precip = new Array(30).fill(0);
      precip[10] = 15.0; // heavy rain on day 10
      precip[20] = 0.5; // light drizzle on day 20 (not enough to wash)

      const res = calculateSoilingTimeSeries({
        dailyPrecipitationMm: precip,
        dailyAccumulationRatePct: 0.25,
        rainCleanThresholdMm: 5.0,
        residualSoilingPct: 0.5,
      });

      expect(res.cleanEventsCount).toBe(1);
      expect(res.dailySoilingLossPct[9]).toBeCloseTo(0.5 + 10 * 0.25, 1);
      expect(res.dailySoilingLossPct[10]).toBe(0.5); // washed clean
      expect(res.dailySoilingLossPct[20]).toBeGreaterThan(0.5);
    });
  });

  describe('Lifecycle Degradation Model', () => {
    it('calculates 25-year P50, P75, and P90 generation profile', () => {
      const res = calculateLifecycleDegradation({
        year1BaseYield: 10000,
        year1LidPct: 1.0,
        annualDegradationRatePct: 0.5,
        projectYears: 25,
      });

      expect(res.yearlyResults).toHaveLength(25);
      expect(res.yearlyResults[0].p50Yield).toBe(9900); // 1% LID
      expect(res.yearlyResults[24].p50Yield).toBeLessThan(res.yearlyResults[0].p50Yield);
      expect(res.totalP90LifetimeYield).toBeLessThan(res.totalP75LifetimeYield);
      expect(res.totalP75LifetimeYield).toBeLessThan(res.totalP50LifetimeYield);
      expect(res.levelizedDegradationPct).toBeGreaterThan(0);
    });
  });
});
