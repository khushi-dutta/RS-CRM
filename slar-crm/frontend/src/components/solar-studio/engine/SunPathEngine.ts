import type { SunPosition } from './SolarEngine';
import { calculateSolarPosition, estimateTimezoneOffsetMinutes } from '../../../utils/solar-calculations';
import * as THREE from 'three';

export interface SunPathHour {
  hour: number;
  date: Date;
  position: SunPosition;
  /** Direction toward the sun in Three.js convention (x=east, y=up, z=south). For 3D visualization. */
  vector: THREE.Vector3;
  /**
   * Direction toward the sun in the shading/world convention used by the grid
   * sampler and the ray-casting worker: x=east, y=south(+canvas-y), z=up.
   * This MUST match the coordinate frame of the grid points / obstructions.
   */
  shadeDir: { x: number; y: number; z: number };
  /**
   * Clear-sky global-horizontal irradiance weight (W/m²) for this sun position
   * = beamWeight + diffuseWeight. Used to weight solar-access / TSRF so low-sun
   * hours count less than midday.
   */
  weight: number;
  /** Direct-beam component of the weight (W/m²) — blocked entirely when the sun
   *  ray is occluded. */
  beamWeight: number;
  /** Sky-diffuse component of the weight (W/m²) — comes from the whole sky dome,
   *  so a near obstruction only removes part of it (via the sky-view factor),
   *  not all of it. */
  diffuseWeight: number;
}

export interface MonthlySunPath {
  monthIndex: number;
  monthName: string;
  dayOfYear: number;
  hours: SunPathHour[];
}

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
];

const DEG = Math.PI / 180;
const SOLAR_CONSTANT = 1361; // W/m²

/**
 * Kasten–Young relative optical air mass.
 * Accurate down to the horizon (unlike the naive 1/sin(elevation)).
 */
function airMass(elevationDeg: number): number {
  if (elevationDeg <= 0) return Infinity;
  const z = 90 - elevationDeg; // zenith angle (deg)
  return 1 / (Math.cos(z * DEG) + 0.50572 * Math.pow(96.07995 - z, -1.6364));
}

/** Sky-diffuse share of clear-sky GHI (diffuse-on-horizontal ÷ beam-on-horizontal). */
const DIFFUSE_SHARE = 0.10;

/**
 * Simple clear-sky model (Meinel): direct-normal projected onto the horizontal
 * (beam) plus an isotropic diffuse term, in W/m². Returned SEPARATELY so the
 * shading model can block only the beam while letting the diffuse remain
 * (partially) available — a far more realistic Solar Access than treating a
 * blocked sun position as a total loss of all irradiance.
 */
function clearSkyComponents(elevationDeg: number): { beam: number; diffuse: number } {
  if (elevationDeg <= 0) return { beam: 0, diffuse: 0 };
  const am = airMass(elevationDeg);
  if (!Number.isFinite(am)) return { beam: 0, diffuse: 0 };
  const sinEl = Math.sin(elevationDeg * DEG);
  const dni = SOLAR_CONSTANT * Math.pow(0.7, Math.pow(am, 0.678));
  const beamHorizontal = dni * sinEl;
  const diffuseHorizontal = DIFFUSE_SHARE * dni * sinEl;
  return { beam: beamHorizontal, diffuse: diffuseHorizontal };
}

/**
 * Build the shading-frame sun direction (x=east, y=south, z=up).
 * Azimuth convention: 0=N, 90=E, 180=S, 270=W.
 *  - east  =  cos(el) * sin(az)
 *  - south = -cos(el) * cos(az)   (canvas +y points south)
 *  - up    =  sin(el)
 */
function shadeDirection(elevationDeg: number, azimuthDeg: number) {
  const el = elevationDeg * DEG;
  const az = azimuthDeg * DEG;
  const cosEl = Math.cos(el);
  return {
    x: cosEl * Math.sin(az),
    y: -cosEl * Math.cos(az),
    z: Math.sin(el),
  };
}

/**
 * Generates representative sun paths for the 15th of every month.
 * @param lat Latitude
 * @param lng Longitude
 * @returns Array of 12 monthly sun paths
 */
export function generateMonthlySunPaths(lat: number, lng: number): MonthlySunPath[] {
  const paths: MonthlySunPath[] = [];

  // Use a non-leap year as reference
  const year = 2023;

  // Single canonical sun-position engine (SunCalc, via calculateSolarPosition)
  // shared with the Sun-Path panel and the shadow engine, so the heatmap, the 3D
  // arcs and the panel can never disagree. We sample LOCAL CLOCK time at the
  // site; the site timezone is estimated from longitude (~15°/h) when not given.
  const tzOffsetMin = estimateTimezoneOffsetMinutes(lng);

  for (let m = 0; m < 12; m++) {
    // 15th of the month — day of year for the representative day.
    const baseDate = new Date(Date.UTC(year, m, 15, 0, 0, 0));
    const startOfYear = new Date(Date.UTC(year, 0, 1));
    const dayOfYear = Math.floor((baseDate.getTime() - startOfYear.getTime()) / 86400000) + 1;

    const hours: SunPathHour[] = [];

    // Sample every 30 minutes from local 04:00 to 20:00 for a smooth path.
    for (let h = 4; h <= 20; h += 0.5) {
      const hourInt = Math.floor(h);
      const minute = Math.round((h - hourInt) * 60);

      const sp = calculateSolarPosition(lat, lng, 15, m + 1, hourInt, minute, tzOffsetMin, year);

      // Only include daylight hours (elevation > 0)
      if (sp.elevation > 0) {
        const pos: SunPosition = {
          elevation: sp.elevation,
          azimuth: sp.azimuth,
          zenith: 90 - sp.elevation,
        };
        const elRad = pos.elevation * DEG;
        const azRad = pos.azimuth * DEG;

        // Three.js viz vector (y = up).
        const dir = new THREE.Vector3(
          Math.cos(elRad) * Math.sin(azRad),
          Math.sin(elRad),
          -Math.cos(elRad) * Math.cos(azRad)
        ).normalize();

        // Absolute UTC instant for this local wall-clock sample.
        const sampleDate = new Date(Date.UTC(year, m, 15, hourInt, minute) - tzOffsetMin * 60_000);

        const { beam, diffuse } = clearSkyComponents(pos.elevation);
        hours.push({
          hour: h,
          date: sampleDate,
          position: pos,
          vector: dir,
          shadeDir: shadeDirection(pos.elevation, pos.azimuth),
          weight: beam + diffuse,
          beamWeight: beam,
          diffuseWeight: diffuse,
        });
      }
    }

    paths.push({
      monthIndex: m,
      monthName: MONTH_NAMES[m],
      dayOfYear,
      hours
    });
  }

  return paths;
}

/**
 * Returns a flat array of all daylight SunPathHours across the 12 sampled days.
 * This is the dataset used for the Solar Access / irradiance raycasting.
 */
export function getAllSampledSunPositions(lat: number, lng: number): SunPathHour[] {
  const paths = generateMonthlySunPaths(lat, lng);
  const allPos: SunPathHour[] = [];
  for (const path of paths) {
    for (const h of path.hours) {
      allPos.push(h);
    }
  }
  return allPos;
}
