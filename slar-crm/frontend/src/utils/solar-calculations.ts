// =============================================================================
// Solar Position & Shadow Calculations
// =============================================================================

import SunCalc from 'suncalc';

export interface SolarPosition {
  azimuth: number;      // degrees, 0=N clockwise
  elevation: number;    // degrees above horizon
  declination: number;  // degrees
  hourAngle: number;    // degrees
  isAboveHorizon: boolean;
}

export interface ShadowVector {
  dirX: number;
  dirY: number;
  length: number;
}

/**
 * Estimate the standard timezone offset (in minutes east of UTC) for a given
 * longitude. Real installations span ~15° per hour, so this gives a solid
 * default when no IANA/timezone-API data is available. Positive = east of UTC.
 */
export function estimateTimezoneOffsetMinutes(lng: number): number {
  return Math.round(lng / 15) * 60;
}

/**
 * Calculate solar position for a given LOCAL clock time at the project site.
 *
 * The previous implementation built the Date in the *browser's* timezone and
 * ignored `timezoneOffsetMinutes` entirely, so the computed sun position
 * depended on where the user's computer was rather than the project location —
 * giving wrong azimuth/elevation (and therefore wrong shadows) for any site
 * outside the user's own timezone.
 *
 * A JS Date is an absolute instant stored in UTC. To get the sun position for
 * a given wall-clock time at the site we must convert that local time to the
 * correct UTC instant:  UTC = localTime − timezoneOffset.
 *
 * @param timezoneOffsetMinutes Minutes east of UTC at the project site
 *        (e.g. IST = +330). If omitted/NaN it is estimated from longitude.
 */
export function calculateSolarPosition(
  lat: number,
  lng: number,
  day: number,
  month: number,
  hour: number,
  minute: number,
  timezoneOffsetMinutes: number,
  year: number = new Date().getFullYear()
): SolarPosition {
  const offset = Number.isFinite(timezoneOffsetMinutes)
    ? timezoneOffsetMinutes
    : estimateTimezoneOffsetMinutes(lng);

  // Build the absolute UTC instant for the requested local wall-clock time.
  const utcMillis = Date.UTC(year, month - 1, day, hour, minute) - offset * 60_000;
  const date = new Date(utcMillis);

  const pos = SunCalc.getPosition(date, lat, lng);

  // SunCalc returns azimuth where 0 is South, positive is West.
  // We want 0=North, clockwise (standard compass).
  const azimuthN = (pos.azimuth * 180 / Math.PI + 180 + 360) % 360;
  const elevation = pos.altitude * 180 / Math.PI;

  // SunCalc doesn't expose declination/hour angle, so compute them with the
  // standard solar-geometry equations for the same UTC instant rather than
  // returning placeholder zeros (which silently corrupted any consumer reading
  // these fields).
  const dayOfYear = Math.floor(
    (Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()) -
      Date.UTC(date.getUTCFullYear(), 0, 1)) / 86400000) + 1;

  // Cooper's declination (degrees).
  const declination = 23.45 * Math.sin((2 * Math.PI / 365) * (284 + dayOfYear));

  // Hour angle from the apparent solar time. SunCalc's elevation already
  // embeds the equation of time, so derive the hour angle by inverting the
  // standard elevation relation (more consistent than re-deriving solar time):
  //   sin(elev) = sinφ·sinδ + cosφ·cosδ·cos(ω)
  const latRad = lat * Math.PI / 180;
  const decRad = declination * Math.PI / 180;
  const elevRad = pos.altitude;
  const cosH =
    (Math.sin(elevRad) - Math.sin(latRad) * Math.sin(decRad)) /
    (Math.cos(latRad) * Math.cos(decRad));
  const hourAngleMag = Math.acos(Math.max(-1, Math.min(1, cosH))) * 180 / Math.PI;
  // Morning (sun in the east, azimuth < 180) → negative hour angle.
  const hourAngle = azimuthN < 180 ? -hourAngleMag : hourAngleMag;

  return {
    azimuth: azimuthN,
    elevation,
    declination,
    hourAngle,
    isAboveHorizon: elevation > 0,
  };
}

/**
 * Calculate shadow vector from solar position
 */
