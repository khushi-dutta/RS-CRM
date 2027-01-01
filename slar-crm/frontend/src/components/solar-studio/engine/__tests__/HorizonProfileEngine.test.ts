import { describe, expect, it } from 'vitest';
import { calculateHorizonProfile } from '../HorizonProfileEngine';
import { TerrainSurface } from '../TerrainSurface';

describe('HorizonProfileEngine', () => {
  it('returns flat horizon (0°) for a flat terrain or no obstacles', () => {
    const res = calculateHorizonProfile({
      observerX: 0,
      observerZ: 0,
      binCount: 36,
    });
    expect(res.azimuthsDeg).toHaveLength(36);
    expect(res.maxHorizonDeg).toBe(0);
    expect(res.averageHorizonDeg).toBe(0);
    expect(res.skyDomeBlockedPct).toBe(0);
  });

  it('detects horizon elevation from sloping DEM', () => {
    // Create samples where North (z > 0) rises steeply
    const samples = [
      { x: 0, z: 0, elevation: 10 },
      { x: 100, z: 0, elevation: 10 },
      { x: -100, z: 0, elevation: 10 },
      { x: 0, z: 100, elevation: 60 }, // 50m rise over 100m ~ 26.5 deg
      { x: 100, z: 100, elevation: 60 },
      { x: -100, z: 100, elevation: 60 },
    ];
    const terrain = new TerrainSurface(samples);
    const res = calculateHorizonProfile({
      observerX: 0,
      observerZ: 0,
      observerHeightM: 0,
      terrain,
      binCount: 36,
      maxRayDistanceM: 150,
      rayStepM: 10,
    });

    // North is azimuth 0
    expect(res.horizonElevationsDeg[0]).toBeGreaterThan(20);
    expect(res.maxHorizonDeg).toBeGreaterThan(20);
    expect(res.maxHorizonAzimuthDeg).toBe(0);
  });

  it('detects discrete obstacle height and azimuth', () => {
    const res = calculateHorizonProfile({
      observerX: 0,
      observerZ: 0,
      observerHeightM: 1.5,
      binCount: 36,
      obstacles: [
        {
          x: 50, // East (azimuth ~ 90 deg)
          z: 0,
          baseElevationM: 0,
          heightM: 26.5, // 25m above observer over 50m dist ~ 26.5 deg
          widthX: 10,
          lengthZ: 20,
        },
      ],
    });

    // Azimuth 90 is index 9 for 36 bins
    expect(res.maxHorizonDeg).toBeGreaterThan(20);
    expect(res.maxHorizonAzimuthDeg).toBeCloseTo(90, -1);
  });
});
