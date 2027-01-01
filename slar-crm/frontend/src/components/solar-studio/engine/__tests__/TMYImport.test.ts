// =============================================================================
// TMY / hourly weather import tests
// =============================================================================

import { describe, it, expect } from 'vitest';
import { parseTMY, TMYParseError } from '../TMYImport';

const DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

/** Build a synthetic 8760-row NSRDB PSM3-style file with a 2-line preamble. */
function makeNsrdb(ghiByMonth: number[], tempByMonth: number[]): string {
  const lines: string[] = [];
  lines.push('Source,Location ID,City,State,Country,Latitude,Longitude,Time Zone,Elevation');
  lines.push('NSRDB,123456,-,-,India,28.6,77.2,5.5,216');
  lines.push('Year,Month,Day,Hour,Minute,GHI,DNI,DHI,Temperature');
  for (let m = 0; m < 12; m++) {
    for (let d = 0; d < DAYS[m]; d++) {
      for (let h = 0; h < 24; h++) {
        // Daytime hours 6–18 carry the GHI; night = 0. 12 lit hours ⇒ per-hour
        // value = dailyGHI(Wh) / 12.
        const lit = h >= 6 && h < 18;
        const ghi = lit ? Math.round((ghiByMonth[m] * 1000) / 12) : 0;
        lines.push(`2020,${m + 1},${d + 1},${h},0,${ghi},0,0,${tempByMonth[m]}`);
      }
    }
  }
  return lines.join('\n');
}

/** PVGIS-style file: header time,G(h),Gb(n),Gd(h),T2m, ISO timestamps. */
function makePvgis(dailyGhiWh: number): string {
  const lines: string[] = ['time,G(h),Gb(n),Gd(h),T2m'];
  for (let m = 0; m < 12; m++) {
    for (let d = 0; d < DAYS[m]; d++) {
      for (let h = 0; h < 24; h++) {
        const lit = h >= 6 && h < 18;
        const g = lit ? Math.round(dailyGhiWh / 12) : 0;
        const mm = String(m + 1).padStart(2, '0');
        const dd = String(d + 1).padStart(2, '0');
        const hh = String(h).padStart(2, '0');
        lines.push(`2020-${mm}-${dd}T${hh}:00,${g},0,0,25`);
      }
    }
  }
  return lines.join('\n');
}

describe('parseTMY', () => {
  it('parses NSRDB PSM3 and aggregates to monthly daily-average GHI', () => {
    const ghi = [4.5, 5.2, 6.0, 6.5, 6.8, 5.5, 4.2, 4.3, 5.0, 5.5, 4.8, 4.3];
    const temp = [14, 18, 24, 30, 34, 33, 30, 29, 28, 26, 20, 15];
    const r = parseTMY(makeNsrdb(ghi, temp), 28.6, 77.2);
    expect(r.rowsParsed).toBe(8760); // 365-day synthetic file (28-day Feb)
    expect(r.hourly).toHaveLength(8760);
    expect(r.hourly[0]).toMatchObject({ month: 1, day: 1, hour: 0, ghiWm2: 0, tempC: 14 });
    expect(r.formatDetected).toBe('NSRDB PSM3');
    for (let m = 0; m < 12; m++) {
      expect(r.monthlyGhi[m]).toBeCloseTo(ghi[m], 1);
      expect(r.monthlyTempC![m]).toBeCloseTo(temp[m], 1);
    }
    expect(r.monthlyClearness.every(k => k > 0 && k < 0.9)).toBe(true);
    expect(r.warnings.length).toBe(0);
  });

  it('parses PVGIS format via ISO timestamp month extraction', () => {
    const r = parseTMY(makePvgis(5000), 20, 78); // 5 kWh/day flat
    expect(r.formatDetected).toBe('PVGIS TMY');
    for (let m = 0; m < 12; m++) expect(r.monthlyGhi[m]).toBeCloseTo(5.0, 1);
  });

  it('warns but succeeds when temperature column is missing', () => {
    // Strip the temperature column from an NSRDB file
    const full = makeNsrdb(new Array(12).fill(5), new Array(12).fill(25));
    const noTemp = full.split('\n').map(l => l.split(',').slice(0, 8).join(',')).join('\n');
    const r = parseTMY(noTemp, 28.6, 77.2);
    expect(r.monthlyTempC).toBeUndefined();
    expect(r.warnings.some(w => w.toLowerCase().includes('temperature'))).toBe(true);
  });

  it('rejects a file with no GHI column', () => {
    const bad = 'time,DNI,DHI,T2m\n2020-01-01T06:00,100,50,20';
    expect(() => parseTMY(bad, 28.6, 77.2)).toThrow(TMYParseError);
  });

  it('rejects a file that is too short to be hourly', () => {
    expect(() => parseTMY('GHI\n100\n200', 28.6, 77.2)).toThrow(TMYParseError);
  });

  it('annual GHI is the day-weighted mean of the monthly profile', () => {
    const ghi = [4.5, 5.2, 6.0, 6.5, 6.8, 5.5, 4.2, 4.3, 5.0, 5.5, 4.8, 4.3];
    const r = parseTMY(makeNsrdb(ghi, new Array(12).fill(25)), 28.6, 77.2);
    const expected = ghi.reduce((s, g, m) => s + g * DAYS[m], 0) / 365;
    expect(r.annualGhi).toBeCloseTo(expected, 1);
  });
});
