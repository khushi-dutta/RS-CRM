import { describe, expect, it } from 'vitest';
import { generateUnifiedProjectBOM, getEngineeringStudy } from '../UnifiedBOMEngine';
import { calculateStringWireLength3D } from '../WireRoutingEngine';
import { INVERTER_DATABASE, MODULE_DATABASE } from '../../store/designStore';

const kw = (capacityKw: number) => INVERTER_DATABASE.find(i => i.capacityKw === capacityKw)!.id;

/** Each inverter is [its type, how many strings of 20 panels it has, how many of it]. */
let panel = MODULE_DATABASE[0];
function protection(...inverters: Array<[string, number, number?]>) {
  const modules: any[] = [];
  const placed = inverters.map(([inverterSpecId, strings, quantity = 1], i) => ({
    id: `i${i}`, inverterSpecId, quantity, x: 0, y: 0,
    strings: Array.from({ length: strings }, (_, s) => ({
      id: `i${i}s${s}`, mpptId: 1,
      moduleIds: Array.from({ length: 20 }, () => {
        const id = `m${modules.length}`;
        modules.push({ id, subArrayId: 'sa', x: 0, y: 0, row: 0, col: modules.length });
        return id;
      }),
    })),
  }));
  const store = {
    pxPerMeter: 25, roofs: [], obstructions: [], projectConfig: { type: 'commercial' }, inverters: placed,
    subArrays: [{ id: 'sa', roofId: 'r', moduleSpecId: panel.id, modules, tilt: 10, azimuth: 180, orientation: 'portrait', tableRows: 2, tableCols: 10 }],
  };
  const bom = generateUnifiedProjectBOM(store);
  const find = (name: string) => bom.filter(i => i.description.includes(name));
  return Object.assign(find, { dc: getEngineeringStudy(store).dc! });
}

describe('protection of each inverter', () => {
  it('lists the boxes and what is outside them once per inverter', () => {
    const find = protection([kw(100), 16], [kw(100), 16], [kw(100), 16]);
    for (const name of ['DC Combiner Box', 'AC Distribution Box', 'DC Main Circuit Breaker', 'RCCB']) {
      expect(find(name), name).toMatchObject([{ quantity: 3 }]);
    }
  });

  it('names what is in a box there and nowhere else', () => {
    const find = protection([kw(100), 16], [kw(100), 16]);
    for (const name of ['String Fuse', 'DC Isolator', 'SPD (Type II, 1000V']) {
      const lines = find(name);
      expect(lines, name).toHaveLength(1);
      expect(lines[0].description).toContain('DC Combiner Box');
    }
    for (const name of ['AC Circuit Breaker', 'SPD (Type II, 400V']) {
      const lines = find(name);
      expect(lines, name).toHaveLength(1);
      expect(lines[0].description).toContain('AC Distribution Box');
    }
    expect(find('SPD Switchgear')).toHaveLength(0);
  });

  it('counts one placed inverter that stands for several', () => {
    const find = protection([kw(100), 32, 2]);
    expect(find('DC Combiner Box')).toMatchObject([{ quantity: 2 }]);
    expect(find('DC Combiner Box')[0].description).toContain('16 DC String Fuses');
    expect(find('RCCB')).toMatchObject([{ quantity: 2 }]);
  });

  it('makes each DC box big enough for the strings on its inverter', () => {
    const boxes = protection([kw(100), 18], [kw(100), 15])('DC Combiner Box');
    expect(boxes.map(b => b.quantity)).toEqual([1, 1]);
    expect(boxes[0].description).toMatch(/18 IN 18 OUT.*18 DC String Fuses/);
    expect(boxes[1].description).toMatch(/16 IN 16 OUT.*15 DC String Fuses/);
  });

  it('gives different inverters their own breaker size', () => {
    const boxes = protection([kw(100), 16], [kw(50), 8])('AC Distribution Box');
    expect(boxes.map(b => b.description.match(/MCCB \d+A|MCB \d+A/)![0])).toEqual(['MCCB 200A', 'MCB 100A']);
  });

  it('gives the wiring diagram the same DC sizes as the list', () => {
    const find = protection([kw(100), 18], [kw(100), 15], [kw(5), 1]);
    const spec = (id: string) => INVERTER_DATABASE.find(i => i.id === id);
    for (const [id, strings] of [[kw(100), 18], [kw(100), 15], [kw(5), 1]] as const) {
      const { fuseA, isolatorA, mainBreaker } = find.dc.devicesFor(spec(id), strings);
      const box = find('DC Combiner Box').find(b => b.description.includes(`${strings} DC String Fuses`))!;
      expect(box.description).toContain(`Fuses (${fuseA}A DC`);
      expect(box.description).toContain(`DC Isolator (${isolatorA}A DC`);
      if (strings === 1) expect(mainBreaker).toBeUndefined();
      else expect(find(`${mainBreaker!.type} Switchgear — DC Main Circuit Breaker (${mainBreaker!.ratingA}A`)).toHaveLength(1);
    }
    expect(find('DC Solar Cable')[0].description).toContain(`${find.dc.stringCable.sizeMm2} mm²`);
  });

  it('never lists a string fuse above what the panel allows', () => {
    panel = MODULE_DATABASE.find(m => m.maxSeriesFuse === 15)!;
    try {
      expect(protection([kw(5), 1])('DC Combiner Box')[0].description).toContain('Fuses (15A DC');
    } finally {
      panel = MODULE_DATABASE[0];
    }
  });

  it('lists the cable from the DC box to the inverter as the diagram draws it', () => {
    const find = protection([kw(100), 18], [kw(100), 18], [kw(100), 36, 2], [kw(100), 15]);
    const spec = INVERTER_DATABASE.find(i => i.id === kw(100));
    const lines = find('DC Main Cable');
    // Out and back for 15 m, on each of the four inverters with 18 strings
    for (const [line, strings, units] of [[lines[0], 18, 4], [lines[1], 15, 1]] as const) {
      const cable = find.dc.mainCableFor(spec, strings, 20)!;
      expect(line.description).toContain(`${cable.sizeMm2} mm²`);
      expect(line.quantity).toBe(cable.lengthM * 2 * cable.runs * units);
      expect(cable.ratedCurrentA).toBeGreaterThanOrEqual(panel.isc * strings * 1.25);
      expect(cable.voltageDropPercent).toBeLessThanOrEqual(1);
    }
    expect(lines).toHaveLength(2);
  });

  it('needs no such cable when each string has its own input', () => {
    const find = protection([kw(5), 1]);
    expect(find('DC Main Cable')).toHaveLength(0);
    expect(find.dc.mainCableFor(INVERTER_DATABASE.find(i => i.id === kw(5)), 1, 20)).toBeUndefined();
  });

  it('does not order string cable for the stretch the main cable covers', () => {
    const roof = { pxPerMeter: 1, roofs: [], subArrays: [{ modules: [{ id: 'a', x: 40, y: 0 }, { id: 'b', x: 10, y: 0 }] }] };
    const inverter: any = { x: 0, y: 0 };
    const string: any = { moduleIds: ['a', 'b'] };
    expect(calculateStringWireLength3D(roof, inverter, string)).toBe(96);       // (40 + 30 + 10) × 1.2
    expect(calculateStringWireLength3D(roof, inverter, string, 15)).toBe(66);   // (25 + 30 + 0) × 1.2
  });
});
