import { describe, expect, it } from 'vitest';
import { groupingFactor, sizeMainCable } from '../AcCableSizing';
import { generateUnifiedProjectBOM, getEngineeringStudy } from '../UnifiedBOMEngine';
import { sizeAcBreaker, sizeConductor } from '../../../../utils/sld-calculator';
import { INVERTER_DATABASE, MODULE_DATABASE } from '../../store/designStore';

const size = (currentA: number, lengthM = 20, laying: 'tray' | 'bundled' = 'tray') =>
  sizeMainCable({ currentA, lengthM, voltageV: 400, isThreePhase: true, powerFactor: 0.95, maxDropPct: 2, laying });

function design(inverterId: string, count: number, panels: number, templateType = 'tilted_mount') {
  const modules = Array.from({ length: panels }, (_, i) => ({ id: `m${i}`, subArrayId: 'sa', x: (i % 40) * 30, y: Math.floor(i / 40) * 60, row: Math.floor(i / 40), col: i % 40 }));
  return {
    pxPerMeter: 25, roofs: [], obstructions: [], projectConfig: { type: 'commercial' },
    subArrays: [{ id: 'sa', roofId: 'r', moduleSpecId: MODULE_DATABASE[0].id, modules, tilt: 10, azimuth: 180, orientation: 'portrait', tableRows: 2, tableCols: 10, templateType }],
    inverters: Array.from({ length: count }, (_, i) => ({ id: `i${i}`, inverterSpecId: inverterId, x: i * 50, y: 0, quantity: 1, strings: [{ id: `s${i}`, moduleIds: modules.filter((_, m) => m % count === i).map(m => m.id), mpptId: 1 }] })),
  };
}
const mainLine = (store: any) => generateUnifiedProjectBOM(store).find(i => i.description.includes('ACDB to Grid'))!;

describe('main AC cable', () => {
  it('uses one cable while one is enough', () => {
    expect(size(20)).toMatchObject({ runs: 1, sizeMm2: 4 });
    expect(size(185)).toMatchObject({ runs: 1, sizeMm2: 95 }); // 231 A needed, 232 A carried
  });

  it('puts cables side by side past that, each carrying less', () => {
    // 380 A needed: two of 95 mm² carry 232 × 2 × 0.88 = 408 A
    expect(size(304)).toMatchObject({ runs: 2, sizeMm2: 95 });
    expect(size(304).ratedCurrentA).toBeCloseTo(408.3, 1);
    // Bundled, two carry only 371 A
    expect(size(304, 20, 'bundled').runs).toBe(3);
  });

  it('always carries 1.25 × the current within the voltage drop', () => {
    for (let a = 5; a < 5000; a += 37) for (const m of [5, 60, 200]) {
      const cable = size(a, m, 'bundled');
      expect(cable.ratedCurrentA).toBeGreaterThanOrEqual(a * 1.25);
      expect(cable.voltageDrop.voltageDropPct).toBeLessThanOrEqual(2);
    }
  });

  it('never rates a bigger group higher per cable', () => {
    for (const laying of ['tray', 'bundled'] as const) for (let n = 1; n < 40; n++) {
      expect(groupingFactor(n + 1, laying)).toBeLessThanOrEqual(groupingFactor(n, laying));
    }
  });

  it('ends on input that makes no sense', () => {
    expect(size(NaN).runs).toBe(500);
  });
});

describe('breaker', () => {
  it('never trips below the current, nor above what the cable carries', () => {
    for (let a = 5; a < 5000; a += 13) for (const laying of ['tray', 'bundled'] as const) {
      const { ratedCurrentA } = size(a, 20, laying);
      const { tripA, isEnough } = sizeAcBreaker(a, ratedCurrentA);
      expect(isEnough).toBe(true);
      expect(tripA).toBeGreaterThan(a);
      expect(tripA).toBeLessThanOrEqual(ratedCurrentA);
    }
  });

  it('says when no breaker is big enough', () => {
    expect(sizeAcBreaker(6000, 9000)).toMatchObject({ ratingA: 6300, isEnough: false });
  });
});

