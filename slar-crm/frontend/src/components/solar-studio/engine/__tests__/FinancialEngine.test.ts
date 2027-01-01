import { describe, it, expect } from 'vitest';
import {
  calculateFinancials,
  pmSuryaGharSubsidy,
  estimateCapEx,
  annualBill,
  npv,
  irr,
  type FinancialInput,
  type TariffConfig,
} from '../FinancialEngine';

describe('pmSuryaGharSubsidy — MNRE 2024 slabs', () => {
  it('₹30k/kW for first 2 kW, ₹18k for the 3rd, capped at ₹78k', () => {
    expect(pmSuryaGharSubsidy(1)).toBe(30000);
    expect(pmSuryaGharSubsidy(2)).toBe(60000);
    expect(pmSuryaGharSubsidy(2.5)).toBe(69000); // 2×30k + 0.5×18k
    expect(pmSuryaGharSubsidy(3)).toBe(78000);
    expect(pmSuryaGharSubsidy(5)).toBe(78000);   // capped
    expect(pmSuryaGharSubsidy(10)).toBe(78000);  // capped
  });
});

describe('estimateCapEx', () => {
  it('uses the per-Wp benchmark components', () => {
    // 5 kW × 1000 × (22+8+12+10) = ₹260,000
    expect(estimateCapEx(5)).toBe(260000);
  });
});

describe('annualBill', () => {
  it('flat tariff', () => {
    const t: TariffConfig = { mode: 'flat', flatRatePerKwh: 8 };
    expect(annualBill(3600, t)).toBe(3600 * 8);
  });

  it('slab tariff bills each tier per month', () => {
    const t: TariffConfig = {
      mode: 'slab',
      slabs: [
        { uptoKwhPerMonth: 100, ratePerKwh: 5 },
        { uptoKwhPerMonth: 200, ratePerKwh: 7 },
        { uptoKwhPerMonth: Infinity, ratePerKwh: 9 },
      ],
    };
    // 3600 kWh/yr = 300/month → 100×5 + 100×7 + 100×9 = 2100/month → ×12
    expect(annualBill(3600, t)).toBe(2100 * 12);
  });

  it('adds fixed monthly charges', () => {
    const t: TariffConfig = { mode: 'flat', flatRatePerKwh: 8, fixedMonthlyCharge: 100 };
    expect(annualBill(3600, t)).toBe(3600 * 8 + 100 * 12);
  });
});

describe('irr / npv helpers', () => {
  it('NPV at the computed IRR is ~0', () => {
    const cf = [-1000, 600, 600];
    const r = irr(cf)!;
    expect(r).toBeGreaterThan(0.1);
    expect(r).toBeLessThan(0.2);
    expect(npv(r, cf)).toBeCloseTo(0, 2);
  });

  it('a project that barely returns anything has a deeply negative IRR', () => {
    expect(irr([-1000, 10, 10, 10])!).toBeLessThan(0);
  });

  it('returns null when there is no outflow (no sign change → IRR undefined)', () => {
    expect(irr([100, 200])).toBeNull();
  });
});

describe('calculateFinancials — residential 5 kW, Delhi-like', () => {
  const base: FinancialInput = {
    systemKwp: 5,
    annualGenerationKwh: 7500,
    annualConsumptionKwh: 6000,
    tariff: { mode: 'flat', flatRatePerKwh: 8 },
    capExPerWp: 52,
    subsidy: { scheme: 'pm-surya-ghar' },
  };

  it('applies subsidy to net CapEx', () => {
    const r = calculateFinancials(base);
    expect(r.capExTotal).toBe(260000);
    expect(r.subsidyAmount).toBe(78000);
    expect(r.netCapEx).toBe(182000);
  });

  it('produces a sensible payback, positive NPV and IRR', () => {
    const r = calculateFinancials(base);
    expect(r.year1Savings).toBeGreaterThan(0);
    expect(r.simplePaybackYears).not.toBeNull();
    expect(r.simplePaybackYears!).toBeGreaterThan(2);
    expect(r.simplePaybackYears!).toBeLessThan(12);
    expect(r.npv).toBeGreaterThan(0);
    expect(r.irrPct).not.toBeNull();
    expect(r.irrPct!).toBeGreaterThan(5);
    expect(r.cashflows).toHaveLength(25);
  });

  it('LCOE is positive and below the retail tariff (solar is cheaper)', () => {
    const r = calculateFinancials(base);
    expect(r.lcoePerKwh).toBeGreaterThan(0);
    expect(r.lcoePerKwh).toBeLessThan(8);
  });

  it('discounted payback is longer than simple payback', () => {
    const r = calculateFinancials(base);
    if (r.simplePaybackYears !== null && r.discountedPaybackYears !== null) {
      expect(r.discountedPaybackYears).toBeGreaterThanOrEqual(r.simplePaybackYears);
    }
  });

  it('higher tariff yields higher year-1 savings', () => {
    const cheap = calculateFinancials({ ...base, tariff: { mode: 'flat', flatRatePerKwh: 6 } });
    const dear = calculateFinancials({ ...base, tariff: { mode: 'flat', flatRatePerKwh: 10 } });
    expect(dear.year1Savings).toBeGreaterThan(cheap.year1Savings);
  });

  it('reports a positive lifetime CO₂ offset', () => {
    const r = calculateFinancials(base);
    expect(r.co2OffsetTonnesLifetime).toBeGreaterThan(0);
  });

  it('generation degrades year on year', () => {
    const r = calculateFinancials(base);
    expect(r.cashflows[0].generationKwh).toBeGreaterThan(r.cashflows[24].generationKwh);
  });
});
