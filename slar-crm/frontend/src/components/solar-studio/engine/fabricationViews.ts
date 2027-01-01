// =============================================================================
// fabricationViews — real projected views of a StructuralAssembly for the
// fabrication drawing set (Tata-Power-style sheets).
//
// The mounting engine emits true 3D members ([East, Up, North] metres, real
// section sizes). This module turns them into:
//   • a shaded isometric view (painter-sorted extruded prisms + module plate)
//   • orthographic PLAN / ELEVATION / SECTION views with foundations, NGL,
//     hatching and dimension chains
//   • an extruded isometric of a single fabricated part (for part sheets)
// All output is SVG via `SvgDraw`, drawn in millimetres.
// =============================================================================

import { SvgDraw, sectionOutline, profileFromMember } from './SvgDraw';
import type { FabricationPart } from './fabricationParts';
import type {
  StructuralMember,
  FoundationDescriptor,
  ProfileConfig,
} from '../store/types';

type V3 = [number, number, number];

// ── vector helpers (world: x=East, y=Up, z=North; mm) ────────────────────────

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const scale = (a: V3, s: number): V3 => [a[0] * s, a[1] * s, a[2] * s];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const len = (a: V3): number => Math.hypot(a[0], a[1], a[2]);
const norm = (a: V3): V3 => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const mm = (p: V3): V3 => [p[0] * 1000, p[1] * 1000, p[2] * 1000];

// ── isometric projection (true iso: view direction (1,1,1)/√3) ──────────────

const COS30 = Math.cos(Math.PI / 6);
const SIN30 = 0.5;
const VIEW: V3 = norm([1, 1, 1]);
const LIGHT: V3 = norm([0.35, 0.9, 0.25]);

function iso(p: V3): [number, number] {
  return [(p[0] - p[2]) * COS30, (p[0] + p[2]) * SIN30 - p[1]];
}
function depth(p: V3): number { return p[0] + p[1] + p[2]; }

/** Multiply a hex colour's RGB by brightness b (≈0.4–1.1). */
export function shade(hex: string, b: number): string {
  const v = hex.replace('#', '');
  const c = (i: number) => Math.max(0, Math.min(255, Math.round(parseInt(v.slice(i, i + 2), 16) * b)));
  return `#${[c(0), c(2), c(4)].map(n => n.toString(16).padStart(2, '0')).join('')}`;
}

/** Role → base colour, tuned to read like a shaded CAD model. */
export const ROLE_COLOR: Record<string, string> = {
  column: '#7f8f9b',
  rafter: '#2f7f9b',
  purlin: '#3aa0b4',
  rail: '#3aa0b4',
  brace: '#b23a48',
  torque_tube: '#2f6f9b',
  crossbeam: '#2f7f9b',
  foundation: '#b9bfc4',
  bearing: '#6b7280',
  drive_unit: '#6b7280',
};

const GLASS = '#bcd9ea';
const GLASS_LINE = '#42708c';

interface IsoItem { d: number; draw: (dr: SvgDraw) => void }

/** Local frame perpendicular to a member axis. */
function memberFrame(a: V3): { u1: V3; u2: V3 } {
  const axis = norm(a);
  let u1: V3 = Math.abs(axis[1]) > 0.92 ? [1, 0, 0] : norm(cross(axis, [0, 1, 0]));
  let u2 = norm(cross(u1, axis));
  if (u2[1] < 0) { u2 = scale(u2, -1); u1 = scale(u1, -1); }
  return { u1, u2 };
}

/**
 * Sweep the member's REAL cross-section outline along its axis (shaded folded
 * strip / ring). Falls back to a plain prism when no profile is set. This is
 * what makes hat purlins and C-channels read as actual sections in the iso.
 */
function profileItems(m: StructuralMember, color: string, items: IsoItem[]): boolean {
  if (!m.profile) return false;
  const axis = sub(m.end, m.start);
  const L = len(axis);
  if (L < 0.02) return false;
  const o = sectionOutline(profileFromMember(m));
  const dir = norm(axis);
  const { u1, u2 } = memberFrame(axis);
  const halfW = o.widthMm / 2, halfH = o.heightMm / 2;
  const P = (sx: number, sy: number, t: number): V3 => add(add(m.start, scale(dir, t)),
    add(scale(u1, (sx - halfW) / 1000), scale(u2, (halfH - sy) / 1000)));

  // CHS circles → 12-gon ring so tubes still render as swept surfaces.
  const paths = o.paths.length ? o.paths : o.circles.slice(0, 1).map(([cx, cy, rad]) => ({
    closed: true,
    points: Array.from({ length: 12 }, (_, i) => {
      const a = (i / 12) * Math.PI * 2;
      return [cx + rad * Math.cos(a), cy + rad * Math.sin(a)] as [number, number];
    }),
  }));
  if (!paths.length) return false;

  for (const path of paths) {
    const pts = path.closed ? [...path.points, path.points[0]] : path.points;
    for (let i = 0; i + 1 < pts.length; i++) {
      const [ax, ay] = pts[i];
      const [bx, by] = pts[i + 1];
      const q = [P(ax, ay, 0), P(bx, by, 0), P(bx, by, L), P(ax, ay, L)];
      const n = norm(cross(sub(q[1], q[0]), dir));
      const b = 0.45 + 0.6 * Math.abs(dot(n, LIGHT));
      const mid = scale(add(add(q[0], q[1]), add(q[2], q[3])), 0.25);
      items.push({
        d: depth(mm(mid)),
        draw: dr => dr.polyFill(q.map(p => iso(mm(p))), shade(color, b), 'iso-edge'),
      });
    }
    // End caps close the section ring (material annulus for closed outlines).
    if (path.closed) {
      for (const t of [0, L]) {
        const cap = path.points.map(([sx, sy]) => P(sx, sy, t));
        const mid = scale(cap.reduce((a, p) => add(a, p), [0, 0, 0] as V3), 1 / cap.length);
        const b = 0.55 + 0.45 * Math.abs(dot(dir, LIGHT));
        items.push({
          d: depth(mm(mid)),
          draw: dr => dr.polyFill(cap.map(p => iso(mm(p))), shade(color, b * 0.92), 'iso-edge'),
        });
      }
    }
  }
  return true;
}

/** Emit the shaded visible faces of one member prism into the item list. */
function prismItems(m: StructuralMember, color: string, items: IsoItem[]): void {
  const s = mm(m.start), e = mm(m.end);
  const axis = sub(e, s);
  if (len(axis) < 1) return;
  const { u1, u2 } = memberFrame(axis);
  const hw = Math.max(20, (m.sectionW * 1000) / 2);
  const hh = Math.max(20, (m.sectionH * 1000) / 2);
  const corner = (p: V3, s1: number, s2: number): V3 => add(p, add(scale(u1, s1 * hw), scale(u2, s2 * hh)));
  const c = [
    corner(s, -1, -1), corner(s, 1, -1), corner(s, 1, 1), corner(s, -1, 1),
    corner(e, -1, -1), corner(e, 1, -1), corner(e, 1, 1), corner(e, -1, 1),
  ];
  const faces: Array<{ idx: number[]; n: V3 }> = [
    { idx: [0, 1, 2, 3], n: scale(norm(axis), -1) },
    { idx: [4, 5, 6, 7], n: norm(axis) },
    { idx: [0, 1, 5, 4], n: scale(u2, -1) },
    { idx: [2, 3, 7, 6], n: u2 },
    { idx: [1, 2, 6, 5], n: u1 },
    { idx: [3, 0, 4, 7], n: scale(u1, -1) },
  ];
  const mid = scale(add(s, e), 0.5);
  for (const f of faces) {
    if (dot(f.n, VIEW) <= 0.03) continue;
    const b = 0.5 + 0.55 * Math.max(0, dot(f.n, LIGHT));
    const pts = f.idx.map(i => iso(c[i]));
    const fd = depth(mid) + f.idx.reduce((acc, i) => acc + depth(c[i]), 0) / 40000;
    items.push({ d: fd, draw: dr => dr.polyFill(pts, shade(color, b), 'iso-edge') });
  }
}

// ── joint details (zoomed shaded close-ups of real connections) ─────────────

