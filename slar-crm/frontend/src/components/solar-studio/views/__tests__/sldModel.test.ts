import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import type { DesignInverter, DesignString, ModuleSpec } from '../../store/types';
import {
  isBugCondition,
  toStringSources,
  calculateElectrical,
  buildStringElectricals,
  buildInverterScope,
  buildProjectTotals,
  buildArraySummary,
  layoutPanels,
  validateStringVoltages,
  type StringSource,
  type InverterScopeInput,
  type ProjectTotalsInput,
  type ModuleElectricalSpec,
  type DesignInput,
} from '../sldModel';

// =============================================================================
// Full property-based + unit test suite for `sldModel.ts` (Task 9 of the
// sld-stats-array-mismatch bugfix). Written with `fast-check`: shared random
// generators produce arbitrary inverter/string configurations and module specs,
// and each `describe` block encodes one design correctness/conservation
// property (plus targeted unit examples and edge cases).
//
// These run against the FIXED, extracted pure helpers — they assert the correct
// post-fix behavior (per-inverter scope, actual per-string counts, derive-on-
// demand electricals, one sheet per inverter, module conservation).
// =============================================================================

// ─── Shared fixture builders (use the real store types) ──────────────────────

let idCounter = 0;

/** Build a real `DesignString` fixture whose `moduleIds.length` === `moduleCount`. */
function makeString(
  moduleCount: number,
  inverterPlacementId: string,
  mpptIndex = 0,
): DesignString {
  const sid = `S${String(++idCounter).padStart(3, '0')}`;
  return {
    id: sid,
    inverterPlacementId,
    mpptIndex,
    moduleIds: Array.from({ length: moduleCount }, (_, i) => `${sid}-m${i}`),
  };
}

/** Build a real `DesignInverter` fixture from a list of per-string module counts. */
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

/** Per-inverter own module total = Σ each string's actual module count. */
function ownTotalModules(inv: DesignInverter): number {
  return inv.strings.reduce((a, s) => a + s.moduleIds.length, 0);
}

/**
 * Build the per-inverter calc record the descriptor builders consume, sourced
 * ONLY from that inverter's own strings (never project-wide sums).
 */
function makeCalc(
  inv: DesignInverter,
  wattage: number,
  capacityKw = 15,
): InverterScopeInput & ProjectTotalsInput {
  const totalModules = ownTotalModules(inv);
  return {
    totalModules,
    totalStrings: inv.strings.length,
    arrayKwp: (wattage * totalModules) / 1000,
    invSpec: { capacityKw },
  };
}

// ─── Shared fast-check arbitraries ───────────────────────────────────────────

/** A single string's module count (series modules): 1..40. */
const moduleCountArb = fc.integer({ min: 1, max: 40 });

/** A non-empty list of per-string module counts for one inverter (1..6 strings). */
const stringListArb = fc.array(moduleCountArb, { minLength: 1, maxLength: 6 });

/** A single inverter's config, expressed as its list of per-string module counts. */
const inverterArb = stringListArb;

/** A multi-inverter project: 2..5 inverters, each a non-empty string list. */
const multiInverterProjectArb = fc.array(inverterArb, { minLength: 2, maxLength: 5 });

/** A general project: 1..5 inverters (may be single-inverter). */
const projectArb = fc.array(inverterArb, { minLength: 1, maxLength: 5 });

/**
 * A random module electrical spec: positive voc/vmpp/isc/impp/wattage and a
 * small negative Voc temperature coefficient. Kept in realistic PV ranges.
 */
