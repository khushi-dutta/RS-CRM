import { describe, expect, it } from 'vitest';
import {
  MODULE_DATABASE,
  INVERTER_DATABASE,
  getEffectiveInverters,
  getInverterUnitCount,
  getTotalInverterCapacityKw,
} from '../designStore';
import type { DesignInverter, DesignSubArray } from '../types';

function makeSubArray(moduleCount: number): DesignSubArray {
  const moduleSpec = MODULE_DATABASE[0];
  return {
    id: 'sa1',
    roofId: 'roof1',
    moduleSpecId: moduleSpec.id,
    modules: Array.from({ length: moduleCount }, (_, index) => ({
      id: `m${index}`,
      subArrayId: 'sa1',
      x: index,
      y: 0,
      row: 0,
      col: index,
    })),
    tilt: 15,
    azimuth: 180,
    mountHeight: 0,
    rowSpacing: 1,
    rowSpacingMode: 'auto',
    orientation: 'portrait',
    tableRows: 1,
    tableCols: moduleCount,
    vSpacing: 0,
    hSpacing: 0,
    tableSpacing: 0,
    templateType: 'fixed',
    structureType: 'flush_roof',
  } as unknown as DesignSubArray;
}

describe('effective inverter helpers', () => {
  it('synthesizes inverter capacity when modules exist without explicit stringing', () => {
    const effective = getEffectiveInverters([], [makeSubArray(12)], { type: 'residential' });

    expect(effective.length).toBeGreaterThan(0);
    expect(getInverterUnitCount(effective)).toBeGreaterThan(0);
    expect(getTotalInverterCapacityKw(effective)).toBeGreaterThan(0);
  });

  it('counts inverter quantity when totaling units and AC capacity', () => {
    const inverterSpec = INVERTER_DATABASE.find(inv => inv.capacityKw === 5) || INVERTER_DATABASE[0];
    const subArray = makeSubArray(10);
    const inverter: DesignInverter = {
      id: 'inv1',
      inverterSpecId: inverterSpec.id,
      x: 0,
      y: 0,
      quantity: 3,
      strings: [{
        id: 'str1',
        inverterPlacementId: 'inv1',
        mpptIndex: 0,
        moduleIds: subArray.modules.map(module => module.id),
      }],
    };

    const effective = getEffectiveInverters([inverter], [subArray], { type: 'residential' });

    expect(getInverterUnitCount(effective)).toBe(3);
    expect(getTotalInverterCapacityKw(effective)).toBe(inverterSpec.capacityKw * 3);
  });
});
