import { getAllSampledSunPositions } from './SunPathEngine';
import { calculateRelativeIrradiance, calculateIncidentCosine } from './SolarEngine';
import { DesignRoof, DesignObstruction } from '../store/types';

// Simple types for the Engine
export interface GridPoint {
  id: string; // "roofId_x_y"
  roofId: string;
  x: number; // world x
  y: number; // world y
  z: number; // world z (height)
  gridX: number; // local grid index
  gridY: number; // local grid index
}

export interface ShadingResult {
  [pointId: string]: {
    x: number; // world x
    y: number; // world y
    solarAccess: number; // 0-1
    relativeIrradiance: number; // 0-100
  };
}

let activeWorker: Worker | null = null;

/**
 * Generate a grid of points over a roof for sampling.
 * Uses adaptive resolution depending on `isEditing` state.
 */
export function generateRoofGridPoints(roof: DesignRoof, pxPerMeter: number, isEditing: boolean): GridPoint[] {
  const resolutionM = isEditing ? 0.5 : 0.25;
  const resolutionPx = resolutionM * pxPerMeter;

  // Find bounding box
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  roof.vertices.forEach(v => {
    if (v.x < minX) minX = v.x;
    if (v.x > maxX) maxX = v.x;
    if (v.y < minY) minY = v.y;
    if (v.y > maxY) maxY = v.y;
  });

  const points: GridPoint[] = [];
  const roofZ = (roof.baseHeight || 0) + (roof.height || 3) + 0.2; // 0.2 roof thickness
  
  // Ray casting 2D bounds check (point in polygon)
  const isPointInPolygon = (x: number, y: number, vs: {x: number, y: number}[]) => {
    let inside = false;
    for (let i = 0, j = vs.length - 1; i < vs.length; j = i++) {
      const xi = vs[i].x, yi = vs[i].y;
      const xj = vs[j].x, yj = vs[j].y;
      const intersect = ((yi > y) !== (yj > y))
          && (x < (xj - xi) * (y - yi) / (yj - yi) + xi);
      if (intersect) inside = !inside;
    }
    return inside;
  };

  let gX = 0;
  for (let x = minX; x <= maxX; x += resolutionPx) {
    let gY = 0;
    for (let y = minY; y <= maxY; y += resolutionPx) {
      if (isPointInPolygon(x, y, roof.vertices)) {
        points.push({
          id: `${roof.id}_${gX}_${gY}`,
          roofId: roof.id,
          x: x / pxPerMeter,
          y: y / pxPerMeter,
          z: roofZ,
          gridX: gX,
          gridY: gY
        });
      }
      gY++;
    }
    gX++;
  }

  return points;
}

/**
 * Orchestrates the Web Worker to compute solar access and irradiance for given points.
 */
export async function calculateShadingForPoints(
  points: GridPoint[],
  obstructions: DesignObstruction[],
  lat: number,
  lng: number,
  roofTilt: number,
  roofAzimuth: number,
  pxPerMeter: number,
  onProgress?: (p: number) => void
): Promise<ShadingResult> {
  return new Promise((resolve, reject) => {
    if (activeWorker) {
      activeWorker.terminate();
    }

    activeWorker = new Worker(new URL('./ShadingEngine.worker.ts', import.meta.url), { type: 'module' });

    // Generate accurate Sun Paths dynamically
    const sunPaths = getAllSampledSunPositions(lat, lng);

    activeWorker.onmessage = (e) => {
      const { type, results, progress } = e.data;
      if (type === 'progress' && onProgress) {
        onProgress(progress);
      } else if (type === 'complete') {
        // Map raw solar access results to relative irradiance
        const finalResults: ShadingResult = {};
        
        // Calculate average incident cosine across all daylight hours
        let totalAOI = 0;
        let validPaths = 0;
        for (const sp of sunPaths) {
          const aoi = calculateIncidentCosine(sp.position.elevation, sp.position.azimuth, roofTilt, roofAzimuth);
          if (aoi > 0) {
            totalAOI += aoi;
            validPaths++;
          }
        }
        const avgIncidentCosine = validPaths > 0 ? (totalAOI / validPaths) : 0;

        for (const pt of points) {
          const solarAccess = results[pt.id] || 0; // 0 to 1
          const relativeIrrad = calculateRelativeIrradiance(solarAccess, avgIncidentCosine);
          
          finalResults[pt.id] = {
            x: pt.x,
            y: pt.y,
            solarAccess,
            relativeIrradiance: relativeIrrad
          };
        }
        
        resolve(finalResults);
        activeWorker?.terminate();
        activeWorker = null;
      }
    };

    activeWorker.onerror = (err) => {
      console.error('ShadingEngine Worker Error:', err);
      reject(err);
      activeWorker?.terminate();
      activeWorker = null;
    };

    activeWorker.postMessage({
      points,
      sunPaths,
      obstructions,
      pxPerMeter
    });
  });
}
