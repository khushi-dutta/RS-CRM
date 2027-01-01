// =============================================================================
// Weather / Irradiance Data Service
//
// Fetches location-specific solar resource data and converts it into the
// monthly clearness-index (Kt) profile consumed by EnergyYield.ts, so the
// energy model reflects real satellite-derived irradiance instead of a fixed
// subtropical default. This is what gives ARKA-grade, site-accurate yields.
//
// Primary source : NASA POWER  (free, global, NO API KEY, browser-CORS OK)
// Optional source: NREL NSRDB  (US/Americas, higher-res, REQUIRES an API key)
//
// PVGIS is intentionally NOT used directly from the browser: its administrators
// explicitly reject cross-origin (AJAX) requests, so it would need a backend
// proxy. NASA POWER permits browser requests and covers India + the globe.
// =============================================================================

import { ENERGY_REP_DAY_OF_YEAR, ENERGY_DAYS_IN_MONTH, extraterrestrialDaily } from './EnergyYield';

export interface WeatherResult {
  /** Monthly clearness index Kt (12 values, 0–1) for EnergyYield. */
  monthlyClearness: number[];
  /** Monthly-average daily GHI (kWh/m²/day, 12 values) as reported by source. */
  monthlyGhi: number[];
  /** Monthly-average ambient temperature (°C, 12 values) when available. */
  monthlyTempC?: number[];
  /** Monthly-average ground surface albedo (0–1, 12 values) when available. */
  monthlyAlbedo?: number[];
  /** Annual-average ground surface albedo (0–1) when available. */
  annualAlbedo?: number;
  /** Annual-average wind speed at 50 m (m/s) when available. */
  windSpeed50mMs?: number;
  /** Annual average GHI (kWh/m²/day). */
  annualGhi: number;
  source: 'nasa-power' | 'nrel-nsrdb';
  latitude: number;
  longitude: number;
  fetchedAt: string;
}

// In-memory + localStorage cache. Resource data is climatological (multi-year
// average), so a coarse spatial key and long TTL are fine.
const TTL_MS = 1000 * 60 * 60 * 24 * 30; // 30 days
const memCache = new Map<string, WeatherResult>();

function cacheKey(lat: number, lng: number, source: string): string {
  // ~0.1° (~11 km) bucket — matches the resolution of these datasets.
  return `wx:${source}:${lat.toFixed(1)}:${lng.toFixed(1)}`;
}

function readCache(key: string): WeatherResult | null {
  if (memCache.has(key)) return memCache.get(key)!;
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as WeatherResult & { _ts?: number };
    if (parsed._ts && Date.now() - parsed._ts > TTL_MS) {
      localStorage.removeItem(key);
      return null;
    }
    memCache.set(key, parsed);
    return parsed;
  } catch {
    return null;
  }
}

function writeCache(key: string, value: WeatherResult): void {
  memCache.set(key, value);
  try {
    localStorage.setItem(key, JSON.stringify({ ...value, _ts: Date.now() }));
  } catch {
    /* storage full / unavailable — in-memory cache still works */
  }
}

/**
 * Convert monthly-average daily GHI (kWh/m²/day) to the monthly clearness
 * index Kt = GHI / H0, where H0 is the extraterrestrial horizontal irradiation
 * for the representative day of each month (same days the yield model uses).
 */
export function ghiToClearness(monthlyGhi: number[], latitude: number): number[] {
  return monthlyGhi.map((ghi, m) => {
    const h0 = extraterrestrialDaily(latitude, ENERGY_REP_DAY_OF_YEAR[m]);
    if (h0 <= 0) return 0;
    // Clamp to a physically plausible band (overcast ~0.1 … very clear ~0.8).
    return Math.max(0.05, Math.min(0.8, ghi / h0));
  });
}

function annualAverage(monthly: number[]): number {
  let totalEnergy = 0;
  let totalDays = 0;
  for (let m = 0; m < 12; m++) {
    totalEnergy += monthly[m] * ENERGY_DAYS_IN_MONTH[m];
    totalDays += ENERGY_DAYS_IN_MONTH[m];
  }
  return totalDays > 0 ? totalEnergy / totalDays : 0;
}

