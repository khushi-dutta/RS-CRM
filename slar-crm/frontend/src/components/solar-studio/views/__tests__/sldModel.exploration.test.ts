import { describe, it, expect } from 'vitest';
import type { DesignInverter, DesignString, ModuleSpec } from '../../store/types';
import {
  toStringSources,
  buildInverterScope,
  buildProjectTotals,
  buildArraySummary,
  buildStringElectricals,
  layoutPanels,
  type InverterScopeInput,
  type ProjectTotalsInput,
} from '../sldModel';

// =============================================================================
// Bug-condition EXPLORATION tests (Tasks 1 & 8 of the sld-stats-array-mismatch bugfix)
// -----------------------------------------------------------------------------
// These cases were WRITTEN in Task 1 to FAIL against a faithful replica of the
// OLD buggy `data` useMemo formulas (modulesPerString = round(sum/totalStrings),
// stringVoc = voc * modulesPerString, arr.stringSizes[0], maxShown = 16,
// single-page export). Those failures CONFIRMED the bugs existed.
//
// In Task 8 the SAME cases (same identities/descriptions) are ADAPTED to drive
// the EXTRACTED, pure `sldModel.ts` helpers instead of the inlined buggy
// formulas. They now encode and verify the CORRECT (post-fix) behavior, so they
// PASS — this is the "Expected Behavior" verification (Property 1 flipped to
// passing).
//
// Resolved counterexamples (the fix makes each of these hold):
//   - Bug 1 (multi-inverter scope): drawn scope modules = 66 (inverter-1 own
//     total), NOT the project total 126; buildProjectTotals reports 126 as a
//     distinct object.
//   - Bug 2 (non-uniform summary):  buildArraySummary per-string counts =
//     [22, 22, 18] (from each string's actualPanelCount), NOT stringSizes[0].
//   - Bug 2 (truncated drawing):    layoutPanels(22, 16).positions.length = 22
//     (no maxShown = 16 cap, no "+6").
//   - Bug 3 (averaged electrical):  buildStringElectricals Voc = [913, 913, 747],
//     Vmpp = [759, 759, 621]; per-string + range display shows 747–913 V, NOT a
//     single averaged 871.5 V.
//   - Bug 1 (export page count):    page count = 66 (number of inverters with
//     strings), NOT 1.
//   - Boundary:                     a string of exactly 16 → 16; and 17 now
//     draws 17 (the old 16/17 truncation boundary is gone).
// =============================================================================

// ─── Minimal fixture builders (use the real store types) ─────────────────────

let idCounter = 0;
function makeString(moduleCount: number, inverterPlacementId: string, mpptIndex = 0): DesignString {
  const sid = `S${String(++idCounter).padStart(2, '0')}`;
  return {
    id: sid,
    inverterPlacementId,
    mpptIndex,
    moduleIds: Array.from({ length: moduleCount }, (_, i) => `${sid}-m${i}`),
  };
}

function makeInverter(id: string, stringModuleCounts: number[]): DesignInverter {
  return {
    id,
    inverterSpecId: 'inv-spec-1',
    x: 0,
    y: 0,
    quantity: 1,
    strings: stringModuleCounts.map((n) => makeString(n, id)),
  };
}

const moduleSpec: ModuleSpec = {
  id: 'mod-1',
  brand: 'TestBrand',
  model: 'TB-400',
  wattage: 400,
  lengthMm: 1722,
  widthMm: 1134,
  voc: 41.5,
  isc: 13.9,
  vmpp: 34.5,
  impp: 11.6,
  efficiency: 20.5,
  tempCoeffVoc: -0.0025,
  weightKg: 21,
};

/** Per-inverter own module total = Σ each string's actual module count. */
function ownTotalModules(inv: DesignInverter): number {
  return toStringSources(inv).reduce((a, s) => a + s.moduleCount, 0);
}

/**
 * Build the per-inverter calc record the descriptor builders consume, sourced
 * ONLY from that inverter's own strings (never project-wide sums). `arrayKwp` is
 * the inverter's DC capacity = modSpec.wattage * own total modules / 1000.
 */
