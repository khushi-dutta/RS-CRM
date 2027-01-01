// =============================================================================
// 2D frame solver — validated against closed-form beam/frame results
// =============================================================================

import { describe, it, expect } from 'vitest';
import { solveFrame, type FrameNode, type FrameElement } from '../FrameSolver';

const E = 200e9;   // steel
const I = 1e-6;    // m⁴
const A = 1e-3;    // m²

describe('cantilever beam', () => {
  it('tip point load: deflection = PL³/3EI, fixed-end moment = PL', () => {
    const L = 2, P = 1000;
    const nodes: FrameNode[] = [{ x: 0, y: 0 }, { x: L, y: 0 }];
    const elements: FrameElement[] = [{ ni: 0, nj: 1, E, A, I }];
    const sol = solveFrame(nodes, elements, [{ node: 0, ux: true, uy: true, rz: true }], [{ node: 1, fy: -P }]);
    expect(sol.ok).toBe(true);
    const tipV = sol.displacements[1 * 3 + 1]; // v at node 1
    expect(tipV).toBeCloseTo(-(P * L ** 3) / (3 * E * I), 6);
    expect(sol.elements[0].momentNm).toBeCloseTo(P * L, 3); // 2000 N·m
    expect(Math.abs(sol.elements[0].axialN)).toBeLessThan(1e-6);
  });

  it('uniform load: tip deflection = wL⁴/8EI, fixed-end moment = wL²/2', () => {
    const L = 2, w = 1000;
    const nodes: FrameNode[] = [{ x: 0, y: 0 }, { x: L, y: 0 }];
    const elements: FrameElement[] = [{ ni: 0, nj: 1, E, A, I, wy: -w }];
    const sol = solveFrame(nodes, elements, [{ node: 0, ux: true, uy: true, rz: true }], []);
    const tipV = sol.displacements[1 * 3 + 1];
    expect(tipV).toBeCloseTo(-(w * L ** 4) / (8 * E * I), 6);
    expect(sol.elements[0].momentNm).toBeCloseTo((w * L ** 2) / 2, 2); // 2000 N·m
  });
});

describe('simply-supported beam, UDL', () => {
  it('mid-span moment = wL²/8 and deflection = 5wL⁴/384EI', () => {
    const halfL = 2, L = 4, w = 1000;
    const nodes: FrameNode[] = [{ x: 0, y: 0 }, { x: halfL, y: 0 }, { x: L, y: 0 }];
    const elements: FrameElement[] = [
      { ni: 0, nj: 1, E, A, I, wy: -w },
      { ni: 1, nj: 2, E, A, I, wy: -w },
    ];
    // Pinned-pinned (left pin restrains horizontal too).
    const sol = solveFrame(nodes, elements,
      [{ node: 0, ux: true, uy: true }, { node: 2, uy: true }], []);
    expect(sol.ok).toBe(true);
    const midV = sol.displacements[1 * 3 + 1];
    expect(midV).toBeCloseTo(-(5 * w * L ** 4) / (384 * E * I), 5);
    // Moment at the mid node (shared end) ≈ wL²/8 = 2000
    const midMoment = Math.max(Math.abs(sol.elements[0].momentJ), Math.abs(sol.elements[1].momentI));
    expect(midMoment).toBeCloseTo((w * L ** 2) / 8, 1);
  });
});

describe('portal frame', () => {
  it('carries a lateral load into column axial + base moments, statics balance', () => {
    // Two columns (2m) + a beam (3m) forming a portal, fixed bases.
    const H = 2, W = 3, Plat = 5000;
    const nodes: FrameNode[] = [
      { x: 0, y: 0 }, { x: 0, y: H }, { x: W, y: H }, { x: W, y: 0 },
    ];
    const elements: FrameElement[] = [
      { ni: 0, nj: 1, E, A, I: 5e-6 }, // left column
      { ni: 1, nj: 2, E, A, I: 5e-6 }, // beam
      { ni: 2, nj: 3, E, A, I: 5e-6 }, // right column
    ];
    const sol = solveFrame(nodes, elements,
      [{ node: 0, ux: true, uy: true, rz: true }, { node: 3, ux: true, uy: true, rz: true }],
      [{ node: 1, fx: Plat }]);
    expect(sol.ok).toBe(true);
    // Frame sways: top nodes move in the load direction.
    expect(sol.displacements[1 * 3]).toBeGreaterThan(0);
    // Columns pick up axial (one tension, one compression) to resist overturning.
    const leftAxial = sol.elements[0].axialN;
    const rightAxial = sol.elements[2].axialN;
    expect(Math.sign(leftAxial)).not.toBe(Math.sign(rightAxial));
    // Vertical equilibrium: column axials balance (no applied vertical load).
    expect(leftAxial + rightAxial).toBeCloseTo(0, 2);
    // Overturning P·H is resisted by the axial couple (axial·W) PLUS the two
    // base moments; the axial couple alone is a fraction of P·H for a
    // fixed-base frame, so just bound it: 0 < couple < P·H.
    const axialCouple = Math.abs(rightAxial) * W;
    expect(axialCouple).toBeGreaterThan(0);
    expect(axialCouple).toBeLessThan(Plat * H);
    // Global overturning balance: axial couple + base moments = P·H.
    const baseMoments = Math.abs(sol.elements[0].momentI) + Math.abs(sol.elements[2].momentJ);
    expect(axialCouple + baseMoments).toBeCloseTo(Plat * H, 0);
  });
});

describe('robustness', () => {
  it('flags an under-restrained (singular) system instead of throwing', () => {
    const nodes: FrameNode[] = [{ x: 0, y: 0 }, { x: 1, y: 0 }];
    const elements: FrameElement[] = [{ ni: 0, nj: 1, E, A, I }];
    const sol = solveFrame(nodes, elements, [], [{ node: 1, fy: -100 }]);
    expect(sol.ok).toBe(false);
  });
});
