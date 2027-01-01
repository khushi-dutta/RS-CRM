// =============================================================================
// Shading Geometry — pure ray/occluder math for the solar-access engine.
//
// Extracted from the Web Worker so the geometry is unit-testable. World frame:
//   x = east, y = south (canvas +y), z = up.   Rays point TOWARD the sun.
//
// Occluder kinds:
//   - cylinder : trees / round objects (radius footprint, vertical extent)
//   - prism    : buildings / walls — TRUE polygon footprint extruded vertically
//                (replaces the old axis-aligned-bounding-box approximation that
//                 over-shaded angled footprints)
//   - quad     : a tilted PV module rectangle, used for inter-row self-shading
// =============================================================================

import type { DesignObstruction } from '../store/types';

export interface Vec3 { x: number; y: number; z: number; }
export interface Pt2 { x: number; y: number; }
export interface Ray { origin: Vec3; direction: Vec3; }
export interface AABB3 { minX: number; maxX: number; minY: number; maxY: number; minZ: number; maxZ: number; }

export interface CylinderOccluder {
  kind: 'cylinder';
  cx: number; cy: number; radius: number; baseZ: number; height: number;
  aabb: AABB3; ownerId?: string;
}
export interface PrismOccluder {
  kind: 'prism';
  polygon: Pt2[]; baseZ: number; topZ: number;
  aabb: AABB3; ownerId?: string;
}
export interface QuadOccluder {
  kind: 'quad';
  corners: [Vec3, Vec3, Vec3, Vec3];
  aabb: AABB3; ownerId?: string;
}
export type Occluder = CylinderOccluder | PrismOccluder | QuadOccluder;

const DEG = Math.PI / 180;
const EPS = 1e-7;

// ─── 2D helpers ──────────────────────────────────────────────────────────────

export function pointInPolygon2D(p: Pt2, poly: Pt2[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x, yi = poly[i].y, xj = poly[j].x, yj = poly[j].y;
    const intersect = ((yi > p.y) !== (yj > p.y)) &&
      (p.x < ((xj - xi) * (p.y - yi)) / (yj - yi) + xi);
    if (intersect) inside = !inside;
  }
  return inside;
}

function onSeg(p: Pt2, q: Pt2, r: Pt2): boolean {
  return q.x <= Math.max(p.x, r.x) && q.x >= Math.min(p.x, r.x) &&
    q.y <= Math.max(p.y, r.y) && q.y >= Math.min(p.y, r.y);
}
function orient(p: Pt2, q: Pt2, r: Pt2): number {
  const v = (q.y - p.y) * (r.x - q.x) - (q.x - p.x) * (r.y - q.y);
  if (Math.abs(v) < 1e-12) return 0;
  return v > 0 ? 1 : 2;
}
export function segmentsIntersect(p1: Pt2, q1: Pt2, p2: Pt2, q2: Pt2): boolean {
  const o1 = orient(p1, q1, p2), o2 = orient(p1, q1, q2);
  const o3 = orient(p2, q2, p1), o4 = orient(p2, q2, q1);
  if (o1 !== o2 && o3 !== o4) return true;
  if (o1 === 0 && onSeg(p1, p2, q1)) return true;
  if (o2 === 0 && onSeg(p1, q2, q1)) return true;
  if (o3 === 0 && onSeg(p2, p1, q2)) return true;
  if (o4 === 0 && onSeg(p2, q1, q2)) return true;
  return false;
}

/** Does the 2D segment A-B touch the filled polygon? */
export function segmentIntersectsPolygon(ax: number, ay: number, bx: number, by: number, poly: Pt2[]): boolean {
  const A = { x: ax, y: ay }, B = { x: bx, y: by };
  if (pointInPolygon2D(A, poly) || pointInPolygon2D(B, poly)) return true;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    if (segmentsIntersect(A, B, poly[j], poly[i])) return true;
  }
  return false;
}

// ─── Broad phase ─────────────────────────────────────────────────────────────

