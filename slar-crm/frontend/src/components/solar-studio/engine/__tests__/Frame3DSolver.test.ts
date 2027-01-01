// =============================================================================
// 3D space-frame solver — validated against closed-form 3D results
// =============================================================================

import { describe, it, expect } from 'vitest';
import { solveFrame3D, type Node3D, type Element3D } from '../Frame3DSolver';

const E = 200e9, G = 80e9, A = 1e-3, Iy = 1e-6, Iz = 2e-6, J = 1.5e-6;
const fixed = { node: 0, ux: true, uy: true, uz: true, rx: true, ry: true, rz: true };

/** Cantilever of length L along global X. */
function cantilever(L: number): { nodes: Node3D[]; elements: Element3D[] } {
  return {
    nodes: [{ x: 0, y: 0, z: 0 }, { x: L, y: 0, z: 0 }],
    elements: [{ ni: 0, nj: 1, E, G, A, Iy, Iz, J }],
  };
}

describe('cantilever bending — correct I per plane', () => {
  it('vertical (Z) tip load bends about local y → uses Iy', () => {
    const L = 2, P = 1000;
    const { nodes, elements } = cantilever(L);
    const sol = solveFrame3D(nodes, elements, [fixed], [{ node: 1, fz: -P }]);
    expect(sol.ok).toBe(true);
    const wTip = sol.displacements[1 * 6 + 2]; // global Z at node 1
    expect(wTip).toBeCloseTo(-(P * L ** 3) / (3 * E * Iy), 6);
    // Fixed-end moment about local y = P·L
    expect(sol.elements[0].momentYNm).toBeCloseTo(P * L, 2);
  });

  it('horizontal (Y) tip load bends about local z → uses Iz', () => {
    const L = 2, P = 1000;
    const { nodes, elements } = cantilever(L);
    const sol = solveFrame3D(nodes, elements, [fixed], [{ node: 1, fy: -P }]);
    const vTip = sol.displacements[1 * 6 + 1]; // global Y at node 1
    expect(vTip).toBeCloseTo(-(P * L ** 3) / (3 * E * Iz), 6);
    expect(sol.elements[0].momentZNm).toBeCloseTo(P * L, 2);
  });
});

describe('pure torsion', () => {
  it('tip torque produces twist = TL/GJ', () => {
    const L = 2, Tq = 500;
    const { nodes, elements } = cantilever(L);
    const sol = solveFrame3D(nodes, elements, [fixed], [{ node: 1, mx: Tq }]);
    const twist = sol.displacements[1 * 6 + 3]; // θx at node 1
    expect(twist).toBeCloseTo((Tq * L) / (G * J), 8);
    expect(sol.elements[0].torsionNm).toBeCloseTo(Tq, 3);
  });
});

describe('biaxial independence & superposition', () => {
  it('simultaneous Y and Z loads give the same deflections as applied alone', () => {
    const L = 2, P = 1000;
    const { nodes, elements } = cantilever(L);
    const both = solveFrame3D(nodes, elements, [fixed], [{ node: 1, fy: -P, fz: -P }]);
    const vy = both.displacements[1 * 6 + 1];
    const vz = both.displacements[1 * 6 + 2];
    expect(vy).toBeCloseTo(-(P * L ** 3) / (3 * E * Iz), 6);
    expect(vz).toBeCloseTo(-(P * L ** 3) / (3 * E * Iy), 6);
  });
});

describe('UDL on a horizontal member', () => {
  it('cantilever UDL: tip deflection = wL⁴/8EI (about local y for a Z load)', () => {
    const L = 2, w = 1000;
    const { nodes, elements } = cantilever(L);
    elements[0].wz = -w;
    const sol = solveFrame3D(nodes, elements, [fixed], []);
    const wTip = sol.displacements[1 * 6 + 2];
    expect(wTip).toBeCloseTo(-(w * L ** 4) / (8 * E * Iy), 6);
    expect(sol.elements[0].momentYNm).toBeCloseTo((w * L ** 2) / 2, 1);
  });
});

describe('3D table bent (two posts + tie beam out of plane)', () => {
  it('solves a spatial frame and reports finite torsion under eccentric load', () => {
    // Two vertical posts at (0,0) and (0,3) rising to Z=2, tied by a beam.
    const nodes: Node3D[] = [
      { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 2 },
      { x: 0, y: 3, z: 0 }, { x: 0, y: 3, z: 2 },
    ];
    const elements: Element3D[] = [
      { ni: 0, nj: 1, E, G, A, Iy: 5e-6, Iz: 5e-6, J: 3e-6 }, // post 1
      { ni: 2, nj: 3, E, G, A, Iy: 5e-6, Iz: 5e-6, J: 3e-6 }, // post 2
      { ni: 1, nj: 3, E, G, A, Iy: 5e-6, Iz: 5e-6, J: 3e-6 }, // tie beam
    ];
    const sol = solveFrame3D(nodes, elements,
      [{ node: 0, ux: true, uy: true, uz: true, rx: true, ry: true, rz: true },
       { node: 2, ux: true, uy: true, uz: true, rx: true, ry: true, rz: true }],
      [{ node: 1, fx: 2000 }]); // wind on one post only → eccentric
    expect(sol.ok).toBe(true);
    // Eccentric lateral load twists the tie beam — torsion must be non-trivial.
    expect(sol.elements[2].torsionNm).toBeGreaterThan(0);
    for (const e of sol.elements) {
      expect(Number.isFinite(e.axialN)).toBe(true);
      expect(Number.isFinite(e.torsionNm)).toBe(true);
    }
  });

  it('flags a singular (unrestrained) system', () => {
    const { nodes, elements } = cantilever(2);
    const sol = solveFrame3D(nodes, elements, [], [{ node: 1, fz: -100 }]);
    expect(sol.ok).toBe(false);
  });
});