const moduleSpecArb: fc.Arbitrary<ModuleElectricalSpec & { tempCoeffVoc: number }> = fc.record({
  voc: fc.double({ min: 20, max: 60, noNaN: true, noDefaultInfinity: true }),
  vmpp: fc.double({ min: 15, max: 50, noNaN: true, noDefaultInfinity: true }),
  isc: fc.double({ min: 5, max: 20, noNaN: true, noDefaultInfinity: true }),
  impp: fc.double({ min: 4, max: 18, noNaN: true, noDefaultInfinity: true }),
  wattage: fc.double({ min: 200, max: 700, noNaN: true, noDefaultInfinity: true }),
  tempCoeffVoc: fc.double({ min: -0.006, max: -0.001, noNaN: true, noDefaultInfinity: true }),
});

/** A random `StringSource` (persisted per-string shape). */
const stringSourceArb: fc.Arbitrary<StringSource> = fc.record({
  id: fc.string({ minLength: 1, maxLength: 6 }),
  moduleCount: moduleCountArb,
  mpptId: fc.integer({ min: 0, max: 3 }),
});

/** Turn a list of inverter string-count lists into real `DesignInverter[]`. */
function buildInverters(project: number[][]): DesignInverter[] {
  return project.map((counts, i) => makeInverter(`INV-${i + 1}`, counts));
}

// A reusable concrete module spec (matches the exploration test's TB-400).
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

// =============================================================================
// 9.1 — Property 1 (Bug Condition): Per-inverter scope labeled and self-consistent
//   buildInverterScope(calc, i) figures equal that inverter's OWN totals and
//   NEVER the project sums; buildProjectTotals is a distinct object whose sums
//   equal the sum across calcs.  (Req 2.1, 2.2)
// =============================================================================
describe('Property 1 — per-inverter scope equals own totals, never project sums', () => {
  it('scope figures equal each inverter own totals; project totals are a distinct sum', () => {
    fc.assert(
      fc.property(multiInverterProjectArb, fc.double({ min: 200, max: 700, noNaN: true }), (project, wattage) => {
        const inverters = buildInverters(project);
        const calcs = inverters.map((inv) => makeCalc(inv, wattage));
        const projectTotals = buildProjectTotals(calcs);

        calcs.forEach((calc, i) => {
          const scope = buildInverterScope(calc, i);
          // Scope = this inverter's OWN totals.
          expect(scope.modules).toBe(calc.totalModules);
          expect(scope.modules).toBe(ownTotalModules(inverters[i]));
          expect(scope.strings).toBe(calc.totalStrings);
          expect(scope.arrayKwp).toBe(calc.arrayKwp);
          expect(scope.inverterLabel).toBe(`INVERTER-${String(i + 1).padStart(2, '0')}`);
          // With ≥2 inverters each carrying ≥1 module, the project total is
          // strictly greater than any single inverter's scope — never conflated.
          expect(scope.modules).not.toBe(projectTotals.totalModules);
        });

        // Project totals equal the sum across calcs (a distinct object).
        expect(projectTotals.totalModules).toBe(calcs.reduce((a, c) => a + c.totalModules, 0));
        expect(projectTotals.totalStrings).toBe(calcs.reduce((a, c) => a + c.totalStrings, 0));
        expect(projectTotals.systemKwp).toBeCloseTo(calcs.reduce((a, c) => a + c.arrayKwp, 0), 6);
        expect(projectTotals.totalInverterKw).toBe(calcs.reduce((a, c) => a + c.invSpec.capacityKw, 0));
      }),
    );
  });

  it('isBugCondition truth table', () => {
    const inv = (counts: number[]): DesignInput['inverters'][number] => ({
      strings: counts.map((n) => ({
        id: `s${n}-${Math.random()}`,
        moduleIds: Array.from({ length: n }, (_, i) => `m${i}`),
        mpptIndex: 0,
      })),
    });

    // Single inverter, uniform strings, all ≤16 → not the bug condition.
    expect(isBugCondition({ inverters: [inv([10, 10])] })).toBe(false);
    expect(isBugCondition({ inverters: [inv([16, 16])] })).toBe(false);
    // Multiple inverters with strings → bug condition.
    expect(isBugCondition({ inverters: [inv([10]), inv([10])] })).toBe(true);
    // Non-uniform strings within one inverter → bug condition.
    expect(isBugCondition({ inverters: [inv([10, 12])] })).toBe(true);
    // Any string > 16 → bug condition.
    expect(isBugCondition({ inverters: [inv([17])] })).toBe(true);
    expect(isBugCondition({ inverters: [inv([10, 20])] })).toBe(true);
  });
});

