import { describe, it, expect } from 'vitest';
import { isPointShaded, getSunPosition, getDayOfYear } from '../shadow-engine';
import type { Obstruction3D, SunPosition } from '../shadow-engine';

// Coordinate convention used by isPointShaded:
//   x = east, y = up, z = south.  Azimuth 0=N, 90=E, 180=S, 270=W.

function tallBox(centerX: number, centerZ: number, size = 1, height = 10): Obstruction3D {
  return {
    basePolygon: [
      { x: centerX - size, y: centerZ - size },
      { x: centerX + size, y: centerZ - size },
      { x: centerX + size, y: centerZ + size },
      { x: centerX - size, y: centerZ + size },
    ],
    heightM: height,
  };
}

describe('isPointShaded — sun direction (Fix #1: east axis sign)', () => {
  // Sun low in the EAST (azimuth 90, low elevation). The sun vector must point
  // toward +x (east), so an obstruction to the EAST of the point blocks it and
  // one to the WEST does not. The old code flipped the east sign, mirroring this.
  const sunInEast: SunPosition = { elevation: 15, azimuth: 90, isAboveHorizon: true };
  const point = { x: 0, y: 1, z: 0 };

  it('an obstruction to the EAST shades a point when the sun is in the east', () => {
    const obsEast = tallBox(8, 0); // +x = east
    expect(isPointShaded({ point, obstructions: [obsEast], sunPosition: sunInEast })).toBe(true);
  });

  it('an obstruction to the WEST does NOT shade when the sun is in the east', () => {
    const obsWest = tallBox(-8, 0); // -x = west
    expect(isPointShaded({ point, obstructions: [obsWest], sunPosition: sunInEast })).toBe(false);
  });

  it('mirrors correctly for an afternoon western sun', () => {
    const sunInWest: SunPosition = { elevation: 15, azimuth: 270, isAboveHorizon: true };
    const obsWest = tallBox(-8, 0);
    const obsEast = tallBox(8, 0);
    expect(isPointShaded({ point, obstructions: [obsWest], sunPosition: sunInWest })).toBe(true);
    expect(isPointShaded({ point, obstructions: [obsEast], sunPosition: sunInWest })).toBe(false);
  });

  it('night (sun below horizon) reports shaded', () => {
    const night: SunPosition = { elevation: -10, azimuth: 90, isAboveHorizon: false };
    expect(isPointShaded({ point, obstructions: [], sunPosition: night })).toBe(true);
  });
});

describe('getSunPosition — basic plausibility', () => {
  it('sun is up around local noon and high in summer for Delhi', () => {
    const date = new Date(2023, 5, 21); // 21 Jun
    const pos = getSunPosition({ date, lat: 28.6, lng: 77.2, timezone: 5.5, clockHour: 12 });
    expect(pos.isAboveHorizon).toBe(true);
    expect(pos.elevation).toBeGreaterThan(70);
  });

  it('sun is below horizon at midnight', () => {
    const date = new Date(2023, 5, 21);
    const pos = getSunPosition({ date, lat: 28.6, lng: 77.2, timezone: 5.5, clockHour: 0 });
    expect(pos.isAboveHorizon).toBe(false);
  });

  it('getDayOfYear is 1 on Jan 1', () => {
    expect(getDayOfYear(new Date(2023, 0, 1))).toBe(1);
  });
});
