// =============================================================================
// 2D Plane-Frame Direct-Stiffness Solver (Euler–Bernoulli beam-columns)
//
// A general linear-elastic 2D frame analysis: nodes with 3 DOF each
// (u, v, θ), beam-column elements carrying axial + bending, nodal loads and
// element uniformly-distributed loads (via consistent fixed-end forces), and
// support restraints. Solves K·d = F on the free DOFs by Gaussian elimination
// and recovers element end forces (axial N, shear V, moment M) and nodal
// displacements.
//
// This replaces the representative single-member hand checks in the structural
// engine with a real frame analysis, so member forces reflect the actual load
// path (e.g. wind uplift on a rafter feeding axial into columns and moment
// into the knee joint).
//
// Validated in FrameSolver.test.ts against closed-form beam/frame results.
// =============================================================================

export interface FrameNode {
  x: number; // metres
  y: number; // metres (up positive)
}

export interface FrameSupport {
  node: number;
  /** Restrain horizontal (u), vertical (v), rotation (θ). */
  ux?: boolean;
  uy?: boolean;
  rz?: boolean;
}

export interface FrameElement {
  ni: number; // start node index
  nj: number; // end node index
  E: number;  // Young's modulus, Pa
  A: number;  // area, m²
  I: number;  // second moment of area, m⁴
  /** Global uniformly-distributed load on the member, N/m (wx east, wy up). */
  wx?: number;
  wy?: number;
}

export interface NodalLoad {
  node: number;
  fx?: number; // N
  fy?: number; // N
  mz?: number; // N·m
}

export interface ElementResult {
  /** Axial force (N); + tension, − compression. */
  axialN: number;
  /** Max |shear| along the element (N). */
  shearN: number;
  /** Max |bending moment| along the element (N·m). */
  momentNm: number;
  /** End moments (N·m) at node i and node j. */
  momentI: number;
  momentJ: number;
  lengthM: number;
}

export interface FrameSolution {
  /** Global displacement vector, length 3·nNodes: [u0,v0,θ0, u1,v1,θ1, …]. */
  displacements: number[];
  elements: ElementResult[];
  /** True if the system was solvable (not singular / under-restrained). */
  ok: boolean;
}

interface Element6 {
  el: FrameElement;
  L: number;
  c: number;
  s: number;
  kLocal: number[][];
  /** Consistent equivalent nodal load vector for the member UDL, local coords.
   *  Added to the global load vector; subtracted during force recovery. */
  equivLocal: number[];
}

export function solveFrame(
  nodes: FrameNode[],
  elements: FrameElement[],
  supports: FrameSupport[],
  loads: NodalLoad[],
): FrameSolution {
  const nDof = nodes.length * 3;
  const K = zeros(nDof, nDof);
  const F = new Array(nDof).fill(0);

  // Nodal loads.
  for (const ld of loads) {
    F[ld.node * 3] += ld.fx || 0;
    F[ld.node * 3 + 1] += ld.fy || 0;
    F[ld.node * 3 + 2] += ld.mz || 0;
  }

  const prepared: Element6[] = elements.map(el => prepareElement(nodes, el));

  // Assemble global stiffness + equivalent nodal loads from element UDLs.
  for (const pe of prepared) {
    const { el, kLocal, equivLocal, c, s } = pe;
    const T = transform(c, s);
    const kGlobal = matMul(matMul(transpose(T), kLocal), T);
    const dofMap = [
      el.ni * 3, el.ni * 3 + 1, el.ni * 3 + 2,
      el.nj * 3, el.nj * 3 + 1, el.nj * 3 + 2,
    ];
    for (let a = 0; a < 6; a++) {
      for (let b = 0; b < 6; b++) K[dofMap[a]][dofMap[b]] += kGlobal[a][b];
    }
    // Consistent equivalent nodal loads (Tᵀ·equivLocal) added to the load side.
    const equivGlobal = matVec(transpose(T), equivLocal);
    for (let a = 0; a < 6; a++) F[dofMap[a]] += equivGlobal[a];
  }

  // Boundary conditions.
  const constrained = new Array(nDof).fill(false);
  for (const sup of supports) {
    if (sup.ux) constrained[sup.node * 3] = true;
    if (sup.uy) constrained[sup.node * 3 + 1] = true;
    if (sup.rz) constrained[sup.node * 3 + 2] = true;
  }

  // Reduce to free DOFs and solve.
  const freeDofs: number[] = [];
  for (let i = 0; i < nDof; i++) if (!constrained[i]) freeDofs.push(i);
  const Kff = freeDofs.map(i => freeDofs.map(j => K[i][j]));
  const Ff = freeDofs.map(i => F[i]);

  const dFree = gaussSolve(Kff, Ff);
  const ok = dFree !== null;
  const d = new Array(nDof).fill(0);
  if (dFree) freeDofs.forEach((dof, idx) => { d[dof] = dFree[idx]; });

  // Recover element end forces.
  const elemResults: ElementResult[] = prepared.map(pe => recoverForces(pe, d));

  return { displacements: d, elements: elemResults, ok };
}

