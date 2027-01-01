// =============================================================================
// Energy Yield Calculator
//
// Physically-grounded model (replaces the previous fixed-PSH approach):
//   1. Monthly extraterrestrial irradiation H0 from latitude + solar geometry
//   2. GHI from H0 via a clearness index Kt (location/climate dependent)
//   3. Diffuse/beam split via the Erbs monthly correlation
//   4. Hourly transposition to the tilted plane-of-array (POA) using the
//      anisotropic Perez (1990) sky model — so TILT and AZIMUTH both matter,
//      including circumsolar and horizon-brightening diffuse
//   5. Martin–Ruiz incidence-angle modifier (IAM) for reflection losses at
//      grazing sun angles on beam, sky-diffuse and ground-reflected components
//   6. PV energy = POA × kWp × (1 − losses) × shadingFactor
//
// References: Duffie & Beckman, "Solar Engineering of Thermal Processes";
// Erbs et al. (1982); Perez et al. (1990); Martin & Ruiz (2001);
// Collares-Pereira & Rabl (1979).
// =============================================================================

import { perezDiffusePoa, iamBeam, iamSkyDiffuse, iamGroundDiffuse } from './Transposition';

const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

// Klein's "average day of month" — representative day-of-year per month.
const REP_DAY_OF_YEAR = [17, 47, 75, 105, 135, 162, 198, 228, 258, 288, 318, 344];

// Re-exported so the weather module can convert measured GHI → clearness index
// using the exact same representative days and month lengths as the yield model.
export const ENERGY_REP_DAY_OF_YEAR = REP_DAY_OF_YEAR;
export const ENERGY_DAYS_IN_MONTH = DAYS_IN_MONTH;

const GSC = 1361;                 // Solar constant (W/m², CODATA/WMO modern value)
const DEG = Math.PI / 180;

// Default monthly clearness index (fraction of extraterrestrial reaching ground).
// Mildly seasonal to approximate subtropical climates with a monsoon dip; can be
// overridden per project. Typical annual average ≈ 0.57.
const DEFAULT_MONTHLY_KT = [0.60, 0.62, 0.63, 0.62, 0.60, 0.50, 0.45, 0.46, 0.54, 0.60, 0.61, 0.59];

