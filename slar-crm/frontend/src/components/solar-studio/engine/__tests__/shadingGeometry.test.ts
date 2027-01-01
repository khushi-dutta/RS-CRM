import { describe, it, expect } from 'vitest';
import {
  pointInPolygon2D,
  rayIntersectsPrism,
  rayIntersectsCylinder,
  rayIntersectsQuad,
  rayHitsAABB3,
  isOccluded,
  combineAccess,
  buildModuleQuad,
  buildObstructionOccluders,
  type Ray,
  type Occluder,
} from '../shadingGeometry';

const up: Ray = { origin: { x: 0, y: 0, z: 0 }, direction: { x: 0, y: 0, z: 1 } };

describe('pointInPolygon2D', () => {
  const sq = [{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 2, y: 2 }, { x: 0, y: 2 }];
  it('detects inside vs outside', () => {
    expect(pointInPolygon2D({ x: 1, y: 1 }, sq)).toBe(true);
    expect(pointInPolygon2D({ x: 3, y: 1 }, sq)).toBe(false);
  });
});

describe('rayIntersectsPrism — TRUE footprint, not bounding box (Fix #1)', () => {
  // Diamond (rotated square): AABB is [0,2]×[0,2] but the corners are empty.
  const diamond = [{ x: 1, y: 0 }, { x: 2, y: 1 }, { x: 1, y: 2 }, { x: 0, y: 1 }];
  const prism = { polygon: diamond, baseZ: 0, topZ: 5 };
  const aabb = { minX: 0, maxX: 2, minY: 0, maxY: 2, minZ: 0, maxZ: 5 };

  it('a vertical ray through the diamond centre is blocked', () => {
    const r: Ray = { origin: { x: 1, y: 1, z: -1 }, direction: { x: 0, y: 0, z: 1 } };
    expect(rayIntersectsPrism(r, prism)).toBe(true);
  });

  it('a vertical ray through an empty AABB corner is NOT blocked (the old bug)', () => {
    const r: Ray = { origin: { x: 0.15, y: 0.15, z: -1 }, direction: { x: 0, y: 0, z: 1 } };
    // The bounding box WOULD report a hit here…
    expect(rayHitsAABB3(r, aabb)).toBe(true);
    // …but the true polygon prism correctly misses.
    expect(rayIntersectsPrism(r, prism)).toBe(false);
  });

  it('a ray below the slab pointing away is not blocked', () => {
    const r: Ray = { origin: { x: 1, y: 1, z: -1 }, direction: { x: 0, y: 0, z: -1 } };
    expect(rayIntersectsPrism(r, prism)).toBe(false);
  });
});

describe('rayIntersectsCylinder', () => {
  const cyl = { cx: 0, cy: 0, radius: 1, baseZ: 0, height: 4 };
  it('vertical ray inside radius and rising into the body hits', () => {
    expect(rayIntersectsCylinder({ origin: { x: 0, y: 0, z: -1 }, direction: { x: 0, y: 0, z: 1 } }, cyl)).toBe(true);
  });
  it('ray outside the radius misses', () => {
    expect(rayIntersectsCylinder({ origin: { x: 5, y: 0, z: 1 }, direction: { x: 0, y: 0, z: 1 } }, cyl)).toBe(false);
  });
});

describe('rayIntersectsQuad + module self-shading (Fix #2)', () => {
  // South-facing module, 30° tilt, centre 2 m up.
  const quad = buildModuleQuad({
    id: 'A', cx: 0, cy: 0, cz: 2, slopeDimM: 2, widthDimM: 1, tiltDeg: 30, azimuthDeg: 180,
  });

  it('builds a tilted quad whose high edge is to the north and higher up', () => {
    const highest = quad.corners.reduce((a, b) => (b.z > a.z ? b : a));
    expect(highest.y).toBeLessThan(0);      // north = −y in this frame
    expect(quad.aabb.maxZ).toBeGreaterThan(quad.aabb.minZ);
  });

  it('a ray from below the module is blocked by the module plane', () => {
    expect(rayIntersectsQuad(up, quad)).toBe(true);
  });

  it('isOccluded excludes a module from shading itself', () => {
    const occ: Occluder[] = [quad];
    expect(isOccluded(up, occ, 'A')).toBe(false); // own quad excluded
    expect(isOccluded(up, occ, 'B')).toBe(true);  // a different module IS shaded
  });
});

describe('combineAccess — beam blocked, diffuse partially available (shading realism)', () => {
  // 90 units of beam, 10 of diffuse across the sampled sun path.
  const totalBeam = 90, totalDiffuse = 10;

  it('fully unshaded → 100%', () => {
    expect(combineAccess(totalBeam, totalBeam, totalDiffuse, 1)).toBeCloseTo(1, 6);
  });

  it('all beam blocked still keeps the diffuse (NOT zero) — the key fix', () => {
    // Old binary model → 0. New model → diffuse fraction = 10/100 = 0.10.
    expect(combineAccess(0, totalBeam, totalDiffuse, 1)).toBeCloseTo(0.10, 6);
  });

  it('sky-view factor scales the diffuse that survives', () => {
    expect(combineAccess(0, totalBeam, totalDiffuse, 0.5)).toBeCloseTo(0.05, 6);
    expect(combineAccess(0, totalBeam, totalDiffuse, 0)).toBeCloseTo(0, 6);
  });

  it('partial beam loss lands between the bounds', () => {
    const half = combineAccess(45, totalBeam, totalDiffuse, 1); // (45 + 10)/100
    expect(half).toBeCloseTo(0.55, 6);
  });

  it('lowering the sky-view factor lowers access for the same shading', () => {
    const open = combineAccess(45, totalBeam, totalDiffuse, 1);
    const urban = combineAccess(45, totalBeam, totalDiffuse, 0.8);
    expect(urban).toBeLessThan(open);
  });

  it('degenerate (no irradiance) returns 1', () => {
    expect(combineAccess(0, 0, 0, 1)).toBe(1);
  });
});

describe('buildObstructionOccluders', () => {
  it('turns a rectangular obstruction into a true-polygon prism', () => {
    const occ = buildObstructionOccluders(
      [{ type: 'rectangle', height: 3, vertices: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }] } as any],
      10, // pxPerMeter
    );
    expect(occ).toHaveLength(1);
    expect(occ[0].kind).toBe('prism');
    if (occ[0].kind === 'prism') {
      expect(occ[0].polygon).toHaveLength(4);
      expect(occ[0].topZ).toBe(3);
    }
  });

  it('turns a tree into a cylinder occluder', () => {
    const occ = buildObstructionOccluders(
      [{ type: 'tree', trunkHeight: 3, crownHeight: 4, crownRadius: 2, center: { x: 50, y: 50 } } as any],
      10,
    );
    expect(occ[0].kind).toBe('cylinder');
    if (occ[0].kind === 'cylinder') expect(occ[0].height).toBe(7);
  });
});