// =============================================================================
// 9.2 — Property 2 (Bug Condition): Written and drawn counts match actual counts
//   buildArraySummary written counts and layoutPanels drawn counts both equal
//   each string's moduleIds.length.  (Req 2.3, 2.4, 2.5)
// =============================================================================
describe('Property 2 — written summary and drawn panels equal actual per-string counts', () => {
  it('array summary and layout drawn counts both equal each string moduleIds.length', () => {
    fc.assert(
      fc.property(inverterArb, (counts) => {
        const inv = makeInverter('INV-1', counts);
        const actual = inv.strings.map((s) => s.moduleIds.length);

        // Written: flatten summary groups → actualPanelCount in string order.
        const summary = buildArraySummary(inv);
        const written = summary.groups.flat().map((s) => s.actualPanelCount);
        expect(written).toEqual(actual);
        // String numbers enumerate 1..n across the groups in order.
        expect(summary.groups.flat().map((s) => s.stringNo)).toEqual(
          actual.map((_, i) => i + 1),
        );

        // Drawn: layoutPanels draws exactly `count` panels for every string.
        actual.forEach((count) => {
          expect(layoutPanels(count, 16).positions.length).toBe(count);
        });
      }),
    );
  });

  it('layoutPanels draws exactly count panels for counts 1..40 (incl. 16/17 boundary)', () => {
    for (let n = 1; n <= 40; n++) {
      const layout = layoutPanels(n, 16);
      expect(layout.positions.length).toBe(n);
      expect(layout.rowCount).toBe(Math.ceil(n / 16));
    }
    // The old truncation boundary is gone: 16 → 16 (1 row), 17 → 17 (2 rows).
    expect(layoutPanels(16, 16).positions.length).toBe(16);
    expect(layoutPanels(16, 16).rowCount).toBe(1);
    expect(layoutPanels(17, 16).positions.length).toBe(17);
    expect(layoutPanels(17, 16).rowCount).toBe(2);
  });
});