export interface EnergyYieldInput {
  panelCount: number;
  moduleWattage: number;       // W
  /** Site latitude in degrees (north positive). Default 28.6 (Delhi). */
  latitude?: number;
  /** Array tilt from horizontal in degrees. Default = |latitude|. */
  tiltDeg?: number;
  /** Array azimuth: 0=N, 90=E, 180=S, 270=W (app convention). Default faces the equator (180 in N hemisphere, 0 in S). */
  azimuthDeg?: number;
  /** Shading / solar-access factor 0–1 (1 = no shading). Default 1. */
  shadingFactor?: number;
  /** Ground reflectance for rear/reflected component. Default 0.2. */
  albedo?: number;
  /** Monthly clearness indices (12 values, 0–1). Defaults to a subtropical profile. */
  monthlyClearness?: number[];
  /**
   * Power (Pmax) temperature coefficient as a fraction per °C from the module
   * datasheet (e.g. -0.0035 = -0.35%/°C). When provided together with monthly
   * ambient temperature, thermal derating is modelled explicitly instead of
   * being absorbed into the flat system-loss figure. Default -0.0035.
   */
  tempCoeffPmax?: number;
  /** Datasheet Nominal Operating Cell Temperature (°C). Default 44. */
  noct?: number;
  /**
   * Monthly-average ambient temperature (°C, 12 values), typically from NASA
   * POWER / NSRDB. When omitted, thermal derating is not applied separately
   * (legacy behaviour) and only `systemLosses` is used.
   */
  monthlyTempC?: number[];
  /**
   * Non-thermal system losses as a fraction (0–1). Default 0.10 (10%).
   *
   * IMPORTANT: this must EXCLUDE temperature losses, because cell-temperature
   * derating is now modelled explicitly via `tempCoeffPmax` + `noct` + ambient
   * temperature. The 10% default covers soiling, DC/AC wiring (ohmic), inverter
   * conversion, module mismatch, light-induced degradation and availability.
   * (The older bundled "~14%" figure folded temperature in; keeping that here
   * while also applying the thermal model would double-count temperature.)
   */
  systemLosses?: number;
  /**
   * Inverter AC power rating (kW) for THIS sub-array's share of the system. When
   * provided, instantaneous AC output is capped at this value and the resulting
   * clipping loss is modelled sub-hourly. When omitted, the estimate is DC-side
   * only (no clipping) — which over-estimates yield for high DC/AC ratios.
   */
  inverterAcKw?: number;
  /**
   * Module bifaciality factor (0–1, e.g. 0.70 for a TOPCon bifacial module).
   * 0 (default) = monofacial, no rear gain.
   */
  bifacialityFactor?: number;
  /** Ground coverage ratio (0–1) for the bifacial rear-gain estimate. Default 0.5. */
  groundCoverageRatio?: number;
  /** Module clearance above ground (m) for the bifacial rear-gain estimate. Default 0.3. */
  bifacialClearanceM?: number;
  structureType?: string;
  /**
   * Far-horizon obstruction elevations (degrees) in N evenly-spaced azimuth
   * bins from due north. When given, beam irradiance is blocked whenever the sun
   * is below the horizon for its azimuth (distant terrain / skyline shading).
   */
  horizonProfile?: number[];
  /**
   * Monthly soiling loss (%, 12 values) — dust/dirt on the glass. Applied as a
   * separate factor; when used, `systemLosses` should EXCLUDE soiling to avoid
   * double counting. See `indiaMonthlySoilingLossPct()` for a default profile.
   */
  monthlySoilingLossPct?: number[];
  degradationRate?: number;    // % per year, default 0.5
  years?: number;              // default 25
}

export interface EnergyYieldResult {
  annualKwh: number;
  monthlyKwh: number[];
  /**
   * @deprecated Use `annualKwh` — this field is an identical alias kept for
   * backward compatibility. A future version will remove it.
   */
  year1Generation: number;
  lifetimeGeneration: number;
  specificYield: number;       // kWh/kWp/year
  poaAnnualKwhPerM2: number;   // Annual plane-of-array irradiation (kWh/m²)
  /** Annual inverter clipping loss (%). 0 when no inverter limit was supplied. */
  clippingLossPct: number;
  /** Bifacial rear-side gain applied (%). 0 for monofacial. */
  bifacialGainPct: number;
  /** Annual soiling loss applied (%). 0 when no soiling profile was supplied. */
  soilingLossPct: number;
}

// ─── Solar geometry helpers ───────────────────────────────────────────────────

/** Symmetrical horizontal single axis tracker rotation and incidence calculation */
export function calculateTrackerRotation(
  cosZen: number,
  solarAzimuthDeg: number,
  gcr: number,
  axisAzimuthDeg = 180,
  maxRotationDeg = 60,
): { tiltRad: number; cosInc: number; thetaRotDeg: number } {
  const zenRad = Math.acos(Math.min(1.0, Math.max(-1.0, cosZen)));
  const relAzRad = (solarAzimuthDeg - axisAzimuthDeg) * DEG;
  const tanIdeal = Math.tan(zenRad) * Math.sin(relAzRad);
  const thetaIdeal = Math.atan(tanIdeal);
  
  const maxRotRad = maxRotationDeg * DEG;
  let theta = Math.max(-maxRotRad, Math.min(maxRotRad, thetaIdeal));
  
  // Backtracking logic (minimise row-to-row shading when GCR is specified)
  if (gcr > 0 && Math.abs(theta) > 0) {
    const temp = Math.min(1.0, Math.max(-1.0, Math.cos(theta) / gcr));
    theta = theta - Math.sign(theta) * Math.acos(temp);
  }
  
  const cosInc = Math.cos(theta) * cosZen - Math.sin(theta) * Math.sin(zenRad) * Math.sin(relAzRad);
  return {
    tiltRad: Math.abs(theta),
    cosInc: Math.max(0, cosInc),
    thetaRotDeg: theta / DEG,
  };
}

