// =============================================================================
// Terrain / Topography Model for Ground-Mount Structures
//
// Utility-scale ground mounts rarely sit on flat land. A sloping site changes
// every pile: to hold the panel table plane at a consistent design elevation,
// piles on lower ground need a longer above-ground reveal (and therefore more
// total steel), while piles on higher ground need less — or the ground must be
// cut. This module models a planar slope and produces a per-pile "reveal
// schedule" plus a cut/fill grading estimate, feeding the structure BOM and
// the structural report.
//
// The slope is represented as a plane: ground elevation rises by `slopePercent`
// in the downhill-opposite direction. `slopeAzimuthDeg` is the compass bearing
// (0 = N, 90 = E) the land falls TOWARDS (the downhill direction).
// =============================================================================

export interface TerrainModel {
  /** Ground slope as a percentage (rise/run × 100). 0 = flat. */
  slopePercent: number;
  /** Compass bearing (deg) the ground slopes DOWN towards. */
  slopeAzimuthDeg: number;
  /** Elevation (m) at the array centroid / origin. */
  referenceElevationM?: number;
}

export interface PileScheduleInput {
  /** Support/pile positions in metres (east X, north Z) — from foundations. */
  positions: Array<{ x: number; z: number }>;
  /** Centroid (m) the slope reference elevation is measured at. */
  originX: number;
  originZ: number;
  terrain: TerrainModel;
  /** Minimum above-ground reveal (m) to keep at the highest pile. */
  minRevealM: number;
  /** Structural embedment (m) below ground from the foundation design. */
  embedmentM: number;
  /**
   * Optional real terrain sampler (from an imported DEM/TIN). When provided it
   * overrides the planar-slope model, so pile lengths follow the actual
   * surface rather than a single plane.
   */
  sampleElevation?: (x: number, z: number) => number;
}

export interface PileScheduleResult {
  /** Per-pile total length (m) = reveal + embedment, one per input position. */
  pileLengths: number[];
  minLengthM: number;
  maxLengthM: number;
  avgLengthM: number;
  /** Sum of all pile lengths (m) — drives the pile steel BOM quantity. */
  totalLengthM: number;
  /** Design top-of-pile plane elevation (m). */
  designPlaneElevM: number;
  /** Ground elevation range across the array (m). */
  groundReliefM: number;
  /** Estimated cut+fill volume (m³) if the site were graded flat to the mean
   *  plane, over the array footprint. 0 for flat terrain. */
  cutFillVolumeM3: number;
}

/** Ground elevation (m) at a point under the planar-slope model. */
export function groundElevationAt(
  x: number, z: number, originX: number, originZ: number, terrain: TerrainModel,
): number {
  const ref = terrain.referenceElevationM ?? 0;
  if (!terrain.slopePercent) return ref;
  const grade = terrain.slopePercent / 100;
  // Downhill unit vector (bearing → x=E=sin, z=N=cos). Elevation DECREASES in
  // the downhill direction, so use the negative projection.
  const az = terrain.slopeAzimuthDeg * Math.PI / 180;
  const downX = Math.sin(az);
  const downZ = Math.cos(az);
  const proj = (x - originX) * downX + (z - originZ) * downZ;
  return ref - grade * proj;
}

/**
 * Compute the pile reveal schedule for a set of support positions on sloped
 * terrain. The top-of-pile design plane is set so the highest ground point
 * keeps `minRevealM` of reveal; every other pile gets a longer reveal.
 */
export function computePileSchedule(input: PileScheduleInput): PileScheduleResult {
  const { positions, originX, originZ, terrain, minRevealM, embedmentM, sampleElevation } = input;
  if (positions.length === 0) {
    return {
      pileLengths: [], minLengthM: 0, maxLengthM: 0, avgLengthM: 0, totalLengthM: 0,
      designPlaneElevM: (terrain.referenceElevationM ?? 0) + minRevealM,
      groundReliefM: 0, cutFillVolumeM3: 0,
    };
  }

  // Prefer a real DEM/TIN sampler when supplied; otherwise use the planar slope.
  const groundElevs = positions.map(p => sampleElevation
    ? sampleElevation(p.x, p.z)
    : groundElevationAt(p.x, p.z, originX, originZ, terrain));
  const maxGround = Math.max(...groundElevs);
  const minGround = Math.min(...groundElevs);
  const meanGround = groundElevs.reduce((s, e) => s + e, 0) / groundElevs.length;

  // Design plane: highest pile keeps the minimum reveal → flat panel plane.
  const designPlaneElevM = maxGround + minRevealM;

  const pileLengths = groundElevs.map(g => (designPlaneElevM - g) + embedmentM);
  const minLengthM = Math.min(...pileLengths);
  const maxLengthM = Math.max(...pileLengths);
  const totalLengthM = pileLengths.reduce((s, l) => s + l, 0);
  const avgLengthM = totalLengthM / pileLengths.length;

  // Cut/fill if graded flat to the mean plane: sum |groundElev − mean| × the
  // footprint area per pile (approximate tributary = footprint / pile count).
  const footprintArea = estimateFootprintArea(positions);
  const areaPerPile = positions.length > 0 ? footprintArea / positions.length : 0;
  const cutFillVolumeM3 = groundElevs.reduce((s, g) => s + Math.abs(g - meanGround) * areaPerPile, 0) / 2;

  return {
    pileLengths,
    minLengthM: round(minLengthM),
    maxLengthM: round(maxLengthM),
    avgLengthM: round(avgLengthM),
    totalLengthM: round(totalLengthM),
    designPlaneElevM: round(designPlaneElevM),
    groundReliefM: round(maxGround - minGround),
    cutFillVolumeM3: round(cutFillVolumeM3),
  };
}

/** Convex-hull-free footprint area estimate (bounding box of the piles, m²). */
function estimateFootprintArea(positions: Array<{ x: number; z: number }>): number {
  if (positions.length < 2) return 0;
  const xs = positions.map(p => p.x);
  const zs = positions.map(p => p.z);
  const w = Math.max(...xs) - Math.min(...xs);
  const h = Math.max(...zs) - Math.min(...zs);
  return Math.max(w, 0.5) * Math.max(h, 0.5);
}

function round(n: number): number {
  return Math.round(n * 100) / 100;
}
