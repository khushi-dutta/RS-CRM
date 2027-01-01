/**
 * SolarEngine.ts
 * Geometric solar-access helpers: angle-of-incidence cosine and relative
 * irradiance.
 *
 * NOTE: Sun POSITION is now computed by the single canonical engine
 * `calculateSolarPosition` (SunCalc) in `utils/solar-calculations.ts`, used by
 * the Sun-Path panel, the SunPathEngine (heatmap + 3D arcs) and the shadow
 * engine. The previous NOAA `getSunPosition` here produced slightly different
 * numbers from the panel's SunCalc model, so the heatmap and the panel could
 * disagree for the same time/place — it has been removed in favour of the one
 * shared source.
 */

export interface SunPosition {
  elevation: number; // degrees
  azimuth: number;   // degrees (0 = North, 90 = East, 180 = South, 270 = West)
  zenith: number;    // degrees
}

const DEG_TO_RAD = Math.PI / 180;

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