/** Solar declination (degrees) for a given day of year. */
function declination(dayOfYear: number): number {
  return 23.45 * Math.sin(DEG * 360 * (284 + dayOfYear) / 365);
}

/** Eccentricity (Earth–Sun distance) correction factor. */
function eccentricity(dayOfYear: number): number {
  return 1 + 0.033 * Math.cos(DEG * 360 * dayOfYear / 365);
}

/** Sunset hour angle (degrees) for a latitude and declination. */
function sunsetHourAngle(latDeg: number, decDeg: number): number {
  const x = -Math.tan(latDeg * DEG) * Math.tan(decDeg * DEG);
  // Clamp for polar day/night.
  const clamped = Math.max(-1, Math.min(1, x));
  return Math.acos(clamped) / DEG;
}

/** Monthly-average daily extraterrestrial irradiation on a horizontal surface (kWh/m²/day). */
export function extraterrestrialDaily(latDeg: number, dayOfYear: number): number {
  const dec = declination(dayOfYear);
  const ws = sunsetHourAngle(latDeg, dec);          // degrees
  const wsRad = ws * DEG;
  const e0 = eccentricity(dayOfYear);
  // H0 in Wh/m²/day
  const h0Wh =
    (24 / Math.PI) * GSC * e0 *
    (Math.cos(latDeg * DEG) * Math.cos(dec * DEG) * Math.sin(wsRad) +
      wsRad * Math.sin(latDeg * DEG) * Math.sin(dec * DEG));
  return Math.max(0, h0Wh) / 1000;                  // kWh/m²/day
}

/** Erbs monthly diffuse fraction (Hd/H) from clearness index and sunset hour angle. */
function erbsDiffuseFraction(kt: number, sunsetDeg: number): number {
  let frac: number;
  if (sunsetDeg <= 81.4) {
    frac = 1.391 - 3.560 * kt + 4.189 * kt * kt - 2.137 * kt * kt * kt;
  } else {
    frac = 1.311 - 3.022 * kt + 3.427 * kt * kt - 1.821 * kt * kt * kt;
  }
  return Math.max(0, Math.min(1, frac));
}

const STEP_HOURS = 0.5;

/**
 * Far-horizon obstruction elevation (degrees) at a given solar azimuth (0=N,
 * clockwise). `profile` is N evenly-spaced azimuth bins starting at due north; a
 * single-element profile is treated as a uniform horizon. Linearly interpolated.
 */
export function horizonElevationAt(azimuthDeg: number, profile: number[]): number {
  if (!profile || profile.length === 0) return 0;
  if (profile.length === 1) return profile[0];
  const n = profile.length;
  const binDeg = 360 / n;
  const pos = (((azimuthDeg % 360) + 360) % 360) / binDeg;
  const lo = Math.floor(pos) % n;
  const hi = (lo + 1) % n;
  const f = pos - Math.floor(pos);
  return profile[lo] * (1 - f) + profile[hi] * f;
}

/**
 * Sub-hourly plane-of-array irradiance samples (kW/m²) across the representative
 * day of a month. Each value is the instantaneous POA "rate"; the daily total is
 * Σ(sample × STEP_HOURS). Shared by the irradiation, thermal and clipping models
 * so all three integrate the exact same day shape.
 *
 * `horizonProfile` (optional) models FAR shading: when the sun is below the
 * distant terrain/building horizon for its azimuth, the beam component is
 * blocked for that step (diffuse + ground-reflected are retained).
 */
