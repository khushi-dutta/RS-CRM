import { getAllSampledSunPositions } from './SunPathEngine';
import { calculateRelativeIrradiance } from './SolarEngine';
import { buildObstructionOccluders, buildModuleQuad, type Occluder } from './shadingGeometry';
import type { DesignRoof, DesignObstruction } from '../store/types';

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

/** A module enriched with the geometry needed to build a self-shading quad. */
export interface ModuleAccessPoint {
  id: string;
  x: number; // px (canvas)
  y: number; // px (canvas)
  z?: number; // metres (roof + mount height of the module centre)
  tiltDeg?: number;
  azimuthDeg?: number;   // 0=N, 90=E, 180=S
  lengthM?: number;
  widthM?: number;
  orientation?: 'portrait' | 'landscape';
}

let activeWorker: Worker | null = null;

/**
 * Generate a grid of points over a roof for sampling.
 * Uses adaptive resolution depending on `isEditing` state.
 */
export function generateRoofGridPoints(roof: DesignRoof, pxPerMeter: number, isEditing: boolean): GridPoint[] {
  const resolutionM = isEditing ? 0.5 : 0.25;
  const resolutionPx = resolutionM * pxPerMeter;

  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  roof.vertices.forEach(v => {
    if (v.x < minX) minX = v.x;
    if (v.x > maxX) maxX = v.x;
    if (v.y < minY) minY = v.y;
    if (v.y > maxY) maxY = v.y;
  });

  const roofZ = (roof.baseHeight || 0) + (roof.height ?? 3) + 0.2; // 0.2 roof thickness

  const isPointInPolygon = (x: number, y: number, vs: { x: number; y: number }[]) => {
    let inside = false;
    for (let i = 0, j = vs.length - 1; i < vs.length; j = i++) {
      const xi = vs[i].x, yi = vs[i].y;
      const xj = vs[j].x, yj = vs[j].y;
      const intersect = ((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / (yj - yi) + xi);
      if (intersect) inside = !inside;
    }
    return inside;
  };

  const points: GridPoint[] = [];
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
          gridY: gY,
        });
      }
      gY++;
    }
    gX++;
  }
  return points;
}

/** Build tilted-module quad occluders (metres) from enriched module points. */
function buildModuleOccluders(modules: ModuleAccessPoint[], pxPerMeter: number, defaultRoofZ: number): Occluder[] {
  const out: Occluder[] = [];
  for (const m of modules) {
    if (m.tiltDeg === undefined || m.azimuthDeg === undefined || !m.lengthM || !m.widthM) continue;
    const slopeDimM = m.orientation === 'landscape' ? m.widthM : m.lengthM;
    const widthDimM = m.orientation === 'landscape' ? m.lengthM : m.widthM;
    out.push(buildModuleQuad({
      id: m.id,
      cx: m.x / pxPerMeter,
      cy: m.y / pxPerMeter,
      cz: m.z ?? defaultRoofZ,
      slopeDimM,
      widthDimM,
      tiltDeg: m.tiltDeg,
      azimuthDeg: m.azimuthDeg,
    }));
  }
  return out;
}

function runWorker(
  points: { id: string; x: number; y: number; z: number }[],
  occluders: Occluder[],
  lat: number,
  lng: number,
  excludeSelf: boolean,
  skyViewFactor: number,
  onProgress?: (p: number) => void,
): Promise<Record<string, number>> {
  return new Promise((resolve, reject) => {
    if (activeWorker) activeWorker.terminate();
    activeWorker = new Worker(new URL('./ShadingEngine.worker.ts', import.meta.url), { type: 'module' });
    const sunPaths = getAllSampledSunPositions(lat, lng);

    activeWorker.onmessage = (e) => {
      const { type, results, progress } = e.data;
      if (type === 'progress' && onProgress) onProgress(progress);
      else if (type === 'complete') {
        resolve(results as Record<string, number>);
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
    activeWorker.postMessage({ points, sunPaths, occluders, excludeSelf, skyViewFactor });
  });
}

/**
 * Orchestrates the Web Worker to compute solar access and irradiance for a roof
 * grid. Module quads (when supplied) cast self/row shadows onto the roof too.
 */
export async function calculateShadingForPoints(
  points: GridPoint[],
  obstructions: DesignObstruction[],
  lat: number,
  lng: number,
  _roofTilt: number,
  _roofAzimuth: number,
  pxPerMeter: number,
  onProgress?: (p: number) => void,
  moduleOccluders: Occluder[] = [],
  skyViewFactor = 1,
): Promise<ShadingResult> {
  const occluders = [...buildObstructionOccluders(obstructions, pxPerMeter), ...moduleOccluders];
  const results = await runWorker(points, occluders, lat, lng, false, skyViewFactor, onProgress);

  // The worker returns an energy-weighted solar-access fraction (0..1) per point.
  // AOI is uniform across a planar roof, so the irradiance map = solar access.
  const finalResults: ShadingResult = {};
  for (const pt of points) {
    const solarAccess = results[pt.id] ?? 0;
    finalResults[pt.id] = {
      x: pt.x,
      y: pt.y,
      solarAccess,
      relativeIrradiance: calculateRelativeIrradiance(solarAccess, 1),
    };
  }
  return finalResults;
}

/**
 * Per-module solar access (0-100), computed client-side via the shading worker.
 *
 * Obstructions use TRUE polygon footprints (not bounding boxes), and every other
 * module is included as a tilted-quad occluder so inter-row self-shading lowers
 * the figure. Each module excludes its own quad. Returns the energy-weighted
 * fraction of annual sun reaching each module — the Solar Access / TSRF figure.
 */
export async function calculateModuleSolarAccess(
  modules: ModuleAccessPoint[],
  obstructions: DesignObstruction[],
  lat: number,
  lng: number,
  pxPerMeter: number,
  defaultRoofZ = 3.2,
  onProgress?: (p: number) => void,
  skyViewFactor = 1,
): Promise<Record<string, number>> {
  if (modules.length === 0) return {};

  const points = modules.map((m) => ({
    id: m.id,
    x: m.x / pxPerMeter,
    y: m.y / pxPerMeter,
    z: m.z ?? defaultRoofZ,
  }));

  const occluders = [
    ...buildObstructionOccluders(obstructions, pxPerMeter),
    ...buildModuleOccluders(modules, pxPerMeter, defaultRoofZ),
  ];

  const raw = await runWorker(points, occluders, lat, lng, true, skyViewFactor, onProgress);

  const out: Record<string, number> = {};
  for (const m of modules) {
    const access = raw[m.id] ?? 1; // 0..1 energy weighted
    out[m.id] = Math.round(access * 1000) / 10; // 0-100, 1 decimal
  }
  return out;
}

/** Build module quad occluders for reuse by the roof heatmap (so module shadows show). */
export function buildModuleOccludersForHeatmap(modules: ModuleAccessPoint[], pxPerMeter: number, defaultRoofZ = 3.2): Occluder[] {
  return buildModuleOccluders(modules, pxPerMeter, defaultRoofZ);
}
