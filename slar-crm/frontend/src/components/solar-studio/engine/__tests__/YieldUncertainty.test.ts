// =============================================================================
// P50 / P75 / P90 / P99 exceedance tests
// =============================================================================

import { describe, it, expect } from 'vitest';
import {
  computeExceedance, combinedSigma, defaultUncertaintyComponents,
  energyAtExceedance, invStandardNormalCdf, EXCEEDANCE_Z,
} from '../YieldUncertainty';

describe('uncertainty budget', () => {
  it('measured resource has a tighter sigma than satellite climatology', () => {
    const measured = combinedSigma(defaultUncertaintyComponents(true));
    const satellite = combinedSigma(defaultUncertaintyComponents(false));
    expect(measured).toBeLessThan(satellite);
    // Both should land in the realistic 5–9% total band
    expect(measured).toBeGreaterThan(0.04);
    expect(satellite).toBeLessThan(0.10);
  });

  it('combined sigma is the root-sum-square of components', () => {
    const c = {
      resourceInterannual: 0.03, resourceLongTerm: 0.04, transposition: 0,
      soiling: 0, powerAndDegradation: 0, availability: 0,
    };
    expect(combinedSigma(c)).toBeCloseTo(0.05, 6); // 3-4-5 triangle
  });
});

describe('exceedance ordering & values', () => {
  it('P50 > P75 > P90 > P99 and P50 equals the input', () => {
    const r = computeExceedance(1_000_000, false);
    expect(r.p50Kwh).toBe(1_000_000);
    expect(r.p50Kwh).toBeGreaterThan(r.p75Kwh);
    expect(r.p75Kwh).toBeGreaterThan(r.p90Kwh);
    expect(r.p90Kwh).toBeGreaterThan(r.p99Kwh);
  });

  it('P90 = P50·(1 − 1.2816·σ)', () => {
    const p50 = 500_000;
    const sigma = combinedSigma(defaultUncertaintyComponents(false));
    const r = computeExceedance(p50, false);
    expect(r.p90Kwh).toBe(Math.round(p50 * (1 - EXCEEDANCE_Z[90] * sigma)));
    expect(r.p90OverP50).toBeCloseTo(1 - EXCEEDANCE_Z[90] * sigma, 3);
  });

  it('measured resource yields a higher P90/P50 (less downside)', () => {
    const measured = computeExceedance(1e6, true);
    const satellite = computeExceedance(1e6, false);
    expect(measured.p90OverP50).toBeGreaterThan(satellite.p90OverP50);
    // Typical bankable P90/P50 sits ~0.90–0.94
    expect(measured.p90OverP50).toBeGreaterThan(0.90);
    expect(measured.p90OverP50).toBeLessThan(0.95);
  });

  it('custom component overrides are honored', () => {
    const tight = computeExceedance(1e6, false, { resourceInterannual: 0.01, resourceLongTerm: 0.01 });
    const loose = computeExceedance(1e6, false, { resourceInterannual: 0.10 });
    expect(tight.sigmaFraction).toBeLessThan(loose.sigmaFraction);
  });
});

describe('inverse normal CDF', () => {
  it('matches known quantiles', () => {
    expect(invStandardNormalCdf(0.5)).toBeCloseTo(0, 6);
    expect(invStandardNormalCdf(0.9)).toBeCloseTo(1.2816, 3);
    expect(invStandardNormalCdf(0.975)).toBeCloseTo(1.9600, 3);
    expect(invStandardNormalCdf(0.1)).toBeCloseTo(-1.2816, 3);
  });

  it('energyAtExceedance works for probabilities outside the lookup table', () => {
    // P80 (z ≈ 0.8416) must sit between P75 and P90
    const p80 = energyAtExceedance(1e6, 0.07, 80);
    const p75 = energyAtExceedance(1e6, 0.07, 75);
    const p90 = energyAtExceedance(1e6, 0.07, 90);
    expect(p80).toBeLessThan(p75);
    expect(p80).toBeGreaterThan(p90);
  });
});