function poaSubHourlySamples(
  latDeg: number,
  tiltDeg: number,
  surfaceAzimuthDeg: number, // 0 = equator-facing (south in N hemisphere), E negative, W positive
  monthIndex: number,
  kt: number,
  albedo: number,
  horizonProfile?: number[],
  isTracker = false,
  gcr = 0.5,
): number[] {
  const dayOfYear = REP_DAY_OF_YEAR[monthIndex];
  const dec = declination(dayOfYear);
  const ws = sunsetHourAngle(latDeg, dec);          // degrees
  if (ws <= 0) return [];
  const wsRad = ws * DEG;

  const h0 = extraterrestrialDaily(latDeg, dayOfYear);   // kWh/m²/day
  const ghiDaily = kt * h0;                              // daily global horizontal
  const diffFrac = erbsDiffuseFraction(kt, ws);
  const diffuseDaily = diffFrac * ghiDaily;

  // Collares-Pereira & Rabl coefficients for hourly-to-daily total ratio.
  const a = 0.409 + 0.5016 * Math.sin((ws - 60) * DEG);
  const b = 0.6609 - 0.4767 * Math.sin((ws - 60) * DEG);

  const latRad = latDeg * DEG;
  const decRad = dec * DEG;
  const tiltRad = tiltDeg * DEG;
  const surfAzRad = surfaceAzimuthDeg * DEG;

  // Extraterrestrial NORMAL irradiance (W/m²) for the Perez brightness index.
  const extraNormalWm2 = GSC * eccentricity(dayOfYear);

  const samples: number[] = [];
  for (let hour = 0; hour <= 24; hour += STEP_HOURS) {
    const omegaDeg = 15 * (hour - 12);              // hour angle, degrees
    if (Math.abs(omegaDeg) >= ws) continue;          // sun below horizon
    const omega = omegaDeg * DEG;

    const cosZen =
      Math.sin(latRad) * Math.sin(decRad) +
      Math.cos(latRad) * Math.cos(decRad) * Math.cos(omega);
    if (cosZen <= 0) continue;

    // Hourly-to-daily ratios.
    const denom = Math.sin(wsRad) - wsRad * Math.cos(wsRad);
    const rt =
      (Math.PI / 24) * (a + b * Math.cos(omega)) *
      (Math.cos(omega) - Math.cos(wsRad)) / denom;
    const rd = (Math.PI / 24) * (Math.cos(omega) - Math.cos(wsRad)) / denom;

    const ghiHour = Math.max(0, rt * ghiDaily);
    const diffHour = Math.max(0, rd * diffuseDaily);
    const beamHour = Math.max(0, ghiHour - diffHour);

    // Compute solar azimuth (needed for both tracking and horizon checks)
    const sinZen = Math.sqrt(Math.max(0, 1 - cosZen * cosZen));
    let sunAzDeg = 180;
    if (sinZen > 1e-6) {
      let cosAz = (Math.sin(decRad) - Math.sin(latRad) * cosZen) / (Math.cos(latRad) * sinZen);
      cosAz = Math.max(-1, Math.min(1, cosAz));
      const azFromN = Math.acos(cosAz) / DEG;        // 0..180 from north
      sunAzDeg = omega > 0 ? 360 - azFromN : azFromN;    // afternoon → western half
    }

    let tilt = tiltRad;
    let cosInc = 0;
    if (isTracker) {
      const rot = calculateTrackerRotation(cosZen, sunAzDeg, gcr);
      tilt = rot.tiltRad;
      cosInc = rot.cosInc;
    } else {
      // Angle of incidence on the fixed tilted surface.
      cosInc =
        Math.sin(decRad) * Math.sin(latRad) * Math.cos(tiltRad) -
        Math.sin(decRad) * Math.cos(latRad) * Math.sin(tiltRad) * Math.cos(surfAzRad) +
        Math.cos(decRad) * Math.cos(latRad) * Math.cos(tiltRad) * Math.cos(omega) +
        Math.cos(decRad) * Math.sin(latRad) * Math.sin(tiltRad) * Math.cos(surfAzRad) * Math.cos(omega) +
        Math.cos(decRad) * Math.sin(tiltRad) * Math.sin(surfAzRad) * Math.sin(omega);
    }

    const rb = cosInc > 0 ? cosInc / cosZen : 0;

    // Far-horizon (terrain) shading: block the beam when the sun is below the
    // horizon obstruction for its azimuth. cosZen = sin(elevation).
    let beamFactor = 1;
    if (horizonProfile && horizonProfile.length > 0) {
      const elevDeg = Math.asin(Math.max(-1, Math.min(1, cosZen)) ) / DEG;
      if (elevDeg <= horizonElevationAt(sunAzDeg, horizonProfile)) beamFactor = 0;
    }

    // Beam with Martin–Ruiz reflection (IAM) loss at grazing incidence.
    const poaBeam = beamHour * rb * beamFactor * iamBeam(cosInc);

    // Perez (1990) anisotropic sky diffuse: isotropic background + circumsolar
    // + horizon band. DNI rate (kW/m²) = horizontal beam rate / cos(zenith).
    const dniRate = beamHour / Math.max(0.065, cosZen);
    const poaDiffuse = perezDiffusePoa({
      dhi: diffHour, dni: dniRate,
      cosZenith: cosZen, cosIncidence: cosInc,
      tiltRad: tilt, extraNormalWm2, toWm2: 1000,
    }) * iamSkyDiffuse(tilt);

    const poaReflected = ghiHour * albedo * (1 - Math.cos(tilt)) / 2 * iamGroundDiffuse(tilt);

    samples.push(Math.max(0, poaBeam + poaDiffuse + poaReflected));
  }

  return samples;
}

