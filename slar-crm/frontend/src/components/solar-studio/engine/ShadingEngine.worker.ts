import { SunPathHour } from './SunPathEngine';
import { DesignObstruction, DesignRoof, Point2D } from '../store/types';

// Simple Ray-AABB and Ray-Cylinder Math

interface Ray {
  origin: { x: number; y: number; z: number };
  direction: { x: number; y: number; z: number }; // normalized
}

interface WorkerInput {
  points: { id: string; x: number; y: number; z: number }[];
  sunPaths: SunPathHour[];
  obstructions: any[];
  pxPerMeter: number;
}

// Ray-cylinder intersection
function rayIntersectsCylinder(ray: Ray, center: Point2D, radius: number, height: number, baseZ: number): boolean {
  // Translate ray so cylinder is at origin
  const dx = ray.origin.x - center.x;
  const dy = ray.origin.y - center.y;
  
  const a = ray.direction.x * ray.direction.x + ray.direction.y * ray.direction.y;
  const b = 2 * (dx * ray.direction.x + dy * ray.direction.y);
  const c = dx * dx + dy * dy - radius * radius;
  
  // Ray is perfectly vertical
  if (Math.abs(a) < 0.00001) {
    if (c <= 0) {
      // Inside cylinder infinitely. Check Z bounds based on ray origin.
      // If ray originates below cylinder and goes up, or above and goes down.
      // We only care if it hits between baseZ and baseZ + height
      // Simplification: if ray is vertical and inside cylinder radius, it intersects if origin is below top.
      if (ray.direction.z > 0 && ray.origin.z < baseZ + height) return true;
      if (ray.direction.z < 0 && ray.origin.z > baseZ) return true;
    }
    return false;
  }
  
  const discriminant = b * b - 4 * a * c;
  if (discriminant < 0) return false;
  
  const t1 = (-b - Math.sqrt(discriminant)) / (2 * a);
  const t2 = (-b + Math.sqrt(discriminant)) / (2 * a);
  
  if (t1 < 0 && t2 < 0) return false;
  
  const t = (t1 > 0 && t1 < t2) ? t1 : t2;
  if (t < 0) return false;
  
  const hitZ = ray.origin.z + t * ray.direction.z;
  return hitZ >= baseZ && hitZ <= baseZ + height;
}

// AABB intersection
function rayIntersectsAABB(ray: Ray, minX: number, maxX: number, minY: number, maxY: number, minZ: number, maxZ: number): boolean {
  let tmin = -Infinity, tmax = Infinity;

  const checkAxis = (origin: number, dir: number, min: number, max: number) => {
    if (Math.abs(dir) < 0.00001) {
      if (origin < min || origin > max) return false;
    } else {
      let t1 = (min - origin) / dir;
      let t2 = (max - origin) / dir;
      if (t1 > t2) {
        const temp = t1; t1 = t2; t2 = temp;
      }
      if (t1 > tmin) tmin = t1;
      if (t2 < tmax) tmax = t2;
      if (tmin > tmax) return false;
      if (tmax < 0) return false;
    }
    return true;
  };

  if (!checkAxis(ray.origin.x, ray.direction.x, minX, maxX)) return false;
  if (!checkAxis(ray.origin.y, ray.direction.y, minY, maxY)) return false;
  if (!checkAxis(ray.origin.z, ray.direction.z, minZ, maxZ)) return false;

  return true;
}

// Pre-process obstructions into simplified 3D bounding boxes / cylinders
function buildBVH(obstructions: any[], pxPerMeter: number) {
  return obstructions.map(obs => {
    // Determine base Z
    const baseZ = obs.baseHeight || 0; 
    let height = obs.height || 1.5;
    if (obs.type === 'tree') {
      height = (obs.trunkHeight || 3) + (obs.crownHeight || 4);
    }

    if (obs.type === 'cylinder' || obs.type === 'tree') {
      const radius = (obs.type === 'cylinder' ? (obs.radius || 15) : ((obs.crownRadius || 2.5) * pxPerMeter)) / pxPerMeter;
      const center = obs.center || { x: 0, y: 0 };
      return {
        isCylinder: true,
        centerX: center.x / pxPerMeter,
        centerY: center.y / pxPerMeter,
        radius,
        baseZ,
        height
      };
    }

    // AABB approximation
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    if (obs.vertices && obs.vertices.length > 0) {
      obs.vertices.forEach((v: any) => {
        const x = v.x / pxPerMeter;
        const y = v.y / pxPerMeter;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      });
    } else if (obs.center) {
      minX = obs.center.x / pxPerMeter - 0.5;
      maxX = obs.center.x / pxPerMeter + 0.5;
      minY = obs.center.y / pxPerMeter - 0.5;
      maxY = obs.center.y / pxPerMeter + 0.5;
    } else {
      return null;
    }

    // Add small margin to prevent Z-fighting
    return {
      isCylinder: false,
      minX: minX - 0.1, maxX: maxX + 0.1,
      minY: minY - 0.1, maxY: maxY + 0.1,
      minZ: baseZ, maxZ: baseZ + height
    };
  }).filter(Boolean);
}

self.onmessage = (e: MessageEvent<WorkerInput>) => {
  const { points, sunPaths, obstructions, pxPerMeter } = e.data;
  
  const bvh = buildBVH(obstructions, pxPerMeter);
  const totalPaths = sunPaths.length;
  
  const results: Record<string, number> = {};

  for (let i = 0; i < points.length; i++) {
    const pt = points[i];
    let visibleCount = 0;

    for (let j = 0; j < totalPaths; j++) {
      const sun = sunPaths[j];
      const ray: Ray = {
        origin: { x: pt.x, y: pt.y, z: pt.z },
        direction: sun.vector
      };

      let shaded = false;
      for (let k = 0; k < bvh.length; k++) {
        const bound = bvh[k];
        if (!bound) continue;

        if (bound.isCylinder) {
          if (rayIntersectsCylinder(ray, { x: bound.centerX!, y: bound.centerY! }, bound.radius!, bound.height!, bound.baseZ!)) {
            shaded = true;
            break;
          }
        } else {
          if (rayIntersectsAABB(ray, bound.minX!, bound.maxX!, bound.minY!, bound.maxY!, bound.minZ!, bound.maxZ!)) {
            shaded = true;
            break;
          }
        }
      }

      if (!shaded) {
        visibleCount++;
      }
    }

    results[pt.id] = totalPaths > 0 ? (visibleCount / totalPaths) : 1;
    
    // Progress reporting
    if (i % 1000 === 0 && i > 0) {
      self.postMessage({ type: 'progress', progress: i / points.length });
    }
  }

  self.postMessage({ type: 'complete', results });
};
