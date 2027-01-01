// =============================================================================
// Far-Horizon Profile Engine from Digital Elevation Models (DEM) & Obstacles
//
// Calculates the far-horizon elevation angle profile (in degrees) across 360°
// of solar azimuth. This profile feeds directly into the POA transposition and
// hourly yield engines: when the solar zenith angle is below the horizon
// altitude for that azimuth, direct beam irradiance is blocked.
//
// Supports ray-casting across a Delaunay-triangulated TerrainSurface (DEM/TIN)
// as well as discrete bounding boxes/obstacles around the array centroid.
// =============================================================================

import type { TerrainSurface } from './TerrainSurface';

export interface ObstacleBox {
  /** Center X (east, m) */
  x: number;
  /** Center Z (north, m) */
  z: number;
  /** Base elevation (m) */
  baseElevationM: number;
  /** Height above base (m) */
  heightM: number;
  /** Width along X (m) */
  widthX: number;
  /** Length along Z (m) */
  lengthZ: number;
}

export interface HorizonProfileInput {
  /** Observer position X (east, m) */
  observerX: number;
  /** Observer position Z (north, m) */
  observerZ: number;
  /** Observer height above ground / DEM elevation (m, default 1.5m) */
  observerHeightM?: number;
  /** Number of azimuth bins (default 36, i.e., 10° bins from 0° N clockwise) */
  binCount?: number;
  /** Optional terrain surface (DEM / TIN) to ray-cast against */
  terrain?: TerrainSurface;
  /** Maximum ray-casting distance across terrain (m, default 5000m) */
  maxRayDistanceM?: number;
  /** Ray step size for DEM scanning (m, default 25m) */
  rayStepM?: number;
  /** Discrete 3D obstacles around the site */
  obstacles?: ObstacleBox[];
}

export interface HorizonProfileResult {
  /** Array of azimuth angles (0 to 360 degrees, clockwise from North) */
  azimuthsDeg: number[];
  /** Array of horizon elevation angles (degrees above horizontal, >= 0) */
  horizonElevationsDeg: number[];
  /** Average horizon elevation across all azimuths (deg) */
  averageHorizonDeg: number;
  /** Maximum horizon elevation angle found (deg) and its azimuth */
  maxHorizonDeg: number;
  maxHorizonAzimuthDeg: number;
  /** Approximate percentage of the sky dome blocked by the horizon (0 - 100%) */
  skyDomeBlockedPct: number;
}

const DEG = Math.PI / 180;
const RAD = 180 / Math.PI;

/**
 * Derives the far-horizon elevation profile from terrain DEM and/or obstacles.
 */
