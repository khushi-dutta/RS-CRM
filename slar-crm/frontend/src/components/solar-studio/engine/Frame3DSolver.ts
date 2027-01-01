// =============================================================================
// 3D Space-Frame Direct-Stiffness Solver (6 DOF / node)
//
// A full 3D linear-elastic frame analysis: each node has 6 DOF
// (u, v, w, θx, θy, θz); each beam element carries axial, torsion and biaxial
// bending via the 12×12 space-frame stiffness matrix. This lets a solar table
// be modelled as a real 3D assembly — multiple bents tied by longitudinal
// purlins/rails — so torsion (from uneven wind) and end-bay effects are
// captured, which a single 2D bent misses.
//
// Global axes: X, Y horizontal; Z up. Local x runs along each member; local y
// is kept horizontal for non-vertical members (roll = 0). Solved by Gaussian
// elimination on the free DOFs.
//
// Validated in Frame3DSolver.test.ts against closed-form 3D results
// (cantilever bending in each plane, pure torsion twist, biaxial independence).
// =============================================================================

export interface Node3D { x: number; y: number; z: number; }

export interface Support3D {
  node: number;
  ux?: boolean; uy?: boolean; uz?: boolean;   // translations
  rx?: boolean; ry?: boolean; rz?: boolean;   // rotations
}

export interface Element3D {
  ni: number; nj: number;
  E: number;   // Young's modulus, Pa
  G: number;   // shear modulus, Pa
  A: number;   // area, m²
  Iy: number;  // second moment about local y, m⁴
  Iz: number;  // second moment about local z, m⁴
  J: number;   // torsion constant, m⁴
  /** Global uniformly-distributed load, N/m (wx, wy, wz). */
  wx?: number; wy?: number; wz?: number;
}

export interface NodalLoad3D {
  node: number;
  fx?: number; fy?: number; fz?: number;      // N
  mx?: number; my?: number; mz?: number;      // N·m
}

export interface Element3DResult {
  axialN: number;        // + tension
  torsionNm: number;     // about local x
  momentYNm: number;     // max |bending about local y|
  momentZNm: number;     // max |bending about local z|
  shearYN: number;
  shearZN: number;
  lengthM: number;
}

export interface Frame3DSolution {
  displacements: number[]; // 6·nNodes
  elements: Element3DResult[];
  ok: boolean;
}

interface Prepared {
  el: Element3D;
  L: number;
  kLocal: number[][];
  T: number[][];       // 12×12 transform (global → local)
  equivLocal: number[];
}

export function solveFrame3D(
  nodes: Node3D[], elements: Element3D[], supports: Support3D[], loads: NodalLoad3D[],
): Frame3DSolution {
  const nDof = nodes.length * 6;
  const K = zeros(nDof, nDof);
  const F = new Array(nDof).fill(0);

  for (const ld of loads) {
    const b = ld.node * 6;
    F[b] += ld.fx || 0; F[b + 1] += ld.fy || 0; F[b + 2] += ld.fz || 0;
    F[b + 3] += ld.mx || 0; F[b + 4] += ld.my || 0; F[b + 5] += ld.mz || 0;
  }

  const prepared = elements.map(el => prepare(nodes, el));

  for (const pe of prepared) {
    const { el, kLocal, T, equivLocal } = pe;
    const kGlobal = matMul(matMul(transpose(T), kLocal), T);
    const map = dofMap(el.ni, el.nj);
    for (let a = 0; a < 12; a++) for (let b = 0; b < 12; b++) K[map[a]][map[b]] += kGlobal[a][b];
    const equivGlobal = matVec(transpose(T), equivLocal);
    for (let a = 0; a < 12; a++) F[map[a]] += equivGlobal[a];
  }

  const constrained = new Array(nDof).fill(false);
  for (const s of supports) {
    const b = s.node * 6;
    if (s.ux) constrained[b] = true;
    if (s.uy) constrained[b + 1] = true;
    if (s.uz) constrained[b + 2] = true;
    if (s.rx) constrained[b + 3] = true;
    if (s.ry) constrained[b + 4] = true;
    if (s.rz) constrained[b + 5] = true;
  }

  const free: number[] = [];
  for (let i = 0; i < nDof; i++) if (!constrained[i]) free.push(i);
  const Kff = free.map(i => free.map(j => K[i][j]));
  const Ff = free.map(i => F[i]);
  const dFree = gaussSolve(Kff, Ff);
  const ok = dFree !== null;
  const d = new Array(nDof).fill(0);
  if (dFree) free.forEach((dof, idx) => { d[dof] = dFree[idx]; });

  const elemResults = prepared.map(pe => recover(pe, d));
  return { displacements: d, elements: elemResults, ok };
}

