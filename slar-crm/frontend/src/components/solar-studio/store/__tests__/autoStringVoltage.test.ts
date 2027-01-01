import { beforeEach, describe, expect, it } from 'vitest';
import { dcSystemVoltage } from '../../../../utils/sld-calculator';
import { INVERTER_DATABASE, MODULE_DATABASE, useDesignStore } from '../designStore';

const spec = MODULE_DATABASE.find((m) => m.model.startsWith('TP540HG10W')) ?? MODULE_DATABASE[0];
const coldVoc = spec.voc * (1 + spec.tempCoeffVoc * -35);

describe.each(['overload', 'equal'] as const)('auto stringing (%s)', (method) => {
  beforeEach(() => useDesignStore.getState().startDesign());

  it('uses every panel and keeps cold strings within the rating of the DC parts', () => {
    useDesignStore.setState({
      projectConfig: { type: 'residential' } as any,
      subArrays: [{
        id: 'sa', roofId: 'r', moduleSpecId: spec.id, tilt: 0, azimuth: 180, orientation: 'portrait',
        modules: Array.from({ length: 48 }, (_, i) => ({ id: `m${i}`, subArrayId: 'sa', x: (i % 12) * 23, y: Math.floor(i / 12) * 46, row: Math.floor(i / 12), col: i % 12 })),
      } as any],
    });
    useDesignStore.getState().autoStringModules({ method, orientation: 'single', inverterId: 'auto' });
    const strings = useDesignStore.getState().inverters.flatMap((inv) =>
      inv.strings.map((s) => ({ size: s.moduleIds.length, max: INVERTER_DATABASE.find((i) => i.id === inv.inverterSpecId)!.maxInputVoltage })));
    expect(strings.reduce((sum, s) => sum + s.size, 0)).toBe(48);
    for (const s of strings) expect(s.size * coldVoc).toBeLessThanOrEqual(dcSystemVoltage(s.max));
  });
});
