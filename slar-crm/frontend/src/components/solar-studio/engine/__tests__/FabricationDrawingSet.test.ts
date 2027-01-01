// =============================================================================
// Fabrication drawing set — multi-sheet HTML generator tests (all 7 types)
// =============================================================================

import { describe, it, expect } from 'vitest';
import { generateStructure, resolveMountingConfig } from '../MountingStructureEngine';
import { deriveFabricationParts } from '../fabricationParts';
import { buildFabricationDrawingSetHtml } from '../FabricationDrawingSet';
import type { DesignSubArray, ModuleSpec, MountingStructureType } from '../../store/types';

const PX = 25;

const SPEC: ModuleSpec = {
  id: 'm1', brand: 'Arka', model: 'ARC-550', wattage: 550,
  lengthMm: 2278, widthMm: 1134, voc: 49.7, isc: 14, vmpp: 41.5, impp: 13.3,
  efficiency: 0.213, tempCoeffVoc: -0.0025, weightKg: 27.5,
};

function makeSubArray(structureType: MountingStructureType): DesignSubArray {
  const rows = 2, cols = 6;
  const modules = Array.from({ length: rows * cols }, (_, i) => {
    const row = Math.floor(i / cols), col = i % cols;
    return {
      id: `mod${i}`, subArrayId: 'sa1',
      x: (5 + col * 1.5) * PX, y: (5 + row * 2.5) * PX, row, col,
    };
  });
  return {
    id: 'sa1', roofId: 'r1', moduleSpecId: 'm1', modules,
    tilt: 15, azimuth: 180, mountHeight: 0, rowSpacing: 2, rowSpacingMode: 'auto',
    orientation: 'portrait', tableRows: rows, tableCols: cols,
    vSpacing: 20, hSpacing: 20, tableSpacing: 500,
    templateType: 'ground_mount', structureType: 'default',
    mountingConfig: { structureType } as any,
  } as DesignSubArray;
}

const ALL_TYPES: MountingStructureType[] = [
  'flush_roof', 'elevated_roof', 'ballasted_roof',
  'fixed_tilt_single', 'fixed_tilt_double', 'east_west', 'sat_single_axis',
];

function build(structureType: MountingStructureType) {
  const subArray = makeSubArray(structureType);
  const assembly = generateStructure({ subArray, moduleSpec: SPEC, pxPerMeter: PX, siteLat: 28.6, siteLng: 77.2 });
  const config = resolveMountingConfig(subArray, { lat: 28.6, lng: 77.2 });
  const parts = deriveFabricationParts(assembly, config, SPEC, subArray);
  const html = buildFabricationDrawingSetHtml(assembly, config, SPEC, subArray, { projectName: 'Test Plant', location: 'Delhi' });
  return { assembly, config, parts, html };
}