/** Clip a member's axis segment to an axis-aligned box; null when outside. */
function clipToBox(m: StructuralMember, lo: V3, hi: V3): StructuralMember | null {
  const dvec = sub(m.end, m.start);
  let t0 = 0, t1 = 1;
  for (let i = 0; i < 3; i++) {
    if (Math.abs(dvec[i]) < 1e-9) {
      if (m.start[i] < lo[i] || m.start[i] > hi[i]) return null;
    } else {
      let a = (lo[i] - m.start[i]) / dvec[i];
      let b = (hi[i] - m.start[i]) / dvec[i];
      if (a > b) { const t = a; a = b; b = t; }
      t0 = Math.max(t0, a); t1 = Math.min(t1, b);
    }
  }
  if (t1 - t0 < 1e-4) return null;
  return { ...m, start: add(m.start, scale(dvec, t0)), end: add(m.start, scale(dvec, t1)) };
}

export interface JointFocus { label: string; name: string; p: V3 }

/** World-space focus points of the real engineered joints (from member holes). */
export function jointFocusPoints(members: StructuralMember[]): JointFocus[] {
  const out: JointFocus[] = [];
  const holeWorld = (m: StructuralMember, atMm: number): V3 => {
    const dir = norm(sub(m.end, m.start));
    return add(m.start, scale(dir, atMm / 1000));
  };
  const byPurpose = (type: StructuralMember['type'], purpose: string, pick = 0): JointFocus | null => {
    const matches = members.filter(m => m.type === type && m.holes?.some(x => x.purpose === purpose));
    if (matches.length === 0) return null;
    // Spread details across the frame so the boundary circles don't cluster.
    const m = matches[Math.min(matches.length - 1, pick)];
    const h = m.holes!.find(x => x.purpose === purpose)!;
    return { label: '', name: '', p: holeWorld(m, h.atMm) };
  };
  const pr = byPurpose('rafter', 'purlin_to_rafter', 1);
  if (pr) out.push({ ...pr, label: 'A', name: 'PURLIN TO RAFTER' });
  const rc = byPurpose('column', 'rafter_to_column', 0);
  if (rc) out.push({ ...rc, label: 'B', name: 'RAFTER TO COLUMN' });
  const bp = byPurpose('column', 'base_plate', 2);
  if (bp) out.push({ ...bp, label: 'C', name: 'COLUMN BASE / FOUNDATION' });
  if (out.length === 0) {
    // Rail-only roofs: zoom on a rail / L-foot junction instead.
    const foot = members.find(m => m.type === 'l_foot');
    if (foot) out.push({ label: 'A', name: 'RAIL TO L-FOOT', p: scale(add(foot.start, foot.end), 0.5) });
    const tube = members.find(m => m.type === 'torque_tube');
    const col = members.find(m => m.type === 'column');
    if (tube && col) {
      out.push({ label: out.length ? 'B' : 'A', name: 'TUBE TO BEARING / POST', p: [col.end[0], col.end[1], col.end[2]] });
    }
  }
  return out.slice(0, 3);
}

/** Shaded isometric close-up of the members around one joint. */
export function drawIsoJointDetail(members: StructuralMember[], focus: JointFocus, radiusM = 0.5): string {
  const lo: V3 = [focus.p[0] - radiusM, focus.p[1] - radiusM, focus.p[2] - radiusM];
  const hi: V3 = [focus.p[0] + radiusM, focus.p[1] + radiusM, focus.p[2] + radiusM];
  const clipped: StructuralMember[] = [];
  for (const m of members) {
    if (m.type === 'clamp') continue;
    const c = clipToBox(m, lo, hi);
    if (c && len(sub(c.end, c.start)) > 0.01) clipped.push(c);
  }
  const d0 = new SvgDraw(0, 0, 100, 100);
  if (clipped.length === 0) {
    d0.text(50, 52, 'NO MEMBERS AT DETAIL', 'middle', 8, 'note');
    return d0.toSvg();
  }
  const items: IsoItem[] = [];
  for (const m of clipped) {
    const color = ROLE_COLOR[m.type] || '#4b7a8f';
    if (!profileItems(m, color, items)) prismItems(m, color, items);
  }
  items.sort((a, b) => a.d - b.d);

  let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
  for (const m of clipped) {
    for (const p of [m.start, m.end]) {
      const grow = Math.max(m.sectionW, m.sectionH) * 1000;
      const [u, v] = iso(mm(p));
      minU = Math.min(minU, u - grow); maxU = Math.max(maxU, u + grow);
      minV = Math.min(minV, v - grow); maxV = Math.max(maxV, v + grow);
    }
  }
  const pad = Math.max(maxU - minU, maxV - minV) * 0.14 + 30;
  const d = new SvgDraw(minU - pad, minV - pad, (maxU - minU) + pad * 2, (maxV - minV) + pad * 2);
  for (const it of items) it.draw(d);
  // Fastener marker at the joint itself.
  const [fu, fv] = iso(mm(focus.p));
  const br = Math.max(10, (maxU - minU) / 34);
  d.circle(fu, fv, br, 'hole');
  d.circle(fu, fv, br * 0.45, 'hole');
  d.leader(fu + br, fv - br, maxU + pad * 0.4, minV - pad * 0.3, 'BOLTED CONNECTION', pad * 0.34);
  return d.fit(pad * 0.4).toSvg();
}

// ── module table plate (derived from purlins / rails / rafters) ─────────────

export interface TablePlate {
  /** Plate corners in world mm: [frontLeft, frontRight, backRight, backLeft]. */
  corners: [V3, V3, V3, V3];
  slopeDeg: number;
}

export function tablePlate(members: StructuralMember[]): TablePlate | null {
  const isLine = (m: StructuralMember) => len(sub(m.end, m.start)) > 0.3;
  const lines = members.filter(m => (m.type === 'purlin' || m.type === 'rail') && isLine(m));
  const rafters = members.filter(m => m.type === 'rafter' && isLine(m));
  const tubes = members.filter(m => m.type === 'torque_tube' && isLine(m));
  const base = lines.length >= 1 ? lines : (rafters.length ? rafters : tubes);
  if (base.length < 1) return null;

  // Primary (module-run) axis: direction of the longest base member.
  const longest = base.reduce((a, b) => (len(sub(a.end, a.start)) > len(sub(b.end, b.start)) ? a : b));
  let u = norm(sub(longest.end, longest.start));
  if (u[0] < 0 || (u[0] === 0 && u[2] < 0)) u = scale(u, -1);

  // Extent along u from every relevant endpoint; perpendicular residuals give
  // the cross-slope line of the table plane.
  let sMin = Infinity, sMax = -Infinity;
  const perp = (p: V3): V3 => sub(p, scale(u, dot(p, u)));
  const ends: V3[] = [];
  for (const m of [...lines, ...rafters, ...tubes]) { ends.push(m.start, m.end); }
  for (const p of ends) {
    const s = dot(p, u);
    sMin = Math.min(sMin, s); sMax = Math.max(sMax, s);
  }
  if (!(sMax > sMin)) return null;

  // Cross-slope extremes: perpendicular midpoints of the base members (or the
  // rafter's own ends when only one line exists). Pick the farthest pair.
  let mids: V3[];
  if (base === lines && lines.length >= 2) {
    mids = lines.map(m => perp(scale(add(m.start, m.end), 0.5)));
  } else if (rafters.length) {
    const rf = rafters[0];
    mids = [perp(rf.start), perp(rf.end)];
  } else {
    const m0 = base[0];
    mids = [perp(m0.start), perp(m0.end)];
  }
  let lo = mids[0], hi = mids[mids.length - 1], best = -1;
  for (let i = 0; i < mids.length; i++) {
    for (let j = i + 1; j < mids.length; j++) {
      const dd = len(sub(mids[j], mids[i]));
      if (dd > best) { best = dd; lo = mids[i]; hi = mids[j]; }
    }
  }
  if (best < 0.05) {
    // Degenerate (single purlin line, no rafters): synthesize a narrow strip.
    hi = add(lo, [0, 0.02, 0.5]);
  }
  if (lo[1] > hi[1]) { const t = lo; lo = hi; hi = t; }
  const dir2 = norm(sub(hi, lo));
  const span = len(sub(hi, lo));
  const ext = Math.min(0.45, Math.max(0.15, span * 0.22));
  const A = sub(lo, scale(dir2, ext));
  const B = add(hi, scale(dir2, ext));
  const rise = Math.abs(B[1] - A[1]);
  const runH = Math.hypot(B[0] - A[0], B[2] - A[2]);
  const slopeDeg = Math.atan2(rise, runH || 1e-6) * 180 / Math.PI;
  const c = (s: number, m: V3): V3 => mm(add(scale(u, s), m));
  return {
    corners: [c(sMin, A), c(sMax, A), c(sMax, B), c(sMin, B)],
    slopeDeg,
  };
}

// ── shaded isometric assembly view ───────────────────────────────────────────

