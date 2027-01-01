// =============================================================================
// Measured AC cable routing tests
// =============================================================================

import { describe, it, expect } from 'vitest';
import { calculateAcCableRoute3D } from '../WireRoutingEngine';

const PX = 25;

const ROOF: any = {
  id: 'roof1',
  baseHeight: 3, height: 0.5,
  vertices: [ // 20m × 10m building
    { x: 0, y: 0 }, { x: 20 * PX, y: 0 },
    { x: 20 * PX, y: 10 * PX }, { x: 0, y: 10 * PX },
  ],
};

describe('calculateAcCableRoute3D', () => {
  it('measures wall run + vertical drop for a rooftop inverter', () => {
    // Inverter 4m from the nearest (top) wall, roof elevation 3.7m
    const store = {
      pxPerMeter: PX,
      roofs: [ROOF],
      inverters: [{ id: 'inv1', x: 10 * PX, y: 4 * PX, quantity: 1, strings: [] }],
    };
    const route = calculateAcCableRoute3D(store);
    // (4·1.1 horizontal + 3.7 drop + 6 meter room) × 1.15 ≈ 16.2m
    expect(route.perInverterM[0]).toBeCloseTo((4 * 1.1 + 3.7 + 6) * 1.15, 0);
    expect(route.totalM).toBe(route.perInverterM[0]);
  });

  it('an inverter near the wall needs less cable than one in the middle', () => {
    const mk = (x: number, y: number) => calculateAcCableRoute3D({
      pxPerMeter: PX, roofs: [ROOF],
      inverters: [{ id: 'i', x, y, quantity: 1, strings: [] }],
    }).totalM;
    expect(mk(10 * PX, 1 * PX)).toBeLessThan(mk(10 * PX, 5 * PX));
  });

  it('ground-mounted inverters get a short trench tail, no roof drop', () => {
    const store = {
      pxPerMeter: PX, roofs: [ROOF],
      inverters: [{ id: 'inv1', x: 40 * PX, y: 40 * PX, quantity: 1, strings: [] }], // outside roof
    };
    const route = calculateAcCableRoute3D(store);
    // (3·1.1 + 0.1 ground + 6) × 1.15 ≈ 10.9m
    expect(route.totalM).toBeLessThan(12);
    expect(route.totalM).toBeGreaterThan(9);
  });

  it('sums across multiple inverters and returns 0 for none', () => {
    const store = {
      pxPerMeter: PX, roofs: [ROOF],
      inverters: [
        { id: 'a', x: 10 * PX, y: 2 * PX, quantity: 1, strings: [] },
        { id: 'b', x: 15 * PX, y: 8 * PX, quantity: 1, strings: [] },
      ],
    };
    const route = calculateAcCableRoute3D(store);
    expect(route.perInverterM.length).toBe(2);
    expect(route.totalM).toBeCloseTo(route.perInverterM[0] + route.perInverterM[1], 1);
    expect(calculateAcCableRoute3D({ pxPerMeter: PX, roofs: [], inverters: [] }).totalM).toBe(0);
  });
});