describe('buildFabricationDrawingSetHtml', () => {
  it.each(ALL_TYPES)('produces a coherent multi-sheet set for %s', (type) => {
    const { parts, html } = build(type);
    const sheetCount = 6 + parts.length;

    // At least one fabricated part sheet.
    expect(parts.length).toBeGreaterThan(0);

    // One <section class="sheet"> per sheet.
    const sheets = (html.match(/class="sheet"/g) || []).length;
    expect(sheets).toBe(sheetCount);

    // Every sheet has a title block with correct "x of N".
    expect(html).toContain(`1 of ${sheetCount}`);
    expect(html).toContain(`${sheetCount} of ${sheetCount}`);

    // Fixed sheets are present.
    expect(html).toContain('GENERAL ARRANGEMENT');
    expect(html).toContain('ISOMETRIC VIEW');
    expect(html).toContain('CONNECTION DETAILS');
    expect(html).toContain('INSTALLATION / TORQUE');
    expect(html).toContain('BILL OF MATERIAL');

    // One part sheet per fabricated member, numbered 1..parts.length.
    expect(html).toContain('PART 1 ·');
    expect(html).toContain(`PART ${parts.length} ·`);

    // Dimension labels reflect the real representative length.
    expect(html).toContain(`${parts[0].lengthMm} mm`);

    // No broken values in the output.
    expect(html).not.toContain('NaN');
    expect(html).not.toContain('Infinity');
    expect(html).not.toContain('undefined');
  });

  it('renders real IS 800 bolt sizes on the connection sheet', () => {
    const { assembly, html } = build('fixed_tilt_double');
    const groups = assembly.structuralReport?.connections?.boltGroups || [];
    expect(groups.length).toBeGreaterThan(0);
    for (const g of groups) {
      expect(html).toContain(`M${g.diameterMm}`);
    }
  });

  it('gives ground and roof types different part sets (tracker has a torque tube)', () => {
    const tracker = build('sat_single_axis');
    const flush = build('flush_roof');
    expect(tracker.parts.some(p => p.role === 'torque_tube')).toBe(true);
    expect(flush.parts.some(p => p.role === 'torque_tube')).toBe(false);
    expect(flush.parts.some(p => p.role === 'rail')).toBe(true);
  });

  it('splits a role into distinct part sheets when member lengths differ', () => {
    // A double-row fixed tilt has front and back columns of different heights,
    // so the Column role must yield more than one numbered part sheet.
    const { parts } = build('fixed_tilt_double');
    const columnParts = parts.filter(p => p.role === 'column');
    expect(columnParts.length).toBeGreaterThan(1);
    // Distinct lengths, distinct variant names (e.g. "Column Post 1/2").
    const lengths = new Set(columnParts.map(p => p.lengthMm));
    expect(lengths.size).toBe(columnParts.length);
    expect(new Set(columnParts.map(p => p.name)).size).toBe(columnParts.length);
  });

  it('stamps engineered holes on members at real joint intersections', () => {
    const { assembly } = build('fixed_tilt_double');
    const columns = assembly.members.filter(m => m.type === 'column');
    const rafters = assembly.members.filter(m => m.type === 'rafter');
    expect(columns.length).toBeGreaterThan(0);
    expect(rafters.length).toBeGreaterThan(0);

    // Every column carries a base-plate anchor hole and a rafter connection.
    for (const col of columns) {
      const purposes = (col.holes || []).map(h => h.purpose);
      expect(purposes).toContain('base_plate');
      expect(purposes).toContain('rafter_to_column');
    }
    // Each rafter is crossed by purlins → slotted purlin fixings at true stations.
    for (const raf of rafters) {
      const slots = (raf.holes || []).filter(h => h.purpose === 'purlin_to_rafter');
      expect(slots.length).toBeGreaterThan(0);
      const lenMm = Math.hypot(raf.end[0] - raf.start[0], raf.end[1] - raf.start[1], raf.end[2] - raf.start[2]) * 1000;
      for (const s of slots) {
        expect(s.atMm).toBeGreaterThan(0);
        expect(s.atMm).toBeLessThan(lenMm);
      }
    }
  });

  it('part sheets read engineered member holes, not synthesized ones', () => {
    const { assembly, parts } = build('fixed_tilt_double');
    const bolt = (c: string) => assembly.structuralReport!.connections!.boltGroups.find(g => g.connection === c)!;
    const column = parts.find(p => p.role === 'column')!;
    // Diameters come from the IS 800 connection design (+2mm clearance) and the
    // notes carry the engineered purpose labels.
    expect(column.holes.some(h => h.diaMm === bolt('base_plate').diameterMm + 2 && h.note === 'Base plate anchor')).toBe(true);
    expect(column.holes.some(h => h.note === 'Rafter-column connection')).toBe(true);
    const rafterPart = parts.find(p => p.role === 'rafter')!;
    expect(rafterPart.holes.some(h => h.kind === 'slot' && h.note === 'Purlin fixing')).toBe(true);
  });

  it('lists the BOM line items on the BOM sheet', () => {
    const { assembly, html } = build('fixed_tilt_single');
    expect(assembly.bom.length).toBeGreaterThan(0);
    // A representative structural description shows up in the table.
    expect(html).toMatch(/Vertical support posts|Tilt rafters|Module support rails/);
  });
});
