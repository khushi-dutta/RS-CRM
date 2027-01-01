// =============================================================================
// Regression: inverter phase normalization in the unified BOM.
// The inverter database stores phase as 'Single' | 'Three'; the BOM engine
// previously only recognized '3-Phase' / 'TRIPLE' / strings containing the
// digit '3', so every 'Three' inverter fell back to single-phase switchgear
// (2-pole MCB/RCCB, 230V SPD, 3-core cable, single-phase ACDB).
// =============================================================================

import { describe, it, expect } from 'vitest';
import { generateUnifiedProjectBOM } from '../UnifiedBOMEngine';
import { MODULE_DATABASE, INVERTER_DATABASE } from '../../store/designStore';

/** Minimal design store with one sub-array wired to one inverter. */
function makeStore(inverterSpecId: string, moduleCount: number, inverterQuantity = 1) {
  const moduleSpec = MODULE_DATABASE[0];
  const modules = Array.from({ length: moduleCount }, (_, i) => ({
    id: `m${i}`, subArrayId: 'sa1', x: (i % 10) * 30, y: Math.floor(i / 10) * 60,
    row: Math.floor(i / 10), col: i % 10,
  }));
  return {
    subArrays: [{
      id: 'sa1', roofId: 'roof1', moduleSpecId: moduleSpec.id, modules,
      tilt: 15, azimuth: 180, orientation: 'portrait',
      tableRows: 2, tableCols: 10,
    }],
    inverters: [{
      id: 'inv1', inverterSpecId, quantity: inverterQuantity,
      strings: [{ id: 's1', moduleIds: modules.map(m => m.id), mpptId: 1 }],
    }],
    roofs: [],
    projectConfig: { type: 'commercial' },
  };
}

function acdbItem(bom: any[]) {
  return bom.find(i => i.description.includes('AC Distribution Box'));
}
function acMcbItem(bom: any[]) {
  return bom.find(i => i.description.includes('AC Circuit Breaker'));
}
function dcdbItem(bom: any[]) {
  return bom.find(i => i.description.includes('DC Combiner Box'));
}

describe('UnifiedBOMEngine — inverter phase normalization', () => {
  it('treats a database "Three" phase inverter as three-phase', () => {
    const inv = INVERTER_DATABASE.find(i => i.phase === 'Three');
    expect(inv).toBeDefined();
    const bom = generateUnifiedProjectBOM(makeStore(inv!.id, 100));

    const acdb = acdbItem(bom);
    expect(acdb).toBeDefined();
    expect(acdb!.description).toContain('Three-Phase');

    const mcb = acMcbItem(bom);
    expect(mcb).toBeDefined();
    expect(mcb!.description).toContain('4-pole');
  });

  it('treats a database "Single" phase inverter as single-phase', () => {
    const inv = INVERTER_DATABASE.find(i => i.phase === 'Single');
    expect(inv).toBeDefined();
    const bom = generateUnifiedProjectBOM(makeStore(inv!.id, 10));

    const acdb = acdbItem(bom);
    expect(acdb).toBeDefined();
    expect(acdb!.description).toContain('Single-Phase');

    const mcb = acMcbItem(bom);
    expect(mcb).toBeDefined();
    expect(mcb!.description).toContain('2-pole');
  });

  it('uses inverter quantity for inverter-adjacent BOS items', () => {
    const inv = INVERTER_DATABASE.find(i => i.phase === 'Single');
    expect(inv).toBeDefined();
    const bom = generateUnifiedProjectBOM(makeStore(inv!.id, 10, 3));

    const dcdb = dcdbItem(bom);
    expect(dcdb).toBeDefined();
    expect(dcdb!.quantity).toBe(3);
  });
});