/**
 * Monthly-average daily plane-of-array irradiation (kWh/m²/day).
 * Integrates hourly beam/diffuse/reflected components over the representative day.
 */
function poaDailyForMonth(
  latDeg: number,
  tiltDeg: number,
  surfaceAzimuthDeg: number,
  monthIndex: number,
  kt: number,
  albedo: number,
  horizonProfile?: number[],
  isTracker = false,
  gcr = 0.5,
): number {
  const samples = poaSubHourlySamples(latDeg, tiltDeg, surfaceAzimuthDeg, monthIndex, kt, albedo, horizonProfile, isTracker, gcr);
  let poaDaily = 0;
  for (const s of samples) poaDaily += s * STEP_HOURS;
  return Math.max(0, poaDaily);
}

/**
 * First-order bifacial rear-side energy gain (fraction, e.g. 0.08 = +8%).
 * Rear irradiance is estimated as a fraction of the front POA driven by ground
 * albedo, mounting clearance (higher = more rear light) and openness (lower
 * ground-coverage ratio = more rear light), scaled by the module's bifaciality.
 * This is a calibrated engineering estimate, not a ray-traced rear-irradiance
 * model — typical results: ~5% rooftop, ~11% elevated/ground.
 */
export function bifacialGainFraction(
  bifacialityFactor = 0,
  albedo = 0.2,
  groundCoverageRatio = 0.5,
  clearanceM = 0.3,
): number {
  if (!(bifacialityFactor > 0)) return 0;
  const heightTerm = clearanceM / (clearanceM + 0.5);            // 0..~1, saturating
  const openness = 1 - Math.min(Math.max(groundCoverageRatio, 0), 0.9);
  const rearFraction = albedo * (0.35 + 0.45 * heightTerm) * (0.5 + 0.5 * openness);
  return bifacialityFactor * rearFraction;
}

/**
 * Generic monthly soiling-loss profile for India (%). Dust accumulates through
 * the dry pre-monsoon, is washed off during the monsoon, then builds again.
 * A reasonable default when site-measured soiling isn't available; override with
 * real data where possible.
 */
export function indiaMonthlySoilingLossPct(): number[] {
  //    Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec
  return [4,  5,  6,  7,  8,  6,  2,  1,  2,  4,  5,  4];
}

/**
 * Energy-weighted inverter clipping factor (0–1) for a month: the fraction of
 * post-loss DC energy that the inverter can actually deliver as AC, given its AC
 * power cap. Returns 1 when no inverter limit is supplied (DC-only estimate).
 *
 * Instantaneous AC-equivalent DC power scales linearly with POA irradiance:
 *   P(t) = scaleKwPerPoa × poa(t)
 * where scaleKwPerPoa bundles kWp, system losses, thermal derating and shading.
 * Clipping caps each sample at the inverter AC rating, so:
 *   clipFactor = Σ min(P, P_ac_max) / Σ P
 */