function prepareElement(nodes: FrameNode[], el: FrameElement): Element6 {
  const ni = nodes[el.ni], nj = nodes[el.nj];
  const dx = nj.x - ni.x, dy = nj.y - ni.y;
  const L = Math.hypot(dx, dy) || 1e-9;
  const c = dx / L, s = dy / L;

  const { E, A, I } = el;
  const EA_L = (E * A) / L;
  const EI = E * I;
  const k = zeros(6, 6);
  k[0][0] = EA_L; k[0][3] = -EA_L; k[3][0] = -EA_L; k[3][3] = EA_L;
  const a12 = 12 * EI / L ** 3, a6 = 6 * EI / L ** 2, a4 = 4 * EI / L, a2 = 2 * EI / L;
  k[1][1] = a12; k[1][2] = a6; k[1][4] = -a12; k[1][5] = a6;
  k[2][1] = a6; k[2][2] = a4; k[2][4] = -a6; k[2][5] = a2;
  k[4][1] = -a12; k[4][2] = -a6; k[4][4] = a12; k[4][5] = -a6;
  k[5][1] = a6; k[5][2] = a2; k[5][4] = -a6; k[5][5] = a4;

  // Consistent equivalent nodal loads from a global UDL, resolved to local
  // axial/transverse components. These are the joint loads statically
  // equivalent to the member load (= −fixed-end forces).
  const wx = el.wx || 0, wy = el.wy || 0;
  const wAxial = wx * c + wy * s;      // along member
  const wPerp = -wx * s + wy * c;      // transverse (local +y)
  const equiv = new Array(6).fill(0);
  equiv[0] = wAxial * L / 2;
  equiv[3] = wAxial * L / 2;
  equiv[1] = wPerp * L / 2;
  equiv[2] = wPerp * L ** 2 / 12;
  equiv[4] = wPerp * L / 2;
  equiv[5] = -wPerp * L ** 2 / 12;

  return { el, L, c, s, kLocal: k, equivLocal: equiv };
}

function recoverForces(pe: Element6, d: number[]): ElementResult {
  const { el, L, c, s, kLocal, equivLocal } = pe;
  const T = transform(c, s);
  const dGlobal = [
    d[el.ni * 3], d[el.ni * 3 + 1], d[el.ni * 3 + 2],
    d[el.nj * 3], d[el.nj * 3 + 1], d[el.nj * 3 + 2],
  ];
  const dLocal = matVec(T, dGlobal);
  // Member end forces: {f} = [k]{d} + {FEF}, and {FEF} = −{equiv}.
  const fLocal = subVec(matVec(kLocal, dLocal), equivLocal);

  // Local convention: fLocal[0] axial at i (−) ⇒ tension positive as −fLocal[0].
  const axialN = -fLocal[0];
  const momentI = fLocal[2];
  const momentJ = fLocal[5];
  const shearI = fLocal[1];
  // With a transverse UDL the peak moment can occur mid-span; sample it.
  const wPerp = -(el.wx || 0) * s + (el.wy || 0) * c;
  let maxMoment = Math.max(Math.abs(momentI), Math.abs(momentJ));
  if (Math.abs(wPerp) > 1e-9) {
    // Bending moment M(x) = -Mi + Vi·x - wPerp·x²/2 (local sign per end forces).
    const Vi = shearI;
    const xStar = Vi / wPerp; // location of zero shear ⇒ moment extremum
    if (xStar > 0 && xStar < L) {
      const mStar = -momentI + Vi * xStar - wPerp * xStar ** 2 / 2;
      maxMoment = Math.max(maxMoment, Math.abs(mStar));
    }
  }

  return {
    axialN,
    shearN: Math.max(Math.abs(fLocal[1]), Math.abs(fLocal[4])),
    momentNm: maxMoment,
    momentI, momentJ, lengthM: L,
  };
}

// ─── Linear algebra helpers ──────────────────────────────────────────────────

function transform(c: number, s: number): number[][] {
  const T = zeros(6, 6);
  const blk = [[c, s, 0], [-s, c, 0], [0, 0, 1]];
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) { T[i][j] = blk[i][j]; T[i + 3][j + 3] = blk[i][j]; }
  return T;
}

function zeros(r: number, c: number): number[][] {
  return Array.from({ length: r }, () => new Array(c).fill(0));
}

function transpose(m: number[][]): number[][] {
  const r = m.length, c = m[0].length;
  const t = zeros(c, r);
  for (let i = 0; i < r; i++) for (let j = 0; j < c; j++) t[j][i] = m[i][j];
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

function addVec(a: number[], b: number[]): number[] {
  return a.map((x, i) => x + b[i]);
}

function subVec(a: number[], b: number[]): number[] {
  return a.map((x, i) => x - b[i]);
}

/** Gaussian elimination with partial pivoting. Returns null if singular. */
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
