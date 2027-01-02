import { describe, expect, it } from 'vitest';
import { quoteEnergyKwh } from '../quote-energy';

describe('yearly energy in a quote', () => {
  const design = { systemKw: 134.4, annualKwh: 206118 };

  it("is the design's own figure, in proportion to the size sold", () => {
    expect(quoteEnergyKwh(134.4, design)).toBe(206118);
    expect(quoteEnergyKwh(67.2, design)).toBe(103059);
  });

  it('stays the standard estimate without a design, or with one that has no figure', () => {
    expect(quoteEnergyKwh(5)).toBe(8030);
    expect(quoteEnergyKwh(5, null)).toBe(8030);
    expect(quoteEnergyKwh(5, { systemKw: 5 })).toBe(8030);
    expect(quoteEnergyKwh(5, { systemKw: 5, annualKwh: null })).toBe(8030);
  });
});