export interface IsoAssemblyOpts {
  /** Module grid subdivision for the glass plate. */
  gridCols?: number;
  gridRows?: number;
  /** Part balloons: representative member midpoints labelled with part numbers. */
  parts?: FabricationPart[];
  showPlate?: boolean;
  /** Dashed detail-boundary circles at joint focus points (letters A/B/C…). */
  details?: JointFocus[];
  /** Ground/roof plane with a soft cast shadow under the table (default on). */
  ground?: boolean;
}

export function drawIsoAssembly(
  members: StructuralMember[],
  foundations: FoundationDescriptor[],
  opts: IsoAssemblyOpts = {},
): string {
  const items: IsoItem[] = [];
  const drawable = members.filter(m => len(sub(m.end, m.start)) > 0.001);

  for (const m of drawable) {
    const color = ROLE_COLOR[m.type] || '#4b7a8f';
    if (!profileItems(m, color, items)) prismItems(m, color, items);
  }

  // Fastener dots at every engineered hole station (like the reference iso).
  for (const m of drawable) {
    if (!m.holes?.length) continue;
    const axis = sub(m.end, m.start);
    const dir = norm(axis);
    const { u2 } = memberFrame(axis);
    const lift = Math.max(0.02, m.sectionH / 2 + 0.008);
    for (const h of m.holes) {
      const p = add(add(m.start, scale(dir, h.atMm / 1000)), scale(u2, lift));
      const [u, v] = iso(mm(p));
      items.push({
        d: depth(mm(p)) + 3,
        draw: dr => {
          dr.polyFill([[u - 11, v - 7], [u + 11, v - 7], [u + 11, v + 7], [u - 11, v + 7]], '#22404d', 'iso-edge');
        },
      });
    }
  }

  // Foundation piles as grey prisms below ground.
  for (const f of foundations) {
    const w = Math.max(0.15, f.widthM);
    const top = f.elevationM ?? 0;
    const pile: StructuralMember = {
      type: 'foundation',
      start: [f.positionX, top, f.positionZ],
      end: [f.positionX, top - Math.max(0.4, f.depthM), f.positionZ],
      sectionW: w, sectionH: w, material: 'concrete',
    };
    prismItems(pile, ROLE_COLOR.foundation, items);
  }

  // Ground / roof plane + soft cast shadow, drawn beneath everything else.
  const plate0 = tablePlate(drawable);
  if (opts.ground !== false && drawable.length) {
    const baseUp = -supportBaseScreenY(drawable, foundations) / 1000; // metres
    let gminX = Infinity, gmaxX = -Infinity, gminZ = Infinity, gmaxZ = -Infinity;
    for (const m of drawable) {
      for (const p of [m.start, m.end]) {
        gminX = Math.min(gminX, p[0]); gmaxX = Math.max(gmaxX, p[0]);
        gminZ = Math.min(gminZ, p[2]); gmaxZ = Math.max(gmaxZ, p[2]);
      }
    }
    const mgn = Math.max(0.8, (gmaxX - gminX) * 0.12);
    const gy = baseUp; // plane sits at the support-base datum
    const gq: V3[] = [
      [gminX - mgn, gy, gminZ - mgn], [gmaxX + mgn, gy, gminZ - mgn],
      [gmaxX + mgn, gy, gmaxZ + mgn], [gminX - mgn, gy, gmaxZ + mgn],
    ];
    items.push({ d: -1e12, draw: dr => dr.polyFill(gq.map(p => iso(mm(p))), '#eef2f5', 'iso-grid') });
    // Shadow: table plate projected onto the plane along the light direction.
    if (plate0) {
      const sh = plate0.corners.map(c => {
        const cy = c[1] / 1000; // corner Up in metres
        const drop = Math.max(0, cy - gy);
        return iso(mm([c[0] / 1000 - drop * (LIGHT[0] / LIGHT[1]), gy, c[2] / 1000 - drop * (LIGHT[2] / LIGHT[1])]));
      });
      items.push({ d: -1e11, draw: dr => dr.polyFill(sh, '#1d2c36', 'iso-shadow', 0.09) });
    }
  }

  // Module plate + grid on the tilted plane.
  const plate = opts.showPlate === false ? null : plate0;
  if (plate) {
    const [fl, fr, br, bl] = plate.corners;
    const pts = [fl, fr, br, bl].map(iso);
    const d = Math.max(...[fl, fr, br, bl].map(depth)) + 1;
    const cols = Math.max(1, opts.gridCols || 1);
    const rows = Math.max(1, opts.gridRows || 1);
    items.push({
      d,
      draw: dr => {
        dr.polyFill(pts, GLASS, 'iso-plate', 0.55);
        for (let i = 1; i < cols; i++) {
          const t = i / cols;
          const a = iso(add(fl, scale(sub(fr, fl), t)));
          const b = iso(add(bl, scale(sub(br, bl), t)));
          dr.line(a[0], a[1], b[0], b[1], 'iso-grid');
        }
        for (let j = 1; j < rows; j++) {
          const t = j / rows;
          const a = iso(add(fl, scale(sub(bl, fl), t)));
          const b = iso(add(fr, scale(sub(br, fr), t)));
          dr.line(a[0], a[1], b[0], b[1], 'iso-grid');
        }
        dr.poly(pts, true, 'iso-plate-edge');
      },
    });
  }

  items.sort((a, b) => a.d - b.d);

  // Extents from projected member corners.
  let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
  const consider = (p: V3) => {
    const [u, v] = iso(p);
    minU = Math.min(minU, u); maxU = Math.max(maxU, u);
    minV = Math.min(minV, v); maxV = Math.max(maxV, v);
  };
  for (const m of drawable) { consider(mm(m.start)); consider(mm(m.end)); }
  for (const f of foundations) { consider(mm([f.positionX, -f.depthM, f.positionZ])); consider(mm([f.positionX, 0.2, f.positionZ])); }
  if (plate) plate.corners.forEach(consider);
  if (!isFinite(minU)) { minU = minV = 0; maxU = maxV = 1000; }

  const padU = (maxU - minU) * 0.14 + 300;
  const padV = (maxV - minV) * 0.16 + 300;
  const d = new SvgDraw(minU - padU, minV - padV, (maxU - minU) + padU * 2, (maxV - minV) + padV * 2);
  for (const it of items) it.draw(d);

  // Part balloons — leader from a representative member midpoint to the margin.
  if (opts.parts?.length) {
    const seen = new Set<string>();
    const fs = Math.max(maxU - minU, maxV - minV) / 34;
    let slot = 0;
    for (const p of opts.parts) {
      const rep = drawable.find(m => m.type === p.role
        && Math.abs(len(sub(m.end, m.start)) * 1000 - p.lengthMm) < 15 && !seen.has(memberKey(m)));
      const fallback = drawable.find(m => m.type === p.role && !seen.has(memberKey(m)));
      const target = rep || fallback;
      if (!target) continue;
      seen.add(memberKey(target));
      const midP = iso(mm(scale(add(target.start, target.end), 0.5)));
      const right = slot % 2 === 0;
      const bx = right ? maxU + padU * 0.55 : minU - padU * 0.55;
      const by = minV + ((maxV - minV) * (0.12 + 0.16 * Math.floor(slot / 2)));
      d.balloon(midP[0], midP[1], bx, by, String(p.partNo), fs * 0.8);
      slot++;
    }
  }

  // Detail-boundary circles at the engineered joints.
  if (opts.details?.length) {
    const rc = Math.max(maxU - minU, maxV - minV) / 24;
    for (const det of opts.details) {
      const [u, v] = iso(mm(det.p));
      d.detailCircle(u, v, rc, det.label);
    }
  }

  // North arrow in the top-left of the view.
  northArrow(d, minU - padU * 0.45, minV - padV * 0.45, Math.max(maxU - minU, maxV - minV) / 22);
  return d.fit(Math.max(padU, padV) * 0.18).toSvg();
}

function memberKey(m: StructuralMember): string {
  return `${m.type}:${m.start.join(',')}:${m.end.join(',')}`;
}

// ── exploded assembly view (installation sequence) ───────────────────────────

/** Vertical explode offset per role (metres): what lifts off / drops away. */
const EXPLODE_UP: Record<string, number> = {
  foundation: -0.85, l_foot: -0.4, column: -0.4, brace: -0.15, ballast: -0.85,
  rafter: 0.12, crossbeam: 0.12, torque_tube: 0.3, bearing: 0.3, drive_unit: 0.3,
  purlin: 0.72, rail: 0.72,
};