describe('cable for one inverter', () => {
  it('goes side by side when the largest size is not enough', () => {
    expect(sizeConductor(144, 180, 20, 400, 1, Math.sqrt(3))).toMatchObject({ runs: 1, sizeMm2: 95 });
    const big = sizeConductor(1443, 1804, 20, 400, 1, Math.sqrt(3));
    expect(big.runs).toBeGreaterThan(1);
    expect(big.ratedCurrentA).toBeGreaterThanOrEqual(1804);
  });
});

describe('parts list and checks', () => {
  const inverter = INVERTER_DATABASE.find(i => i.capacityKw === 100)!.id;

  it('lists every metre of the cables side by side, and agrees with the checks', () => {
    const store = design(inverter, 2, 672);
    const { cable, runM, maxLoadingPct } = getEngineeringStudy(store).lowVoltage!;
    expect(cable).toMatchObject({ runs: 2, sizeMm2: 95 });
    expect(maxLoadingPct).toBeLessThanOrEqual(100);
    expect(mainLine(store).description).toContain('2 × 95 mm²');
    expect(mainLine(store).quantity).toBeCloseTo(runM * 2, 0);
  });

  it('lists one main breaker that carries the current and protects the cable', () => {
    const store = design(inverter, 2, 672);
    const { breaker, cable } = getEngineeringStudy(store).lowVoltage!;
    expect(breaker).toEqual({ ratingA: 400, tripA: 400, isEnough: true }); // 304 A × 1.25 = 380 A
    expect(breaker.tripA).toBeLessThanOrEqual(cable.ratedCurrentA);
    const bom = generateUnifiedProjectBOM(store);
    expect(bom.filter(i => i.description.startsWith('Main AC Breaker'))).toMatchObject([{ quantity: 1 }]);
    expect(bom.find(i => i.description.includes('AC Distribution Box'))!.description).toContain('200A');
  });

  it('gives the wiring diagram the same cables and breakers as the list', () => {
    for (const store of [design(inverter, 2, 672), design(inverter, 1, 300)]) {
      const ac = getEngineeringStudy(store).ac!;
      const bom = generateUnifiedProjectBOM(store);
      const line = (text: string) => bom.find(i => i.description.includes(text));
      expect(line('Inverter to ACDB')!.description).toContain(` ${ac.tail.sizeMm2} mm²`);
      expect(line('ACDB to Grid')!.description).toContain(` ${ac.main.cable.sizeMm2} mm²`);
      expect(line('ACDB to Grid')!.quantity).toBeCloseTo(ac.main.lengthM * ac.main.cable.runs, 1);
      expect(line('AC Distribution Box')!.description).toContain(`${ac.boxes[inverter].type} ${ac.boxes[inverter].ratingA}A`);
      expect(line('RCCB')!.description).toContain(ac.boxes[inverter].rccb);
      expect(line('Main AC Breaker')?.description.includes(`${ac.mainBreaker?.ratingA}A`)).toBe(ac.inverterCount > 1 ? true : undefined);
      expect(!!ac.mainBreaker).toBe(ac.inverterCount > 1);
    }
  });

  it('leaves the main breaker in the box when there is one inverter', () => {
    const bom = generateUnifiedProjectBOM(design(inverter, 1, 300));
    expect(bom.some(i => i.description.startsWith('Main AC Breaker'))).toBe(false);
    expect(bom.find(i => i.description.includes('AC Distribution Box'))!.description).toContain('200A');
  });

  it('keeps one cable on a small system', () => {
    const store = design(INVERTER_DATABASE.find(i => i.capacityKw === 5)!.id, 1, 12);
    expect(mainLine(store).description).not.toContain('×');
  });

  it('gives a large ground system enough conduits', () => {
    const study = getEngineeringStudy(design(inverter, 10, 2500, 'ground_mount'));
    expect(study.lowVoltage!.cable.runs).toBeGreaterThan(6);
    expect(study.trench!.isConduitFillCompliant).toBe(true);
    expect(study.lowVoltage!.maxLoadingPct).toBeLessThanOrEqual(100);
  });
});
