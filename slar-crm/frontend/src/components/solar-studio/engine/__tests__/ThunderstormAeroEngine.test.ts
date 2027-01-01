import { describe, it, expect } from 'vitest';
import { calculateThunderstormUplift, runoffFilmDepthMm } from '../ThunderstormAeroEngine';

describe('ThunderstormAeroEngine — IS 875 Part 3 Uplift & Critical Lift-off Analysis', () => {
  it('calculates Vz, pz and hold-down resistance, and identifies SAFE status at moderate wind speeds', () => {
    const res = calculateThunderstormUplift({
      basicWindSpeedMs: 15,
      rainfallRateMmHr: 30,
      structureType: 'fixed_tilt_double',
      tiltDeg: 15,
      tableAreaM2: 40,
      deadWeightKN: 5.0,
      numAnchors: 4,
      anchorPulloutCapacityKN: 4.5,
      heightAboveGroundM: 10,
      terrainCategory: 2,
    });

    expect(res.currentWindSpeedMs).toBe(15);
    // 10 m in terrain category 2 is the IS 875 reference condition: k2 = 1, so Vz = Vb.
    expect(res.designWindSpeedVzMs).toBeCloseTo(15, 6);
    expect(res.designPressurePzPa).toBeCloseTo(0.6 * 15 * 15, 6);
    // k2 lifts Vz above Vb once the array sits higher up.
    const highRes = calculateThunderstormUplift({
      basicWindSpeedMs: 15, rainfallRateMmHr: 30, structureType: 'fixed_tilt_double',
      tiltDeg: 15, tableAreaM2: 40, deadWeightKN: 5.0, numAnchors: 4,
      anchorPulloutCapacityKN: 4.5, heightAboveGroundM: 30, terrainCategory: 2,
    });
    expect(highRes.designWindSpeedVzMs).toBeCloseTo(15 * 1.12, 6);
    expect(res.totalHoldDownResistanceKN).toBeCloseTo(0.9 * 5.0 + 4 * 4.5, 6);
    expect(res.status).toBe('SAFE');
    expect(res.detachmentProgress).toBe(0);
  });

  it('applies the IS 800 C3 uplift combination: 0.9*DL + anchors vs 1.5*WL', () => {
    const res = calculateThunderstormUplift({
      basicWindSpeedMs: 30,
      rainfallRateMmHr: 0,
      structureType: 'fixed_tilt_double',
      tiltDeg: 20,
      tableAreaM2: 40,
      deadWeightKN: 5.0,
      numAnchors: 4,
      anchorPulloutCapacityKN: 4.5,
      heightAboveGroundM: 10,
      terrainCategory: 2,
    });

    // Resistance side is factored dead load + anchors only.
    expect(res.factoredDeadLoadKN).toBeCloseTo(4.5, 6);
    expect(res.totalHoldDownResistanceKN).toBeCloseTo(0.9 * 5.0 + 4 * 4.5, 6);

    // Demand side: suction is normal to the plane, only cos(tilt) of it is vertical,
    // and the wind term carries the 1.5 load factor.
    expect(res.verticalUpliftKN).toBeCloseTo(res.upliftForceKN * Math.cos((20 * Math.PI) / 180), 6);
    expect(res.designUpliftKN).toBeCloseTo(1.5 * res.verticalUpliftKN, 6);
    expect(res.safetyFactorUplift).toBeCloseTo(res.totalHoldDownResistanceKN / res.designUpliftKN, 6);
  });

  it('does not add the cyclonic k4 importance factor unless the site is cyclone-prone', () => {
    const base = {
      basicWindSpeedMs: 25,
      rainfallRateMmHr: 0,
      structureType: 'fixed_tilt_double',
      tiltDeg: 15,
      tableAreaM2: 40,
      deadWeightKN: 5.0,
      numAnchors: 4,
      anchorPulloutCapacityKN: 4.5,
      heightAboveGroundM: 10,
      terrainCategory: 2 as const,
    };

    // Vb is already a 3-sec gust, so the default chain must not inflate it.
    const inland = calculateThunderstormUplift(base);
    expect(inland.designWindSpeedVzMs).toBeCloseTo(25 * 1.0 * 1.0 * 1.0 * 1.0, 6);

    const coastal = calculateThunderstormUplift({ ...base, cycloneImportanceK4: 1.15 });
    expect(coastal.designWindSpeedVzMs).toBeCloseTo(25 * 1.15, 6);
    expect(coastal.criticalWindSpeedMs).toBeLessThan(inland.criticalWindSpeedMs);
  });

  it('calculates CRITICAL_DETACHED status when wind speed exceeds critical lift-off threshold V_crit', () => {
    const base = {
      rainfallRateMmHr: 0,
      structureType: 'fixed_tilt_double',
      tiltDeg: 20,
      tableAreaM2: 50,
      deadWeightKN: 3.0,
      numAnchors: 4,
      anchorPulloutCapacityKN: 3.0,
      heightAboveGroundM: 10,
      terrainCategory: 2 as const,
    };

    const safeRes = calculateThunderstormUplift({ ...base, basicWindSpeedMs: 10 });
    const vCrit = safeRes.criticalWindSpeedMs;
    expect(vCrit).toBeGreaterThan(10);
    expect(safeRes.status).toBe('SAFE');

    const detachedRes = calculateThunderstormUplift({ ...base, basicWindSpeedMs: vCrit + 10 });
    expect(detachedRes.status).toBe('CRITICAL_DETACHED');
    expect(detachedRes.safetyFactorUplift).toBeLessThan(1.0);
    expect(detachedRes.remainingCapacityKN).toBeLessThan(0);
    expect(detachedRes.detachmentProgress).toBeGreaterThan(0);
    expect(detachedRes.statusMessage).toContain('CRITICAL');

    // V_crit is exactly where the C3 check breaks even.
    const atCrit = calculateThunderstormUplift({ ...base, basicWindSpeedMs: vCrit });
    expect(atCrit.safetyFactorUplift).toBeCloseTo(1.0, 6);
  });

  it('never counts rain runoff as uplift ballast — V_crit is rain-independent', () => {
    const base = {
      basicWindSpeedMs: 20,
      structureType: 'flush_roof',
      tiltDeg: 10,
      tableAreaM2: 30,
      deadWeightKN: 4.0,
      numAnchors: 4,
      anchorPulloutCapacityKN: 5.0,
      heightAboveGroundM: 10,
      terrainCategory: 2 as const,
    };

    const dry = calculateThunderstormUplift({ ...base, rainfallRateMmHr: 0 });
    const cloudburst = calculateThunderstormUplift({ ...base, rainfallRateMmHr: 200 });

    expect(cloudburst.rainWaterLoadKN).toBeGreaterThan(0);
    expect(cloudburst.totalHoldDownResistanceKN).toBeCloseTo(dry.totalHoldDownResistanceKN, 6);
    expect(cloudburst.criticalWindSpeedMs).toBeCloseTo(dry.criticalWindSpeedMs, 6);
  });

  it('models rain as a sub-millimetre runoff film on a tilted plane, not ponding', () => {
    // Nusselt falling-film: ~0.3 mm at cloudburst intensity on a 15 deg / 2 m module.
    expect(runoffFilmDepthMm(100, 15, 2)).toBeGreaterThan(0.1);
    expect(runoffFilmDepthMm(100, 15, 2)).toBeLessThan(0.5);
    expect(runoffFilmDepthMm(0, 15, 2)).toBe(0);

    // Steeper sheds faster -> thinner film; heavier rain -> thicker, but weakly (x^1/3).
    expect(runoffFilmDepthMm(100, 30, 2)).toBeLessThan(runoffFilmDepthMm(100, 5, 2));
    expect(runoffFilmDepthMm(200, 15, 2)).toBeGreaterThan(runoffFilmDepthMm(50, 15, 2));
    expect(runoffFilmDepthMm(200, 15, 2)).toBeLessThan(2 * runoffFilmDepthMm(50, 15, 2));

    // Near-flat is floored, not divergent.
    expect(runoffFilmDepthMm(200, 0, 4)).toBeLessThanOrEqual(5);

    // The resulting weight is negligible next to module dead load (~11 kg/m2).
    const res = calculateThunderstormUplift({
      basicWindSpeedMs: 20, rainfallRateMmHr: 100,
      structureType: 'fixed_tilt_double', tiltDeg: 15, tableAreaM2: 44,
      deadWeightKN: 5.0, numAnchors: 8, anchorPulloutCapacityKN: 4.5,
      heightAboveGroundM: 10, terrainCategory: 2, panelSlopeLengthM: 4,
    });
    expect(res.rainWaterLoadKN).toBeLessThan(0.1 * res.factoredDeadLoadKN);
  });
});