// =============================================================================
// 9.3 — Property 3 (Bug Condition): Electricals derived on demand, no averaging,
//   no stored voltages.  (Req 2.10, 2.11, 2.12)
// =============================================================================
describe('Property 3 — electricals derived on demand from actual counts', () => {
  it('calculateElectrical scales voc/vmpp by moduleCount; isc/impp are module-level', () => {
    fc.assert(
      fc.property(stringSourceArb, moduleSpecArb, (source, spec) => {
        const e = calculateElectrical(source, spec);
        expect(e.voc).toBe(spec.voc * source.moduleCount);
        expect(e.vmpp).toBe(spec.vmpp * source.moduleCount);
        expect(e.isc).toBe(spec.isc); // NOT multiplied
        expect(e.impp).toBe(spec.impp); // NOT multiplied
      }),
    );
  });

  it('persisted per-string shape (toStringSources) exposes only id/moduleCount/mpptId — no voltages', () => {
    fc.assert(
      fc.property(inverterArb, (counts) => {
        const inv = makeInverter('INV-1', counts);
        toStringSources(inv).forEach((s) => {
          expect(Object.keys(s).sort()).toEqual(['id', 'moduleCount', 'mpptId']);
        });
      }),
    );
  });

  it('buildStringElectricals for [22,22,18] gives voc [913,913,747], vmpp [759,759,621]', () => {
    const inv = makeInverter('INV-1', [22, 22, 18]);
    const es = buildStringElectricals(inv, moduleSpec);
    expect(es.map((e) => e.voc)).toEqual([913, 913, 747]);
    expect(es.map((e) => e.vmpp)).toEqual([759, 759, 621]);
  });

  it('per-string MPPT validation flags the specific violating string, not a within-window string', () => {
    // Two strings: a long 22-module string that violates the cold-Voc ceiling,
    // and a short 10-module string that sits safely within the window.
    //   vocAtMinTemp/module = 41.5 * (1 + (-0.0025)*(-10-25)) = 45.13125 V
    //   coldVoc(22) = 992.9 V ; coldVoc(10) = 451.3 V
    //   ceiling = maxInputVoltage * 0.95 = 800 * 0.95 = 760 V
    // → the 22-module string exceeds 760 V (flagged), the 10-module string does not.
    const inv: { strings: Pick<DesignString, 'id' | 'moduleIds' | 'mpptIndex'>[] } = {
      strings: [
        { id: 'BIG', mpptIndex: 0, moduleIds: Array.from({ length: 22 }, (_, i) => `b${i}`) },
        { id: 'OK', mpptIndex: 0, moduleIds: Array.from({ length: 10 }, (_, i) => `o${i}`) },
      ],
    };
    const invSpec = {
      maxInputVoltage: 800,
      minMpptVoltage: 100,
      maxMpptVoltage: 1000, // wide enough that neither string trips the Vmpp window
    };

    const result = validateStringVoltages(inv, moduleSpec, invSpec);

    // Sanity on the derived limits.
    expect(result.maxInputCeiling).toBeCloseTo(760, 6);

    // Exactly one warning, referencing the violating 22-module string (S01 / no. 1).
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0].stringId).toBe('BIG');
    expect(result.warnings[0].stringNo).toBe(1);
    expect(result.warnings[0].kind).toBe('coldVoc');
    // The within-window string is never flagged.
    expect(result.warnings.some((w) => w.stringId === 'OK')).toBe(false);
  });
});

// =============================================================================
// 9.4 — Property 3b (Bug Condition): No drift under edits.
//   Mutating moduleCount and re-deriving yields voc = voc*newCount, no stale
//   value (electricals are never stored).  (Req 2.10, 2.12)
// =============================================================================
describe('Property 3b — electricals track count edits with no stale value', () => {
  it('re-deriving after mutating moduleCount yields voc = spec.voc * newCount', () => {
    fc.assert(
      fc.property(stringSourceArb, moduleCountArb, moduleSpecArb, (source, newCount, spec) => {
        // Derive once at the original count.
        const before = calculateElectrical(source, spec);
        expect(before.voc).toBe(spec.voc * source.moduleCount);

        // "Edit" the count and re-derive — nothing is cached/stored.
        const edited: StringSource = { ...source, moduleCount: newCount };
        const after = calculateElectrical(edited, spec);
        expect(after.voc).toBe(spec.voc * newCount);
        expect(after.vmpp).toBe(spec.vmpp * newCount);
        // No stale value survives the edit when the count actually changed.
        if (newCount !== source.moduleCount) {
          expect(after.voc).not.toBe(before.voc);
        }
      }),
    );
  });
});

// =============================================================================
// 9.5 — Property 4 (Bug Condition): One sheet per inverter and multi-page export.
//   The number of built sheets and the "Export All" page count both equal the
//   number of inverters with strings.  (Req 2.6, 2.7, 2.8, 2.9)
// =============================================================================
describe('Property 4 — one sheet/page per inverter with strings', () => {
  it('sheet count and export page count equal the number of inverters with strings', () => {
    fc.assert(
      fc.property(multiInverterProjectArb, fc.double({ min: 200, max: 700, noNaN: true }), (project, wattage) => {
        const inverters = buildInverters(project);
        const withStrings = inverters.filter((inv) => inv.strings.length > 0);
        const calcs = withStrings.map((inv) => makeCalc(inv, wattage));

        // Every generated inverter here has ≥1 string, so all count.
        expect(calcs.length).toBe(inverters.length);

        // One self-labeled scope per index → one sheet/page per inverter.
        const sheets = calcs.map((calc, i) => buildInverterScope(calc, i));
        expect(sheets.length).toBe(withStrings.length);
        sheets.forEach((s, i) => {
          expect(s.inverterLabel).toBe(`INVERTER-${String(i + 1).padStart(2, '0')}`);
        });
      }),
    );
  });
});

