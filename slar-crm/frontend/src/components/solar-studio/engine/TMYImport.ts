// =============================================================================
// TMY / Hourly Weather File Import
//
// Parses a Typical Meteorological Year (or any hourly) weather file and
// aggregates its 8760 rows into the monthly GHI / temperature profile the
// EnergyYield model consumes. This lets a user drive the yield with a
// measured/bankable resource dataset (NSRDB PSM3, PVGIS TMY, Meteonorm CSV,
// SolarGIS export) instead of the climatological NASA-POWER default.
//
// Supported layouts (auto-detected from the header row):
//   • NREL NSRDB PSM3  — 2-line preamble, then columns Year,Month,Day,Hour,
//                        Minute,GHI,DNI,DHI,Temperature,…
//   • PVGIS TMY CSV    — header with time,G(h),Gb(n),Gd(h),T2m,…
//   • Generic CSV      — any header naming GHI + a month or timestamp column
//
// The parser is defensive: it locates columns by fuzzy header match, skips
// preamble/comment lines, and validates that a plausible number of hourly
// rows were read before returning.
// =============================================================================

import { ENERGY_DAYS_IN_MONTH } from './EnergyYield';
import { ghiToClearness, type WeatherResult } from './WeatherData';

export interface TMYParseResult extends WeatherResult {
  source: 'nasa-power' | 'nrel-nsrdb';
  /** Number of hourly rows successfully parsed. */
  rowsParsed: number;
  /** Human-readable description of the detected format. */
  formatDetected: string;
  /** Non-fatal warnings (e.g. missing temperature column). */
  warnings: string[];
  /** Validated hourly records retained for the 8760 simulation. */
  hourly: HourlyWeatherRecord[];
}

export interface HourlyWeatherRecord {
  month: number;
  day: number;
  hour: number;
  minute: number;
  ghiWm2: number;
  dniWm2?: number;
  dhiWm2?: number;
  tempC?: number;
  windSpeedMs?: number;
}

export class TMYParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TMYParseError';
  }
}

interface ColumnMap {
  ghi: number;
  month?: number;
  day?: number;
  hour?: number;
  minute?: number;
  temp?: number;
  timestamp?: number;
  dni?: number;
  dhi?: number;
  wind?: number;
}

const DAYS_IN_MONTH = ENERGY_DAYS_IN_MONTH;

/** Fuzzy-match a header cell against a set of candidate names. */
function headerMatches(cell: string, candidates: string[]): boolean {
  const c = cell.toLowerCase().replace(/[\s_()[\]{}.]/g, '');
  return candidates.some(name => {
    const n = name.toLowerCase().replace(/[\s_()[\]{}.]/g, '');
    return c === n || c.startsWith(n) || (n.length >= 3 && c.includes(n));
  });
}

/** Locate the header row (first line that names a GHI-like column). */
function findHeaderRow(lines: string[][]): number {
  for (let i = 0; i < Math.min(lines.length, 40); i++) {
    const row = lines[i];
    if (row.some(cell => headerMatches(cell, ['ghi', 'g(h)', 'globalhorizontal', 'globalirradiance', 'ghtot', 'g_h']))) {
      return i;
    }
  }
  return -1;
}

function mapColumns(header: string[]): ColumnMap {
  let ghi = -1, month = -1, day = -1, hour = -1, minute = -1, temp = -1, timestamp = -1, dni = -1, dhi = -1, wind = -1;
  for (let i = 0; i < header.length; i++) {
    const cell = header[i];
    // GHI must not be a beam/diffuse column
    if (ghi < 0 && headerMatches(cell, ['ghi', 'g(h)', 'globalhorizontal', 'globalirradiance', 'ghtot', 'g_h'])
      && !headerMatches(cell, ['dni', 'dhi', 'gb(n)', 'gd(h)', 'beam', 'diffuse'])) {
      ghi = i;
    }
    if (month < 0 && headerMatches(cell, ['month', 'mo', 'mon'])) month = i;
    if (day < 0 && headerMatches(cell, ['day', 'dy'])) day = i;
    if (hour < 0 && headerMatches(cell, ['hour', 'hr'])) hour = i;
    if (minute < 0 && headerMatches(cell, ['minute', 'min'])) minute = i;
    if (temp < 0 && headerMatches(cell, ['temperature', 'temp', 't2m', 'tamb', 'drybulb', 'airtemp'])) temp = i;
    if (timestamp < 0 && headerMatches(cell, ['time', 'timestamp', 'datetime', 'date', 'periodend'])) timestamp = i;
    if (dni < 0 && headerMatches(cell, ['dni', 'gb(n)', 'directnormal', 'beamnormal'])) dni = i;
    if (dhi < 0 && headerMatches(cell, ['dhi', 'gd(h)', 'diffusehorizontal'])) dhi = i;
    if (wind < 0 && headerMatches(cell, ['windspeed', 'wind_speed', 'ws10m', 'ws'])) wind = i;
  }
  if (ghi < 0) throw new TMYParseError('Could not find a GHI (global horizontal irradiance) column in the file.');
  return {
    ghi, month: month >= 0 ? month : undefined, day: day >= 0 ? day : undefined,
    hour: hour >= 0 ? hour : undefined, minute: minute >= 0 ? minute : undefined,
    temp: temp >= 0 ? temp : undefined, timestamp: timestamp >= 0 ? timestamp : undefined,
    dni: dni >= 0 ? dni : undefined, dhi: dhi >= 0 ? dhi : undefined, wind: wind >= 0 ? wind : undefined,
  };
}