export function calculateShadowVector(
  solarPosition: SolarPosition,
  obstructionHeight: number,
  metersPerPixel: number
): ShadowVector {
  if (!solarPosition.isAboveHorizon || solarPosition.elevation <= 0) {
    return { dirX: 0, dirY: 0, length: 0 };
  }

  // Shadow length on ground
  const shadowLengthMeters = obstructionHeight / Math.tan(solarPosition.elevation * Math.PI / 180);
  const shadowLengthPixels = shadowLengthMeters / metersPerPixel;

  // Shadow direction (opposite to sun direction)
  const azimuthRad = solarPosition.azimuth * Math.PI / 180;
  const dirX = -Math.sin(azimuthRad);
  const dirY = Math.cos(azimuthRad);

  return {
    dirX,
    dirY,
    length: shadowLengthPixels,
  };
}

/**
 * Calculate shadow polygon for a cylindrical obstruction
 */
export function calculateCylinderShadow(
  centerX: number,
  centerY: number,
  radius: number,
  shadowVector: ShadowVector
): number[] {
  if (shadowVector.length === 0) return [];

  // Calculate perpendicular direction
  const perpX = -shadowVector.dirY;
  const perpY = shadowVector.dirX;

  // Four corners of shadow polygon
  const leftEdgeX = centerX + perpX * radius;
  const leftEdgeY = centerY + perpY * radius;
  const rightEdgeX = centerX - perpX * radius;
  const rightEdgeY = centerY - perpY * radius;

  const leftTipX = leftEdgeX + shadowVector.dirX * shadowVector.length;
  const leftTipY = leftEdgeY + shadowVector.dirY * shadowVector.length;
  const rightTipX = rightEdgeX + shadowVector.dirX * shadowVector.length;
  const rightTipY = rightEdgeY + shadowVector.dirY * shadowVector.length;

  return [
    leftEdgeX, leftEdgeY,
    leftTipX, leftTipY,
    rightTipX, rightTipY,
    rightEdgeX, rightEdgeY,
  ];
}

/**
 * Calculate shadow polygon for a rectangular/polygon obstruction
 */
export function calculatePolygonShadow(
  vertices: number[],
  _height: number,
  shadowVector: ShadowVector
): number[] {
  if (shadowVector.length === 0) return [];

  const shadowPolygon: number[] = [];

  // Add original vertices
  for (let i = 0; i < vertices.length; i += 2) {
    shadowPolygon.push(vertices[i], vertices[i + 1]);
  }

  // Add projected vertices (in reverse order to maintain winding)
  for (let i = vertices.length - 2; i >= 0; i -= 2) {
    const projectedX = vertices[i] + shadowVector.dirX * shadowVector.length;
    const projectedY = vertices[i + 1] + shadowVector.dirY * shadowVector.length;
    shadowPolygon.push(projectedX, projectedY);
  }

  return shadowPolygon;
}

/**
 * Calculate shadow for a tree (circular crown)
 */
export function calculateTreeShadow(
  centerX: number,
  centerY: number,
  trunkHeight: number,
  crownRadius: number,
  crownHeight: number,
  shadowVector: ShadowVector,
  solarPosition: SolarPosition
): { centerX: number; centerY: number; radiusX: number; radiusY: number; shadowAzimuthRad: number } {
  if (!solarPosition.isAboveHorizon) {
    return { centerX, centerY, radiusX: 0, radiusY: 0, shadowAzimuthRad: 0 };
  }

  // Crown center height
  const crownCenterZ = trunkHeight + crownHeight / 2;

  // Offset the crown center by its share of the full tree-height shadow.
  const totalHeight = Math.max(trunkHeight + crownHeight, 1);
  const centerRatio = crownCenterZ / totalHeight;
  const shadowCenterX = centerX + shadowVector.dirX * shadowVector.length * centerRatio;
  const shadowCenterY = centerY + shadowVector.dirY * shadowVector.length * centerRatio;

  // Shadow ellipse: semi-major axis aligned with the shadow direction (opposite
  // to sun azimuth). radiusX is the along-shadow half-length; radiusY is the
  // across-shadow half-width (equals crownRadius at any elevation). The caller
  // should rotate the ellipse by shadowAzimuthRad so the long axis follows the
  // cast shadow rather than always lying along screen-X.
  const elevationRad = solarPosition.elevation * Math.PI / 180;
  const radiusX = crownRadius + crownCenterZ / Math.tan(elevationRad) * 0.3;
  const radiusY = crownRadius;
  // Shadow direction angle (radians from +X axis, screen-coordinate convention)
  const shadowAzimuthRad = Math.atan2(shadowVector.dirY, shadowVector.dirX);

  return {
    centerX: shadowCenterX,
    centerY: shadowCenterY,
    radiusX,
    radiusY,
    shadowAzimuthRad,
  };
}
