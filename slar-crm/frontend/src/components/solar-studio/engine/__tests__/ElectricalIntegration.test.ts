// =============================================================================
// Integration: SC study, selectivity, arc-flash and load-flow in the unified BOM
// =============================================================================

import { describe, it, expect } from 'vitest';
import { generateUnifiedProjectBOM } from '../UnifiedBOMEngine';

const PX = 25;

function makeStore(overrides: any = {}) {
  return {
    pxPerMeter: PX,
    latitude: 28.6,
    locationData: { lat: 28.6, lng: 77.2 },
    projectConfig: { name: 'Elec Test', type: 'commercial' },
    roofs: [{
      id: 'r1', name: 'Roof', templateType: 'tilted_mount', structureType: 'default',
      baseHeight: 4, height: 0.3, parapetHeight: 0.3, tilt: 0, azimuth: 180,
      setbacks: { n: 0.5, e: 0.5, s: 0.5, w: 0.5 },
      vertices: [
        { x: 0, y: 0 }, { x: 30 * PX, y: 0 },
        { x: 30 * PX, y: 20 * PX }, { x: 0, y: 20 * PX },
      ],
    }],
    subArrays: [{
      id: 'sa1', roofId: 'r1', moduleSpecId: 'com550', orientation: 'portrait',
      tilt: 10, azimuth: 180, mountHeight: 0.2, rowSpacing: 1.5, rowSpacingMode: 'auto',
      tableRows: 2, tableCols: 10, vSpacing: 0.02, hSpacing: 0.02, tableSpacing: 0.5,
      templateType: 'tilted_mount', structureType: 'default',
      modules: Array.from({ length: 40 }, (_, i) => ({
        id: `m${i}`, subArrayId: 'sa1',
        x: (2 + (i % 10) * 1.2) * PX, y: (2 + Math.floor(i / 10) * 2.4) * PX,
        row: Math.floor(i / 10), col: i % 10,
      })),
    }],
    obstructions: [],
    inverters: [{ id: 'inv1', inverterSpecId: 'nonexistent', x: 5 * PX, y: 18 * PX, quantity: 1, strings: [] }],
    ...overrides,
  };
}

describe('electrical analysis in unified BOM', () => {
  const bom = generateUnifiedProjectBOM(makeStore());

  it('adds arc-flash warning labels with PPE category and incident energy', () => {
    const arc = bom.find(i => /Arc-Flash Warning Labels/i.test(i.description));
    expect(arc).toBeDefined();
    expect(arc!.quantity).toBeGreaterThan(0);
    expect(arc!.description).toMatch(/cal\/cm/);
    expect(arc!.notes).toMatch(/Boundary/);
  });

  it('adds an LV electrical study line with SC, voltage-drop, selectivity and load-flow', () => {
    const study = bom.find(i => /LV Electrical Study/i.test(i.description));
    expect(study).toBeDefined();
    const n = study!.notes || '';
    expect(n).toMatch(/Isc @ ACDB [\d.]+ kA/);
    expect(n).toMatch(/ΔV [\d.]+%/);
    expect(n).toMatch(/Selectivity/);
    expect(n).toMatch(/Load-flow/);
    // Small commercial system on a 36 kA board must be compliant
    expect(n).toContain('OK');
  });

  it('produces finite quantities on every electrical item', () => {
    for (const item of bom.filter(i => String(i.category).includes('Protection'))) {
      expect(Number.isFinite(item.quantity), item.description).toBe(true);
    }
  });
});
