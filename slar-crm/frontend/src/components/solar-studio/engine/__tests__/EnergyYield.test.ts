import { describe, it, expect } from 'vitest';
import {
  calculateEnergyYield,
  monthlyPoaIrradiation,
  extraterrestrialDaily,
  bifacialGainFraction,
  horizonElevationAt,
  indiaMonthlySoilingLossPct,
  calculateTrackerRotation,
} from '../EnergyYield';

describe('extraterrestrialDaily', () => {
  it('is positive and larger in summer than winter in the N hemisphere', () => {
    const summer = extraterrestrialDaily(28.6, 172); // ~21 Jun
    const winter = extraterrestrialDaily(28.6, 355); // ~21 Dec
    expect(summer).toBeGreaterThan(0);
    expect(summer).toBeGreaterThan(winter);
  });
});

describe('monthlyPoaIrradiation — flat surface recovers GHI', () => {
  it('flat (tilt 0) POA ≈ GHI = Kt × H0 on the representative day', () => {
    const lat = 20;
    const kt = 0.6;
    const clearness = new Array(12).fill(kt);
    const poa = monthlyPoaIrradiation(lat, 0, 180, clearness, 0.2);
    // June (index 5), representative day-of-year 162.
    const h0 = extraterrestrialDaily(lat, 162);
    const ghiDaily = kt * h0;
    const poaDailyJune = poa[5] / 30; // June has 30 days
    // Flat-plane POA should be within a few % of GHI (small numerical/diffuse drift).
    expect(poaDailyJune).toBeGreaterThan(ghiDaily * 0.9);
    expect(poaDailyJune).toBeLessThan(ghiDaily * 1.1);
  });
});

describe('calculateEnergyYield — hemisphere-aware default azimuth (Fix #3 lower-impact)', () => {
  it('northern site default (south-facing) outperforms a north-facing array', () => {
    const common = { panelCount: 10, moduleWattage: 400, latitude: 28.6, tiltDeg: 28 };
    const south = calculateEnergyYield({ ...common }); // default azimuth → 180
    const north = calculateEnergyYield({ ...common, azimuthDeg: 0 });
    expect(south.annualKwh).toBeGreaterThan(north.annualKwh);
  });

  it('southern-hemisphere default faces north and does NOT collapse', () => {
    const common = { panelCount: 10, moduleWattage: 400, latitude: -33.9, tiltDeg: 34 };
    const def = calculateEnergyYield({ ...common });          // default azimuth → 0 (north)
    const wrongSouth = calculateEnergyYield({ ...common, azimuthDeg: 180 });
    // The equator-facing default must beat the (previously hardcoded) south default.
    expect(def.annualKwh).toBeGreaterThan(wrongSouth.annualKwh);
  });
});

describe('calculateEnergyYield — basic sanity', () => {
  it('scales roughly linearly with panel count', () => {
    const a = calculateEnergyYield({ panelCount: 10, moduleWattage: 400 });
    const b = calculateEnergyYield({ panelCount: 20, moduleWattage: 400 });
    expect(b.annualKwh).toBeGreaterThan(a.annualKwh * 1.8);
    expect(b.annualKwh).toBeLessThan(a.annualKwh * 2.2);
  });

  it('specific yield for Delhi lands in a plausible 1200–1800 kWh/kWp band', () => {
    const r = calculateEnergyYield({ panelCount: 10, moduleWattage: 400, latitude: 28.6 });
    expect(r.specificYield).toBeGreaterThan(1200);
    expect(r.specificYield).toBeLessThan(1900);
  });

  it('shading factor reduces output proportionally', () => {
    const full = calculateEnergyYield({ panelCount: 10, moduleWattage: 400, shadingFactor: 1 });
    const half = calculateEnergyYield({ panelCount: 10, moduleWattage: 400, shadingFactor: 0.5 });
    expect(half.annualKwh).toBeCloseTo(full.annualKwh * 0.5, -1);
  });
});

