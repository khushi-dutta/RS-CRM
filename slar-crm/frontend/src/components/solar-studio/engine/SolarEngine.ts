/**
 * SolarEngine.ts
 * Core physics engine for calculating precise solar position,
 * geometric solar access, and relative irradiance.
 */

export interface SunPosition {
  elevation: number; // degrees
  azimuth: number;   // degrees (0 = North, 90 = East, 180 = South, 270 = West)
  zenith: number;    // degrees
}

const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;

/**
 * Calculate precise sun position for a given date/time and location.
 * Uses NREL/NOAA simplified equations which are highly accurate for general engineering.
 * @param date The exact Date object.
 * @param lat Latitude in degrees
 * @param lng Longitude in degrees
 */
export function getSunPosition(date: Date, lat: number, lng: number): SunPosition {
  // 1. Calculate Fractional Year (gamma)
  const startOfYear = new Date(date.getFullYear(), 0, 1);
  const diff = date.getTime() - startOfYear.getTime();
  const dayOfYear = Math.floor(diff / (1000 * 60 * 60 * 24)) + 1;
  const hourOfDay = date.getUTCHours() + date.getUTCMinutes() / 60 + date.getUTCSeconds() / 3600;

  // Fractional year in radians
  const gamma = (2 * Math.PI / 365) * (dayOfYear - 1 + (hourOfDay - 12) / 24);

  // 2. Equation of time (in minutes)
  const eqTime = 229.18 * (
    0.000075 
    + 0.001868 * Math.cos(gamma) 
    - 0.032077 * Math.sin(gamma) 
    - 0.014615 * Math.cos(2 * gamma) 
    - 0.040849 * Math.sin(2 * gamma)
  );

  // 3. Solar declination angle (in radians)
  const declinationRad = 
    0.006918 
    - 0.399912 * Math.cos(gamma) 
    + 0.070257 * Math.sin(gamma) 
    - 0.006758 * Math.cos(2 * gamma) 
    + 0.000907 * Math.sin(2 * gamma) 
    - 0.002697 * Math.cos(3 * gamma) 
    + 0.00148 * Math.sin(3 * gamma);

  // 4. True Solar Time
  // Offset in minutes from UTC
  const timeOffset = eqTime + 4 * lng;
  // True solar time in minutes from midnight
  let tst = hourOfDay * 60 + timeOffset;
  
  // 5. Solar Hour Angle (in degrees)
  const haDeg = (tst / 4) - 180;
  const haRad = haDeg * DEG_TO_RAD;
  const latRad = lat * DEG_TO_RAD;

  // 6. Solar Zenith and Elevation
  const cosZenith = 
    Math.sin(latRad) * Math.sin(declinationRad) + 
    Math.cos(latRad) * Math.cos(declinationRad) * Math.cos(haRad);
  
  const zenithRad = Math.acos(cosZenith);
  const elevationRad = (Math.PI / 2) - zenithRad;

  // 7. Solar Azimuth
  const cosAzimuth = -(Math.sin(latRad) * Math.cos(zenithRad) - Math.sin(declinationRad)) / 
                     (Math.cos(latRad) * Math.sin(zenithRad));
                     
  let azimuthRad = Math.acos(Math.max(-1, Math.min(1, cosAzimuth)));
  
  if (haDeg > 0) {
    // Afternoon
    azimuthRad = 2 * Math.PI - Math.acos(Math.max(-1, Math.min(1, cosAzimuth)));
  } else {
    // Morning
    azimuthRad = Math.acos(Math.max(-1, Math.min(1, cosAzimuth)));
  }

  // Convert output to degrees
  return {
    elevation: elevationRad * RAD_TO_DEG,
    azimuth: azimuthRad * RAD_TO_DEG,
    zenith: zenithRad * RAD_TO_DEG
  };
}

/**
 * Calculates the Plane of Array (POA) relative irradiance modifier.
 * Uses the cosine of the angle of incidence between the sun and the roof/module normal.
 * @param sunElevation Sun elevation in degrees
 * @param sunAzimuth Sun azimuth in degrees
 * @param surfaceTilt Surface tilt in degrees (0 = flat)
 * @param surfaceAzimuth Surface azimuth in degrees (180 = South)
 * @returns A value between 0 and 1 representing the cosine factor.
 */
export function calculateIncidentCosine(
  sunElevation: number,
  sunAzimuth: number,
  surfaceTilt: number,
  surfaceAzimuth: number
): number {
  if (sunElevation <= 0) return 0; // Sun is below horizon

  const sunZRad = (90 - sunElevation) * DEG_TO_RAD;
  const sunAzRad = sunAzimuth * DEG_TO_RAD;
  const surfTiltRad = surfaceTilt * DEG_TO_RAD;
  const surfAzRad = surfaceAzimuth * DEG_TO_RAD;

  const cosAOI = 
    Math.cos(sunZRad) * Math.cos(surfTiltRad) +
    Math.sin(sunZRad) * Math.sin(surfTiltRad) * Math.cos(sunAzRad - surfAzRad);

  return Math.max(0, cosAOI);
}

/**
 * Phase 1 geometric relative irradiance.
 * Normalizes to a 0-100 scale based purely on solar access and AOI.
 * @param solarAccess Decimal value 0-1 (Visible Sun Positions / Total Sampled Positions)
 * @param avgIncidentCosine Decimal value 0-1 representing average AOI cosine.
 */
export function calculateRelativeIrradiance(
  solarAccess: number,
  avgIncidentCosine: number
): number {
  // Peak possible is 1.0 (100%)
  return (solarAccess * avgIncidentCosine) * 100;
}
