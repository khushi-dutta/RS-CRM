// =============================================================================
// DEM / TIN terrain surface tests
// =============================================================================

import { describe, it, expect } from 'vitest';
import { TerrainSurface, parseElevationCsv } from '../TerrainSurface';
import { computePileSchedule } from '../TerrainModel';

describe('TerrainSurface interpolation', () => {
  // A tilted plane z-elevation = 100 + 0.1·x (rises 0.1m per m east) sampled on
  // a 4-corner + centre grid over a 10×10 m patch.
  const planePts = [
    { x: 0, z: 0, elevation: 100 }, { x: 10, z: 0, elevation: 101 },
    { x: 0, z: 10, elevation: 100 }, { x: 10, z: 10, elevation: 101 },
    { x: 5, z: 5, elevation: 100.5 },
  ];
  const surf = new TerrainSurface(planePts);

  it('builds a triangulation from the samples', () => {
    expect(surf.sampleCount).toBe(5);
    expect(surf.triangleCount).toBeGreaterThanOrEqual(4);
  });

  it('reproduces exact elevations at the sample points', () => {
    for (const p of planePts) {
      expect(surf.elevationAt(p.x, p.z)).toBeCloseTo(p.elevation, 6);
    }
  });

  it('interpolates linearly inside the surface', () => {
    // On the plane, elevation at (2.5, 5) should be 100 + 0.1·2.5 = 100.25.
    expect(surf.elevationAt(2.5, 5)).toBeCloseTo(100.25, 3);
    expect(surf.elevationAt(7.5, 2)).toBeCloseTo(100.75, 3);
  });

  it('extrapolates outside the hull via inverse-distance weighting', () => {
    const e = surf.elevationAt(-5, 5);
    expect(Number.isFinite(e)).toBe(true);
    expect(e).toBeGreaterThan(99);
    expect(e).toBeLessThan(101);
  });

  it('reports elevation stats', () => {
    const s = surf.stats();
    expect(s.minElev).toBe(100);
    expect(s.maxElev).toBe(101);
    expect(s.reliefM).toBeCloseTo(1, 6);
  });

  it('handles a real non-planar surface (a bump) monotonically near the peak', () => {
    const bump = new TerrainSurface([
      { x: 0, z: 0, elevation: 0 }, { x: 10, z: 0, elevation: 0 },
      { x: 0, z: 10, elevation: 0 }, { x: 10, z: 10, elevation: 0 },
      { x: 5, z: 5, elevation: 3 }, // central peak
    ]);
    const peak = bump.elevationAt(5, 5);
    const flank = bump.elevationAt(2.5, 2.5);
    const corner = bump.elevationAt(0.5, 0.5);
    expect(peak).toBeCloseTo(3, 6);
    expect(flank).toBeGreaterThan(corner);
    expect(flank).toBeLessThan(peak);
  });

  it('degrades gracefully with fewer than 3 points', () => {
    const two = new TerrainSurface([{ x: 0, z: 0, elevation: 10 }, { x: 10, z: 0, elevation: 20 }]);
    expect(two.triangleCount).toBe(0);
    expect(Number.isFinite(two.elevationAt(5, 0))).toBe(true);
    const empty = new TerrainSurface([]);
    expect(empty.elevationAt(1, 1)).toBe(0);
  });
});

describe('parseElevationCsv', () => {
  it('parses a headered CSV (X,Y,Elevation)', () => {
    const csv = 'X,Y,Elevation\n0,0,100\n10,0,101.5\n0,10,100\n10,10,101.5';
    const pts = parseElevationCsv(csv);
    expect(pts.length).toBe(4);
    expect(pts[1]).toEqual({ x: 10, z: 0, elevation: 101.5 });
  });

  it('parses headerless positional CSV', () => {
    const pts = parseElevationCsv('0,0,50\n5,5,52\n10,0,51');
    expect(pts.length).toBe(3);
    expect(pts[1]).toEqual({ x: 5, z: 5, elevation: 52 });
  });

  it('recognises Easting/Northing/Height headers and skips junk rows', () => {
    const csv = 'Easting,Northing,Height\n100,200,15\nbad,row,here\n110,210,16';
    const pts = parseElevationCsv(csv);
    expect(pts.length).toBe(2);
    expect(pts[0]).toEqual({ x: 100, z: 200, elevation: 15 });
  });
});

describe('pile schedule with a real DEM sampler', () => {
  it('uses the surface sampler instead of the planar slope when provided', () => {
    const surf = new TerrainSurface([
      { x: -10, z: 0, elevation: 2 }, { x: 10, z: 0, elevation: 0 },
      { x: 0, z: 10, elevation: 1 }, { x: 0, z: -10, elevation: 1 },
    ]);
    const positions = [{ x: -8, z: 0 }, { x: 0, z: 0 }, { x: 8, z: 0 }];
    const r = computePileSchedule({
      positions, originX: 0, originZ: 0,
      terrain: { slopePercent: 0, slopeAzimuthDeg: 0 }, // planar would be flat
      minRevealM: 0.8, embedmentM: 1.5,
      sampleElevation: (x, z) => surf.elevationAt(x, z),
    });
    // Surface falls west→east, so the western pile sits on higher ground and is
    // the shortest; relief must be non-zero (planar model would give zero).
    expect(r.groundReliefM).toBeGreaterThan(0);
    expect(r.pileLengths[0]).toBeLessThan(r.pileLengths[2]);
  });
});
