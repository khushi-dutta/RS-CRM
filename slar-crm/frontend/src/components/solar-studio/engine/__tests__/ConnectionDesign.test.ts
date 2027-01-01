import { describe, expect, it } from 'vitest';
import {
  designBasePlate,
  designBoltGroup,
  designConnections,
  designFilletWeld,
  designModuleClamps,
} from '../ConnectionDesign';

describe('IS 800 connection design', () => {
  it('increases the bolt group when combined demand rises', () => {
    const low = designBoltGroup({
      connection: 'purlin_to_rafter', shearKN: 8, tensionKN: 2,
      connectedPlateThicknessMm: 6, minBolts: 2,
    });
    const high = designBoltGroup({
      connection: 'purlin_to_rafter', shearKN: 80, tensionKN: 35,
      connectedPlateThicknessMm: 6, minBolts: 2,
    });
    expect(low.status).toBe('PASS');
    expect(high.status).toBe('PASS');
    expect(high.boltsPerConnection * high.diameterMm).toBeGreaterThanOrEqual(
      low.boltsPerConnection * low.diameterMm,
    );
    expect(high.interaction).toBeLessThanOrEqual(1);
  });

  it('bearing capacity reduces for a thinner connected plate', () => {
    const thin = designBoltGroup({
      connection: 'rafter_to_column', shearKN: 60,
      connectedPlateThicknessMm: 3, preferredDiameterMm: 12,
    });
    const thick = designBoltGroup({
      connection: 'rafter_to_column', shearKN: 60,
      connectedPlateThicknessMm: 10, preferredDiameterMm: 12,
    });
    expect(thin.boltsPerConnection * thin.diameterMm).toBeGreaterThanOrEqual(
      thick.boltsPerConnection * thick.diameterMm,
    );
  });

  it('sizes a fillet weld with finite throat capacity', () => {
    const weld = designFilletWeld({
      connection: 'rafter_to_column', shearKN: 35, tensionKN: 10,
      availableLengthMm: 180, thinnerPartMm: 8,
    });
    expect(weld.status).toBe('PASS');
    expect(weld.filletSizeMm).toBeGreaterThanOrEqual(3);
    expect(weld.capacityKN).toBeGreaterThan(weld.demandKN);
  });

  it('base plate grows with compression and anchors resist uplift/shear', () => {
    const light = designBasePlate({
      axialCompressionKN: 30, upliftKN: 10, shearKN: 5, columnWidthMm: 100,
    });
    const heavy = designBasePlate({
      axialCompressionKN: 500, upliftKN: 40, shearKN: 25, columnWidthMm: 100,
    });
    expect(light.plate.status).toBe('PASS');
    expect(heavy.plate.widthMm).toBeGreaterThanOrEqual(light.plate.widthMm);
    expect(heavy.anchors.status).toBe('PASS');
    expect(heavy.plate.anchorBolts).toBeGreaterThanOrEqual(4);
  });

  it('flags a clamp when tested pull-out capacity is too low', () => {
    const clamps = designModuleClamps({
      moduleUpliftKN: 8, fastenersPerModule: 4, testedPullOutCapacityKN: 1.5,
    });
    expect(clamps.every(c => c.status === 'FAIL')).toBe(true);
  });

  it('returns a complete representative connection schedule', () => {
    const result = designConnections({
      purlinReactionKN: 12, rafterShearKN: 28, rafterTensionKN: 8,
      columnAxialCompressionKN: 55, columnMomentKNm: 3,
      baseShearKN: 9, upliftPerSupportKN: 16, moduleUpliftKN: 3,
      connectedPlateThicknessMm: 6, columnWidthMm: 100,
    });
    expect(result.boltGroups).toHaveLength(3);
    expect(result.welds).toHaveLength(2);
    expect(result.basePlate).toBeDefined();
    expect(result.clamps).toHaveLength(2);
    expect(Number.isFinite(result.governingUtilization)).toBe(true);
  });
});
