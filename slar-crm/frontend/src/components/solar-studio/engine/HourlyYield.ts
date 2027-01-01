// =============================================================================
// Full hourly PV yield simulation.
// Each imported TMY record passes through solar geometry, Perez (1990)
// anisotropic irradiance transposition with Martin–Ruiz incidence-angle
// modifiers, air-mass spectral modifier, NOCT cell temperature, DC power,
// part-load inverter efficiency and AC clipping.
// =============================================================================

import { bifacialGainFraction, horizonElevationAt, calculateTrackerRotation } from './EnergyYield';
import { perezDiffusePoa, iamBeam, iamSkyDiffuse, iamGroundDiffuse } from './Transposition';
import type { HourlyWeatherRecord } from './TMYImport';
import { MODULE_DATABASE, INVERTER_DATABASE, getWiredSubArrays } from '../store/designStore';

const DEG = Math.PI / 180;
const DAYS_BEFORE_MONTH = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];

export interface HourlyYieldInput {
  weather: HourlyWeatherRecord[];
  panelCount: number;
  moduleWattage: number;
  latitude: number;
  tiltDeg: number;
  azimuthDeg: number;
  shadingFactor?: number;
  albedo?: number;
  tempCoeffPmax?: number;
  noct?: number;
  systemLosses?: number;
  inverterAcKw?: number;
  inverterNominalEfficiency?: number;
  bifacialityFactor?: number;
  groundCoverageRatio?: number;
  bifacialClearanceM?: number;
  horizonProfile?: number[];
  monthlySoilingLossPct?: number[];
  degradationRate?: number;
  years?: number;
  structureType?: string;
}

export interface HourlyYieldResult {
  annualKwh: number;
  monthlyKwh: number[];
  lifetimeGeneration: number;
  specificYield: number;
  poaAnnualKwhPerM2: number;
  clippingLossPct: number;
  inverterLossPct: number;
  temperatureLossPct: number;
  spectralGainPct: number;
  simulatedHours: number;
  model: 'hourly-8760';
}

interface SolarPosition {
  cosZenith: number;
  zenithDeg: number;
  azimuthDeg: number;
  airMass: number;
}

export function solarPosition(latitudeDeg: number, dayOfYear: number, localHour: number): SolarPosition {
  const lat = latitudeDeg * DEG;
  const gamma = 2 * Math.PI / 365 * (dayOfYear - 1 + (localHour - 12) / 24);
  const decl = 0.006918 - 0.399912 * Math.cos(gamma) + 0.070257 * Math.sin(gamma)
    - 0.006758 * Math.cos(2 * gamma) + 0.000907 * Math.sin(2 * gamma)
    - 0.002697 * Math.cos(3 * gamma) + 0.00148 * Math.sin(3 * gamma);
  const hourAngle = 15 * (localHour - 12) * DEG;
  const cosZenith = Math.max(-1, Math.min(1,
    Math.sin(lat) * Math.sin(decl) + Math.cos(lat) * Math.cos(decl) * Math.cos(hourAngle),
  ));
  const zenith = Math.acos(cosZenith);
  const elevation = Math.PI / 2 - zenith;
  // NOAA convention converted to clockwise from north.
  const azimuth = Math.atan2(
    Math.sin(hourAngle),
    Math.cos(hourAngle) * Math.sin(lat) - Math.tan(decl) * Math.cos(lat),
  ) / DEG + 180;
  const zenithDeg = zenith / DEG;
  const airMass = cosZenith > 0
    ? 1 / (cosZenith + 0.50572 * Math.max(0.1, 96.07995 - zenithDeg) ** -1.6364)
    : Infinity;
  return {
    cosZenith: elevation > 0 ? cosZenith : 0,
    zenithDeg,
    azimuthDeg: ((azimuth % 360) + 360) % 360,
    airMass,
  };
}

function erbsHourlyDiffuseFraction(kt: number): number {
  if (kt <= 0.22) return 1 - 0.09 * kt;
  if (kt <= 0.8) return 0.9511 - 0.1604 * kt + 4.388 * kt ** 2 - 16.638 * kt ** 3 + 12.336 * kt ** 4;
  return 0.165;
}