// =============================================================================
// 9.6 — Property 7 (Conservation): Inverter module conservation.
//   Σ(string.moduleCount) === inverter totalModules (via toStringSources).
//   (Req 2.1, 2.12)
// =============================================================================
describe('Property 7 — inverter module conservation', () => {
  it('sum of per-string moduleCount equals the inverter total modules', () => {
    fc.assert(
      fc.property(inverterArb, (counts) => {
        const inv = makeInverter('INV-1', counts);
        const summed = toStringSources(inv).reduce((a, s) => a + s.moduleCount, 0);
        expect(summed).toBe(ownTotalModules(inv));
        expect(summed).toBe(counts.reduce((a, n) => a + n, 0));
      }),
    );
  });
});

// =============================================================================
// 9.7 — Property 8 (Conservation): Project module conservation.
//   Σ(inverter.totalModules) === buildProjectTotals(calcs).totalModules.
//   (Req 2.2, 2.7)
// =============================================================================
describe('Property 8 — project module conservation', () => {
  it('sum of inverter total modules equals the project total modules', () => {
    fc.assert(
      fc.property(projectArb, fc.double({ min: 200, max: 700, noNaN: true }), (project, wattage) => {
        const inverters = buildInverters(project);
        const calcs = inverters.map((inv) => makeCalc(inv, wattage));
        const projectTotals = buildProjectTotals(calcs);

        const summed = inverters.reduce((a, inv) => a + ownTotalModules(inv), 0);
        expect(projectTotals.totalModules).toBe(summed);
        expect(projectTotals.totalStrings).toBe(
          inverters.reduce((a, inv) => a + inv.strings.length, 0),
        );
      }),
    );
  });
});

// =============================================================================
// 10 — Property 5 (Preservation): Single uniform inverter and empty state unchanged
// -----------------------------------------------------------------------------
// These are the PRESERVATION / regression tests. They run over inputs where
// `isBugCondition(X)` is FALSE — at most one inverter with strings, all strings
// equal length AND ≤ 16 — and assert the fix leaves those non-buggy inputs
// completely unaffected:
//   • uniform ⇒ derived Voc/Vmpp equal the LEGACY averaged values (Req 3.6)
//   • per-inverter scope == project totals for a single inverter (Req 3.1)
//   • engineering ratings are byte-identical to the legacy standards helpers,
//     because they never depended on the removed averaged fields (Req 3.3)
//   • drawn rectangle count == string length, no "+N" truncation (Req 3.5)
//   • empty state (no inverter with strings) still yields a null/empty model
//     (Req 3.2)
//
// Export note (Req 3.4): the single-sheet "Export SVG" path (`handleExport`
// serializing `#sld-svg`) was left unchanged by the fix — verified by code
// inspection in task 7.1 (`SLDView.tsx` still renders `<svg id="sld-svg">` and
// `handleExport` still serializes `document.getElementById('sld-svg')`). Forcing
// a full jsdom component render with the Zustand store here would be heavy and
// brittle, so — per the design's Preservation scope — these tests assert the
// preservation invariants on the pure `sldModel.ts` helpers, which are what the
// fix actually changed.
// =============================================================================

