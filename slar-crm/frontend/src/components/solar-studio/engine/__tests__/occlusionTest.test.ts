import { describe, expect, it } from 'vitest';
import { buildModuleQuad, createOcclusionTest, isOccluded, type Occluder, type Ray } from '../shadingGeometry';

// Repeatable random numbers
let seed = 7;
const random = (low: number, high: number) => {
  seed = (seed * 16807) % 2147483647;
  return low + (seed / 2147483647) * (high - low);
};

const box = (x: number, y: number, w: number, baseZ: number, topZ: number): Occluder => ({
  kind: 'prism', baseZ, topZ,
  polygon: [{ x, y }, { x: x + w, y }, { x: x + w, y: y + w }, { x, y: y + w }],
  aabb: { minX: x, maxX: x + w, minY: y, maxY: y + w, minZ: baseZ, maxZ: topZ },
});

function site(): Occluder[] {
  const panels = Array.from({ length: 150 }, (_, i) => buildModuleQuad({
    id: `m${i}`, cx: (i % 15) * 1.2 - 9, cy: Math.floor(i / 15) * 3 - 15, cz: 3.4,
    slopeDimM: 2, widthDimM: 1.1, tiltDeg: random(0, 35), azimuthDeg: random(0, 360),
  }));
  const buildings = Array.from({ length: 5 }, () => box(random(-40, 40), random(-40, 40), random(1, 8), 0, random(3, 15)));
  const trees = Array.from({ length: 5 }, (): Occluder => {
    const cx = random(-40, 40), cy = random(-40, 40), radius = random(0.5, 3), height = random(3, 10);
    return {
      kind: 'cylinder', cx, cy, radius, baseZ: 0, height,
      aabb: { minX: cx - radius, maxX: cx + radius, minY: cy - radius, maxY: cy + radius, minZ: 0, maxZ: height },
    };
  });
  return [...panels, ...buildings, ...trees];
}

describe('createOcclusionTest', () => {
  it('gives the same answer as looking at everything', () => {
    let hits = 0;
    for (let s = 0; s < 4; s++) {
      const occluders = site();
      const test = createOcclusionTest(occluders);
      for (let i = 0; i < 5000; i++) {
        const azimuth = random(0, 2 * Math.PI), elevation = random(0, Math.PI / 2);
        const ray: Ray = {
          origin: { x: random(-60, 60), y: random(-60, 60), z: random(0, 5) },
          direction: { x: Math.cos(elevation) * Math.sin(azimuth), y: Math.cos(elevation) * Math.cos(azimuth), z: Math.sin(elevation) },
        };
        const own = `m${i % 150}`;
        const expected = isOccluded(ray, occluders, own);
        if (expected) hits += 1;
        expect(test(ray, own)).toBe(expected);
      }
    }
    expect(hits).toBeGreaterThan(1000); // both answers came up often
  });

  it('handles rays along an axis, straight up, and an empty site', () => {
    const occluders = [box(5, -1, 2, 0, 10)];
    const test = createOcclusionTest(occluders);
    const from = (x: number, y: number, z: number, dx: number, dy: number, dz: number): Ray => ({
      origin: { x, y, z }, direction: { x: dx, y: dy, z: dz },
    });
    expect(test(from(0, 0, 1, 1, 0, 0))).toBe(true);
    expect(test(from(0, 0, 1, -1, 0, 0))).toBe(false);
    expect(test(from(6, -5, 1, 0, 1, 0))).toBe(true);
    expect(test(from(6, 0, -1, 0, 0, 1))).toBe(true);
    expect(test(from(0, 0, 1, 0, 0, 1))).toBe(false);
    expect(createOcclusionTest([])(from(0, 0, 1, 1, 0, 0))).toBe(false);
  });
});