export function rayHitsAABB3(ray: Ray, b: AABB3): boolean {
  const { origin: o, direction: d } = ray;
  let tmin = -Infinity, tmax = Infinity;
  const axis = (oc: number, dc: number, mn: number, mx: number) => {
    if (Math.abs(dc) < 1e-12) return oc >= mn && oc <= mx;
    let t1 = (mn - oc) / dc, t2 = (mx - oc) / dc;
    if (t1 > t2) { const t = t1; t1 = t2; t2 = t; }
    if (t1 > tmin) tmin = t1;
    if (t2 < tmax) tmax = t2;
    return true;
  };
  if (!axis(o.x, d.x, b.minX, b.maxX)) return false;
  if (!axis(o.y, d.y, b.minY, b.maxY)) return false;
  if (!axis(o.z, d.z, b.minZ, b.maxZ)) return false;
  return tmax >= Math.max(tmin, 0);
}

// ─── Ray vs primitives ───────────────────────────────────────────────────────

export function rayIntersectsCylinder(ray: Ray, c: { cx: number; cy: number; radius: number; baseZ: number; height: number }): boolean {
  const dx = ray.origin.x - c.cx;
  const dy = ray.origin.y - c.cy;
  const a = ray.direction.x * ray.direction.x + ray.direction.y * ray.direction.y;
  const b = 2 * (dx * ray.direction.x + dy * ray.direction.y);
  const cc = dx * dx + dy * dy - c.radius * c.radius;

  if (Math.abs(a) < 1e-9) {
    // Vertical ray: hits iff it starts inside the radius and rises into the body.
    if (cc <= 0) {
      if (ray.direction.z > 0 && ray.origin.z < c.baseZ + c.height) return true;
      if (ray.direction.z < 0 && ray.origin.z > c.baseZ) return true;
    }
    return false;
  }
  const disc = b * b - 4 * a * cc;
  if (disc < 0) return false;
  const sq = Math.sqrt(disc);
  const t1 = (-b - sq) / (2 * a);
  const t2 = (-b + sq) / (2 * a);
  for (const t of [t1, t2]) {
    if (t <= EPS) continue;
    const hitZ = ray.origin.z + t * ray.direction.z;
    if (hitZ >= c.baseZ && hitZ <= c.baseZ + c.height) return true;
  }
  return false;
}

/** Ray vs a vertically-extruded polygon (TRUE footprint, not its bounding box). */
export function rayIntersectsPrism(ray: Ray, prism: { polygon: Pt2[]; baseZ: number; topZ: number }): boolean {
  const { origin: o, direction: d } = ray;
  let t0 = 0, t1 = Infinity;
  if (Math.abs(d.z) < 1e-9) {
    if (o.z < prism.baseZ || o.z > prism.topZ) return false; // never in the slab
  } else {
    let ta = (prism.baseZ - o.z) / d.z;
    let tb = (prism.topZ - o.z) / d.z;
    if (ta > tb) { const t = ta; ta = tb; tb = t; }
    t0 = Math.max(t0, ta);
    t1 = Math.min(t1, tb);
    if (t1 < t0 || t1 <= 0) return false;
  }
  const TCAP = 1e5;
  const t0c = Math.max(t0, 0);
  const tEnd = Math.min(t1, TCAP);
  if (tEnd < t0c) return false;
  const ax = o.x + d.x * t0c, ay = o.y + d.y * t0c;
  const bx = o.x + d.x * tEnd, by = o.y + d.y * tEnd;
  return segmentIntersectsPolygon(ax, ay, bx, by, prism.polygon);
}

function sub(a: Vec3, b: Vec3): Vec3 { return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z }; }
function cross(a: Vec3, b: Vec3): Vec3 {
  return { x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x };
}
function dot(a: Vec3, b: Vec3): number { return a.x * b.x + a.y * b.y + a.z * b.z; }

