// =============================================================================
// 3D Structure Export — solid model as 3D DXF (3DFACE boxes)
//
// Turns the engineered structural members and foundations (real 3D geometry
// from generateStructure) into a solid 3D model that opens in any CAD/BIM
// viewer. Each prismatic member becomes an extruded rectangular box (6 quad
// faces); foundations become buried boxes; panels are drawn as thin plates.
//
// Member coordinates are [East, Up, North] (Y-up). DXF/most viewers are Z-up,
// so we remap (x, y, z) → (East, North, Up) = (x, z, y).
// =============================================================================

import { DxfWriter, type Pt3 } from './DxfWriter';
import type { StructuralAssembly, StructuralMember, ModuleSpec, DesignSubArray } from '../store/types';

const LAYERS: Record<string, number> = {
  STRUCT_COLUMN: 5,      // blue
  STRUCT_BEAM: 3,        // green (rail/rafter/purlin)
  STRUCT_BRACE: 6,       // magenta
  STRUCT_TORQUE_TUBE: 4, // cyan
  STRUCT_MISC: 8,        // grey
  FOUNDATION: 1,         // red
  PV_MODULE_3D: 5,       // blue
};

type Vec3 = [number, number, number];

/** Remap engine [East, Up, North] → CAD Z-up (East, North, Up). */
function toCad(p: Vec3): Pt3 {
  return { x: p[0], y: p[2], z: p[1] };
}