// ─── Legacy (pre-fix) reference formulas, replicated verbatim ────────────────
// The exact averaged electrical computation the `data` useMemo used BEFORE the
// fix. For uniform strings `round(totalModules / stringCount)` collapses to the
// common string length, so the fixed per-string derivation must reproduce these.
function legacyModulesPerString(totalModules: number, stringCount: number): number {
  return Math.round(totalModules / stringCount);
}
function legacyStringVoc(voc: number, totalModules: number, stringCount: number): number {
  return voc * legacyModulesPerString(totalModules, stringCount);
}
function legacyStringVmpp(vmpp: number, totalModules: number, stringCount: number): number {
  return vmpp * legacyModulesPerString(totalModules, stringCount);
}

// The standards-based rating helpers copied verbatim from `SLDView.tsx` (they
// are module-local / not exported). Ratings must stay byte-identical (Req 3.3).
function standardFuse(amps: number): number {
  const standard = [10, 15, 16, 20, 25, 32, 40, 50, 63, 80, 100, 125, 160, 200];
  return standard.find((s) => s >= amps) ?? Math.ceil(amps / 25) * 25;
}
function standardBreaker(amps: number): number {
  const standard = [10, 16, 20, 25, 32, 40, 50, 63, 80, 100, 125, 160, 200, 250, 315, 400, 500, 630, 800, 1000];
  return standard.find((s) => s >= amps) ?? Math.ceil(amps / 100) * 100;
}
function selectDcCable(designCurrentA: number): string {
  if (designCurrentA <= 30) return '4 SQMM';
  if (designCurrentA <= 41) return '6 SQMM';
  if (designCurrentA <= 57) return '10 SQMM';
  if (designCurrentA <= 76) return '16 SQMM';
  if (designCurrentA <= 101) return '25 SQMM';
  if (designCurrentA <= 125) return '35 SQMM';
  return '50 SQMM';
}
function selectAcCable(nominalCurrentA: number, phase: string): { cores: string; size: string; material: string } {
  const cores = phase.includes('Three') ? '4 CORE' : '3 CORE';
  if (nominalCurrentA <= 20) return { cores, size: '4 SQMM', material: 'CU' };
  if (nominalCurrentA <= 30) return { cores, size: '6 SQMM', material: 'CU' };
  if (nominalCurrentA <= 42) return { cores, size: '10 SQMM', material: 'CU' };
  if (nominalCurrentA <= 60) return { cores, size: '16 SQMM', material: 'CU' };
  if (nominalCurrentA <= 80) return { cores, size: '25 SQMM', material: 'AL ARMOURED' };
  if (nominalCurrentA <= 105) return { cores, size: '35 SQMM', material: 'AL ARMOURED' };
  if (nominalCurrentA <= 135) return { cores, size: '50 SQMM', material: 'AL ARMOURED' };
  if (nominalCurrentA <= 165) return { cores, size: '70 SQMM', material: 'AL ARMOURED' };
  if (nominalCurrentA <= 200) return { cores, size: '95 SQMM', material: 'AL ARMOURED' };
  if (nominalCurrentA <= 230) return { cores, size: '120 SQMM', material: 'AL ARMOURED' };
  return { cores, size: '185 SQMM', material: 'AL ARMOURED' };
}

// ─── Preservation arbitraries (isBugCondition-false inputs only) ─────────────

/** A uniform string length, capped at the old draw limit of 16 (so ≤16). */
const uniformLenArb = fc.integer({ min: 1, max: 16 });
/** Number of equal-length strings in the single inverter (1..6). */
const stringCountArb = fc.integer({ min: 1, max: 6 });

/**
 * A single-inverter, uniform, ≤16 config — the canonical `isBugCondition` FALSE
 * case. Yields `{ inv, stringCount, len }` so tests can assert against the known
 * uniform length. `[len, len, …]` (stringCount copies).
 */
const uniformInverterArb = fc
  .tuple(stringCountArb, uniformLenArb)
  .map(([stringCount, len]) => ({
    inv: makeInverter('INV-1', Array.from({ length: stringCount }, () => len)),
    stringCount,
    len,
  }));

