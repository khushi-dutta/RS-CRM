import { describe, expect, it } from 'vitest';
import {
  calculatePadCapacity,
  calculatePileCapacity,
  effectiveStressKPa,
  evaluateFoundation,
  requiredPileDepthM,
} from '../GeotechModel';
import type { SoilProfile } from '../../store/types';

const SAND: SoilProfile = {
  waterTableDepthM: 2,
  factorOfSafety: 2.5,
  layers: [{ id: 'sand', type: 'sand', thicknessM: 10, unitWeightKNm3: 18, sptN: 20, frictionAngleDeg: 32 }],
};

const CLAY: SoilProfile = {
  waterTableDepthM: 1,
  factorOfSafety: 2.5,
  layers: [{ id: 'clay', type: 'clay', thicknessM: 10, unitWeightKNm3: 17, sptN: 8, cohesionKPa: 40 }],
};

describe('geotechnical model', () => {
  it('reduces effective stress below the water table', () => {
    const dry = { ...SAND, waterTableDepthM: 20 };
    expect(effectiveStressKPa(SAND, 5)).toBeLessThan(effectiveStressKPa(dry, 5));
    expect(effectiveStressKPa(SAND, 1)).toBeCloseTo(18, 1);
  });

  it('pile capacity grows with embedment in sand and clay', () => {
    for (const profile of [SAND, CLAY]) {
      const shallow = calculatePileCapacity(profile, 0.2, 1.5);
      const deep = calculatePileCapacity(profile, 0.2, 4);
      expect(deep.allowableCompressionKN).toBeGreaterThan(shallow.allowableCompressionKN);
      expect(deep.allowableUpliftKN).toBeGreaterThan(shallow.allowableUpliftKN);
      expect(deep.allowableLateralKN).toBeGreaterThan(shallow.allowableLateralKN);
    }
  });

  it('screw-pile helix adds uplift resistance', () => {
    const driven = calculatePileCapacity(SAND, 0.15, 2.5, 'pile');
    const screw = calculatePileCapacity(SAND, 0.15, 2.5, 'screw_pile');
    expect(screw.allowableUpliftKN).toBeGreaterThan(driven.allowableUpliftKN);
  });

  it('required depth rises with uplift demand', () => {
    const low = requiredPileDepthM(SAND, 'pile', 0.2, 5, 2, 0.5, 8);
    const high = requiredPileDepthM(SAND, 'pile', 0.2, 30, 2, 0.5, 8);
    expect(high).toBeGreaterThan(low);
  });

  it('pad model returns bearing capacity and settlement', () => {
    const pad = calculatePadCapacity(SAND, 1.2, 0.8, 150);
    expect(pad.allowableBearingKPa).toBeGreaterThan(0);
    expect(pad.appliedBearingKPa).toBeCloseTo(150 / 1.2 ** 2, 1);
    expect(pad.settlementMm).toBeGreaterThan(0);
  });

  it('evaluates the governing pile check transparently', () => {
    const result = evaluateFoundation({
      profile: CLAY, foundationType: 'pile', widthM: 0.2, depthM: 3,
      compressionKN: 20, upliftKN: 8, lateralKN: 3,
    });
    expect(['compression', 'uplift', 'lateral']).toContain(result.governing);
    expect(result.method).toContain('alpha/beta');
    expect(result.notes.length).toBeGreaterThan(0);
  });
});