/** Assembly-order layers for the step balloons (only present layers shown). */
const EXPLODE_LAYERS: Array<{ name: string; roles: string[] }> = [
  { name: 'FOUNDATIONS / ANCHORS', roles: ['foundation'] },
  { name: 'POSTS / L-FEET', roles: ['column', 'l_foot'] },
  { name: 'FRAME (RAFTERS · BRACING · TUBE)', roles: ['rafter', 'brace', 'crossbeam', 'torque_tube', 'bearing', 'drive_unit'] },
  { name: 'PURLINS / RAILS', roles: ['purlin', 'rail'] },
  { name: 'PV MODULES', roles: ['__plate__'] },
];

/**
 * Exploded isometric: members separated vertically by role with dashed
 * assembly guide lines and numbered step balloons in erection order.
 */
export function drawExplodedIso(
  members: StructuralMember[],
  foundations: FoundationDescriptor[],
  gridCols = 1,
  gridRows = 1,
): string {
  const drawable = members.filter(m => m.type !== 'clamp' && len(sub(m.end, m.start)) > 0.001);
  if (!drawable.length) return new SvgDraw(0, 0, 100, 100).toSvg();
  const items: IsoItem[] = [];
  const lift = (p: V3, dy: number): V3 => [p[0], p[1] + dy, p[2]];

  const shifted = drawable.map(m => {
    const dy = EXPLODE_UP[m.type] ?? 0;
    return { ...m, start: lift(m.start, dy), end: lift(m.end, dy) };
  });
  for (const m of shifted) {
    const color = ROLE_COLOR[m.type] || '#4b7a8f';
    if (!profileItems(m, color, items)) prismItems(m, color, items);
  }
  for (const f of foundations) {
    const w = Math.max(0.15, f.widthM);
    const top = (f.elevationM ?? 0) + (EXPLODE_UP.foundation);
    prismItems({
      type: 'foundation',
      start: [f.positionX, top, f.positionZ],
      end: [f.positionX, top - Math.max(0.4, f.depthM), f.positionZ],
      sectionW: w, sectionH: w, material: 'concrete',
    }, ROLE_COLOR.foundation, items);
  }

  // Module plate lifted clear above the purlins.
  const plate = tablePlate(drawable);
  const plateDy = 1.25;
  if (plate) {
    const pc = plate.corners.map(c => [c[0], c[1] + plateDy * 1000, c[2]] as V3);
    const pts = pc.map(iso);
    items.push({
      d: Math.max(...pc.map(depth)) + 1,
      draw: dr => {
        dr.polyFill(pts, GLASS, 'iso-plate', 0.55);
        for (let i = 1; i < gridCols; i++) {
          const t = i / gridCols;
          const a = iso(add(pc[0], scale(sub(pc[1], pc[0]), t)));
          const b = iso(add(pc[3], scale(sub(pc[2], pc[3]), t)));
          dr.line(a[0], a[1], b[0], b[1], 'iso-grid');
        }
        for (let j = 1; j < gridRows; j++) {
          const t = j / gridRows;
          const a = iso(add(pc[0], scale(sub(pc[3], pc[0]), t)));
          const b = iso(add(pc[1], scale(sub(pc[2], pc[1]), t)));
          dr.line(a[0], a[1], b[0], b[1], 'iso-grid');
        }
        dr.poly(pts, true, 'iso-plate-edge');
      },
    });
  }
  items.sort((a, b) => a.d - b.d);

  // Extents over everything drawn.
  let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
  const consider = (p: V3) => {
    const [u, v] = iso(mm(p));
    minU = Math.min(minU, u); maxU = Math.max(maxU, u);
    minV = Math.min(minV, v); maxV = Math.max(maxV, v);
  };
  for (const m of shifted) { consider(m.start); consider(m.end); }
  for (const f of foundations) consider([f.positionX, EXPLODE_UP.foundation - f.depthM, f.positionZ]);
  if (plate) plate.corners.forEach(c => consider([c[0] / 1000, c[1] / 1000 + plateDy, c[2] / 1000]));

  const padU = (maxU - minU) * 0.16 + 300;
  const padV = (maxV - minV) * 0.14 + 300;
  const d = new SvgDraw(minU - padU, minV - padV, (maxU - minU) + padU * 2, (maxV - minV) + padV * 2);

  // Dashed assembly guide lines through up to three support positions.
  const colBases = uniqueSorted(
    drawable.filter(m => m.type === 'column' || m.type === 'l_foot').map(m => m.start[0] * 1000), 60,
  ).slice(0, 3);
  for (const cx of colBases) {
    const zRef = drawable.find(m => (m.type === 'column' || m.type === 'l_foot') && Math.abs(m.start[0] * 1000 - cx) < 61);
    if (!zRef) continue;
    const z = zRef.start[2], yLo = Math.min(zRef.start[1], zRef.end[1]) + EXPLODE_UP.foundation - 0.3;
    const yHi = (plate ? Math.max(...plate.corners.map(c => c[1])) / 1000 : Math.max(zRef.start[1], zRef.end[1])) + plateDy + 0.25;
    const a = iso(mm([cx / 1000, yLo, z]));
    const b = iso(mm([cx / 1000, yHi, z]));
    d.line(a[0], a[1], b[0], b[1], 'center');
  }
  for (const it of items) it.draw(d);

  // Numbered step balloons in erection order.
  const fs = Math.max(maxU - minU, maxV - minV) / 30;
  const usedYs: number[] = [];
  let step = 0;
  for (const layer of EXPLODE_LAYERS) {
    let target: [number, number] | null = null;
    if (layer.roles.includes('__plate__')) {
      if (plate) {
        const c = plate.corners[2];
        target = iso([c[0], c[1] + plateDy * 1000, c[2]]);
      }
    } else {
      const rep = shifted.find(m => layer.roles.includes(m.type));
      if (rep) {
        target = iso(mm(scale(add(rep.start, rep.end), 0.5)));
      } else if (layer.roles.includes('foundation') && foundations.length) {
        const f = foundations[0];
        target = iso(mm([f.positionX, EXPLODE_UP.foundation - f.depthM / 2, f.positionZ]));
      }
    }
    if (!target) continue;
    step++;
    // Balloon sits at its layer's height so leaders stay short and uncrossed,
    // nudged down until it clears every previously placed balloon + label.
    let by = Math.max(minV + fs, Math.min(maxV - fs, target[1]));
    while (usedYs.some(y => Math.abs(y - by) < fs * 3)) by += fs * 3;
    usedYs.push(by);
    d.balloon(target[0], target[1], maxU + padU * 0.55, by, String(step), fs * 0.72);
    d.text(maxU + padU * 0.55, by + fs * 1.35, layer.name, 'middle', fs * 0.5, 'note');
  }
  return d.fit(Math.max(padU, padV) * 0.2).toSvg();
}

export function northArrow(d: SvgDraw, x: number, y: number, size: number): void {
  d.circle(x, y, size, 'thin');
  d.polyFill([[x, y - size * 1.5], [x - size * 0.4, y + size * 0.35], [x, y]], '#111', 'thin');
  d.poly([[x, y - size * 1.5], [x + size * 0.4, y + size * 0.35], [x, y]], true, 'thin');
  d.text(x, y - size * 1.8, 'N', 'middle', size * 0.95, 'note');
}

// ── orthographic assembly views ──────────────────────────────────────────────

export interface OrthoCtx {
  members: StructuralMember[];
  foundations: FoundationDescriptor[];
  gridCols: number;
  gridRows: number;
  tiltDeg: number;
  azimuthDeg: number;
  isRoof: boolean;
  /** Ballasted flat-roof system: draw PCC ballast blocks instead of piles. */
  isBallasted?: boolean;
}

/** Ground reference label for the structure family. */
function groundLabel(ctx: OrthoCtx): string { return ctx.isRoof ? 'ROOF LEVEL' : 'NGL'; }

/**
 * Support-base elevation in screen mm (−Up). Members may sit on an elevated
 * roof (base Up ≫ 0); measuring GC and embedment from world zero would then
 * contradict the configured clearance, so every view datums off the real
 * support bases instead.
 */
function supportBaseScreenY(members: StructuralMember[], foundations: FoundationDescriptor[]): number {
  let up = Infinity;
  for (const m of members) {
    if (m.type === 'column' || m.type === 'l_foot') up = Math.min(up, m.start[1], m.end[1]);
  }
  if (!isFinite(up) && foundations.length) up = Math.min(...foundations.map(f => f.elevationM ?? 0));
  return isFinite(up) ? -up * 1000 : 0;
}