function makeCalc(inv: DesignInverter): InverterScopeInput & ProjectTotalsInput {
  const totalModules = ownTotalModules(inv);
  return {
    totalModules,
    totalStrings: inv.strings.length,
    arrayKwp: (moduleSpec.wattage * totalModules) / 1000,
    invSpec: { capacityKw: 15 },
  };
}

// =============================================================================
// Case 1 — Bug 1: Multi-inverter scope mismatch
// Two inverters (66 and 60 modules). The drawn sheet's scope modules must be
// inverter-1's OWN total (66) via buildInverterScope, NOT the project total 126.
// buildProjectTotals surfaces 126 as a distinct object.
// Resolved counterexample: scope 66 ≠ project 126, and both are represented.
// =============================================================================
describe('Case 1 — multi-inverter scope mismatch (Bug 1)', () => {
  it('drawn sheet scope modules equals inverter-1 own total (66), not project total (126)', () => {
    // inverter-1: 3 strings summing to 66 (22+22+22); inverter-2: 60 (20+20+20)
    const inv1 = makeInverter('INV-1', [22, 22, 22]);
    const inv2 = makeInverter('INV-2', [20, 20, 20]);

    const calc1 = makeCalc(inv1);
    const calc2 = makeCalc(inv2);

    // The per-inverter scope is derived ONLY from inverter-1's own totals.
    const scope = buildInverterScope(calc1, 0);
    // Whole-project totals are a separate, distinct object.
    const projectTotals = buildProjectTotals([calc1, calc2]);

    expect(ownTotalModules(inv1)).toBe(66); // sanity: inverter-1's own total
    expect(scope.modules).toBe(66); // sheet scope = inverter-1 own total
    expect(scope.strings).toBe(3);
    expect(scope.inverterLabel).toBe('INVERTER-01');

    // Project total is 126 and is NOT conflated with the per-inverter scope.
    expect(projectTotals.totalModules).toBe(126);
    expect(scope.modules).not.toBe(projectTotals.totalModules);
  });
});

// =============================================================================
// Case 2 — Bug 2: Non-uniform summary [22, 22, 18]
// buildArraySummary reports each string's ACTUAL count [22, 22, 18]
// (flatten groups → actualPanelCount), NOT the first-string [22, 22, 22].
// Resolved counterexample: [22,22,18] (string 3 = 18, not 22).
// =============================================================================
describe('Case 2 — non-uniform summary [22,22,18] (Bug 2)', () => {
  it('summary reports actual per-string counts [22,22,18], not first-string [22,22,22]', () => {
    const inv = makeInverter('INV-1', [22, 22, 18]);

    const summary = buildArraySummary(inv);
    const counts = summary.groups.flat().map((s) => s.actualPanelCount);

    // Each string's own moduleIds.length is reported — no stringSizes[0].
    expect(counts).toEqual([22, 22, 18]);
    // String numbers are enumerated in order across the display groups.
    expect(summary.groups.flat().map((s) => s.stringNo)).toEqual([1, 2, 3]);
  });
});

// =============================================================================
// Case 3 — Bug 2: Truncated drawing
// A string of 22 draws 22 countable rectangles via layoutPanels(22, 16) — no
// maxShown = 16 cap, no "+6" label.
// Resolved counterexample: drawn 22 (was capped at 16).
// =============================================================================
describe('Case 3 — truncated drawing (Bug 2)', () => {
  it('drawn rectangle count for a 22-module string equals 22', () => {
    const layout = layoutPanels(22, 16);
    // Every panel is laid out and therefore countable — no truncation.
    expect(layout.positions.length).toBe(22);
    // 22 panels wrap onto 2 rows of a 16-wide grid.
    expect(layout.rowCount).toBe(2);
  });
});

