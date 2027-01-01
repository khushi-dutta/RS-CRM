import { describe, it, expect } from 'vitest';
import { generateMonthlySunPaths, getAllSampledSunPositions } from '../SunPathEngine';
import { calculateSolarPosition, estimateTimezoneOffsetMinutes } from '../../../../utils/solar-calculations';

// These tests guard the sun-engine UNIFICATION (#8): the SunPathEngine (which
// feeds the shading heatmap + 3D arcs) must use the SAME canonical SunCalc
// engine as the Sun-Path panel, so the two can never disagree.

const DELHI = { lat: 28.6, lng: 77.2 };

describe('SunPathEngine — uses the canonical SunCalc engine (Fix #8)', () => {
  it('a sampled position matches calculateSolarPosition for the same instant', () => {
    const paths = generateMonthlySunPaths(DELHI.lat, DELHI.lng);
    const june = paths[5];
    expect(june.hours.length).toBeGreaterThan(0);

    const tz = estimateTimezoneOffsetMinutes(DELHI.lng);
    for (const h of june.hours) {
      const hourInt = Math.floor(h.hour);
      const minute = Math.round((h.hour - hourInt) * 60);
      const ref = calculateSolarPosition(DELHI.lat, DELHI.lng, 15, 6, hourInt, minute, tz, 2023);
      // Identical engine ⇒ identical numbers (allow float epsilon).
      expect(h.position.elevation).toBeCloseTo(ref.elevation, 6);
      expect(h.position.azimuth).toBeCloseTo(ref.azimuth, 6);
    }
  });

  it('Delhi June peak sun is high and roughly due south at solar noon', () => {
    const june = generateMonthlySunPaths(DELHI.lat, DELHI.lng)[5];
    const peak = june.hours.reduce((a, b) => (b.position.elevation > a.position.elevation ? b : a));
    expect(peak.position.elevation).toBeGreaterThan(80);     // near-overhead in summer
    expect(peak.position.azimuth).toBeGreaterThan(150);
    expect(peak.position.azimuth).toBeLessThan(210);          // south-ish
  });

  it('summer noon sun is higher than winter noon sun', () => {
    const paths = generateMonthlySunPaths(DELHI.lat, DELHI.lng);
    const peak = (m: number) =>
      paths[m].hours.reduce((a, b) => (b.position.elevation > a.position.elevation ? b : a)).position.elevation;
    expect(peak(5)).toBeGreaterThan(peak(11)); // June > December
  });

  it('every sampled position is above the horizon with a positive energy weight', () => {
    const all = getAllSampledSunPositions(DELHI.lat, DELHI.lng);
    expect(all.length).toBeGreaterThan(0);
    expect(all.every(p => p.position.elevation > 0)).toBe(true);
    expect(all.every(p => p.weight >= 0)).toBe(true);
  });

  it('weight splits into beam + diffuse components', () => {
    const all = getAllSampledSunPositions(DELHI.lat, DELHI.lng);
    expect(all.every(p => p.beamWeight >= 0 && p.diffuseWeight >= 0)).toBe(true);
    expect(all.every(p => Math.abs(p.weight - (p.beamWeight + p.diffuseWeight)) < 1e-6)).toBe(true);
    // Clear-sky model is beam-dominant.
    expect(all.every(p => p.beamWeight > p.diffuseWeight)).toBe(true);
  });
});
