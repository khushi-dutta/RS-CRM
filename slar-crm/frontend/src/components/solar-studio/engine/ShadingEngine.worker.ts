import type { SunPathHour } from './SunPathEngine';
import { createOcclusionTest, combineAccess, type Occluder, type Ray } from './shadingGeometry';

// Coordinate frame (matches grid points + occluders): x=east, y=south, z=up.
// Sun directions are supplied per-hour as `shadeDir` in the SAME frame.
//
// Occluders (obstruction prisms/cylinders + tilted module quads for self-shading)
// are pre-built on the main thread via shadingGeometry. For each point we cast ONE
// ray per sun sample and split the energy into beam vs diffuse:
//   - beam is lost when the sun ray is occluded (binary, correct for direct light)
//   - diffuse comes from the whole sky dome, so it stays (partially) available,
//     scaled by the configurable sky-view factor.
// This is strictly the same number of rays as before — no slowdown.

interface WorkerInput {
  points: { id: string; x: number; y: number; z: number }[];
  sunPaths: SunPathHour[];
  occluders: Occluder[];
  /** When true, a point excludes the occluder whose ownerId equals the point id
   *  (module self-shading: a module never shades itself). */
  excludeSelf?: boolean;
  /** Fraction of sky-diffuse that remains available (0–1, default 1 = open sky). */
  skyViewFactor?: number;
}

self.onmessage = (e: MessageEvent<WorkerInput>) => {
  const { points, sunPaths, occluders, excludeSelf, skyViewFactor = 1 } = e.data;
  const totalPaths = sunPaths.length;

  // Total beam and total diffuse across all sampled sun positions (point-
  // independent). Diffuse is never blocked by the beam occlusion test.
  let totalBeam = 0;
  let totalDiffuse = 0;
  for (let j = 0; j < totalPaths; j++) {
    totalBeam += sunPaths[j].beamWeight || 0;
    totalDiffuse += sunPaths[j].diffuseWeight || 0;
  }

  const isOccluded = createOcclusionTest(occluders);
  const results: Record<string, number> = {};

  for (let i = 0; i < points.length; i++) {
    const pt = points[i];
    const excludeId = excludeSelf ? pt.id : undefined;
    let visibleBeam = 0;

    for (let j = 0; j < totalPaths; j++) {
      const sun = sunPaths[j];
      const dir = (sun as any).shadeDir || sun.vector;
      const ray: Ray = { origin: { x: pt.x, y: pt.y, z: pt.z }, direction: dir };
      if (!isOccluded(ray, excludeId)) visibleBeam += sun.beamWeight || 0;
    }

    results[pt.id] = combineAccess(visibleBeam, totalBeam, totalDiffuse, skyViewFactor);

    if (i % 1000 === 0 && i > 0) {
      self.postMessage({ type: 'progress', progress: i / points.length });
    }
  }

  self.postMessage({ type: 'complete', results });
};
