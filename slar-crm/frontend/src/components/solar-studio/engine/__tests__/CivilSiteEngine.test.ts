import { describe, expect, it } from 'vitest';
import { calculateCivilSite } from '../CivilSiteEngine';

describe('CivilSiteEngine', () => {
  it('sizes drains and computes fencing / road layout requirements', () => {
    const config = {
      rainfallIntensityMmHr: 50,
      roadWidthM: 4.0,
      fenceHeightM: 2.0,
      controlRoomX: 10,
      controlRoomY: 10,
      controlRoomWidth: 6,
      controlRoomLength: 8,
    };

    const res = calculateCivilSite(config, 2500, 200, 4);

    expect(res.peakRunoffFlowM3s).toBeCloseTo(0.02, 2); // 0.54 * 50 * 0.25ha / 360
    expect(res.drainCapacityM3s).toBeGreaterThan(res.peakRunoffFlowM3s);
    expect(res.isDrainAdequate).toBe(true);
    expect(res.calculatedRoadLengthM).toBe(184); // 200 - 4*4
    expect(res.calculatedFenceLengthM).toBe(200);
    expect(res.controlRoomFoundationAreaM2).toBe(48); // 6x8
  });
});