function sub(a: Vec3, b: Vec3): Vec3 { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
function len(a: Vec3): number { return Math.hypot(a[0], a[1], a[2]); }
function norm(a: Vec3): Vec3 { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }
function cross(a: Vec3, b: Vec3): Vec3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
function add(a: Vec3, b: Vec3, s = 1): Vec3 { return [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s]; }

function layerForMember(m: StructuralMember): string {
  switch (m.type) {
    case 'column': return 'STRUCT_COLUMN';
    case 'rail': case 'rafter': case 'purlin': case 'crossbeam': return 'STRUCT_BEAM';
    case 'brace': return 'STRUCT_BRACE';
    case 'torque_tube': return 'STRUCT_TORQUE_TUBE';
    default: return 'STRUCT_MISC';
  }
}

/** Emit a prismatic box swept from `start` to `end` with the given section. */
function addMemberBox(dxf: DxfWriter, layer: string, start: Vec3, end: Vec3, w: number, h: number) {
  const axis = norm(sub(end, start));
  // Pick a stable "up" reference not parallel to the axis to build the section.
  const ref: Vec3 = Math.abs(axis[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
  const u = norm(cross(axis, ref));   // section width direction
  const v = norm(cross(axis, u));     // section height direction
  const hw = Math.max(w, 0.01) / 2;
  const hh = Math.max(h, 0.01) / 2;

  // 4 corners at each end.
  const corner = (base: Vec3, su: number, sv: number): Vec3 =>
    add(add(base, u, su * hw), v, sv * hh);
  const s = [corner(start, -1, -1), corner(start, 1, -1), corner(start, 1, 1), corner(start, -1, 1)];
  const e = [corner(end, -1, -1), corner(end, 1, -1), corner(end, 1, 1), corner(end, -1, 1)];
  const S = s.map(toCad), E = e.map(toCad);

  // 6 faces: 2 ends + 4 sides.
  dxf.face3d(layer, S[0], S[1], S[2], S[3]);
  dxf.face3d(layer, E[0], E[1], E[2], E[3]);
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    dxf.face3d(layer, S[i], S[j], E[j], E[i]);
  }
}

/** Emit an axis-aligned buried box for a foundation (top at elevation, going down). */
function addFoundationBox(dxf: DxfWriter, cx: number, cz: number, topY: number, w: number, depth: number) {
  const hw = Math.max(w, 0.05) / 2;
  const topYv = topY;
  const botYv = topY - Math.max(depth, 0.1);
  const c = (dx: number, dz: number, y: number): Pt3 => toCad([cx + dx, y, cz + dz]);
  const top = [c(-hw, -hw, topYv), c(hw, -hw, topYv), c(hw, hw, topYv), c(-hw, hw, topYv)];
  const bot = [c(-hw, -hw, botYv), c(hw, -hw, botYv), c(hw, hw, botYv), c(-hw, hw, botYv)];
  dxf.face3d('FOUNDATION', top[0], top[1], top[2], top[3]);
  dxf.face3d('FOUNDATION', bot[0], bot[1], bot[2], bot[3]);
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    dxf.face3d('FOUNDATION', top[i], top[j], bot[j], bot[i]);
  }
}

export interface Structure3DInput {
  assembly: StructuralAssembly;
  /** Optional: draw PV modules as thin plates on the panel plane. */
  subArray?: DesignSubArray;
  moduleSpec?: ModuleSpec;
  pxPerMeter?: number;
  /** Base elevation (m) the assembly was generated at (for module placement). */
  baseElevationM?: number;
  tiltDeg?: number;
}

/** Build a 3D solid DXF of one sub-array's structure + foundations (+ panels). */
export function exportStructure3DDxf(input: Structure3DInput): string {
  const dxf = new DxfWriter();
  for (const [name, color] of Object.entries(LAYERS)) dxf.addLayer(name, color);

  for (const m of input.assembly.members) {
    // Discrete hardware (clamps, bearings, drive units) → skip the heavy solid.
    if (['clamp', 'l_foot', 'foundation'].includes(m.type)) continue;
    addMemberBox(dxf, layerForMember(m), m.start, m.end, m.sectionW, m.sectionH);
  }

  for (const f of input.assembly.foundations) {
    const topY = f.elevationM ?? 0;
    addFoundationBox(dxf, f.positionX, f.positionZ, topY, f.widthM, f.depthM);
  }

  // Optional PV modules as thin plates on the tilted plane.
  if (input.subArray && input.moduleSpec && input.pxPerMeter) {
    drawModules(dxf, input.subArray, input.moduleSpec, input.pxPerMeter, input.baseElevationM ?? 0, input.tiltDeg ?? input.subArray.tilt ?? 0);
  }

  return dxf.toDxf();
}

function drawModules(
  dxf: DxfWriter, sa: DesignSubArray, spec: ModuleSpec, px: number, baseY: number, tiltDeg: number,
) {
  let wM = spec.widthMm / 1000, hM = spec.lengthMm / 1000;
  if (sa.orientation === 'landscape') [wM, hM] = [hM, wM];
  const tilt = tiltDeg * Math.PI / 180;
  const az = (sa.azimuth - 180) * Math.PI / 180;
  const cosA = Math.cos(az), sinA = Math.sin(az);
  // Panel plane sits at mount height above base; tilt lifts the north edge.
  const clearance = (sa.mountHeight || 0.2);

  for (const mod of sa.modules) {
    const cx = mod.x / px, cz = mod.y / px;
    // Local rectangle corners (east u, north w) before azimuth rotation.
    const corners: Vec3[] = [
      [-wM / 2, 0, -hM / 2], [wM / 2, 0, -hM / 2], [wM / 2, 0, hM / 2], [-wM / 2, 0, hM / 2],
    ].map(([lx, , lz]) => {
      // tilt about the east axis: north coordinate lifts up.
      const up = baseY + clearance + (lz + hM / 2) * Math.sin(tilt);
      const north = lz * Math.cos(tilt);
      // azimuth rotate (east/north plane)
      const rx = lx * cosA - north * sinA;
      const rz = lx * sinA + north * cosA;
      return [cx + rx, up, cz + rz] as Vec3;
    });
    const c = corners.map(toCad);
    dxf.face3d('PV_MODULE_3D', c[0], c[1], c[2], c[3]);
  }
}