/** First-order crystalline-silicon spectral response from absolute air mass. */
export function spectralModifier(airMass: number): number {
  if (!Number.isFinite(airMass)) return 0;
  const am = Math.min(10, Math.max(1, airMass));
  // Normalized near AM1.5; bounded because TMY lacks a full spectral distribution.
  return Math.max(0.94, Math.min(1.03, 1.01 - 0.012 * (am - 1.5) - 0.001 * (am - 1.5) ** 2));
}

export function inverterEfficiency(loadFraction: number, nominalEfficiency = 0.98): number {
  if (!(loadFraction > 0)) return 0;
  const points: Array<[number, number]> = [
    [0.005, 0.72], [0.02, 0.90], [0.05, 0.95], [0.10, 0.97],
    [0.20, 0.982], [0.50, 0.988], [1.00, 0.985], [1.30, 0.978],
  ];
  const x = Math.min(1.3, loadFraction);
  let relative = points[0][1];
  for (let i = 1; i < points.length; i++) {
    if (x <= points[i][0]) {
      const [x0, y0] = points[i - 1], [x1, y1] = points[i];
      relative = y0 + (y1 - y0) * (x - x0) / (x1 - x0);
      break;
    }
    relative = points[i][1];
  }
  return Math.max(0, Math.min(1, relative * nominalEfficiency / 0.985));
}

function hourlyPoa(record: HourlyWeatherRecord, input: HourlyYieldInput): { poaWm2: number; spectral: number } {
  const doy = DAYS_BEFORE_MONTH[record.month - 1] + record.day;
  const sun = solarPosition(input.latitude, doy, record.hour + record.minute / 60 + 0.5);
  if (sun.cosZenith <= 0 || record.ghiWm2 <= 0) return { poaWm2: 0, spectral: 0 };
  const ecc = 1 + 0.033 * Math.cos(2 * Math.PI * doy / 365);
  const extraterrestrialHorizontal = 1361 * ecc * sun.cosZenith;
  let dhi = record.dhiWm2;
  let dni = record.dniWm2;
  if (!(dhi !== undefined && dni !== undefined)) {
    const kt = Math.max(0, Math.min(1.2, record.ghiWm2 / Math.max(1, extraterrestrialHorizontal)));
    dhi = record.ghiWm2 * erbsHourlyDiffuseFraction(kt);
    dni = Math.max(0, (record.ghiWm2 - dhi) / Math.max(0.065, sun.cosZenith));
  }
  
  const isTracker = input.structureType === 'sat_single_axis';
  const gcr = input.groundCoverageRatio ?? 0.5;
  
  let tilt = input.tiltDeg * DEG;
  let cosIncidence = 0;
  if (isTracker) {
    const rot = calculateTrackerRotation(sun.cosZenith, sun.azimuthDeg, gcr);
    tilt = rot.tiltRad;
    cosIncidence = rot.cosInc;
  } else {
    const sunZen = sun.zenithDeg * DEG;
    const azDiff = (sun.azimuthDeg - input.azimuthDeg) * DEG;
    cosIncidence = Math.max(0,
      Math.cos(sunZen) * Math.cos(tilt) + Math.sin(sunZen) * Math.sin(tilt) * Math.cos(azDiff),
    );
  }
  
  const horizonBlocked = input.horizonProfile?.length
    ? (90 - sun.zenithDeg) < horizonElevationAt(sun.azimuthDeg, input.horizonProfile)
    : false;
  // Beam with Martin–Ruiz reflection (IAM) loss at grazing incidence.
  const beam = horizonBlocked ? 0 : Math.max(0, dni) * cosIncidence * iamBeam(cosIncidence);
  // Perez (1990) anisotropic sky diffuse (circumsolar + horizon brightening).
  const sky = perezDiffusePoa({
    dhi: Math.max(0, dhi), dni: Math.max(0, dni),
    cosZenith: sun.cosZenith, cosIncidence, tiltRad: tilt,
    airMass: sun.airMass, extraNormalWm2: 1361 * ecc,
  }) * iamSkyDiffuse(tilt);
  const ground = record.ghiWm2 * (input.albedo ?? 0.2) * (1 - Math.cos(tilt)) / 2 * iamGroundDiffuse(tilt);
  return { poaWm2: Math.max(0, beam + sky + ground), spectral: spectralModifier(sun.airMass) };
}