const MONTH_KEYS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

/**
 * Fetch the monthly climatology from NASA POWER. No API key required.
 * Returns ALLSKY_SFC_SW_DWN (all-sky surface shortwave down = GHI) and T2M.
 */
async function fetchNasaPower(lat: number, lng: number): Promise<WeatherResult> {
  // ALLSKY_SFC_SW_DWN = GHI, T2M = air temp, ALLSKY_SRF_ALB = surface albedo,
  // WS50M = wind speed at 50 m (used for structural / wind-zone context).
  const params = 'ALLSKY_SFC_SW_DWN,T2M,ALLSKY_SRF_ALB,WS50M';
  const url =
    `https://power.larc.nasa.gov/api/temporal/climatology/point` +
    `?parameters=${params}&community=RE` +
    `&longitude=${lng.toFixed(4)}&latitude=${lat.toFixed(4)}&format=JSON`;

  const res = await fetch(url);
  if (!res.ok) throw new Error(`NASA POWER request failed: ${res.status}`);
  const json = await res.json();

  const props = json?.properties?.parameter;
  const ghiObj = props?.ALLSKY_SFC_SW_DWN;
  if (!ghiObj) throw new Error('NASA POWER response missing ALLSKY_SFC_SW_DWN');

  // NASA POWER climatology reports each month + an "ANN" key, in kWh/m²/day.
  const monthlyGhi = MONTH_KEYS.map(k => Number(ghiObj[k]) || 0);
  const tObj = props?.T2M;
  const monthlyTempC = tObj ? MONTH_KEYS.map(k => Number(tObj[k])) : undefined;

  // Surface albedo (0–1). Filter physically implausible fill values.
  const albObj = props?.ALLSKY_SRF_ALB;
  let monthlyAlbedo: number[] | undefined;
  let annualAlbedo: number | undefined;
  if (albObj) {
    const vals = MONTH_KEYS.map(k => Number(albObj[k]));
    if (vals.every(v => Number.isFinite(v) && v > 0 && v < 1)) {
      monthlyAlbedo = vals;
      const ann = Number(albObj.ANN);
      annualAlbedo = Number.isFinite(ann) && ann > 0 && ann < 1
        ? ann
        : vals.reduce((s, v) => s + v, 0) / 12;
    }
  }

  // Annual-average wind speed at 50 m (m/s).
  const wsObj = props?.WS50M;
  let windSpeed50mMs: number | undefined;
  if (wsObj) {
    const ann = Number(wsObj.ANN);
    if (Number.isFinite(ann) && ann >= 0) windSpeed50mMs = ann;
  }

  return {
    monthlyGhi,
    monthlyTempC,
    monthlyAlbedo,
    annualAlbedo,
    windSpeed50mMs,
    monthlyClearness: ghiToClearness(monthlyGhi, lat),
    annualGhi: annualAverage(monthlyGhi),
    source: 'nasa-power',
    latitude: lat,
    longitude: lng,
    fetchedAt: new Date().toISOString(),
  };
}

/**
 * Fetch monthly GHI from NREL NSRDB PSM3 (US + parts of the Americas).
 * REQUIRES an API key. Falls back to NASA POWER on any failure.
 */
async function fetchNrelNsrdb(lat: number, lng: number, apiKey: string): Promise<WeatherResult> {
  // PSM3 single-point download, multi-year. We pull GHI + air temperature and
  // aggregate to monthly-average daily values client-side.
  const attrs = 'ghi,air_temperature';
  const url =
    `https://developer.nrel.gov/api/nsrdb/v2/solar/psm3-2-2-download.csv` +
    `?api_key=${encodeURIComponent(apiKey)}` +
    `&wkt=POINT(${lng.toFixed(4)}%20${lat.toFixed(4)})` +
    `&names=tmy&interval=60&utc=false&leap_day=false` +
    `&attributes=${attrs}&email=app@example.com`;

  const res = await fetch(url);
  if (!res.ok) throw new Error(`NSRDB request failed: ${res.status}`);
  const csv = await res.text();
  return parseNsrdbCsv(csv, lat, lng);
}