export function calculateHorizonProfile(input: HorizonProfileInput): HorizonProfileResult {
  const binCount = Math.max(8, input.binCount ?? 36);
  const binSizeDeg = 360 / binCount;
  const azimuthsDeg: number[] = [];
  const horizonElevationsDeg: number[] = [];

  const obsX = input.observerX;
  const obsZ = input.observerZ;
  const terrain = input.terrain;
  const obsBaseElev = terrain ? terrain.elevationAt(obsX, obsZ) : 0;
  const obsElev = obsBaseElev + (input.observerHeightM ?? 1.5);

  const maxDist = input.maxRayDistanceM ?? 5000;
  const stepSize = input.rayStepM ?? 25;

  let sumElev = 0;
  let maxElev = 0;
  let maxElevAz = 0;

  for (let i = 0; i < binCount; i++) {
    const azDeg = i * binSizeDeg;
    azimuthsDeg.push(azDeg);

    // Convert compass azimuth (0=N, 90=E) to math angle (0=E, 90=N)
    // In site coordinates: x is East, z is North.
    // So dx = sin(az), dz = cos(az).
    const azRad = azDeg * DEG;
    const dirX = Math.sin(azRad);
    const dirZ = Math.cos(azRad);

    let maxAngleRad = 0;

    // 1. Ray-cast DEM if available
    if (terrain && terrain.sampleCount > 0) {
      for (let dist = stepSize; dist <= maxDist; dist += stepSize) {
        const sampleX = obsX + dirX * dist;
        const sampleZ = obsZ + dirZ * dist;
        const sampleElev = terrain.elevationAt(sampleX, sampleZ);
        const dzElev = sampleElev - obsElev;
        if (dzElev > 0) {
          const angleRad = Math.atan2(dzElev, dist);
          if (angleRad > maxAngleRad) {
            maxAngleRad = angleRad;
          }
        }
      }
    }

    // 2. Check discrete obstacles
    if (input.obstacles && input.obstacles.length > 0) {
      for (const obs of input.obstacles) {
        // Calculate vector from observer to obstacle center
        const dx = obs.x - obsX;
        const dz = obs.z - obsZ;
        const dist2D = Math.sqrt(dx * dx + dz * dz);
        if (dist2D < 0.1) continue; // Skip if inside observer

        // Check if obstacle lies along this azimuth bin (within half a bin width + obstacle angular radius)
        const obsAzRad = Math.atan2(dx, dz); // 0=N, clockwise
        let obsAzDeg = obsAzRad * RAD;
        if (obsAzDeg < 0) obsAzDeg += 360;

        let azDiff = Math.abs(azDeg - obsAzDeg);
        if (azDiff > 180) azDiff = 360 - azDiff;

        // Approximate angular half-width of obstacle
        const obsRadiusM = Math.max(obs.widthX, obs.lengthZ) * 0.707;
        const angularRadiusDeg = Math.atan2(obsRadiusM, dist2D) * RAD;

        if (azDiff <= (binSizeDeg / 2 + angularRadiusDeg)) {
          const topElev = obs.baseElevationM + obs.heightM;
          const dzElev = topElev - obsElev;
          if (dzElev > 0) {
            // Effective distance along this ray angle
            const rayDist = dist2D / Math.max(0.2, Math.cos(azDiff * DEG));
            const frontDist = Math.max(1, rayDist - obsRadiusM);
            const angleRad = Math.atan2(dzElev, frontDist);
            if (angleRad > maxAngleRad) {
              maxAngleRad = angleRad;
            }
          }
        }
      }
    }

    const elevDeg = Math.min(89.9, maxAngleRad * RAD);
    horizonElevationsDeg.push(elevDeg);
    sumElev += elevDeg;
    if (elevDeg > maxElev) {
      maxElev = elevDeg;
      maxElevAz = azDeg;
    }
  }

  const averageHorizonDeg = sumElev / binCount;

  // Calculate sky dome solid angle blocked percentage
  // Solid angle of sky dome = 2*pi.
  // Integral of (1 - sin(elevation)) d(azimuth) / 2*pi approx:
  let solidAngleBlocked = 0;
  for (const elev of horizonElevationsDeg) {
    const elevRad = elev * DEG;
    // For each slice dAz, solid angle below elevation is dAz * sin(elev)
    solidAngleBlocked += Math.sin(elevRad);
  }
  const skyDomeBlockedPct = Math.min(100, Math.max(0, (solidAngleBlocked / binCount) * 100));

  return {
    azimuthsDeg,
    horizonElevationsDeg,
    averageHorizonDeg: Math.round(averageHorizonDeg * 10) / 10,
    maxHorizonDeg: Math.round(maxElev * 10) / 10,
    maxHorizonAzimuthDeg: Math.round(maxElevAz),
    skyDomeBlockedPct: Math.round(skyDomeBlockedPct * 10) / 10,
  };
}

// ─── Store integration ───────────────────────────────────────────────────────

/**
 * Derive the site horizon profile (azimuth-binned elevation angles) from the
 * design store: ray-casts the imported DEM surface (when present) and treats
 * tall drawn obstructions (buildings, trees ≥ 2m) as horizon obstacle boxes.
 * Observer is the module-field centroid. Returns null when there is nothing
 * to cast against (flat open site) so callers keep the open-sky default.
 */
export function computeSiteHorizonProfile(store: any): number[] | null {
  const px = store.pxPerMeter || 25;
  const surface: TerrainSurface | undefined = store.demSurface || undefined;

  const obstacles: ObstacleBox[] = [];
  for (const o of store.obstructions || []) {
    const h = o.height || ((o.trunkHeight || 0) + (o.crownHeight || 0));
    if (!h || h < 2) continue; // low objects: near-shading, not horizon
    if (o.vertices && o.vertices.length >= 3) {
      const xs = o.vertices.map((v: any) => v.x / px);
      const zs = o.vertices.map((v: any) => v.y / px);
      const minX = Math.min(...xs), maxX = Math.max(...xs);
      const minZ = Math.min(...zs), maxZ = Math.max(...zs);
      obstacles.push({
        x: (minX + maxX) / 2, z: (minZ + maxZ) / 2, baseElevationM: 0,
        heightM: h, widthX: Math.max(0.5, maxX - minX), lengthZ: Math.max(0.5, maxZ - minZ),
      });
    } else if (o.center) {
      const r = Math.max(0.5, o.radius ? o.radius / px : (o.crownRadius || 2));
      obstacles.push({
        x: o.center.x / px, z: o.center.y / px, baseElevationM: 0,
        heightM: h, widthX: 2 * r, lengthZ: 2 * r,
      });
    }
  }

  if (!surface && obstacles.length === 0) return null;

  const mods = (store.subArrays || []).flatMap((sa: any) => sa.modules || []);
  if (mods.length === 0) return null;
  const observerX = mods.reduce((s: number, m: any) => s + m.x, 0) / mods.length / px;
  const observerZ = mods.reduce((s: number, m: any) => s + m.y, 0) / mods.length / px;

  const result = calculateHorizonProfile({ observerX, observerZ, terrain: surface, obstacles });
  // All-zero profile = open sky; return null so the default path is used.
  return result.maxHorizonDeg > 0.1 ? result.horizonElevationsDeg : null;
}