export function calculateHourlyYield(input: HourlyYieldInput): HourlyYieldResult {
  const systemKw = input.panelCount * input.moduleWattage / 1000;
  const monthlyKwh = new Array(12).fill(0);
  const shade = Math.max(0, Math.min(1, input.shadingFactor ?? 1));
  const nonThermal = 1 - Math.max(0, Math.min(0.95, input.systemLosses ?? 0.10));
  const gamma = input.tempCoeffPmax ?? -0.0035;
  const noct = input.noct ?? 44;
  const inverterRating = input.inverterAcKw && input.inverterAcKw > 0 ? input.inverterAcKw : systemKw;
  const rearGain = bifacialGainFraction(
    input.bifacialityFactor, input.albedo, input.groundCoverageRatio, input.bifacialClearanceM,
  );
  let poaWh = 0, idealDcKwh = 0, thermalDcKwh = 0, spectralDcKwh = 0, preClipAcKwh = 0, deliveredKwh = 0;

  for (const record of input.weather) {
    const { poaWm2, spectral } = hourlyPoa(record, input);
    poaWh += poaWm2;
    if (poaWm2 <= 0) continue;
    const ambient = record.tempC ?? 25;
    const cellTemp = ambient + (noct - 20) / 800 * poaWm2;
    const thermalFactor = Math.max(0, 1 + gamma * (cellTemp - 25));
    const soiling = 1 - Math.max(0, Math.min(100, input.monthlySoilingLossPct?.[record.month - 1] ?? 0)) / 100;
    const baseDc = systemKw * (poaWm2 / 1000) * nonThermal * shade * soiling * (1 + rearGain);
    const thermalDc = baseDc * thermalFactor;
    const dcKw = thermalDc * spectral;
    const eta = inverterEfficiency(dcKw / Math.max(inverterRating, 0.001), input.inverterNominalEfficiency);
    const acBeforeClip = dcKw * eta;
    const acKw = Math.min(inverterRating, acBeforeClip);
    idealDcKwh += baseDc;
    thermalDcKwh += thermalDc;
    spectralDcKwh += dcKw;
    preClipAcKwh += acBeforeClip;
    deliveredKwh += acKw;
    monthlyKwh[record.month - 1] += acKw;
  }

  const years = input.years ?? 25;
  const degradation = input.degradationRate ?? 0.5;
  let lifetime = 0;
  for (let year = 0; year < years; year++) lifetime += deliveredKwh * (1 - degradation / 100) ** year;
  return {
    annualKwh: deliveredKwh,
    monthlyKwh,
    lifetimeGeneration: Math.round(lifetime),
    specificYield: systemKw > 0 ? Math.round(deliveredKwh / systemKw) : 0,
    poaAnnualKwhPerM2: Math.round(poaWh / 100) / 10,
    clippingLossPct: preClipAcKwh > 0 ? Math.max(0, Math.round((1 - deliveredKwh / preClipAcKwh) * 1000) / 10) : 0,
    inverterLossPct: spectralDcKwh > 0 ? Math.max(0, Math.round((1 - preClipAcKwh / spectralDcKwh) * 1000) / 10) : 0,
    temperatureLossPct: idealDcKwh > 0 ? Math.round((1 - thermalDcKwh / idealDcKwh) * 1000) / 10 : 0,
    spectralGainPct: thermalDcKwh > 0 ? Math.round((spectralDcKwh / thermalDcKwh - 1) * 1000) / 10 : 0,
    simulatedHours: input.weather.length,
    model: 'hourly-8760',
  };
}

