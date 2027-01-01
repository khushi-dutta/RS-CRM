import { describe, it, expect } from 'vitest';
import {
  perezDiffusePoa, iamBeam, iamSkyDiffuse, iamGroundDiffuse,
  kastenYoungAirMass, DEFAULT_MARTIN_RUIZ_AR,
} from '../Transposition';

const DEG = Math.PI / 180;

describe('kastenYoungAirMass', () => {
  it('is 1 at zenith and grows toward the horizon', () => {
    expect(kastenYoungAirMass(1)).toBeCloseTo(1, 2);
    const am60 = kastenYoungAirMass(Math.cos(60 * DEG));
    expect(am60).toBeGreaterThan(1.9);
    expect(am60).toBeLessThan(2.1);
    expect(kastenYoungAirMass(0)).toBe(Infinity);
  });
});

describe('perezDiffusePoa', () => {
  const base = {
    dhi: 200, dni: 600,
    cosZenith: Math.cos(30 * DEG),
    cosIncidence: Math.cos(20 * DEG),
    tiltRad: 25 * DEG,
    extraNormalWm2: 1367,
  };

  it('returns 0 for zero diffuse', () => {
    expect(perezDiffusePoa({ ...base, dhi: 0 })).toBe(0);
  });

  it('equals the full sky dome on a horizontal surface', () => {
    // tilt = 0 ⇒ (1+cosβ)/2 = 1, sinβ = 0, a/b still contributes circumsolar,
    // but with cosInc = cosZen the circumsolar ratio a/b = 1 too ⇒ POA = DHI.
    const r = perezDiffusePoa({
      ...base, tiltRad: 0, cosIncidence: base.cosZenith,
    });
    expect(r).toBeCloseTo(200, 6);
  });

  it('exceeds the isotropic estimate on a sun-facing tilt under clear sky', () => {
    // Clear sky (high DNI/DHI ratio) with the sun in front of the module:
    // circumsolar brightening must beat plain isotropic.
    const iso = base.dhi * (1 + Math.cos(base.tiltRad)) / 2;
    expect(perezDiffusePoa(base)).toBeGreaterThan(iso);
  });

  it('falls back to isotropic when the sun is down', () => {
    const r = perezDiffusePoa({ ...base, cosZenith: 0 });
    expect(r).toBeCloseTo(base.dhi * (1 + Math.cos(base.tiltRad)) / 2, 6);
  });

  it('approaches isotropic under fully overcast sky (DNI = 0)', () => {
    // ε → 1 (overcast bin), where F1 ≈ 0: mostly the isotropic dome remains.
    const iso = base.dhi * (1 + Math.cos(base.tiltRad)) / 2;
    const r = perezDiffusePoa({ ...base, dni: 0 });
    expect(Math.abs(r - iso) / iso).toBeLessThan(0.15);
  });

  it('never returns a negative irradiance', () => {
    // Sun behind the module at a grazing zenith — worst case for the F2 term.
    const r = perezDiffusePoa({
      ...base, dni: 900, cosIncidence: -0.5, cosZenith: 0.09, tiltRad: 90 * DEG,
    });
    expect(r).toBeGreaterThanOrEqual(0);
  });

  it('scales linearly with unit via toWm2 (kW/m² inputs give kW/m² outputs)', () => {
    const w = perezDiffusePoa(base);
    const kw = perezDiffusePoa({
      ...base, dhi: base.dhi / 1000, dni: base.dni / 1000, toWm2: 1000,
    });
    expect(kw * 1000).toBeCloseTo(w, 6);
  });
});

describe('Martin–Ruiz IAM', () => {
  it('beam IAM is ~1 at normal incidence and 0 at/beyond 90°', () => {
    expect(iamBeam(1)).toBeCloseTo(1, 6);
    expect(iamBeam(0)).toBe(0);
    expect(iamBeam(-0.3)).toBe(0);
  });

  it('beam IAM decreases monotonically with incidence angle', () => {
    const angles = [0, 30, 50, 60, 70, 80, 85];
    const vals = angles.map(a => iamBeam(Math.cos(a * DEG)));
    for (let i = 1; i < vals.length; i++) expect(vals[i]).toBeLessThan(vals[i - 1]);
    // Typical c-Si values: still >0.95 at 60°, well below 0.9 by 80°.
    expect(iamBeam(Math.cos(60 * DEG))).toBeGreaterThan(0.94);
    expect(iamBeam(Math.cos(80 * DEG))).toBeLessThan(0.9);
  });

  it('sky-diffuse IAM sits in the physical 0.85–1.0 band for common tilts', () => {
    for (const tilt of [5, 15, 25, 35, 60, 90]) {
      const v = iamSkyDiffuse(tilt * DEG);
      expect(v).toBeGreaterThan(0.85);
      expect(v).toBeLessThan(1.0);
    }
  });

  it('ground-reflected IAM is lower than sky-diffuse IAM (steeper mean incidence)', () => {
    for (const tilt of [15, 25, 45]) {
      expect(iamGroundDiffuse(tilt * DEG)).toBeLessThan(iamSkyDiffuse(tilt * DEG));
    }
  });

  it('is stable at the β→0 ground-reflected singularity', () => {
    expect(Number.isFinite(iamGroundDiffuse(0))).toBe(true);
    expect(Number.isFinite(iamGroundDiffuse(1e-9))).toBe(true);
  });

  it('honors a custom angular-loss coefficient', () => {
    // Larger ar = more angular loss ⇒ lower IAM at the same angle.
    const cos60 = Math.cos(60 * DEG);
    expect(iamBeam(cos60, 0.25)).toBeLessThan(iamBeam(cos60, DEFAULT_MARTIN_RUIZ_AR));
  });
});