/**
 * Support-line chain dimension. Equal pitches collapse to “n SPA @ p = total”
 * so long rows stay readable. Returns true when collapsed (total included).
 */
function chainDimH(d: SvgDraw, xs: number[], y: number, extFromY?: number): boolean {
  if (xs.length < 2) return false;
  const spans: number[] = [];
  for (let i = 1; i < xs.length; i++) spans.push(xs[i] - xs[i - 1]);
  const allEqual = spans.length >= 3 && spans.every(s => Math.abs(s - spans[0]) < 2);
  if (allEqual) {
    d.dimH(xs[0], xs[xs.length - 1], y,
      `${spans.length} SPA @ ${Math.round(spans[0])} = ${Math.round(xs[xs.length - 1] - xs[0])}`, extFromY);
    return true;
  }
  for (let i = 1; i < xs.length; i++) d.dimH(xs[i - 1], xs[i], y, `${Math.round(spans[i - 1])}`, extFromY);
  return false;
}

const MEMBER_LABEL: Record<string, string> = {
  column: 'COLUMN POST', rafter: 'RAFTER', purlin: 'MM PURLIN', rail: 'MODULE RAIL',
  brace: 'BRACING', torque_tube: 'TORQUE TUBE', crossbeam: 'CROSSBEAM',
  l_foot: 'L-FOOT', bearing: 'BEARING', drive_unit: 'DRIVE UNIT',
};

