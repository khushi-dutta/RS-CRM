import { describe, it, expect } from 'vitest';
import { computeSegment, getAmpacity, nextStandardSize, RESISTIVITY } from '../WireSizeCalc';
import type { SegmentInput } from '../WireSizeCalc';

const baseDc: SegmentInput = {
  operatingCurrentA: 10,
  cableType: 'copper',
  wireLengthM: 50,
  phaseType: 'dc',
  allowableDropPercent: 1,
  safetyMarginPercent: 25,
  runs: 1,
  deratingFactor: 1,
  voltageDropBaseV: 400, // Vmpp
  voltageAllowBaseV: 500, // Voc
  actualSizeMm2: 4,
};

describe('computeSegment — power loss (Fix #2)', () => {
  it('uses 2·I²·R for DC (loop loss over both conductors)', () => {
    const r = computeSegment(baseDc);
    const I = baseDc.operatingCurrentA * (1 + baseDc.safetyMarginPercent / 100); // design current
    const R = (RESISTIVITY.copper * baseDc.wireLengthM) / (baseDc.actualSizeMm2! * 1);
    expect(r.powerLossW).toBeCloseTo(2 * I * I * R, 2); // engine rounds to 2 dp
  });

  it('uses 3·I²·R for three-phase', () => {
    const r = computeSegment({ ...baseDc, phaseType: 'three' });
    const I = baseDc.operatingCurrentA * 1.25;
    const R = (RESISTIVITY.copper * baseDc.wireLengthM) / (baseDc.actualSizeMm2! * 1);
    expect(r.powerLossW).toBeCloseTo(3 * I * I * R, 2); // engine rounds to 2 dp
  });

  it('power loss is strictly larger than the old single-conductor I²·R', () => {
    const r = computeSegment(baseDc);
    const I = baseDc.operatingCurrentA * 1.25;
    const R = (RESISTIVITY.copper * baseDc.wireLengthM) / (baseDc.actualSizeMm2! * 1);
    expect(r.powerLossW).toBeGreaterThan(I * I * R); // would have been the buggy value
  });

  it('voltage drop uses k=2 for DC', () => {
    const r = computeSegment(baseDc);
    const I = baseDc.operatingCurrentA * 1.25;
    const R = (RESISTIVITY.copper * baseDc.wireLengthM) / (baseDc.actualSizeMm2! * 1);
    expect(r.voltageDropV).toBeCloseTo(2 * I * R, 2); // engine rounds to 2 dp
  });

  it('parallel runs reduce resistance and power loss', () => {
    const single = computeSegment({ ...baseDc, runs: 1 });
    const dual = computeSegment({ ...baseDc, runs: 2 });
    expect(dual.powerLossW).toBeLessThan(single.powerLossW);
  });
});

describe('ampacity & sizing helpers', () => {
  it('aluminium ampacity is ~0.78× copper', () => {
    expect(getAmpacity(25, 'aluminium')).toBe(Math.round(getAmpacity(25, 'copper') * 0.78));
  });

  it('nextStandardSize rounds up to a commercial size', () => {
    expect(nextStandardSize(5)).toBe(6);
    expect(nextStandardSize(16)).toBe(16);
    expect(nextStandardSize(1000)).toBe(630); // clamps to largest
  });
});
