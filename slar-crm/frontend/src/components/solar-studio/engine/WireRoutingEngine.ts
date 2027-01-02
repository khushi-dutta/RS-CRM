import type { DesignInverter, DesignString, DesignRoof } from '../store/types';

interface Point3D {
  x: number;
  y: number; // Vertical Z in 3D, mapped to Y here for conventional height
  z: number;
}

// Helper to determine if a 2D point is inside a polygon
function isPointInPolygon(point: { x: number; y: number }, vs: { x: number; y: number }[]): boolean {
  let inside = false;
  for (let i = 0, j = vs.length - 1; i < vs.length; j = i++) {
    const xi = vs[i].x, yi = vs[i].y;
    const xj = vs[j].x, yj = vs[j].y;
    const intersect = ((yi > point.y) !== (yj > point.y))
        && (point.x < (xj - xi) * (point.y - yi) / (yj - yi) + xi);
    if (intersect) inside = !inside;
  }
  return inside;
}

// Helper to get surface elevation at a given 2D pixel coordinate
function getElevationAtPoint(xPx: number, yPx: number, roofs: DesignRoof[]): number {
  const pt = { x: xPx, y: yPx };
  const roof = roofs.find(r => r.vertices && isPointInPolygon(pt, r.vertices));
  if (roof) {
    return (roof.baseHeight || 0) + (roof.height ?? 3) + 0.2; // Add a tiny offset for the object itself
  }
  return 0.1; // Ground level
}

// 3D Euclidean distance
function getDistance3D(a: Point3D, b: Point3D): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const dz = a.z - b.z;
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

/**
 * Calculates the exact 3D physical wire length required for a string,
 * taking into account panel spacing, roof drops, and distance to the inverter.
 * A string that ends in a DC box stops `boxToInverterM` short of the inverter.
 */
export function calculateStringWireLength3D(
  store: any,
  inverter: DesignInverter,
  stringData: DesignString,
  boxToInverterM = 0,
): number {
  if (!stringData.moduleIds || stringData.moduleIds.length === 0) {
    return 0; // Empty string
  }

  const pxPerMeter = store.pxPerMeter || 25;

  // 1. Get Inverter 3D Position
  const invX = inverter.x / pxPerMeter;
  const invZ = inverter.y / pxPerMeter;
  const invY = getElevationAtPoint(inverter.x, inverter.y, store.roofs);
  const invPt: Point3D = { x: invX, y: invY, z: invZ };

  // 2. Map module IDs to their physical 3D positions
  const modulePts: Point3D[] = [];
  
  for (const modId of stringData.moduleIds) {
    // Find the module across all subarrays
    for (const sa of store.subArrays) {
      const m = sa.modules.find((mod: any) => mod.id === modId);
      if (m) {
        const mX = m.x / pxPerMeter;
        const mZ = m.y / pxPerMeter;
        const mY = getElevationAtPoint(m.x, m.y, store.roofs);
        modulePts.push({ x: mX, y: mY, z: mZ });
        break; // Found it
      }
    }
  }

  if (modulePts.length === 0) return 0;

  let totalDistance = 0;
  const homeRun = (pt: Point3D) => Math.max(0, getDistance3D(invPt, pt) - boxToInverterM);

  // Path 1: Inverter to First Module (Positive home run)
  totalDistance += homeRun(modulePts[0]);

  // Path 2: Module to Module daisy chain
  for (let i = 0; i < modulePts.length - 1; i++) {
    totalDistance += getDistance3D(modulePts[i], modulePts[i + 1]);
  }

  // Path 3: Last Module back to Inverter (Negative return run)
  totalDistance += homeRun(modulePts[modulePts.length - 1]);

  // Apply a 20% Routing Slack factor (for corners, bends, conduits)
  const ROUTING_SLACK_FACTOR = 1.20;
  totalDistance *= ROUTING_SLACK_FACTOR;

  return Math.round(totalDistance * 10) / 10; // Round to 1 decimal place
}

// ─── AC cable routing (measured from layout) ─────────────────────────────────

function distToSegmentPx(p: { x: number; y: number }, a: { x: number; y: number }, b: { x: number; y: number }): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  const t = lenSq > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq)) : 0;
  const cx = a.x + t * dx;
  const cy = a.y + t * dy;
  return Math.hypot(p.x - cx, p.y - cy);
}

export interface AcRouteResult {
  /** Total ACDB→grid-interface cable length across all inverters (m). */
  totalM: number;
  /** Per-inverter measured run (m). */
  perInverterM: number[];
  note: string;
}

/**
 * Measures the AC output cable run for each inverter from its actual canvas
 * position: horizontal run to the nearest wall of the roof it sits on
 * (the cable drop point), the vertical drop from the roof elevation, plus a
 * fixed 6 m meter-room allowance, with 15% installation slack. Inverters on
 * the ground get a short 3 m horizontal tail instead of a wall run.
 */
export function calculateAcCableRoute3D(store: any): AcRouteResult {
  const px = store.pxPerMeter || 25;
  const perInverterM: number[] = [];

  for (const inv of store.inverters || []) {
    const pt = { x: inv.x, y: inv.y };
    const elevM = getElevationAtPoint(inv.x, inv.y, store.roofs || []);
    const roof = (store.roofs || []).find((r: any) => r.vertices && r.vertices.length >= 3 && isPointInPolygon(pt, r.vertices));

    let horizM = 3; // ground-mounted inverter: short tail to the cable trench
    if (roof) {
      let bestPx = Infinity;
      const n = roof.vertices.length;
      for (let i = 0; i < n; i++) {
        bestPx = Math.min(bestPx, distToSegmentPx(pt, roof.vertices[i], roof.vertices[(i + 1) % n]));
      }
      horizM = bestPx / px;
    }

    const run = horizM * 1.1 + elevM + 6; // wall run + vertical drop + meter room
    perInverterM.push(Math.round(run * 1.15 * 10) / 10);
  }

  return {
    totalM: Math.round(perInverterM.reduce((s, x) => s + x, 0) * 10) / 10,
    perInverterM,
    note: 'Measured from inverter positions: run to nearest wall + vertical drop + 6m meter-room allowance, +15% slack',
  };
}