/** PLAN VIEW — modules plate + purlins + rafters + column marks, dimensioned. */
export function drawAssemblyPlanView(ctx: OrthoCtx): string {
  const { members } = ctx;
  const plate = tablePlate(members);
  const cols = members.filter(m => m.type === 'column');
  const rafters = members.filter(m => m.type === 'rafter');
  const lines = members.filter(m => m.type === 'purlin' || m.type === 'rail');

  // Extents in (E, N) mm — plan x = East, plan y = −North (north up the sheet).
  const px = (p: V3): [number, number] => [p[0] * 1000, -p[2] * 1000];
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  const consider = ([x, y]: [number, number]) => {
    minX = Math.min(minX, x); maxX = Math.max(maxX, x);
    minY = Math.min(minY, y); maxY = Math.max(maxY, y);
  };
  for (const m of members) { consider(px(m.start)); consider(px(m.end)); }
  if (plate) plate.corners.forEach(c => consider([c[0], -c[2]]));
  if (!isFinite(minX)) return new SvgDraw(0, 0, 100, 100).toSvg();

  const w = maxX - minX, h = Math.max(maxY - minY, w * 0.12);
  const pad = Math.max(w, h) * 0.16 + 350;
  const d = new SvgDraw(minX - pad, minY - pad * 0.8, w + pad * 2, h + pad * 1.7);

  // Module plate with the module grid + PV cell texture (half-cut layout).
  if (plate) {
    const [fl, fr, br, bl] = plate.corners.map(c => [c[0], -c[2]] as [number, number]);
    d.polyFill([fl, fr, br, bl], GLASS, 'thin', 0.5);
    const lerp = (a: [number, number], b: [number, number], t: number): [number, number] =>
      [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    // Cell texture: 2 columns × 6 rows inside every module cell.
    const cellCols = ctx.gridCols * 2, cellRows = ctx.gridRows * 6;
    for (let i = 1; i < cellCols; i++) {
      const t = i / cellCols;
      const a = lerp(fl, fr, t), b = lerp(bl, br, t);
      d.line(a[0], a[1], b[0], b[1], 'cell');
    }
    for (let j = 1; j < cellRows; j++) {
      const t = j / cellRows;
      const a = lerp(fl, bl, t), b = lerp(fr, br, t);
      d.line(a[0], a[1], b[0], b[1], 'cell');
    }
    // Module boundaries over the texture.
    for (let i = 1; i < ctx.gridCols; i++) {
      const t = i / ctx.gridCols;
      const a = lerp(fl, fr, t), b = lerp(bl, br, t);
      d.line(a[0], a[1], b[0], b[1], 'thin');
    }
    for (let j = 1; j < ctx.gridRows; j++) {
      const t = j / ctx.gridRows;
      const a = lerp(fl, bl, t), b = lerp(fr, br, t);
      d.line(a[0], a[1], b[0], b[1], 'thin');
    }
    d.poly([fl, fr, br, bl], true, 'bold');
  }

  // Purlin lines (hidden beneath modules → dashed) and rafters.
  for (const m of lines) {
    const a = px(m.start), b = px(m.end);
    d.line(a[0], a[1], b[0], b[1], 'center');
  }
  for (const m of rafters) {
    const a = px(m.start), b = px(m.end);
    d.line(a[0], a[1], b[0], b[1], 'hidden');
  }
  // Torque tube (trackers) as a bold hidden axis.
  for (const m of members.filter(x => x.type === 'torque_tube' || x.type === 'crossbeam')) {
    const a = px(m.start), b = px(m.end);
    d.line(a[0], a[1], b[0], b[1], 'hidden');
  }
  // Column marks.
  for (const m of cols) {
    const [x, y] = px(m.start);
    const s = Math.max(60, m.sectionW * 1000);
    d.rect(x - s / 2, y - s / 2, s, s, 'bold');
    d.line(x - s / 2, y - s / 2, x + s / 2, y + s / 2, 'thin');
  }
  // Foundation / L-foot fixing marks (drives the plan for rail-only roofs).
  const feet = members.filter(m => m.type === 'l_foot');
  const anchors: Array<[number, number]> = cols.length
    ? []
    : (feet.length
      ? feet.map(m => px(scale(add(m.start, m.end), 0.5)))
      : ctx.foundations.map(f => px([f.positionX, 0, f.positionZ])));
  for (const [x, y] of anchors) {
    const s = Math.max(70, Math.max(w, h) / 90);
    d.rect(x - s / 2, y - s / 2, s, s, 'thin');
    d.line(x - s / 2, y, x + s / 2, y, 'thin');
    d.line(x, y - s / 2, x, y + s / 2, 'thin');
  }

  // Member leaders (one per role present).
  const fs = Math.max(w, h) / 46;
  let li = 0;
  const leadTo = (m: StructuralMember, label: string) => {
    const [tx, ty] = px(scale(add(m.start, m.end), 0.5));
    d.leader(tx, ty, minX - pad * 0.2, minY - pad * (0.32 + li * 0.16), label, fs * 0.72);
    li++;
  };
  if (lines[0]) leadTo(lines[0], `${MEMBER_LABEL[lines[0].type]} (TYP)`);
  if (rafters[0]) leadTo(rafters[0], 'RAFTER (TYP)');
  if (cols[0]) leadTo(cols[0], 'COLUMN POST (TYP)');
  if (!cols.length && feet[0]) leadTo(feet[0], 'L-FOOT + ANCHOR (TYP)');

  // Dimensions: overall, and the column-line chain along the bottom.
  d.dimH(minX, maxX, maxY + pad * 0.42, `${Math.round(w)}`, maxY);
  d.dimV(minY, maxY, minX - pad * 0.45, `${Math.round(h)}`, minX);
  const colXs = uniqueSorted((cols.length ? cols.map(m => m.start[0] * 1000) : anchors.map(a => a[0])), 60);
  chainDimH(d, colXs, maxY + pad * 0.72, maxY);
  northArrow(d, maxX + pad * 0.5, minY - pad * 0.28, Math.max(w, h) / 30);
  d.text(maxX + pad * 0.5, minY + pad * 0.06, `AZIMUTH ${Math.round(ctx.azimuthDeg)}°`, 'middle', Math.max(w, h) / 52, 'note');
  return d.fit(pad * 0.3).toSvg();
}

/** ELEVATION — full row of bents, NGL, hatched piles, dimension chain. */
export function drawAssemblyElevation(ctx: OrthoCtx): string {
  const { members, foundations } = ctx;
  const plate = tablePlate(members);
  const cols = members.filter(m => m.type === 'column');
  const lines = members.filter(m => m.type === 'purlin' || m.type === 'rail');

  const px = (p: V3): [number, number] => [p[0] * 1000, -p[1] * 1000]; // (E, −Up)
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  const consider = ([x, y]: [number, number]) => {
    minX = Math.min(minX, x); maxX = Math.max(maxX, x);
    minY = Math.min(minY, y); maxY = Math.max(maxY, y);
  };
  for (const m of members) { consider(px(m.start)); consider(px(m.end)); }
  if (plate) plate.corners.forEach(c => consider([c[0], -c[1]]));
  const groundY = supportBaseScreenY(members, foundations);
  const maxDepth = foundations.length ? Math.max(...foundations.map(f => f.depthM)) * 1000 : (ctx.isRoof ? 0 : 1200);
  maxY = Math.max(maxY, groundY + maxDepth);
  if (!isFinite(minX)) return new SvgDraw(0, 0, 100, 100).toSvg();

  const w = maxX - minX, h = maxY - minY;
  const pad = Math.max(w, h) * 0.14 + 350;
  const d = new SvgDraw(minX - pad, minY - pad * 0.6, w + pad * 2, h + pad * 1.6);

  // Module band (plate seen edge-on → parallelogram spanning the rise).
  if (plate) {
    const [fl, fr, br, bl] = plate.corners.map(c => [c[0], -c[1]] as [number, number]);
    d.polyFill([fl, fr, br, bl], GLASS, 'bold', 0.55);
    // Purlin lines across the band.
    for (const m of lines) {
      const a = px(m.start), b = px(m.end);
      d.line(a[0], a[1], b[0], b[1], 'thin');
    }
  }

  // Columns as double-line posts.
  for (const m of cols) {
    const wMm = Math.max(50, m.sectionW * 1000);
    const x = m.start[0] * 1000;
    const yTop = -Math.max(m.start[1], m.end[1]) * 1000;
    const yBot = -Math.min(m.start[1], m.end[1]) * 1000;
    d.rect(x - wMm / 2, yTop, wMm, yBot - yTop, 'bold');
  }
  // Every other frame member (rafter, brace, torque tube, L-foot, …) edge-on.
  const others = members.filter(m =>
    (m.type === 'rafter' || m.type === 'brace' || m.type === 'torque_tube'
      || m.type === 'crossbeam' || m.type === 'l_foot') && len(sub(m.end, m.start)) > 0.02);
  for (const m of others) {
    const a = px(m.start), b = px(m.end);
    if (m.type === 'l_foot') {
      const [x, y] = px(scale(add(m.start, m.end), 0.5));
      const s = Math.max(60, m.sectionH * 1000);
      d.rect(x - s / 2, Math.min(y, groundY - s), s, Math.max(s, groundY - Math.min(y, groundY - s)), 'bold');
    } else {
      d.line(a[0], a[1], b[0], b[1], m.type === 'brace' ? 'thin' : 'bold');
    }
  }

  // Ground / roof reference + supports.
  const gl = groundLabel(ctx);
  d.line(minX - pad * 0.5, groundY, maxX + pad * 0.5, groundY, 'bold');
  d.hatch(minX - pad * 0.5, maxX + pad * 0.5, groundY, pad * (ctx.isRoof ? 0.045 : 0.07));
  d.text(maxX + pad * 0.55, groundY - pad * 0.05, gl, 'start', pad * 0.13, 'note');
  if (!ctx.isRoof) {
    for (const f of foundations) {
      const fw = Math.max(150, f.widthM * 1000);
      const fx = f.positionX * 1000;
      const fd = Math.max(400, f.depthM * 1000);
      d.rect(fx - fw / 2, groundY, fw, fd, 'thin');
      for (let yy = groundY + fd * 0.18; yy < groundY + fd; yy += fd * 0.2) {
        d.line(fx - fw / 2, yy, fx + fw / 2, yy - fd * 0.12, 'thin');
      }
    }
  } else if (ctx.isBallasted) {
    // PCC ballast blocks sitting on the roof under each support.
    const xs = uniqueSorted((foundations.length ? foundations.map(f => f.positionX * 1000) : cols.map(m => m.start[0] * 1000)), 60);
    const bw = Math.max(350, (foundations[0]?.widthM || 0.4) * 1000);
    const bh = 250;
    for (const fx of xs) {
      d.rect(fx - bw / 2, groundY - bh, bw, bh, 'bold');
      d.line(fx - bw / 2, groundY - bh, fx + bw / 2, groundY, 'thin');
      d.line(fx + bw / 2, groundY - bh, fx - bw / 2, groundY, 'thin');
    }
  }

  // Member leaders (one per role present).
  const fs = Math.max(w, h) / 40;
  let li = 0;
  const leadTo = (tx: number, ty: number, label: string) => {
    d.leader(tx, ty, maxX + pad * 0.45, minY - pad * (0.28 - li * -0.18), label, fs * 0.62);
    li++;
  };
  if (plate) {
    const [fl, , , bl] = plate.corners;
    leadTo((fl[0] + bl[0]) / 2 + (maxX - minX) * 0.25, -(fl[1] + bl[1]) / 2, 'PV MODULES ON MMS');
  }
  if (cols[0]) leadTo(cols[0].start[0] * 1000, -((cols[0].start[1] + cols[0].end[1]) / 2) * 1000, 'COLUMN POST (TYP)');
  if (!ctx.isRoof && foundations[0]) {
    leadTo(foundations[0].positionX * 1000, groundY + Math.max(400, foundations[0].depthM * 500), 'PILE FOUNDATION (TYP)');
  } else if (ctx.isBallasted) {
    const bx = (foundations[0]?.positionX ?? cols[0]?.start[0] ?? 0) * 1000;
    leadTo(bx, groundY - 120, 'PCC BALLAST BLOCK (TYP)');
  } else if (ctx.isRoof && !cols.length && others.some(m => m.type === 'l_foot')) {
    const f0 = others.find(m => m.type === 'l_foot')!;
    leadTo(f0.start[0] * 1000, groundY - 60, 'L-FOOT + CHEMICAL ANCHOR (TYP)');
  }

  // Dimension chain along support lines + total + ground clearance.
  const feetXs = others.filter(m => m.type === 'l_foot').map(m => m.start[0] * 1000);
  const colXs = uniqueSorted(cols.length ? cols.map(m => m.start[0] * 1000) : feetXs, 60);
  const dimY = groundY + Math.max(maxDepth, 300) + pad * 0.35;
  const collapsed = chainDimH(d, colXs, dimY, groundY);
  if (!collapsed && colXs.length >= 2) {
    d.dimH(colXs[0], colXs[colXs.length - 1], dimY + pad * 0.28, `${Math.round(colXs[colXs.length - 1] - colXs[0])}`);
  }
  if (plate) {
    const plateLowY = -Math.min(...plate.corners.map(c => c[1]));
    const gc = Math.round(groundY - plateLowY);
    if (gc > 40) d.dimV(plateLowY, groundY, minX - pad * 0.5, `GC ${gc}`);
  }
  return d.fit(pad * 0.3).toSvg();
}

/** Roof-mounted rail section (flush roof: module / rail / L-foot / roof). */
function drawRoofRailSection(ctx: OrthoCtx): string {
  const { members } = ctx;
  const plate = tablePlate(members);
  if (!plate) return new SvgDraw(0, 0, 100, 100).toSvg();
  const A: [number, number] = [plate.corners[0][2], -plate.corners[0][1]]; // (N, −Up)
  const B: [number, number] = [plate.corners[3][2], -plate.corners[3][1]];
  const groundY = supportBaseScreenY(members, ctx.foundations);
  const rails = members.filter(m => m.type === 'rail' || m.type === 'purlin');
  const feet = members.filter(m => m.type === 'l_foot');

  const minX = Math.min(A[0], B[0]), maxX = Math.max(A[0], B[0]);
  const minY = Math.min(A[1], B[1]);
  const w = Math.max(maxX - minX, 800);
  const h = groundY - minY + 200;
  const pad = Math.max(w, h) * 0.3 + 220;
  const d = new SvgDraw(minX - pad, minY - pad * 0.7, w + pad * 2.1, h + pad * 1.4);

  // Module plane band above the rails.
  fillBar(d, A, B, 45, GLASS);

  // Rail cross-sections + L-feet dropping to the roof.
  const railZs = uniqueSorted(rails.map(m => ((m.start[2] + m.end[2]) / 2) * 1000), 80);
  const railAt = (z: number): number => {
    // Interpolate the module plane at this North station; rail sits beneath it.
    const t = (z - A[0]) / ((B[0] - A[0]) || 1e-6);
    return A[1] + (B[1] - A[1]) * Math.max(0, Math.min(1, t)) + 50;
  };
  for (const z of railZs.slice(0, 12)) {
    const y = railAt(z);
    const s = Math.max(45, (rails[0]?.sectionH || 0.04) * 1000);
    d.rect(z - s, y, s * 2, s, 'bold');                       // rail section
    d.polyFill([[z - s * 0.55, y + s], [z + s * 0.55, y + s], [z + s * 0.55, groundY], [z - s * 0.55, groundY]],
      shade(ROLE_COLOR.column, 1.15), 'bold');                // L-foot pedestal
  }

  // Roof line + hatch.
  d.line(minX - pad * 0.55, groundY, maxX + pad * 0.55, groundY, 'bold');
  d.hatch(minX - pad * 0.55, maxX + pad * 0.55, groundY, pad * 0.05);
  d.text(minX - pad * 0.6, groundY - pad * 0.05, 'ROOF LEVEL', 'end', pad * 0.12, 'note');

  // Leaders + dims.
  const fs = pad * 0.12;
  d.leader((A[0] + B[0]) / 2, (A[1] + B[1]) / 2 - 20, maxX + pad * 0.5, minY - pad * 0.32, 'PV MODULES', fs);
  if (railZs.length) {
    d.leader(railZs[0], railAt(railZs[0]) + 20, minX - pad * 0.5, minY - pad * 0.05, `${MEMBER_LABEL[rails[0]?.type || 'rail']} (TYP)`, fs);
    d.leader(railZs[0], groundY - 30, minX - pad * 0.5, groundY - pad * 0.42, 'L-FOOT + ANCHOR (TYP)', fs);
  }
  const gc = groundY - railAt(railZs[0] ?? A[0]);
  if (feet.length || gc > 30) d.dimV(railAt(railZs[0] ?? A[0]), groundY, maxX + pad * 0.42, `${Math.round(gc)}`);
  if (plate.slopeDeg > 1) {
    d.text((A[0] + B[0]) / 2, minY - pad * 0.5, `MODULE PLANE @ ${Math.round(plate.slopeDeg)}° (FOLLOWS ROOF)`, 'middle', fs, 'dimtxt');
  }
  d.dimH(minX, maxX, groundY + pad * 0.35, `${Math.round(maxX - minX)}`);
  return d.fit(pad * 0.3).toSvg();
}

/** VIEW A-A — one bent in true side section with tilt arc and dims. */
export function drawAssemblySection(ctx: OrthoCtx): string {
  const { members, foundations } = ctx;
  const cols = members.filter(m => m.type === 'column');
  if (cols.length === 0) return drawRoofRailSection(ctx);
  const x0 = Math.min(...cols.map(m => m.start[0]));
  const tol = 0.35;
  const inBent = (m: StructuralMember) =>
    Math.abs((m.start[0] + m.end[0]) / 2 - x0) < (m.type === 'column' ? tol : 0.8);
  const bent = members.filter(m => (m.type === 'column' || m.type === 'rafter' || m.type === 'brace' || m.type === 'crossbeam') && inBent(m));
  const plate = tablePlate(members);

  const px = (p: V3): [number, number] => [p[2] * 1000, -p[1] * 1000]; // (N, −Up)
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  const consider = ([x, y]: [number, number]) => {
    minX = Math.min(minX, x); maxX = Math.max(maxX, x);
    minY = Math.min(minY, y); maxY = Math.max(maxY, y);
  };
  for (const m of bent) { consider(px(m.start)); consider(px(m.end)); }
  if (plate) plate.corners.forEach(c => consider([c[2], -c[1]]));
  const groundY = supportBaseScreenY(members, foundations);
  const f0 = foundations.length ? foundations.reduce((a, b) => (Math.abs(a.positionX - x0) < Math.abs(b.positionX - x0) ? a : b)) : null;
  const embed = ctx.isRoof ? 0 : Math.max(400, (f0?.depthM || 1.2) * 1000);
  maxY = Math.max(maxY, groundY + embed);
  if (!isFinite(minX)) return new SvgDraw(0, 0, 100, 100).toSvg();

  const w = Math.max(maxX - minX, 800), h = maxY - minY;
  const pad = Math.max(w, h) * 0.2 + 260;
  const d = new SvgDraw(minX - pad, minY - pad * 0.7, w + pad * 2.1, h + pad * 1.6);

  // Members as filled bars with their true section depth.
  for (const m of bent) {
    const a = px(m.start), b = px(m.end);
    const th = Math.max(40, (m.type === 'column' ? m.sectionW : m.sectionH) * 1000);
    fillBar(d, a, b, th, shade(ROLE_COLOR[m.type] || '#4b7a8f', 1.12));
  }
  // Torque tube (tracker) crosses the section — draw its end-on circle.
  const tube = members.find(m => m.type === 'torque_tube');
  if (tube) {
    const tz = ((tube.start[2] + tube.end[2]) / 2) * 1000;
    const ty = -((tube.start[1] + tube.end[1]) / 2) * 1000;
    const tr = Math.max(45, (tube.sectionH * 1000) / 2);
    d.circle(tz, ty, tr, 'bold');
    d.circle(tz, ty, tr * 0.72, 'thin');
    d.leader(tz + tr * 0.7, ty - tr * 0.7, maxX + pad * 0.55, minY - pad * 0.26, 'TORQUE TUBE', pad * 0.1);
  }

  // Module plane: twin line + glass band + purlin section markers.
  if (plate) {
    const A = [plate.corners[0][2], -plate.corners[0][1]] as [number, number];
    const B = [plate.corners[3][2], -plate.corners[3][1]] as [number, number];
    fillBar(d, A, B, 45, GLASS);
    const purlins = members.filter(m => m.type === 'purlin' || m.type === 'rail');
    for (const p of purlins.slice(0, 8)) {
      const py = [-((p.start[1] + p.end[1]) / 2) * 1000, ((p.start[2] + p.end[2]) / 2) * 1000];
      const s = Math.max(50, p.sectionH * 1000);
      d.rect(py[1] - s, py[0], s * 2, s, 'bold');
    }
    // Tilt arc labelled with the NOMINAL design tilt (the controlled value);
    // the derived plate slope only stands in when no tilt is configured.
    const tilt = Math.round(ctx.tiltDeg || plate.slopeDeg);
    const lowFirst = A[1] > B[1];
    const lowPt = lowFirst ? A : B;
    const hiPt = lowFirst ? B : A;
    const toHi = Math.atan2(hiPt[1] - lowPt[1], hiPt[0] - lowPt[0]) * 180 / Math.PI;
    const horiz = hiPt[0] >= lowPt[0] ? 0 : 180;
    const rArc = Math.max(w, h) * 0.16;
    d.line(lowPt[0], lowPt[1], lowPt[0] + (horiz === 0 ? rArc * 1.3 : -rArc * 1.3), lowPt[1], 'center');
    d.arcDeg(lowPt[0], lowPt[1], rArc, Math.min(horiz, toHi), Math.max(horiz, toHi), 'dim');
    d.text(lowPt[0] + (horiz === 0 ? rArc * 1.45 : -rArc * 1.45), lowPt[1] - rArc * 0.2, `${tilt}°`, horiz === 0 ? 'start' : 'end', pad * 0.16, 'dimtxt');
    // Slope length dim (along the plate).
    const slopeLen = Math.hypot(B[0] - A[0], B[1] - A[1]);
    d.text((A[0] + B[0]) / 2, Math.min(A[1], B[1]) - pad * 0.4, `${Math.round(slopeLen)} ALONG SLOPE`, 'middle', pad * 0.14, 'dimtxt');

    // Purlin station chain measured along the slope (Tata-style aligned dims).
    const sl = Math.hypot(B[0] - A[0], B[1] - A[1]) || 1;
    const ux2 = (B[0] - A[0]) / sl, uy2 = (B[1] - A[1]) / sl;
    const stations = uniqueSorted(purlins.map(p2 => {
      const pz = ((p2.start[2] + p2.end[2]) / 2) * 1000;
      const py2 = -((p2.start[1] + p2.end[1]) / 2) * 1000;
      return (pz - A[0]) * ux2 + (py2 - A[1]) * uy2;
    }), 40).filter(s => s > 30 && s < sl - 30);
    if (stations.length >= 1 && stations.length <= 8) {
      const chain = [0, ...stations, sl];
      // Offset the chain to the upper side of the plate (screen −y of the normal).
      const nY = ux2;      // normal = (−uy2, ux2); its screen-y component
      const off = (nY > 0 ? -1 : 1) * pad * 0.34;
      for (let i = 1; i < chain.length; i++) {
        const p1: [number, number] = [A[0] + ux2 * chain[i - 1], A[1] + uy2 * chain[i - 1]];
        const p2: [number, number] = [A[0] + ux2 * chain[i], A[1] + uy2 * chain[i]];
        d.dimA(p1[0], p1[1], p2[0], p2[1], off, `${Math.round(chain[i] - chain[i - 1])}`, pad * 0.11);
      }
    }
  }

  // Post height dims (base → head) at the front and rear column lines.
  const bentCols = bent.filter(m => m.type === 'column');
  if (bentCols.length) {
    const sorted = [...bentCols].sort((a, b) => a.start[2] - b.start[2]);
    const marks = sorted.length > 1 ? [sorted[0], sorted[sorted.length - 1]] : [sorted[0]];
    for (const c of marks) {
      const cz = c.start[2] * 1000;
      const yTop = -Math.max(c.start[1], c.end[1]) * 1000;
      const yBase = -Math.min(c.start[1], c.end[1]) * 1000;
      if (yBase - yTop > 60) d.dimV(yTop, yBase, cz - pad * 0.18, `${Math.round(yBase - yTop)}`);
    }
  }

  // Ground / roof reference, foundations.
  const gl = groundLabel(ctx);
  d.line(minX - pad * 0.6, groundY, maxX + pad * 0.6, groundY, 'bold');
  d.hatch(minX - pad * 0.6, maxX + pad * 0.6, groundY, pad * (ctx.isRoof ? 0.05 : 0.08));
  d.text(minX - pad * 0.65, groundY - pad * 0.06, gl, 'end', pad * 0.14, 'note');
  const colZs = uniqueSorted(bent.filter(m => m.type === 'column').map(m => m.start[2] * 1000), 50);
  if (!ctx.isRoof && f0) {
    const fw = Math.max(150, f0.widthM * 1000);
    for (const cz of colZs) {
      d.rect(cz - fw / 2, groundY, fw, embed, 'thin');
      for (let yy = groundY + embed * 0.2; yy < groundY + embed; yy += embed * 0.22) {
        d.line(cz - fw / 2, yy, cz + fw / 2, yy - embed * 0.13, 'thin');
      }
    }
    d.dimV(groundY, groundY + embed, maxX + pad * 0.55, `${Math.round(embed)}`);
  } else if (ctx.isBallasted) {
    const bw = Math.max(350, (f0?.widthM || 0.4) * 1000);
    for (const cz of colZs) {
      d.rect(cz - bw / 2, groundY - 250, bw, 250, 'bold');
      d.line(cz - bw / 2, groundY - 250, cz + bw / 2, groundY, 'thin');
      d.line(cz + bw / 2, groundY - 250, cz - bw / 2, groundY, 'thin');
    }
  }

  // Member leaders (one per role in this bent).
  const fs = pad * 0.13;
  let li = 0;
  const seenRole = new Set<string>();
  for (const m of bent) {
    if (seenRole.has(m.type)) continue;
    seenRole.add(m.type);
    const [tx, ty] = [((m.start[2] + m.end[2]) / 2) * 1000, -((m.start[1] + m.end[1]) / 2) * 1000];
    const left = li % 2 === 1;
    d.leader(tx, ty, left ? minX - pad * 0.55 : maxX + pad * 0.55, minY - pad * (0.5 + Math.floor(li / 2) * 0.24),
      `${MEMBER_LABEL[m.type] || m.type.toUpperCase()}`, fs * 0.8);
    li++;
  }
  if (ctx.isBallasted && colZs.length) {
    d.leader(colZs[0], groundY - 120, minX - pad * 0.55, groundY - pad * 0.5, 'PCC BALLAST BLOCK', fs * 0.8);
  } else if (!ctx.isRoof && f0 && colZs.length) {
    d.leader(colZs[0], groundY + embed * 0.5, minX - pad * 0.55, groundY + embed * 0.85, 'PILE FOUNDATION', fs * 0.8);
  }

  // Ground clearance + horizontal run dims (measured from the support base).
  if (plate) {
    const plateLowY = -Math.min(...plate.corners.map(c => c[1]));
    const gc = Math.round(groundY - plateLowY);
    if (gc > 40) d.dimV(plateLowY, groundY, minX - pad * 0.42, `GC ${gc}`);
  }
  d.dimH(minX, maxX, groundY + embed + pad * 0.4, `${Math.round(maxX - minX)}`);
  return d.fit(pad * 0.3).toSvg();
}

function fillBar(d: SvgDraw, a: [number, number], b: [number, number], th: number, fill: string): void {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const l = Math.hypot(dx, dy) || 1;
  const nx = (-dy / l) * th / 2, ny = (dx / l) * th / 2;
  d.polyFill([
    [a[0] + nx, a[1] + ny], [b[0] + nx, b[1] + ny],
    [b[0] - nx, b[1] - ny], [a[0] - nx, a[1] - ny],
  ], fill, 'bold');
}

function uniqueSorted(vals: number[], tolMm: number): number[] {
  const out: number[] = [];
  for (const v of vals.sort((a, b) => a - b)) {
    if (out.length === 0 || Math.abs(v - out[out.length - 1]) > tolMm) out.push(v);
  }
  return out;
}

// ── extruded isometric of a single fabricated part ───────────────────────────

export function drawIsoPart(profile: ProfileConfig, lengthMm: number, holesAt: number[] = []): string {
  const o = sectionOutline(profile);
  // World mapping: x = station along the part, y = up (flip section y), z = section x.
  const P = (station: number, sx: number, sy: number): V3 => [station, o.heightMm - sy, sx];
  // Foreshorten very long parts so the section stays readable.
  const L = Math.min(lengthMm, Math.max(o.widthMm, o.heightMm) * 7);

  interface Quad { d: number; pts: Array<[number, number]>; fill: string }
  const quads: Quad[] = [];
  const base = '#3f93a8';

  for (const path of o.paths) {
    const pts = path.closed ? [...path.points, path.points[0]] : path.points;
    for (let i = 0; i + 1 < pts.length; i++) {
      const [ax, ay] = pts[i];
      const [bx, by] = pts[i + 1];
      // Swept face normal = sectionEdge × extrusionDir = (0, bx−ax, by−ay).
      const n: V3 = norm([0, bx - ax, by - ay]);
      const b = 0.45 + 0.6 * Math.abs(dot(n, LIGHT));
      const q = [P(0, ax, ay), P(0, bx, by), P(L, bx, by), P(L, ax, ay)];
      quads.push({ d: q.reduce((s, p) => s + depth(p), 0) / 4, pts: q.map(iso), fill: shade(base, b) });
    }
  }
  quads.sort((a, b) => a.d - b.d);

  // Extents.
  let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
  const capPts = (station: number) => o.paths.flatMap(p => p.points.map(([sx, sy]) => iso(P(station, sx, sy))));
  for (const [u, v] of [...capPts(0), ...capPts(L)]) {
    minU = Math.min(minU, u); maxU = Math.max(maxU, u);
    minV = Math.min(minV, v); maxV = Math.max(maxV, v);
  }
  if (!isFinite(minU)) return new SvgDraw(0, 0, 100, 100).toSvg();
  const pad = Math.max(maxU - minU, maxV - minV) * 0.16 + 20;
  const d = new SvgDraw(minU - pad, minV - pad, (maxU - minU) + pad * 2, (maxV - minV) + pad * 2);

  // Far cap (light), swept faces, near cap (darker outline).
  for (const path of o.paths) {
    d.polyFill(path.points.map(([sx, sy]) => iso(P(L, sx, sy))), shade(base, 1.06), 'iso-edge');
  }
  for (const q of quads) d.polyFill(q.pts, q.fill, 'iso-edge');
  for (const path of o.paths) {
    d.polyFill(path.points.map(([sx, sy]) => iso(P(0, sx, sy))), shade(base, 0.8), 'bold');
  }

  // Hole hints along the top face.
  const top = topSegment(o);
  if (top && holesAt.length) {
    const zMid = (top[0] + top[1]) / 2;
    for (const at of holesAt) {
      const station = (Math.min(at, lengthMm) / lengthMm) * L;
      const [u, v] = iso(P(station, zMid, top[2]));
      const rr = Math.max(4, Math.min(10, (top[1] - top[0]) * 0.14));
      d.circle(u, v, rr, 'hole');
    }
  }
  return d.toSvg();
}

/** Topmost horizontal segment of a section outline: [x1, x2, y]. */
function topSegment(o: ReturnType<typeof sectionOutline>): [number, number, number] | null {
  let best: [number, number, number] | null = null;
  for (const path of o.paths) {
    const pts = path.closed ? [...path.points, path.points[0]] : path.points;
    for (let i = 0; i + 1 < pts.length; i++) {
      const [ax, ay] = pts[i], [bx, by] = pts[i + 1];
      if (Math.abs(ay - by) > 0.5 || Math.abs(ax - bx) < 4) continue;
      if (!best || ay < best[2]) best = [Math.min(ax, bx), Math.max(ax, bx), ay];
    }
  }
  return best;
}