function calendarFields(row: string[], cols: ColumnMap, rowIndex: number): { month: number; day: number; hour: number; minute: number } | null {
  const month = monthOfRow(row, cols, rowIndex);
  if (month === null) return null;
  let day = cols.day !== undefined ? parseInt(row[cols.day], 10) : NaN;
  let hour = cols.hour !== undefined ? parseInt(row[cols.hour], 10) : NaN;
  let minute = cols.minute !== undefined ? parseInt(row[cols.minute], 10) : 0;
  if (cols.timestamp !== undefined) {
    const raw = row[cols.timestamp];
    const match = raw.match(/(?:^|\D)(\d{4})[-/]?(\d{2})[-/]?(\d{2})[T\s:]?(\d{2})?:?(\d{2})?/);
    if (match) {
      if (!Number.isFinite(day)) day = parseInt(match[3], 10);
      if (!Number.isFinite(hour) && match[4]) hour = parseInt(match[4], 10);
      if ((!Number.isFinite(minute) || minute === 0) && match[5]) minute = parseInt(match[5], 10);
    }
  }
  if (!Number.isFinite(day)) {
    const hourInMonth = rowIndex - DAYS_IN_MONTH.slice(0, month - 1).reduce((s, d) => s + d * 24, 0);
    day = Math.floor(Math.max(0, hourInMonth) / 24) + 1;
  }
  if (!Number.isFinite(hour)) hour = rowIndex % 24;
  if (!Number.isFinite(minute)) minute = 0;
  return {
    month, day: Math.min(DAYS_IN_MONTH[month - 1], Math.max(1, day)),
    hour: Math.min(23, Math.max(0, hour)), minute: Math.min(59, Math.max(0, minute)),
  };
}

/** Extract the 1-based month (1–12) from a data row. */
function monthOfRow(row: string[], cols: ColumnMap, rowIndex: number): number | null {
  if (cols.month !== undefined) {
    const m = parseInt(row[cols.month], 10);
    if (m >= 1 && m <= 12) return m;
  }
  if (cols.timestamp !== undefined) {
    const raw = row[cols.timestamp];
    // ISO-ish "2020-07-15..." or "15/07/2020" or "20200715..."
    let m = NaN;
    const iso = raw.match(/^\s*\d{4}[-/](\d{1,2})[-/]/);
    if (iso) m = parseInt(iso[1], 10);
    if (isNaN(m)) {
      const dmy = raw.match(/^\s*\d{1,2}[-/](\d{1,2})[-/]\d{4}/);
      if (dmy) m = parseInt(dmy[1], 10);
    }
    if (isNaN(m)) {
      const compact = raw.match(/^\s*(\d{4})(\d{2})(\d{2})/);
      if (compact) m = parseInt(compact[2], 10);
    }
    if (m >= 1 && m <= 12) return m;
  }
  // Fall back to sequential 8760 ordering (row index → calendar month).
  return monthFromHourIndex(rowIndex);
}

/** Map a 0-based hour-of-year index to its calendar month (1–12). */
function monthFromHourIndex(hourIndex: number): number | null {
  if (hourIndex < 0 || hourIndex >= 8784) return null;
  let acc = 0;
  for (let m = 0; m < 12; m++) {
    acc += DAYS_IN_MONTH[m] * 24;
    if (hourIndex < acc) return m + 1;
  }
  return 12;
}

function splitCsvLine(line: string): string[] {
  // TMY files are plain comma (occasionally semicolon/tab) separated; no
  // embedded-quote handling needed for numeric weather data.
  const delim = line.includes('\t') ? '\t' : line.includes(';') && !line.includes(',') ? ';' : ',';
  return line.split(delim).map(c => c.trim());
}

