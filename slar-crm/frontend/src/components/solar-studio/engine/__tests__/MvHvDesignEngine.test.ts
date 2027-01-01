import { describe, expect, it } from 'vitest';
import { calculateMvHvDesign } from '../MvHvDesignEngine';

describe('MvHvDesignEngine', () => {
  it('sizes transformers and computes short circuit currents / relay times', () => {
    const config = {
      voltageGradeKv: 11 as const,
      gridFaultLevelMva: 500,
      transformerOverloadMarginPct: 10,
      transformerZPct: 5.0,
      relayTmsOc: 0.1,
      relayTmsEf: 0.1,
      relayPlugSettingOcPct: 100,
      relayPlugSettingEfPct: 20,
    };

    const res = calculateMvHvDesign(config, 2000, 0.90);

    expect(res.selectedTransformerKva).toBe(2500); // 2000kW / 0.90 * 1.1 = 2444kVA -> next standard size 2500
    expect(res.fullLoadCurrentMvA).toBeCloseTo(131.2, 1); // 2500kVA / (11kV * 1.732)
    expect(res.totalShortCircuitFaultCurrentKa).toBeGreaterThan(0);
    expect(res.relayTripTimeOcS).toBeGreaterThan(0);
    expect(res.relayTripTimeEfS).toBeGreaterThan(0);
    expect(res.isCeaCompliant).toBe(true);
  });
});