function dofMap(ni: number, nj: number): number[] {
  const a = ni * 6, b = nj * 6;
  return [a, a + 1, a + 2, a + 3, a + 4, a + 5, b, b + 1, b + 2, b + 3, b + 4, b + 5];
}

function prepare(nodes: Node3D[], el: Element3D): Prepared {
  const ni = nodes[el.ni], nj = nodes[el.nj];
  const dx = nj.x - ni.x, dy = nj.y - ni.y, dz = nj.z - ni.z;
  const L = Math.hypot(dx, dy, dz) || 1e-9;

  const kLocal = spaceFrameK(el, L);
  const T = transform3D(dx / L, dy / L, dz / L);

  // Consistent equivalent nodal loads from a global UDL, resolved to local.
  const wGlobal = [el.wx || 0, el.wy || 0, el.wz || 0];
  // Local components: project global UDL onto local axes (rows of Λ).
  const lam = lambda(dx / L, dy / L, dz / L);
  const wLocal = [
    lam[0][0] * wGlobal[0] + lam[0][1] * wGlobal[1] + lam[0][2] * wGlobal[2], // axial (local x)
    lam[1][0] * wGlobal[0] + lam[1][1] * wGlobal[1] + lam[1][2] * wGlobal[2], // local y
    lam[2][0] * wGlobal[0] + lam[2][1] * wGlobal[1] + lam[2][2] * wGlobal[2], // local z
  ];
  const equiv = new Array(12).fill(0);
  // Axial halves.
  equiv[0] = wLocal[0] * L / 2; equiv[6] = wLocal[0] * L / 2;
  // Bending in local y (translation v, rotation θz): load wLocal[1].
  equiv[1] = wLocal[1] * L / 2; equiv[5] = wLocal[1] * L * L / 12;
  equiv[7] = wLocal[1] * L / 2; equiv[11] = -wLocal[1] * L * L / 12;
  // Bending in local z (translation w, rotation θy): load wLocal[2].
  equiv[2] = wLocal[2] * L / 2; equiv[4] = -wLocal[2] * L * L / 12;
  equiv[8] = wLocal[2] * L / 2; equiv[10] = wLocal[2] * L * L / 12;

  return { el, L, kLocal, T, equivLocal: equiv };
}

function spaceFrameK(el: Element3D, L: number): number[][] {
  const { E, G, A, Iy, Iz, J } = el;
  const k = zeros(12, 12);
  const EA = E * A / L;
  const GJ = G * J / L;
  const z1 = 12 * E * Iz / L ** 3, z2 = 6 * E * Iz / L ** 2, z3 = 4 * E * Iz / L, z4 = 2 * E * Iz / L;
  const y1 = 12 * E * Iy / L ** 3, y2 = 6 * E * Iy / L ** 2, y3 = 4 * E * Iy / L, y4 = 2 * E * Iy / L;

  // Axial.
  k[0][0] = EA; k[0][6] = -EA; k[6][0] = -EA; k[6][6] = EA;
  // Torsion.
  k[3][3] = GJ; k[3][9] = -GJ; k[9][3] = -GJ; k[9][9] = GJ;
  // Bending about local z (v–θz), uses Iz.
  k[1][1] = z1; k[1][5] = z2; k[1][7] = -z1; k[1][11] = z2;
  k[5][1] = z2; k[5][5] = z3; k[5][7] = -z2; k[5][11] = z4;
  k[7][1] = -z1; k[7][5] = -z2; k[7][7] = z1; k[7][11] = -z2;
  k[11][1] = z2; k[11][5] = z4; k[11][7] = -z2; k[11][11] = z3;
  // Bending about local y (w–θy), uses Iy.
  k[2][2] = y1; k[2][4] = -y2; k[2][8] = -y1; k[2][10] = -y2;
  k[4][2] = -y2; k[4][4] = y3; k[4][8] = y2; k[4][10] = y4;
  k[8][2] = -y1; k[8][4] = y2; k[8][8] = y1; k[8][10] = y2;
  k[10][2] = -y2; k[10][4] = y4; k[10][8] = y2; k[10][10] = y3;

  return k;
}