describe('calculateEnergyYield — inverter clipping (Fix #7)', () => {
  // ~11 kWp array (20 × 550 W).
  const base = { panelCount: 20, moduleWattage: 550, latitude: 28.6, tiltDeg: 28 } as const;

  it('no inverter limit → no clipping loss', () => {
    const r = calculateEnergyYield({ ...base });
    expect(r.clippingLossPct).toBe(0);
  });

  it('a deliberately undersized inverter clips and reduces annual yield', () => {
    const unclipped = calculateEnergyYield({ ...base });
    const clipped = calculateEnergyYield({ ...base, inverterAcKw: 5 }); // ~2.2 DC/AC
    expect(clipped.clippingLossPct).toBeGreaterThan(0);
    expect(clipped.annualKwh).toBeLessThan(unclipped.annualKwh);
  });

  it('a generously sized inverter clips almost nothing', () => {
    const clipped = calculateEnergyYield({ ...base, inverterAcKw: 20 }); // 0.55 DC/AC
    expect(clipped.clippingLossPct).toBeLessThan(1);
  });

  it('smaller inverter clips more than a larger one', () => {
    const small = calculateEnergyYield({ ...base, inverterAcKw: 5 });
    const big = calculateEnergyYield({ ...base, inverterAcKw: 9 });
    expect(small.clippingLossPct).toBeGreaterThan(big.clippingLossPct);
  });
});

describe('bifacialGainFraction', () => {
  it('is zero for monofacial modules', () => {
    expect(bifacialGainFraction(0, 0.2, 0.5, 0.3)).toBe(0);
  });
  it('rooftop bifacial lands in a plausible ~3–9% band', () => {
    const g = bifacialGainFraction(0.7, 0.2, 0.5, 0.3);
    expect(g).toBeGreaterThan(0.03);
    expect(g).toBeLessThan(0.09);
  });
  it('more albedo, more clearance and more openness increase the gain', () => {
    const low = bifacialGainFraction(0.7, 0.2, 0.6, 0.2);
    const high = bifacialGainFraction(0.7, 0.35, 0.3, 1.0);
    expect(high).toBeGreaterThan(low);
  });
});

describe('horizonElevationAt', () => {
  it('treats a single value as a uniform horizon', () => {
    expect(horizonElevationAt(123, [10])).toBe(10);
  });
  it('interpolates between azimuth bins', () => {
    // 4 bins (N,E,S,W) = 0,10,20,30 at az 0/90/180/270; az 45 → between N(0) and E(10)
    const profile = [0, 10, 20, 30];
    expect(horizonElevationAt(90, profile)).toBeCloseTo(10, 5);
    expect(horizonElevationAt(45, profile)).toBeCloseTo(5, 5);
  });
});

describe('calculateEnergyYield — energy-model refinements', () => {
  const base = { panelCount: 12, moduleWattage: 550, latitude: 28.6, tiltDeg: 20 } as const;

  it('bifacial modules generate more than monofacial, with a reported gain %', () => {
    const mono = calculateEnergyYield({ ...base });
    const bifi = calculateEnergyYield({ ...base, bifacialityFactor: 0.7 });
    expect(bifi.annualKwh).toBeGreaterThan(mono.annualKwh);
    expect(bifi.bifacialGainPct).toBeGreaterThan(0);
    expect(mono.bifacialGainPct).toBe(0);
  });

  it('a high horizon (far shading) reduces generation', () => {
    const open = calculateEnergyYield({ ...base });
    const boxedIn = calculateEnergyYield({ ...base, horizonProfile: [25] }); // 25° all around
    expect(boxedIn.annualKwh).toBeLessThan(open.annualKwh);
  });

  it('soiling reduces generation and is reported', () => {
    const clean = calculateEnergyYield({ ...base });
    const dusty = calculateEnergyYield({ ...base, monthlySoilingLossPct: indiaMonthlySoilingLossPct() });
    expect(dusty.annualKwh).toBeLessThan(clean.annualKwh);
    expect(dusty.soilingLossPct).toBeGreaterThan(0);
    expect(clean.soilingLossPct).toBe(0);
  });

  it('defaults (no options) are unchanged — all three effects inert', () => {
    const r = calculateEnergyYield({ ...base });
    expect(r.bifacialGainPct).toBe(0);
    expect(r.soilingLossPct).toBe(0);
  });
});

describe('calculateTrackerRotation — Backtracking validation', () => {
  it('correctly calculates backtracking rotation angles and limits them', () => {
    const noon = calculateTrackerRotation(1.0, 180, 0.5);
    expect(noon.thetaRotDeg).toBeCloseTo(0, 1);
    expect(noon.tiltRad).toBeCloseTo(0, 1);

    const morning = calculateTrackerRotation(0.5, 90, 0.5);
    expect(morning.thetaRotDeg).toBeLessThan(0); // tilted east
    expect(Math.abs(morning.thetaRotDeg)).toBeLessThan(60.1);

    const highGcr = calculateTrackerRotation(0.3, 90, 0.8);
    const lowGcr = calculateTrackerRotation(0.3, 90, 0.2);
    expect(Math.abs(highGcr.thetaRotDeg)).toBeLessThan(Math.abs(lowGcr.thetaRotDeg));
  });
});