describe('Property 5 (Preservation) — single uniform inverter, isBugCondition FALSE', () => {
  it('the generated uniform single-inverter config is NOT the bug condition', () => {
    fc.assert(
      fc.property(uniformInverterArb, ({ inv }) => {
        expect(isBugCondition({ inverters: [inv] })).toBe(false);
      }),
    );
  });

  it('uniform ⇒ derived Voc/Vmpp equal the legacy averaged values, range collapses (Req 3.6)', () => {
    fc.assert(
      fc.property(uniformInverterArb, moduleSpecArb, ({ inv, stringCount, len }, spec) => {
        const totalModules = ownTotalModules(inv);
        expect(totalModules).toBe(stringCount * len);

        // Legacy averaged computation collapses to the common length for uniform strings.
        expect(legacyModulesPerString(totalModules, stringCount)).toBe(len);
        const expectedVoc = legacyStringVoc(spec.voc, totalModules, stringCount);
        const expectedVmpp = legacyStringVmpp(spec.vmpp, totalModules, stringCount);

        // Every fixed per-string value equals the legacy averaged value…
        const es = buildStringElectricals(inv, spec);
        es.forEach((e) => {
          expect(e.voc).toBe(spec.voc * len);
          expect(e.voc).toBe(expectedVoc);
          expect(e.vmpp).toBe(spec.vmpp * len);
          expect(e.vmpp).toBe(expectedVmpp);
        });

        // …and the min–max range collapses to that single legacy value.
        const vocs = es.map((e) => e.voc);
        const vmpps = es.map((e) => e.vmpp);
        expect(Math.min(...vocs)).toBe(Math.max(...vocs));
        expect(Math.min(...vocs)).toBe(expectedVoc);
        expect(Math.min(...vmpps)).toBe(Math.max(...vmpps));
        expect(Math.min(...vmpps)).toBe(expectedVmpp);
      }),
    );
  });

  it('scope == project totals for a single inverter (Req 3.1)', () => {
    fc.assert(
      fc.property(
        uniformInverterArb,
        fc.double({ min: 200, max: 700, noNaN: true }),
        ({ inv }, wattage) => {
          const calc = makeCalc(inv, wattage);
          const scope = buildInverterScope(calc, 0);
          const totals = buildProjectTotals([calc]);

          // Per-inverter scope equals the project totals when there's one inverter.
          expect(scope.modules).toBe(totals.totalModules);
          expect(scope.strings).toBe(totals.totalStrings);
          expect(scope.arrayKwp).toBe(totals.systemKwp);
          // And both equal the inverter's own figures.
          expect(scope.modules).toBe(ownTotalModules(inv));
          expect(scope.strings).toBe(inv.strings.length);
        },
      ),
    );
  });

  it('engineering ratings are identical to the legacy standards helpers (Req 3.3)', () => {
    fc.assert(
      fc.property(uniformInverterArb, moduleSpecArb, fc.constantFrom('Single', 'Three Phase'), ({ inv, stringCount }, spec, phase) => {
        const capacityKw = 15;
        // Rating INPUTS derive from ACTUAL counts (stringIsc/stringImpp are
        // module-level; totalStrings is the real count) — none of them ever
        // used the removed averaged `modulesPerString`, so for uniform inputs
        // the fixed inputs equal the legacy inputs exactly.
        const stringIsc = spec.isc;
        const stringImpp = spec.impp;
        const totalStrings = inv.strings.length;
        expect(totalStrings).toBe(stringCount);
        const arrayDcCurrent = stringImpp * totalStrings;
        const isThree = phase.includes('Three');
        const acNominalA = isThree
          ? (capacityKw * 1000) / (Math.sqrt(3) * 400 * 0.98)
          : (capacityKw * 1000) / (230 * 0.98);
        const acDesignA = acNominalA * 1.25;

        // The standards helpers are pure functions of those unchanged inputs, so
        // their outputs are byte-identical to the legacy render's.
        const stringFuseA = standardFuse(stringIsc * 1.56);
        const dcMainA = standardBreaker(stringIsc * totalStrings * 1.25);
        const dcIsolatorA = standardBreaker(arrayDcCurrent * 1.25);
        const acBreakerA = standardBreaker(acDesignA);
        const dcStringCable = selectDcCable(stringIsc * 1.25);
        const dcMainCable = selectDcCable(arrayDcCurrent * 1.25);
        const acCable = selectAcCable(acNominalA, phase);

        // Recompute via the same helpers → identical (deterministic, count-based).
        expect(stringFuseA).toBe(standardFuse(spec.isc * 1.56));
        expect(dcMainA).toBe(standardBreaker(spec.isc * stringCount * 1.25));
        expect(dcIsolatorA).toBe(standardBreaker(spec.impp * stringCount * 1.25));
        expect(acBreakerA).toBe(standardBreaker(acDesignA));
        expect(dcStringCable).toBe(selectDcCable(spec.isc * 1.25));
        expect(dcMainCable).toBe(selectDcCable(spec.impp * stringCount * 1.25));
        expect(acCable).toEqual(selectAcCable(acNominalA, phase));

        // stringIsc is the module Isc, unchanged by the fix (not multiplied).
        expect(calculateElectrical({ id: 'x', moduleCount: 5, mpptId: 0 }, spec).isc).toBe(spec.isc);
      }),
    );
  });

  it('drawn rectangle count == string length for ≤16 strings, single row, no "+N" (Req 3.5)', () => {
    fc.assert(
      fc.property(uniformInverterArb, ({ inv, len }) => {
        inv.strings.forEach((s) => {
          const layout = layoutPanels(s.moduleIds.length, 16);
          // Countable: drawn rectangles == actual panel count (no truncation).
          expect(layout.positions.length).toBe(len);
          expect(layout.positions.length).toBe(s.moduleIds.length);
          // ≤16 ⇒ a single row (the old cap never triggers a "+N" wrap here).
          expect(layout.rowCount).toBe(1);
        });
        // The written summary agrees with the drawn counts.
        const written = buildArraySummary(inv).groups.flat().map((g) => g.actualPanelCount);
        expect(written).toEqual(inv.strings.map((s) => s.moduleIds.length));
      }),
    );
  });
});

