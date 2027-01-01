import { describe, expect, it } from 'vitest';
import { generateCableSchedule, exportCableScheduleCsv } from '../CableScheduleEngine';

const store = {
  subArrays: [
    { id: 'sa1', modules: new Array(56).fill({}), inverterId: 'INV-1' },
  ],
  inverters: [
    { id: 1, capacityKw: 100 },
    { id: 2, capacityKw: 200 },
  ],
  mvConfig: { voltageGradeKv: 33 },
};

describe('CableScheduleEngine', () => {
  it('generates DC, LV AC, switchboard and MV records with unique tags', () => {
    const records = generateCableSchedule(store);

    // 56 modules → 2 strings → 4 DC runs (POS+NEG), 2 inverter AC feeders,
    // 1 switchboard→transformer, 1 transformer→PCC
    expect(records).toHaveLength(8);
    expect(new Set(records.map(r => r.tag)).size).toBe(records.length);

    expect(records.filter(r => r.tag.startsWith('C-DC-'))).toHaveLength(4);
    expect(records.filter(r => r.tag.startsWith('C-AC-INV-'))).toHaveLength(2);
    expect(records.find(r => r.tag === 'C-AC-SWB-TX')).toBeDefined();
    expect(records.find(r => r.tag === 'C-MV-TX-PCC')).toBeDefined();
  });

  it('sizes cables by role and honours the MV voltage grade', () => {
    const records = generateCableSchedule(store);

    const dc = records.filter(r => r.tag.startsWith('C-DC-'));
    expect(dc.every(r => r.sizeSqMm === 4 && r.voltageGrade === '1.5 kV DC')).toBe(true);

    // 100 kW → 95 mm² Al, 200 kW → 185 mm² Al
    const [inv1, inv2] = records.filter(r => r.tag.startsWith('C-AC-INV-'));
    expect(inv1.sizeSqMm).toBe(95);
    expect(inv2.sizeSqMm).toBe(185);
    expect(inv2.conductorMaterial).toBe('Aluminum');

    const mv = records.find(r => r.tag === 'C-MV-TX-PCC')!;
    expect(mv.voltageGrade).toBe('33 kV');
    expect(mv.sizeSqMm).toBe(120);
  });

  it('allocates drums so each drum never exceeds 500 m', () => {
    const records = generateCableSchedule(store);

    const perDrum = new Map<string, number>();
    for (const r of records) {
      perDrum.set(r.drumId, (perDrum.get(r.drumId) || 0) + r.lengthM);
    }
    for (const total of perDrum.values()) {
      expect(total).toBeLessThanOrEqual(500);
    }
  });

  it('exports a CSV with a header and one line per record', () => {
    const records = generateCableSchedule(store);
    const csv = exportCableScheduleCsv(records);
    const lines = csv.trim().split('\n');

    expect(lines[0]).toContain('Cable Tag');
    expect(lines[0]).toContain('Drum Allocation');
    expect(lines).toHaveLength(records.length + 1);
    expect(lines[1]).toContain('C-DC-SA1-STR1-POS');
  });
});