/** Möller–Trumbore ray-triangle; returns t>EPS on hit, else null. */
function rayTriangle(o: Vec3, d: Vec3, a: Vec3, b: Vec3, c: Vec3): number | null {
  const e1 = sub(b, a), e2 = sub(c, a);
  const p = cross(d, e2);
  const det = dot(e1, p);
  if (Math.abs(det) < EPS) return null;
  const inv = 1 / det;
  const tv = sub(o, a);
  const u = dot(tv, p) * inv;
  if (u < -EPS || u > 1 + EPS) return null;
  const q = cross(tv, e1);
  const v = dot(d, q) * inv;
  if (v < -EPS || u + v > 1 + EPS) return null;
  const t = dot(e2, q) * inv;
  return t > 1e-4 ? t : null;
}

export function rayIntersectsQuad(ray: Ray, quad: { corners: [Vec3, Vec3, Vec3, Vec3] }): boolean {
  const [c0, c1, c2, c3] = quad.corners;
  if (rayTriangle(ray.origin, ray.direction, c0, c1, c2) !== null) return true;
  if (rayTriangle(ray.origin, ray.direction, c0, c2, c3) !== null) return true;
  return false;
}

// ─── Occlusion test ──────────────────────────────────────────────────────────

/**
 * Combine the visible beam and the (partially available) diffuse into a solar
 * access fraction (0–1):
 *
 *   access = (visibleBeam + skyViewFactor · totalDiffuse) / (totalBeam + totalDiffuse)
 *
 * Beam is blocked per sun position (binary, physically correct for direct light);
 * diffuse comes from the whole sky dome, so a near obstruction only removes a
 * fraction of it — controlled by `skyViewFactor` (1 = open sky, default). This
 * replaces the old all-or-nothing model where a blocked sun position lost *all*
 * irradiance, which drove shaded modules unrealistically toward 0%.
 */
export function combineAccess(
  visibleBeam: number,
  totalBeam: number,
  totalDiffuse: number,
  skyViewFactor = 1,
): number {
  const denom = totalBeam + totalDiffuse;
  if (denom <= 0) return 1;
  const svf = Math.max(0, Math.min(1, skyViewFactor));
  return (visibleBeam + svf * totalDiffuse) / denom;
}

function rayHitsOccluder(ray: Ray, occ: Occluder): boolean {
  if (!rayHitsAABB3(ray, occ.aabb)) return false; // broad phase
  if (occ.kind === 'cylinder') return rayIntersectsCylinder(ray, occ);
  if (occ.kind === 'prism') return rayIntersectsPrism(ray, occ);
  return rayIntersectsQuad(ray, occ);
}

export function isOccluded(ray: Ray, occluders: Occluder[], excludeOwnerId?: string): boolean {
  return occluders.some(occ =>
    (occ.ownerId === undefined || occ.ownerId !== excludeOwnerId) && rayHitsOccluder(ray, occ));
}

/**
 * The same answer as `isOccluded`, for the many rays of a whole site. The ground is split into squares, and a ray
 * only looks at what stands in the squares below it, up to where it rises above everything.
 */
