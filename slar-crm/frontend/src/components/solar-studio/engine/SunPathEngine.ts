import { getSunPosition, SunPosition } from './SolarEngine';
import * as THREE from 'three';

export interface SunPathHour {
  hour: number;
  date: Date;
  position: SunPosition;
  vector: THREE.Vector3; // Direction vector towards the sun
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

  for (let m = 0; m < 12; m++) {
    // 15th of the month at midnight UTC
    const baseDate = new Date(Date.UTC(year, m, 15, 0, 0, 0));
    
    // Day of year calculation
    const startOfYear = new Date(Date.UTC(year, 0, 1));
    const dayOfYear = Math.floor((baseDate.getTime() - startOfYear.getTime()) / 86400000) + 1;

    const hours: SunPathHour[] = [];

    // Sample every hour from 0 to 23
    for (let h = 0; h < 24; h++) {
      // Local time equivalent. 
      // Approximate UTC time by subtracting timezone offset from longitude (15 deg = 1 hr)
      const offsetHrs = lng / 15;
      const utcHour = h - offsetHrs;
      
      const sampleDate = new Date(Date.UTC(year, m, 15, Math.floor(utcHour), (utcHour % 1) * 60, 0));
      const pos = getSunPosition(sampleDate, lat, lng);

      // Only include daylight hours (elevation > 0)
      if (pos.elevation > 0) {
        // Convert azimuth and elevation to a 3D direction vector
        // In Three.js: +Y is Up. Azimuth 0 is North (-Z), 90 is East (+X), 180 is South (+Z), 270 is West (-X)
        const elRad = pos.elevation * (Math.PI / 180);
        const azRad = pos.azimuth * (Math.PI / 180);
        
        // Spherical to Cartesian mapping for ThreeJS coordinate system
        const dir = new THREE.Vector3(
          Math.cos(elRad) * Math.sin(azRad),
          Math.sin(elRad),
          -Math.cos(elRad) * Math.cos(azRad)
        );
        
        hours.push({
          hour: h,
          date: sampleDate,
          position: pos,
          vector: dir.normalize()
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
 * This is the dataset used for the Solar Access raycasting computation.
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