function clippingFactorForMonth(
  samples: number[],
  scaleKwPerPoa: number,
  inverterAcKw: number,
): number {
  if (!(inverterAcKw > 0) || scaleKwPerPoa <= 0) return 1;
  let delivered = 0;
  let potential = 0;
  for (const poa of samples) {
    const p = scaleKwPerPoa * poa;
    if (p <= 0) continue;
    potential += p;
    delivered += Math.min(p, inverterAcKw);
  }
  return potential > 0 ? delivered / potential : 1;
}

/**
 * Energy-weighted thermal derating factor for a representative day.
 *
 * Implements the exact datasheet NOCT cell-temperature model:
 *   Tcell = Tamb + (NOCT − 20) / 800 · G_poa      [°C, G_poa in W/m²]
 *   f(G)  = 1 + γPmax · (Tcell − 25)
 *
 * The factor is weighted by the POA energy produced in each sub-hourly step so
 * that high-irradiance midday hours (hotter cells, more energy) dominate, which
 * is what makes the annual figure match a datasheet/PVsyst-style calculation
 * rather than the earlier flat-NOCT approximation. Returns 1 when ambient
 * temperature is unavailable.
 */
function thermalFactorForMonth(
  latDeg: number,
  tiltDeg: number,
  surfaceAzimuthDeg: number,
  monthIndex: number,
  kt: number,
  albedo: number,
  ambientTempC: number | undefined,
  tempCoeffPmax: number,
  noct: number,
  isTracker = false,
  gcr = 0.5,
): number {
  if (ambientTempC === undefined || !Number.isFinite(ambientTempC)) return 1;

  // Reuse the exact POA day-shape from the irradiation model (Perez sky + IAM
  // included) rather than re-deriving it — the thermal weighting only needs the
  // per-step POA rate, and this keeps the two models permanently in sync.
  const samples = poaSubHourlySamples(
    latDeg, tiltDeg, surfaceAzimuthDeg, monthIndex, kt, albedo, undefined, isTracker, gcr,
  );

  let weightedFactor = 0;  // Σ (POA energy × f)
  let totalEnergy = 0;     // Σ (POA energy)

  for (const poaHour of samples) {
    if (poaHour <= 0) continue;

    // poaHour is kWh/m² accrued over a 1-hour rate ⇒ instantaneous plane-of-array
    // power in W/m² is poaHour × 1000.
    const gPoa = poaHour * 1000;
    const tCell = ambientTempC + (noct - 20) / 800 * gPoa;
    const f = Math.max(0.4, 1 + tempCoeffPmax * (tCell - 25));

    const energy = poaHour * STEP_HOURS;
    weightedFactor += energy * f;
    totalEnergy += energy;
  }

  return totalEnergy > 0 ? weightedFactor / totalEnergy : 1;
}

/**
 * Monthly plane-of-array irradiation (kWh/m²/month) for an array orientation.
 * Exposed so other panels can reuse the irradiance model.
 */
export function monthlyPoaIrradiation(
  latitude: number,
  tiltDeg: number,
  azimuthDeg: number,
  monthlyClearness: number[] = DEFAULT_MONTHLY_KT,
  albedo = 0.2,
  horizonProfile?: number[],
  isTracker = false,
  gcr = 0.5,
): number[] {
  const surfaceAzimuth = azimuthDeg - 180;
  return DAYS_IN_MONTH.map((days, m) =>
    poaDailyForMonth(latitude, tiltDeg, surfaceAzimuth, m, monthlyClearness[m], albedo, horizonProfile, isTracker, gcr) * days
  );
}

/**
 * Monthly energy-weighted thermal derating factors (12 values, 0–1) for an
 * array orientation, using the datasheet NOCT model and the supplied monthly
 * ambient temperatures. Returns an array of 1s when no ambient data is given.
 */
