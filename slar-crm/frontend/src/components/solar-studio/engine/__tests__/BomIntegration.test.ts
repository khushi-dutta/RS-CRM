// =============================================================================
// Integration: BESS, trenching and thermal-enclosure items in the unified BOM
// =============================================================================

import { describe, it, expect } from 'vitest';
import { generateUnifiedProjectBOM } from '../UnifiedBOMEngine';

const PX = 25;

function makeStore(overrides: any = {}) {
  return {
    pxPerMeter: PX,
    latitude: 28.6,
    locationData: { lat: 28.6, lng: 77.2 },
    projectConfig: { name: 'Wiring Test', type: 'commercial' },
    roofs: [{
      id: 'r1', name: 'Field', templateType: 'ground_mount', structureType: 'default',
      baseHeight: 0, height: 0, parapetHeight: 0, tilt: 0, azimuth: 180,
      setbacks: { n: 1, e: 1, s: 1, w: 1 },
      vertices: [
        { x: 0, y: 0 }, { x: 50 * PX, y: 0 },
        { x: 50 * PX, y: 30 * PX }, { x: 0, y: 30 * PX },
      ],
    }],
    subArrays: [{
      id: 'sa1', roofId: 'r1', moduleSpecId: 'com550', orientation: 'portrait',
      tilt: 20, azimuth: 180, mountHeight: 0.8, rowSpacing: 4, rowSpacingMode: 'auto',
      tableRows: 2, tableCols: 12, vSpacing: 0.02, hSpacing: 0.02, tableSpacing: 0.5,
      templateType: 'ground_mount', structureType: 'default',
      mountingConfig: { structureType: 'fixed_tilt_double' },
      modules: Array.from({ length: 48 }, (_, i) => ({
        id: `m${i}`, subArrayId: 'sa1',
        x: (3 + (i % 12) * 1.2) * PX, y: (3 + Math.floor(i / 12) * 2.4) * PX,
        row: Math.floor(i / 12), col: i % 12,
      })),
    }],
    obstructions: [],
    inverters: [{ id: 'inv1', inverterSpecId: 'x', x: 4 * PX, y: 25 * PX, quantity: 1, strings: [] }],
    bessConfig: { enabled: false, application: 'solar-self-consumption', targetPowerKw: 10, targetDurationHours: 2 },
    ...overrides,
  };
}

describe('trenching for ground mounts', () => {
  it('adds conduit/excavation items with a NEC fill check', () => {
    const bom = generateUnifiedProjectBOM(makeStore());
    const trench = bom.filter(i => String(i.category).includes('Trenching'));
    expect(trench.length).toBeGreaterThan(0);
    expect(trench.some(t => /NEC OK|OVER-FILL/.test(t.notes || ''))).toBe(true);
    for (const t of trench) expect(t.quantity).toBeGreaterThan(0);
  });

  it('rooftop-only projects get no trenching items', () => {
    const store = makeStore();
    store.roofs[0].templateType = 'tilted_mount';
    store.subArrays[0].templateType = 'tilted_mount';
    store.subArrays[0].mountingConfig = { structureType: 'flush_roof' };
    const bom = generateUnifiedProjectBOM(store);
    expect(bom.some(i => String(i.category).includes('Trenching'))).toBe(false);
  });
});

describe('inverter enclosure thermal sizing', () => {
  it('adds a ventilation or HVAC item sized from real heat rejection', () => {
    const bom = generateUnifiedProjectBOM(makeStore());
    const cooling = bom.find(i => /Ventilation Kit|Enclosure HVAC/i.test(i.description));
    expect(cooling).toBeDefined();
    expect(cooling!.notes).toBeTruthy();
  });
});

describe('BESS in the unified BOM', () => {
  it('disabled → no BESS items; enabled → racks/PCS/BMS items with sizing notes', () => {
    const off = generateUnifiedProjectBOM(makeStore());
    expect(off.some(i => String(i.category).includes('BESS'))).toBe(false);

    const on = generateUnifiedProjectBOM(makeStore({
      bessConfig: { enabled: true, application: 'backup', targetPowerKw: 20, targetDurationHours: 3 },
    }));
    const bess = on.filter(i => String(i.category).includes('BESS'));
    expect(bess.length).toBeGreaterThan(1);
    expect(bess.every(b => b.quantity > 0)).toBe(true);
    expect(bess[0].notes).toMatch(/kWh nominal/);
    expect(bess[0].notes).toMatch(/PCS \d+/);
  });
});
