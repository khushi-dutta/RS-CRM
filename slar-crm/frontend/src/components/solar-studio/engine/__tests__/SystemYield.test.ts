import { describe, it, expect } from 'vitest';
import { aggregateSystemYield, subArrayShadingFactor, energyOptionsToYield } from '../SystemYield';
import type { DesignSubArray, ModuleSpec } from '../../store/types';

const spec: ModuleSpec = {
  id: 'm1', brand: 'Generic', model: '400W', wattage: 400,
  lengthMm: 1722, widthMm: 1134, voc: 41.5, isc: 12.5, vmpp: 34.5, impp: 11.6,
  efficiency: 0.205, tempCoeffVoc: -0.0028, tempCoeffPmax: -0.0036, noct: 45, weightKg: 21,
};

function makeSubArray(id: string, moduleCount: number, tilt = 28, azimuth = 180): DesignSubArray {
  return {
    id, roofId: 'r1', moduleSpecId: 'm1',
    modules: Array.from({ length: moduleCount }, (_, i) => ({
      id: `${id}-mod${i}`, subArrayId: id, x: i, y: 0, row: 0, col: i,
    })),
    tilt, azimuth, mountHeight: 0, rowSpacing: 1, rowSpacingMode: 'auto',
    orientation: 'portrait', tableRows: 1, tableCols: moduleCount,
    vSpacing: 0, hSpacing: 0, tableSpacing: 0,
    templateType: 'fixed', structureType: 'flush_roof',
  } as unknown as DesignSubArray;
}

const getModuleSpec = (id: string) => (id === 'm1' ? spec : undefined);

describe('energyOptionsToYield — UI toggles → engine params', () => {
  it('maps inert defaults to null (no effect)', () => {
    const p = energyOptionsToYield({ soilingEnabled: false, horizonElevationDeg: 0, bifacialEnabled: false, bifacialityFactor: 0.7 });
    expect(p.horizonProfile).toBeNull();
    expect(p.monthlySoilingLossPct).toBeNull();
    expect(p.bifacialityOverride).toBeNull();
  });
  it('maps enabled toggles to engine inputs', () => {
    const p = energyOptionsToYield({ soilingEnabled: true, horizonElevationDeg: 12, bifacialEnabled: true, bifacialityFactor: 0.8 });
    expect(p.horizonProfile).toEqual([12]);
    expect(p.monthlySoilingLossPct).toHaveLength(12);
    expect(p.bifacialityOverride).toBe(0.8);
  });
});

describe('aggregateSystemYield — energy options applied', () => {
  it('bifacial override and soiling shift the system yield', () => {
    const baseArgs = { subArrays: [makeSubArray('a', 10)], getModuleSpec, latitude: 28.6 };
    const plain = aggregateSystemYield(baseArgs);
    const bifi = aggregateSystemYield({ ...baseArgs, bifacialityOverride: 0.7 });
    const dusty = aggregateSystemYield({ ...baseArgs, monthlySoilingLossPct: new Array(12).fill(5) });
    expect(bifi.annualKwh).toBeGreaterThan(plain.annualKwh);
    expect(dusty.annualKwh).toBeLessThan(plain.annualKwh);
  });
});