export function monthlyThermalFactors(
  latitude: number,
  tiltDeg: number,
  azimuthDeg: number,
  tempCoeffPmax: number,
  noct: number,
  monthlyClearness: number[] = DEFAULT_MONTHLY_KT,
  monthlyTempC?: number[],
  albedo = 0.2,
  isTracker = false,
  gcr = 0.5,
): number[] {
  const surfaceAzimuth = azimuthDeg - 180;
  return DAYS_IN_MONTH.map((_d, m) =>
    thermalFactorForMonth(
      latitude, tiltDeg, surfaceAzimuth, m,
      monthlyClearness[m], albedo,
      monthlyTempC?.[m], tempCoeffPmax, noct,
      isTracker, gcr,
    )
  );
}

export function calculateEnergyYield(input: EnergyYieldInput): EnergyYieldResult {
  const {
    panelCount,
    moduleWattage,
    latitude = 28.6,
    tiltDeg = Math.abs(latitude),
    // Default array azimuth faces the equator: 180 (south) in the northern
    // hemisphere, 0 (north) in the southern hemisphere. The previous fixed 180
    // default pointed southern-hemisphere arrays AWAY from the sun, collapsing
    // their estimated yield.
    azimuthDeg = latitude >= 0 ? 180 : 0,
    shadingFactor = 1,
    albedo = 0.2,
    monthlyClearness = DEFAULT_MONTHLY_KT,
    tempCoeffPmax = -0.0035,
    noct = 44,
    monthlyTempC,
    systemLosses = 0.10,
    inverterAcKw,
    bifacialityFactor = 0,
    groundCoverageRatio = 0.5,
    bifacialClearanceM = 0.3,
    horizonProfile,
    monthlySoilingLossPct,
    degradationRate = 0.5,
    years = 25,
  } = input;

  const systemKw = (panelCount * moduleWattage) / 1000;
  const shade = Math.max(0, Math.min(1, shadingFactor));
  const isTracker = input.structureType === 'sat_single_axis';
  const gcr = input.groundCoverageRatio ?? 0.5;

  // Monthly POA irradiation (kWh/m²) for this orientation, including far-horizon
  // (terrain/skyline) beam shading when a horizon profile is supplied.
  const monthlyPoa = monthlyPoaIrradiation(latitude, tiltDeg, azimuthDeg, monthlyClearness, albedo, horizonProfile, isTracker, gcr);

  // Bifacial rear-side gain (constant multiplicative factor) and per-month
  // soiling loss factor (1 − soiling). Both default to no effect.
  const bifacialGain = bifacialGainFraction(bifacialityFactor, albedo, groundCoverageRatio, bifacialClearanceM);
  const soilingActive = !!monthlySoilingLossPct && monthlySoilingLossPct.length >= 12;
  const soilingFactor = (m: number) =>
    soilingActive ? Math.max(0, 1 - (monthlySoilingLossPct![m] || 0) / 100) : 1;

  // Datasheet-driven thermal derating (exact NOCT model).
  //
  // For each month, cell temperature is integrated across the day from the
  // instantaneous plane-of-array irradiance:
  //   Tcell = Tamb + (NOCT − 20)/800 · G_poa,   f = 1 + γPmax·(Tcell − 25)
  // and energy-weighted so hot, high-output midday hours dominate. This matches
  // a datasheet/PVsyst-style yield rather than absorbing all thermal loss into
  // the flat system-loss term.
  const thermalFactors = monthlyThermalFactors(
    latitude, tiltDeg, azimuthDeg, tempCoeffPmax, noct, monthlyClearness, monthlyTempC, albedo, isTracker, gcr,
  );

  // The explicit thermal model is only active when ambient temperature is
  // available. When it is, `systemLosses` must exclude temperature (default 10%).
  // When it is NOT (e.g. no site location yet), the thermal factors are all 1,
  // so we add back a typical bundled temperature loss (~4%) to avoid optimistic
  // estimates — keeping the no-location fallback close to the classic ~14% PR.
  const thermalActive = !!monthlyTempC && monthlyTempC.length >= 12
    && monthlyTempC.every(Number.isFinite);
  const effectiveLossFactor = thermalActive
    ? (1 - systemLosses)
    : (1 - systemLosses) * 0.96;

  // Inverter clipping: cap instantaneous AC output at the inverter rating and
  // model the resulting loss sub-hourly. Each month's clip factor is computed
  // from the same POA day-shape used for irradiation/thermal, scaled by kWp,
  // losses, that month's thermal derate and shading.
  const surfaceAzimuth = azimuthDeg - 180;
  const monthlyClip = DAYS_IN_MONTH.map((_d, m) => {
    if (!(inverterAcKw && inverterAcKw > 0)) return 1;
    const samples = poaSubHourlySamples(latitude, tiltDeg, surfaceAzimuth, m, monthlyClearness[m], albedo, horizonProfile, isTracker, gcr);
    // Bifacial rear gain raises instantaneous DC and so increases clipping.
    const scaleKwPerPoa = systemKw * effectiveLossFactor * thermalFactors[m] * shade * (1 + bifacialGain);
    return clippingFactorForMonth(samples, scaleKwPerPoa, inverterAcKw);
  });

  // PV energy: at STC 1000 W/m² ⇒ 1 kW/m², so a 1 kWp array yields 1 kWh per
  // kWh/m² of POA before losses. Apply system losses, thermal derating, shading
  // and inverter clipping.
  //
  // Kept at FULL PRECISION (no per-month rounding). The previous code rounded
  // each of the 12 months before summing, so the annual total — and, once
  // aggregated across multiple sub-arrays, the whole-system figure — carried an
  // accumulated rounding bias. Callers format for display themselves.
  // Bifacial rear gain (uniform) and per-month soiling are applied on top of the
  // front-side losses, thermal derate, shading and clipping.
  const rearGain = 1 + bifacialGain;
  const monthlyKwh = monthlyPoa.map((poa, m) =>
    poa * systemKw * effectiveLossFactor * thermalFactors[m] * shade * monthlyClip[m] * soilingFactor(m) * rearGain
  );

  // Annual clipping loss (%) relative to the unclipped (DC-side) energy. Soiling
  // and bifacial gain scale clipped and unclipped equally, so the ratio (and
  // hence the clipping %) is unaffected by them.
  const unclippedYear1 = monthlyPoa.reduce(
    (s, poa, m) => s + poa * systemKw * effectiveLossFactor * thermalFactors[m] * shade * soilingFactor(m) * rearGain, 0,
  );
  const year1 = monthlyKwh.reduce((s, v) => s + v, 0);
  // Only report clipping when an inverter limit was actually supplied. (Without
  // it, year1 vs unclippedYear1 differ only by per-month rounding noise.)
  const clippingActive = !!(inverterAcKw && inverterAcKw > 0);
  const clippingLossPct = clippingActive && unclippedYear1 > 0
    ? Math.max(0, Math.round((1 - year1 / unclippedYear1) * 1000) / 10)
    : 0;

  // Lifetime with annual degradation.
  let lifetime = 0;
  for (let yr = 0; yr < years; yr++) {
    lifetime += year1 * Math.pow(1 - degradationRate / 100, yr);
  }

  const specificYield = systemKw > 0 ? Math.round(year1 / systemKw) : 0;
  const poaAnnual = monthlyPoa.reduce((s, v) => s + v, 0);

  // POA-weighted annual soiling loss (%) for transparency.
  const soilingLossPct = soilingActive && poaAnnual > 0
    ? Math.max(0, Math.round((1 - monthlyPoa.reduce((s, poa, m) => s + poa * soilingFactor(m), 0) / poaAnnual) * 1000) / 10)
    : 0;

  return {
    annualKwh: year1,
    monthlyKwh,
    year1Generation: year1,
    lifetimeGeneration: Math.round(lifetime),
    specificYield,
    poaAnnualKwhPerM2: Math.round(poaAnnual * 10) / 10,
    clippingLossPct,
    bifacialGainPct: Math.round(bifacialGain * 1000) / 10,
    soilingLossPct,
  };
}