export function createOcclusionTest(occluders: Occluder[]): (ray: Ray, excludeOwnerId?: string) => boolean {
  if (occluders.length === 0) return () => false;
  const MARGIN = 0.01; // keeps rounding at the edges of a square from losing a hit
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, topZ = -Infinity;
  for (const { aabb } of occluders) {
    minX = Math.min(minX, aabb.minX - MARGIN); maxX = Math.max(maxX, aabb.maxX + MARGIN);
    minY = Math.min(minY, aabb.minY - MARGIN); maxY = Math.max(maxY, aabb.maxY + MARGIN);
    topZ = Math.max(topZ, aabb.maxZ + MARGIN);
  }
  // 2 m squares, larger on a huge site so their number stays small
  const size = Math.max(2, (maxX - minX) / 500, (maxY - minY) / 500);
  const cols = Math.floor((maxX - minX) / size) + 1;
  const rows = Math.floor((maxY - minY) / size) + 1;
  const column = (x: number) => Math.max(0, Math.min(cols - 1, Math.floor((x - minX) / size)));
  const row = (y: number) => Math.max(0, Math.min(rows - 1, Math.floor((y - minY) / size)));
  const squares: (number[] | undefined)[] = new Array(cols * rows);
  occluders.forEach(({ aabb }, i) => {
    for (let c = column(aabb.minX - MARGIN); c <= column(aabb.maxX + MARGIN); c++) {
      for (let r = row(aabb.minY - MARGIN); r <= row(aabb.maxY + MARGIN); r++) {
        const key = c * rows + r;
        const square = squares[key];
        if (square) square.push(i);
        else squares[key] = [i];
      }
    }
  });
  const seenBy = new Uint32Array(occluders.length); // the last ray that looked at each one
  let rayNumber = 0;

  return (ray, excludeOwnerId) => {
    const { origin: o, direction: d } = ray;
    // The part of the ray that is over the squares and not yet above everything
    let from = 0, to = Infinity;
    if (d.z > 1e-12) to = (topZ - o.z) / d.z;
    if (Math.abs(d.x) < 1e-12) {
      if (o.x < minX || o.x > maxX) return false;
    } else {
      const t1 = (minX - o.x) / d.x, t2 = (maxX - o.x) / d.x;
      from = Math.max(from, Math.min(t1, t2));
      to = Math.min(to, Math.max(t1, t2));
    }
    if (Math.abs(d.y) < 1e-12) {
      if (o.y < minY || o.y > maxY) return false;
    } else {
      const t1 = (minY - o.y) / d.y, t2 = (maxY - o.y) / d.y;
      from = Math.max(from, Math.min(t1, t2));
      to = Math.min(to, Math.max(t1, t2));
    }
    if (to < from) return false;
    if (to === Infinity) to = from; // straight down: one square

    rayNumber += 1;
    const xFrom = o.x + d.x * from, xTo = o.x + d.x * to;
    const yFrom = o.y + d.y * from, yTo = o.y + d.y * to;
    const slope = Math.abs(d.x) < 1e-12 ? 0 : d.y / d.x;
    const first = column(Math.min(xFrom, xTo) - MARGIN), last = column(Math.max(xFrom, xTo) + MARGIN);
    const yLow = Math.min(yFrom, yTo), yHigh = Math.max(yFrom, yTo);
    for (let c = first; c <= last; c++) {
      let low = yLow, high = yHigh;
      if (slope !== 0) {
        const ya = o.y + (minX + c * size - MARGIN - o.x) * slope;
        const yb = o.y + (minX + (c + 1) * size + MARGIN - o.x) * slope;
        low = Math.max(low, Math.min(ya, yb));
        high = Math.min(high, Math.max(ya, yb));
      }
      for (let r = row(low - MARGIN), end = row(high + MARGIN); r <= end; r++) {
        const square = squares[c * rows + r];
        if (!square) continue;
        for (const i of square) {
          if (seenBy[i] === rayNumber) continue;
          seenBy[i] = rayNumber;
          const occ = occluders[i];
          if (occ.ownerId !== undefined && occ.ownerId === excludeOwnerId) continue;
          if (rayHitsOccluder(ray, occ)) return true;
        }
      }
    }
    return false;
  };
}

// ─── Occluder builders ───────────────────────────────────────────────────────

function aabbOfPolygon(poly: Pt2[], minZ: number, maxZ: number): AABB3 {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const p of poly) {
    if (p.x < minX) minX = p.x; if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y; if (p.y > maxY) maxY = p.y;
  }
  return { minX, maxX, minY, maxY, minZ, maxZ };
}