/** 3×3 direction-cosine matrix Λ (rows = local axes in global coords). */
function lambda(cx: number, cy: number, cz: number): number[][] {
  const vx = [cx, cy, cz];
  // Reference "up" to define the local plane; switch if the member is vertical.
  const up = Math.abs(cz) > 0.99 ? [1, 0, 0] : [0, 0, 1];
  let vy = cross(up, vx);
  const nY = norm(vy);
  vy = nY > 1e-9 ? vy.map(v => v / nY) : [0, 1, 0];
  let vz = cross(vx, vy);
  const nZ = norm(vz);
  vz = nZ > 1e-9 ? vz.map(v => v / nZ) : [0, 0, 1];
  return [vx, vy, vz];
}

function transform3D(cx: number, cy: number, cz: number): number[][] {
  const lam = lambda(cx, cy, cz);
  const T = zeros(12, 12);
  for (let blk = 0; blk < 4; blk++) {
    const o = blk * 3;
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) T[o + i][o + j] = lam[i][j];
  }
  return T;
}

function recover(pe: Prepared, d: number[]): Element3DResult {
  const { el, L, kLocal, T, equivLocal } = pe;
  const map = dofMap(el.ni, el.nj);
  const dGlobal = map.map(i => d[i]);
  const dLocal = matVec(T, dGlobal);
  const f = subVec(matVec(kLocal, dLocal), equivLocal); // member end forces (local)

  return {
    axialN: -f[0],
    torsionNm: Math.abs(f[3]),
    // Bending about local y is carried in DOFs 4/10 (θy); about z in 5/11.
    momentYNm: Math.max(Math.abs(f[4]), Math.abs(f[10])),
    momentZNm: Math.max(Math.abs(f[5]), Math.abs(f[11])),
    shearYN: Math.max(Math.abs(f[1]), Math.abs(f[7])),
    shearZN: Math.max(Math.abs(f[2]), Math.abs(f[8])),
    lengthM: L,
  };
}

// ─── Linear algebra ──────────────────────────────────────────────────────────

function zeros(r: number, c: number): number[][] {
  return Array.from({ length: r }, () => new Array(c).fill(0));
}
function transpose(m: number[][]): number[][] {
  const t = zeros(m[0].length, m.length);
  for (let i = 0; i < m.length; i++) for (let j = 0; j < m[0].length; j++) t[j][i] = m[i][j];
  return t;
}
function matMul(a: number[][], b: number[][]): number[][] {
  const r = a.length, n = b.length, c = b[0].length;
  const out = zeros(r, c);
  for (let i = 0; i < r; i++) for (let k = 0; k < n; k++) {
    const aik = a[i][k];
    if (aik === 0) continue;
    for (let j = 0; j < c; j++) out[i][j] += aik * b[k][j];
  }
  return out;
}
function matVec(a: number[][], v: number[]): number[] {
  return a.map(row => row.reduce((s, x, j) => s + x * v[j], 0));
}
function subVec(a: number[], b: number[]): number[] { return a.map((x, i) => x - b[i]); }
function cross(a: number[], b: number[]): number[] {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
function norm(v: number[]): number { return Math.hypot(v[0], v[1], v[2]); }

function gaussSolve(A: number[][], b: number[]): number[] | null {
  const n = b.length;
  if (n === 0) return [];
  const M = A.map((row, i) => [...row, b[i]]);
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let r = col + 1; r < n; r++) if (Math.abs(M[r][col]) > Math.abs(M[pivot][col])) pivot = r;
    if (Math.abs(M[pivot][col]) < 1e-12) return null;
    [M[col], M[pivot]] = [M[pivot], M[col]];
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = M[r][col] / M[col][col];
      if (factor === 0) continue;
      for (let k = col; k <= n; k++) M[r][k] -= factor * M[col][k];
    }
  }
  return M.map((row, i) => row[n] / M[i][i]);
}