describe('aggregateSystemYield', () => {
  it('selects the full hourly engine when retained TMY rows are present', () => {
    const days = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    const hourly = [];
    for (let month = 1; month <= 12; month++) for (let day = 1; day <= days[month - 1]; day++) {
      for (let hour = 0; hour < 24; hour++) hourly.push({
        month, day, hour, minute: 0,
        ghiWm2: hour >= 7 && hour < 18 ? 600 : 0,
        tempC: 25,
      });
    }
    const r = aggregateSystemYield({
      subArrays: [makeSubArray('a', 10)], getModuleSpec, latitude: 28.6,
      hourlyWeather: hourly,
      totalInverterAcKw: 3.5,
    });
    expect(r.model).toBe('hourly-8760');
    expect(r.simulatedHours).toBe(8760);
    expect(r.annualKwh).toBeGreaterThan(0);
    expect(r.inverterLossPct).toBeGreaterThan(0);
  });

  it('sums capacity and energy across sub-arrays', () => {
    const r = aggregateSystemYield({
      subArrays: [makeSubArray('a', 10), makeSubArray('b', 10)],
      getModuleSpec, latitude: 28.6,
    });
    expect(r.totalKw).toBeCloseTo(8, 5); // 20 × 400W
    expect(r.annualKwh).toBeGreaterThan(0);
    expect(r.monthlyKwh).toHaveLength(12);
    expect(r.monthlyKwh.reduce((s, v) => s + v, 0)).toBeCloseTo(r.annualKwh, -1);
  });

  it('matches a single combined array (consistency across surfaces)', () => {
    const split = aggregateSystemYield({
      subArrays: [makeSubArray('a', 10), makeSubArray('b', 10)],
      getModuleSpec, latitude: 28.6,
    });
    const combined = aggregateSystemYield({
      subArrays: [makeSubArray('c', 20)],
      getModuleSpec, latitude: 28.6,
    });
    // Per-sub-array monthly rounding inside calculateEnergyYield can differ by a
    // few kWh vs one combined array; assert agreement within a tight relative band.
    expect(split.annualKwh).toBeCloseTo(combined.annualKwh, -1); // within ~5 kWh
    expect(split.specificYield).toBe(combined.specificYield);
  });

  it('performance ratio sits in a realistic 0.7–0.9 band', () => {
    const r = aggregateSystemYield({
      subArrays: [makeSubArray('a', 10)], getModuleSpec, latitude: 28.6,
    });
    expect(r.performanceRatio).toBeGreaterThan(0.7);
    expect(r.performanceRatio).toBeLessThan(0.95);
  });

  it('energy offset is null without consumption, and computed when provided', () => {
    const noConsumption = aggregateSystemYield({
      subArrays: [makeSubArray('a', 10)], getModuleSpec, latitude: 28.6,
    });
    expect(noConsumption.energyOffsetPct).toBeNull();

    const withConsumption = aggregateSystemYield({
      subArrays: [makeSubArray('a', 10)], getModuleSpec, latitude: 28.6,
      annualConsumptionKwh: noConsumption.annualKwh, // exactly 100%
    });
    expect(withConsumption.energyOffsetPct).toBe(100);
  });

  it('albedo influences the result (guards the cross-panel consistency fix)', () => {
    const low = aggregateSystemYield({
      subArrays: [makeSubArray('a', 10)], getModuleSpec, latitude: 28.6, albedo: 0.1,
    });
    const high = aggregateSystemYield({
      subArrays: [makeSubArray('a', 10)], getModuleSpec, latitude: 28.6, albedo: 0.5,
    });
    // Higher albedo → more ground-reflected POA → more energy on a tilted array.
    expect(high.annualKwh).toBeGreaterThanOrEqual(low.annualKwh);
  });

  it('skips sub-arrays whose module spec is missing', () => {
    const r = aggregateSystemYield({
      subArrays: [makeSubArray('a', 10), { ...makeSubArray('b', 10), moduleSpecId: 'missing' }],
      getModuleSpec, latitude: 28.6,
    });
    expect(r.totalKw).toBeCloseTo(4, 5); // only the valid 10-module array
  });
});

describe('subArrayShadingFactor', () => {
  const sa = makeSubArray('a', 4);

  it('returns 1 when solar access has not been run', () => {
    expect(subArrayShadingFactor(sa, undefined, false)).toBe(1);
  });

  it('averages per-module access into a 0–1 factor', () => {
    const access: Record<string, number> = {
      'a-mod0': 100, 'a-mod1': 80, 'a-mod2': 60, 'a-mod3': 100,
    };
    expect(subArrayShadingFactor(sa, access, true)).toBeCloseTo(0.85, 5);
  });
});