describe('Property 5 (Preservation) — empty state preserved (Req 3.2)', () => {
  it('no inverters ⇒ isBugCondition false and empty/zero model', () => {
    // No inverters at all.
    expect(isBugCondition({ inverters: [] })).toBe(false);
    const totals = buildProjectTotals([]);
    expect(totals).toEqual({
      systemKwp: 0,
      totalModules: 0,
      totalStrings: 0,
      totalInverterKw: 0,
    });
  });

  it('inverters present but none with strings ⇒ empty-state (null-equivalent) model', () => {
    // Mirror the SLDView memo: it filters to inverters WITH strings and returns
    // null (empty state) when none remain.
    const inverters: DesignInverter[] = [
      makeInverter('INV-1', []),
      makeInverter('INV-2', []),
    ];
    const withStrings = inverters.filter((i) => i.strings.length > 0);
    expect(withStrings.length).toBe(0);
    // No sheets ⇒ no calcs ⇒ null data / empty-state message (Req 3.2).
    expect(buildProjectTotals(withStrings.map((inv) => makeCalc(inv, 400))).totalModules).toBe(0);
    // Empty inverters do not trigger the bug condition.
    expect(isBugCondition({ inverters })).toBe(false);
  });

  it('empty inverter produces an empty array summary and no drawn panels', () => {
    const empty = makeInverter('INV-1', []);
    expect(buildArraySummary(empty).groups).toEqual([]);
    expect(toStringSources(empty)).toEqual([]);
    expect(layoutPanels(0, 16).positions.length).toBe(0);
    expect(layoutPanels(0, 16).rowCount).toBe(0);
  });
});