/** Build ray occluders from the design obstructions (px → metres). */
export function buildObstructionOccluders(obstructions: DesignObstruction[], pxPerMeter: number): Occluder[] {
  const out: Occluder[] = [];
  for (const obs of obstructions) {
    const baseZ = (obs as any).baseHeight || 0;
    let height = obs.height || 1.5;
    if (obs.type === 'tree') height = (obs.trunkHeight || 3) + (obs.crownHeight || 4);

    if (obs.type === 'cylinder' || obs.type === 'tree') {
      const radius = (obs.type === 'cylinder' ? (obs.radius || 15) : (obs.crownRadius || 2.5) * pxPerMeter) / pxPerMeter;
      const cx = (obs.center?.x ?? 0) / pxPerMeter;
      const cy = (obs.center?.y ?? 0) / pxPerMeter;
      out.push({
        kind: 'cylinder', cx, cy, radius, baseZ, height,
        aabb: { minX: cx - radius, maxX: cx + radius, minY: cy - radius, maxY: cy + radius, minZ: baseZ, maxZ: baseZ + height },
      });
      continue;
    }

    // Rectangular / polygon obstruction → TRUE footprint prism.
    if (obs.vertices && obs.vertices.length >= 3) {
      const polygon = obs.vertices.map(v => ({ x: v.x / pxPerMeter, y: v.y / pxPerMeter }));
      out.push({ kind: 'prism', polygon, baseZ, topZ: baseZ + height, aabb: aabbOfPolygon(polygon, baseZ, baseZ + height) });
    } else if (obs.center) {
      // Fallback: small square footprint around the centre.
      const cx = obs.center.x / pxPerMeter, cy = obs.center.y / pxPerMeter;
      const r = 0.5;
      const polygon = [{ x: cx - r, y: cy - r }, { x: cx + r, y: cy - r }, { x: cx + r, y: cy + r }, { x: cx - r, y: cy + r }];
      out.push({ kind: 'prism', polygon, baseZ, topZ: baseZ + height, aabb: aabbOfPolygon(polygon, baseZ, baseZ + height) });
    }
  }
  return out;
}

export interface ModuleQuadInput {
  id: string;
  /** Module centre in metres (x=east, y=south, z=up). */
  cx: number; cy: number; cz: number;
  /** In-plan module dimensions (m): along the slope and across (width). */
  slopeDimM: number;
  widthDimM: number;
  tiltDeg: number;
  azimuthDeg: number; // 0=N, 90=E, 180=S
}

/**
 * Build a tilted module rectangle as a quad occluder. The quad's `ownerId` is the
 * module id so a module never shades itself in the ray test.
 */
export function buildModuleQuad(m: ModuleQuadInput): QuadOccluder {
  const A = m.azimuthDeg * DEG;
  const tilt = m.tiltDeg * DEG;
  const cosT = Math.cos(tilt), sinT = Math.sin(tilt);
  // Ground facing direction h (x=east, y=south): north·cosA + east·sinA, north=-y.
  const hx = Math.sin(A), hy = -Math.cos(A);
  // Up-slope axis v (toward the high edge + up); width axis u (horizontal, ⟂ h).
  const v: Vec3 = { x: -hx * cosT, y: -hy * cosT, z: sinT };
  const u: Vec3 = { x: -hy, y: hx, z: 0 };
  const hw = m.widthDimM / 2, hl = m.slopeDimM / 2;
  const C: Vec3 = { x: m.cx, y: m.cy, z: m.cz };
  const corner = (su: number, sv: number): Vec3 => ({
    x: C.x + su * hw * u.x + sv * hl * v.x,
    y: C.y + su * hw * u.y + sv * hl * v.y,
    z: C.z + su * hw * u.z + sv * hl * v.z,
  });
  const corners: [Vec3, Vec3, Vec3, Vec3] = [
    corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1),
  ];
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const c of corners) {
    if (c.x < minX) minX = c.x; if (c.x > maxX) maxX = c.x;
    if (c.y < minY) minY = c.y; if (c.y > maxY) maxY = c.y;
    if (c.z < minZ) minZ = c.z; if (c.z > maxZ) maxZ = c.z;
  }
  return { kind: 'quad', corners, ownerId: m.id, aabb: { minX, maxX, minY, maxY, minZ, maxZ } };
}