/** Parse the NSRDB PSM3 CSV (2 metadata header rows, then column headers). */
function parseNsrdbCsv(csv: string, lat: number, lng: number): WeatherResult {
  const lines = csv.trim().split(/\r?\n/);
  // Row 0 = metadata field names, row 1 = metadata values, row 2 = data headers.
  const header = lines[2].split(',');
  const iMonth = header.indexOf('Month');
  const iGhi = header.indexOf('GHI');
  const iTemp = header.indexOf('Temperature');
  if (iMonth < 0 || iGhi < 0) throw new Error('NSRDB CSV missing expected columns');

  const sumGhi = new Array(12).fill(0);   // Wh/m² accumulated per month
  const sumTemp = new Array(12).fill(0);
  const countTemp = new Array(12).fill(0);
  const daysSeen: Set<string>[] = Array.from({ length: 12 }, () => new Set());

  for (let r = 3; r < lines.length; r++) {
    const cols = lines[r].split(',');
    if (cols.length <= iGhi) continue;
    const month = parseInt(cols[iMonth], 10) - 1;
    if (month < 0 || month > 11) continue;
    sumGhi[month] += Number(cols[iGhi]) || 0; // W/m² over 1h = Wh/m²
    if (iTemp >= 0) {
      sumTemp[month] += Number(cols[iTemp]) || 0;
      countTemp[month]++;
    }
    daysSeen[month].add(`${cols[header.indexOf('Day')]}`);
  }

  const monthlyGhi = sumGhi.map((wh, m) => {
    const days = ENERGY_DAYS_IN_MONTH[m];
    return wh / 1000 / days; // Wh→kWh, total→daily average
  });
  const monthlyTempC = countTemp.map((c, m) => (c > 0 ? sumTemp[m] / c : NaN));

  return {
    monthlyGhi,
    monthlyTempC: monthlyTempC.some(Number.isNaN) ? undefined : monthlyTempC,
    monthlyClearness: ghiToClearness(monthlyGhi, lat),
    annualGhi: annualAverage(monthlyGhi),
    source: 'nrel-nsrdb',
    latitude: lat,
    longitude: lng,
    fetchedAt: new Date().toISOString(),
  };
}

export interface FetchWeatherOptions {
  /** Optional NREL developer API key. When set (and the site is in NSRDB
   *  coverage) NSRDB is tried first, with NASA POWER as the fallback. */
  nrelApiKey?: string;
  /** Bypass the cache and force a fresh network fetch. */
  forceRefresh?: boolean;
}

/**
 * Fetch site-specific monthly solar resource data and clearness profile.
 * Cached for 30 days per ~11 km grid cell. Never throws — on total failure it
 * returns null so callers can fall back to the built-in default profile.
 */
export async function fetchWeatherData(
  lat: number,
  lng: number,
  opts: FetchWeatherOptions = {},
): Promise<WeatherResult | null> {
  const source = opts.nrelApiKey ? 'nrel-nsrdb' : 'nasa-power';
  const key = cacheKey(lat, lng, source);

  if (!opts.forceRefresh) {
    const cached = readCache(key);
    if (cached) return cached;
  }

  // Try NSRDB first if a key is supplied, then fall back to NASA POWER.
  if (opts.nrelApiKey) {
    try {
      const result = await fetchNrelNsrdb(lat, lng, opts.nrelApiKey);
      writeCache(key, result);
      return result;
    } catch (e) {
      console.warn('NSRDB fetch failed, falling back to NASA POWER:', e);
    }
  }

  try {
    const result = await fetchNasaPower(lat, lng);
    writeCache(cacheKey(lat, lng, 'nasa-power'), result);
    return result;
  } catch (e) {
    console.warn('NASA POWER fetch failed; using default clearness profile.', e);
    return null;
  }
}
