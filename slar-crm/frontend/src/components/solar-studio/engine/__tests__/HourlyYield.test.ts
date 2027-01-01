import { describe, expect, it } from 'vitest';
import { calculateHourlyYield, inverterEfficiency, solarPosition, spectralModifier } from '../HourlyYield';
import type { HourlyWeatherRecord } from '../TMYImport';

const DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

function weather(tempC = 25): HourlyWeatherRecord[] {
  const out: HourlyWeatherRecord[] = [];
  for (let month = 1; month <= 12; month++) for (let day = 1; day <= DAYS[month - 1]; day++) {
    for (let hour = 0; hour < 24; hour++) {
      const daylight = hour >= 6 && hour < 18;
      const shape = daylight ? Math.sin(Math.PI * (hour - 6 + 0.5) / 12) : 0;
      const ghi = Math.max(0, 850 * shape);
      out.push({ month, day, hour, minute: 0, ghiWm2: ghi, tempC });
    }
  }
  return out;
}

const BASE = {
  weather: weather(), panelCount: 20, moduleWattage: 550,
  latitude: 28.6, tiltDeg: 25, azimuthDeg: 180,
  tempCoeffPmax: -0.0035, noct: 44, inverterAcKw: 10,
};

describe('full hourly yield simulation', () => {
  it('computes plausible solar position and bounded spectral modifier', () => {
    const noon = solarPosition(28.6, 172, 12);
    expect(noon.cosZenith).toBeGreaterThan(0.8);
    expect(noon.azimuthDeg).toBeGreaterThan(150);
    expect(noon.azimuthDeg).toBeLessThan(210);
    expect(spectralModifier(noon.airMass)).toBeGreaterThan(0.94);
    expect(spectralModifier(noon.airMass)).toBeLessThanOrEqual(1.03);
  });

  it('models part-load inverter efficiency', () => {
    expect(inverterEfficiency(0)).toBe(0);
    expect(inverterEfficiency(0.5)).toBeGreaterThan(inverterEfficiency(0.02));
    expect(inverterEfficiency(1)).toBeGreaterThan(0.95);
  });

  it('runs all 8760 records and returns monthly AC energy', () => {
    const result = calculateHourlyYield(BASE);
    expect(result.simulatedHours).toBe(8760);
    expect(result.model).toBe('hourly-8760');
    expect(result.annualKwh).toBeGreaterThan(10000);
    expect(result.monthlyKwh).toHaveLength(12);
    expect(result.monthlyKwh.every(v => v > 0)).toBe(true);
    expect(result.poaAnnualKwhPerM2).toBeGreaterThan(1000);
  });

  it('captures clipping at a low AC rating', () => {
    const highAc = calculateHourlyYield({ ...BASE, inverterAcKw: 20 });
    const lowAc = calculateHourlyYield({ ...BASE, inverterAcKw: 4 });
    expect(lowAc.annualKwh).toBeLessThan(highAc.annualKwh);
    expect(lowAc.clippingLossPct).toBeGreaterThan(highAc.clippingLossPct);
  });

  it('hot weather reduces energy through hourly cell temperature', () => {
    const cool = calculateHourlyYield({ ...BASE, weather: weather(10) });
    const hot = calculateHourlyYield({ ...BASE, weather: weather(40) });
    expect(hot.annualKwh).toBeLessThan(cool.annualKwh);
    expect(hot.temperatureLossPct).toBeGreaterThan(cool.temperatureLossPct);
  });
});