/**
 * Parse a TMY/hourly weather file's text content into a monthly WeatherResult.
 * @param text  Raw file contents.
 * @param lat   Site latitude (stored on the result; not derived from the file).
 * @param lng   Site longitude.
 */
export function parseTMY(text: string, lat: number, lng: number): TMYParseResult {
  const rawLines = text.split(/\r?\n/).filter(l => l.trim().length > 0);
  if (rawLines.length < 24) {
    throw new TMYParseError(`File has too few rows (${rawLines.length}) to be an hourly weather file.`);
  }

  const cells = rawLines.map(splitCsvLine);
  const headerIdx = findHeaderRow(cells);
  if (headerIdx < 0) {
    throw new TMYParseError('Could not locate a header row naming a GHI column. Is this an hourly irradiance file?');
  }

  const cols = mapColumns(cells[headerIdx]);
  const warnings: string[] = [];
  if (cols.temp === undefined) warnings.push('No temperature column found — cell-temperature losses will use climatology.');
  if (cols.month === undefined && cols.timestamp === undefined) {
    warnings.push('No month/timestamp column — assuming rows are in sequential Jan→Dec hourly order.');
  }

  // Accumulate GHI (Wh/m²) and temperature per month.
  const ghiSumWh = new Array(12).fill(0);
  const tempSum = new Array(12).fill(0);
  const tempCount = new Array(12).fill(0);
  let rowsParsed = 0;
  const hourly: HourlyWeatherRecord[] = [];

  for (let i = headerIdx + 1; i < cells.length; i++) {
    const row = cells[i];
    if (row.length <= cols.ghi) continue;
    const ghiVal = parseFloat(row[cols.ghi]);
    if (!isFinite(ghiVal)) continue; // preamble / blank / non-numeric

    const calendar = calendarFields(row, cols, rowsParsed);
    if (!calendar) continue;
    const month = calendar.month;

    // GHI in an hourly file is an average W/m² over the hour ⇒ Wh/m² for 1h.
    ghiSumWh[month - 1] += Math.max(0, ghiVal);
    let tempC: number | undefined;
    if (cols.temp !== undefined) {
      const t = parseFloat(row[cols.temp]);
      if (isFinite(t) && t > -60 && t < 70) { tempC = t; tempSum[month - 1] += t; tempCount[month - 1]++; }
    }
    const optional = (idx: number | undefined) => idx === undefined ? undefined : Number.parseFloat(row[idx]);
    const dni = optional(cols.dni), dhi = optional(cols.dhi), wind = optional(cols.wind);
    hourly.push({
      ...calendar, ghiWm2: Math.max(0, ghiVal),
      dniWm2: Number.isFinite(dni) ? Math.max(0, dni!) : undefined,
      dhiWm2: Number.isFinite(dhi) ? Math.max(0, dhi!) : undefined,
      tempC,
      windSpeedMs: Number.isFinite(wind) ? Math.max(0, wind!) : undefined,
    });
    rowsParsed++;
  }

  if (rowsParsed < 8000 || rowsParsed > 9000) {
    if (rowsParsed < 4000) {
      throw new TMYParseError(`Only ${rowsParsed} valid hourly rows parsed — expected ~8760. Check the file format.`);
    }
    warnings.push(`Parsed ${rowsParsed} hourly rows (expected ~8760); monthly totals may be partial.`);
  }

  // Convert to monthly-average daily GHI (kWh/m²/day).
  const monthlyGhi = ghiSumWh.map((wh, m) => (wh / 1000) / DAYS_IN_MONTH[m]);
  const annualGhi = monthlyGhi.reduce((s, g, m) => s + g * DAYS_IN_MONTH[m], 0) / 365;
  const monthlyTempC = cols.temp !== undefined
    ? tempSum.map((s, m) => tempCount[m] > 0 ? s / tempCount[m] : 25)
    : undefined;

  return {
    monthlyClearness: ghiToClearness(monthlyGhi, lat),
    monthlyGhi,
    monthlyTempC,
    annualGhi: Math.round(annualGhi * 100) / 100,
    source: 'nrel-nsrdb',
    latitude: lat,
    longitude: lng,
    fetchedAt: new Date().toISOString(),
    rowsParsed,
    formatDetected: describeFormat(cols, cells[headerIdx]),
    warnings,
    hourly,
  };
}

function describeFormat(cols: ColumnMap, header: string[]): string {
  const h = header.join(',').toLowerCase();
  if (h.includes('g(h)') || h.includes('gb(n)')) return 'PVGIS TMY';
  if (h.includes('temperature') && cols.month !== undefined) return 'NSRDB PSM3';
  return 'Generic hourly CSV';
}