export function export8760HourlyCsv(store: any, weather: HourlyWeatherRecord[]): string {
  let csv = 'Hour,Month,Day,Hour of Day,GHI (W/m2),DNI (W/m2),DHI (W/m2),Temp (C),Wind (m/s),Cell Temp (C),POA Irradiance (W/m2),Tracker Angle (deg),DC Power (kW),AC Power (kW),Clipping Loss (kW)\n';
  
  const systemKw = getWiredSubArrays(store.inverters, store.subArrays).reduce((sum: number, sa: any) => {
    const spec = MODULE_DATABASE.find(m => m.id === sa.moduleSpecId);
    return spec ? sum + (sa.modules.length * spec.wattage) / 1000 : sum;
  }, 0);
  
  const totalInverterAcKw = store.inverters?.reduce((sum: number, inv: any) => {
    const spec = INVERTER_DATABASE.find(s => s.id === inv.inverterSpecId);
    return spec ? sum + spec.capacityKw * (inv.quantity || 1) : sum;
  }, 0) || null;
  
  const isTracker = store.subArrays[0]?.mountingConfig?.structureType === 'sat_single_axis';
  const gcr = store.subArrays[0]?.mountingConfig?.groundCoverageRatio ?? 0.5;
  const latitude = store.latitude;
  const tiltDeg = store.subArrays[0]?.tilt || 25;
  const azimuthDeg = store.subArrays[0]?.azimuth || 180;
  const albedo = store.weatherData.albedo || 0.2;
  const tempCoeffPmax = -0.0035;
  const noct = 44;
  const systemLosses = 0.10;
  
  weather.forEach((record, index) => {
    const doy = record.month > 1 ? DAYS_BEFORE_MONTH[record.month - 1] + record.day : record.day;
    const sun = solarPosition(latitude, doy, record.hour + record.minute / 60 + 0.5);
    
    let poaWm2 = 0;
    let trackerAngle = 0;
    
    if (sun.cosZenith > 0 && record.ghiWm2 > 0) {
      const ecc = 1 + 0.033 * Math.cos(2 * Math.PI * doy / 365);
      const extraterrestrialHorizontal = 1361 * ecc * sun.cosZenith;
      let dhi = record.dhiWm2;
      let dni = record.dniWm2;
      if (!(dhi !== undefined && dni !== undefined)) {
        const kt = Math.max(0, Math.min(1.2, record.ghiWm2 / Math.max(1, extraterrestrialHorizontal)));
        dhi = record.ghiWm2 * erbsHourlyDiffuseFraction(kt);
        dni = Math.max(0, (record.ghiWm2 - dhi) / Math.max(0.065, sun.cosZenith));
      }
      
      let tilt = tiltDeg * DEG;
      let cosIncidence = 0;
      if (isTracker) {
        const rot = calculateTrackerRotation(sun.cosZenith, sun.azimuthDeg, gcr);
        tilt = rot.tiltRad;
        cosIncidence = rot.cosInc;
        trackerAngle = rot.thetaRotDeg;
      } else {
        const sunZen = sun.zenithDeg * DEG;
        const azDiff = (sun.azimuthDeg - azimuthDeg) * DEG;
        cosIncidence = Math.max(0,
          Math.cos(sunZen) * Math.cos(tilt) + Math.sin(sunZen) * Math.sin(tilt) * Math.cos(azDiff),
        );
      }
      
      const beam = Math.max(0, dni) * cosIncidence * iamBeam(cosIncidence);
      const sky = perezDiffusePoa({
        dhi: Math.max(0, dhi), dni: Math.max(0, dni),
        cosZenith: sun.cosZenith, cosIncidence, tiltRad: tilt,
        airMass: sun.airMass, extraNormalWm2: 1361 * ecc,
      }) * iamSkyDiffuse(tilt);
      const ground = record.ghiWm2 * albedo * (1 - Math.cos(tilt)) / 2 * iamGroundDiffuse(tilt);
      poaWm2 = Math.max(0, beam + sky + ground);
    }
    
    const ambientC = record.tempC ?? 25;
    let cellTemp = ambientC;
    let dcKw = 0;
    let acKw = 0;
    let clippingLossKw = 0;
    
    if (poaWm2 > 0) {
      cellTemp = ambientC + (noct - 20) / 800 * poaWm2;
      const fTemp = Math.max(0.4, 1 + tempCoeffPmax * (cellTemp - 25));
      dcKw = systemKw * (poaWm2 / 1000) * fTemp * (1 - systemLosses);
      
      const nominalEfficiency = 0.985;
      const invEff = nominalEfficiency;
      const acPotential = dcKw * invEff;
      
      if (totalInverterAcKw && acPotential > totalInverterAcKw) {
        acKw = totalInverterAcKw;
        clippingLossKw = acPotential - totalInverterAcKw;
      } else {
        acKw = acPotential;
      }
    }
    
    csv += `${index + 1},${record.month},${record.day},${record.hour},${record.ghiWm2},${record.dniWm2 || 0},${record.dhiWm2 || 0},${ambientC},${record.windSpeedMs || 0},${cellTemp.toFixed(1)},${poaWm2.toFixed(1)},${trackerAngle.toFixed(1)},${dcKw.toFixed(3)},${acKw.toFixed(3)},${clippingLossKw.toFixed(3)}\n`;
  });
  
  return csv;
}