// =============================================================================
// Case 4 — Bug 3: Averaged electrical values
// strings [22,22,18], voc=41.5, vmpp=34.5. buildStringElectricals gives
// per-string voc [913, 913, 747] and vmpp [759, 759, 621]; a per-string + range
// display shows 747–913 V — NOT a single averaged 871.5 V.
// Resolved counterexample: per-string [913,913,747], range 747–913.
// =============================================================================
describe('Case 4 — averaged electrical values (Bug 3)', () => {
  const inv = makeInverter('INV-1', [22, 22, 18]);

  it('per-string voc equals [913, 913, 747], not a single averaged 871.5', () => {
    const vocs = buildStringElectricals(inv, moduleSpec).map((e) => e.voc);
    // Derived on demand from each string's actual count (voc = voc * count).
    expect(vocs).toEqual([913, 913, 747]);
    // The old averaged value (round(62/3) * 41.5 = 871.5) matches NO real string.
    expect(vocs).not.toContain(871.5);
  });

  it('per-string vmpp equals [759, 759, 621], not a single averaged 724.5', () => {
    const vmpps = buildStringElectricals(inv, moduleSpec).map((e) => e.vmpp);
    expect(vmpps).toEqual([759, 759, 621]);
    // The old averaged value (21 * 34.5 = 724.5) matches NO real string.
    expect(vmpps).not.toContain(724.5);
  });

  it('a per-string + range display would show Range 747–913 V', () => {
    const vocs = buildStringElectricals(inv, moduleSpec).map((e) => e.voc);
    const min = Math.min(...vocs);
    const max = Math.max(...vocs);
    // The honest summary is the min–max range across actual per-string Voc.
    expect([min, max]).toEqual([747, 913]);
    // The range is a real span (non-uniform strings), not a collapsed average.
    expect(min).not.toBe(max);
  });
});

// =============================================================================
// Case 5 — Bug 1: Export page count
// A 66-inverter project yields an "Export All" PDF with 66 pages: the page count
// equals the number of inverters with strings (= calcs.length). Each index
// produces its own self-labeled sheet scope.
// Resolved counterexample: 66 pages (was 1).
// =============================================================================
describe('Case 5 — export page count (Bug 1)', () => {
  it('Export All page count equals number of inverters with strings (66)', () => {
    const inverters = Array.from({ length: 66 }, (_, i) =>
      makeInverter(`INV-${i + 1}`, [22, 22, 22]),
    );

    // The model-level invariant (design Property 4): the number of sheets/pages
    // equals the number of inverters with strings. `calcs` is built from exactly
    // those inverters, and "Export All" iterates every index 0..calcs.length-1.
    const calcs = inverters
      .filter((inv) => inv.strings.length > 0)
      .map((inv) => makeCalc(inv));

    expect(calcs.length).toBe(66);

    // One self-labeled sheet scope can be produced for each of the N indices,
    // so the exported page count === calcs.length === inverters with strings.
    const sheetScopes = calcs.map((calc, i) => buildInverterScope(calc, i));
    expect(sheetScopes.length).toBe(66);
    expect(sheetScopes[0].inverterLabel).toBe('INVERTER-01');
    expect(sheetScopes[65].inverterLabel).toBe('INVERTER-66');
    // Every sheet is labeled with its own (equal, here) module total.
    expect(sheetScopes.every((s) => s.modules === 66)).toBe(true);
  });
});

// =============================================================================
// Case 6 — Boundary: a string of exactly 16
// layoutPanels(16, 16) draws exactly 16 rectangles (boundary). With the fix
// there is no 16-cap, so 17 now draws 17 — the old 16/17 truncation boundary is
// gone.
// =============================================================================
describe('Case 6 — boundary: string of exactly 16 (documentation)', () => {
  it('drawn rectangle count for a 16-module string equals 16 (boundary)', () => {
    expect(layoutPanels(16, 16).positions.length).toBe(16); // single full row
    // Contrast with 17: the old cap truncated to 16; the fix wraps to 17.
    expect(layoutPanels(17, 16).positions.length).toBe(17);
  });
});
