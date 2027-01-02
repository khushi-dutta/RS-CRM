import { message } from 'antd';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { dcSystemVoltage } from '../../../../utils/sld-calculator';
import { api } from '../../../../lib/api';
import { useAuthStore } from '../../../../store/authStore';
import { calculateProjectYield } from '../../engine/ProjectYield';
import { INVERTER_DATABASE, MODULE_DATABASE, getEffectiveInverters, getWiredSubArrays, summarizeDesign, shortestString, useDesignStore } from '../designStore';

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

/** Wires sub-arrays of these sizes, each facing its own way, and returns what came out. */
function wire(sizes: number[], method: 'overload' | 'equal', inverterId = 'auto', orientation: 'single' | 'mixed' = 'single', type = 'commercial') {
  useDesignStore.getState().startDesign();
  useDesignStore.setState({
    projectConfig: { type } as any,
    inverters: [],
    subArrays: sizes.map((size, k) => ({
      id: `sa${k}`, roofId: 'r', moduleSpecId: spec.id, tilt: 10, azimuth: 90 + k * 90, mountingConfig: { tilt: 10, azimuth: 90 + k * 90 }, orientation: 'portrait',
      modules: Array.from({ length: size }, (_, i) => ({ id: `s${k}m${i}`, subArrayId: `sa${k}`, x: i, y: k * 50, row: 0, col: i })),
    })) as any,
  });
  useDesignStore.getState().autoStringModules({ method, orientation, inverterId });
  const { inverters, subArrays, projectConfig } = useDesignStore.getState();
  const strings = inverters.flatMap(inv => inv.strings.map(s => ({
    size: s.moduleIds.length, min: shortestString(INVERTER_DATABASE.find(i => i.id === inv.inverterSpecId)!, spec),
  })));
  return { inverters, strings, wired: strings.reduce((sum, s) => sum + s.size, 0), effective: getEffectiveInverters(inverters, subArrays, projectConfig) };
}

describe.each(['overload', 'equal'] as const)('string lengths (%s)', (method) => {
  it('never makes a string too short for its inverter, at any size', () => {
    const warn = vi.spyOn(message, 'warning').mockReturnValue(undefined as any);
    for (const type of ['residential', 'commercial', 'utility']) {
      for (let size = 1; size <= 400; size += type === 'residential' ? 1 : 7) {
        const { strings, wired } = wire([size], method, 'auto', 'single', type);
        for (const s of strings) expect(s.size, `${type} ${size}`).toBeGreaterThanOrEqual(s.min);
        if (type === 'commercial' && size >= 40) expect(wired, `${type} ${size}`).toBe(size);
      }
    }
    warn.mockRestore();
  });

  it('leaves a few panels that face another way unwired, and says so', () => {
    const warn = vi.spyOn(message, 'warning').mockReturnValue(undefined as any);
    const { wired, inverters, effective } = wire([3, 200], method);
    expect(wired).toBe(200);
    expect(warn.mock.calls[0][0]).toContain('3 panels are not wired');
    expect(inverters.every(inv => inv.strings.length > 0)).toBe(true);
    expect(effective).toEqual(inverters); // the parts list keeps this wiring
    expect(wire([3, 200], method, 'auto', 'mixed').wired).toBe(203);
    warn.mockRestore();
  });

  it('changes nothing when no string is possible', () => {
    const warn = vi.spyOn(message, 'warning').mockReturnValue(undefined as any);
    const big = INVERTER_DATABASE.find(i => i.capacityKw === 100)!;
    expect(wire([5], method, big.id).inverters).toEqual([]);
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });
});

it('gives the stand-in wiring of an unwired design even strings', () => {
  const modules = Array.from({ length: 297 }, (_, i) => ({ id: `m${i}` }));
  const sizes = getEffectiveInverters([], [{ id: 'sa', moduleSpecId: spec.id, modules } as any], { type: 'commercial' })
    .flatMap(inv => inv.strings.map(s => s.moduleIds.length));
  expect(sizes.reduce((a, b) => a + b, 0)).toBe(297);
  expect(Math.max(...sizes) - Math.min(...sizes)).toBeLessThanOrEqual(1);
});

it('saves the yearly energy the studio shows, for the quote', async () => {
  const warn = vi.spyOn(message, 'warning').mockReturnValue(undefined as any);
  const post = vi.spyOn(api, 'post').mockResolvedValue({ data: { data: { project: { id: 'd1', name: 'D' } } } });
  const token = useAuthStore.getState().accessToken;
  useAuthStore.setState({ accessToken: 'test' } as any);
  wire([3, 200], 'overload');
  useDesignStore.setState({ locationData: { address: '', lat: 28.6, lng: 77.2, elevation: 0, imageUrl: '' } as any });
  const shown = calculateProjectYield(useDesignStore.getState())!.annualKwh;
  await useDesignStore.getState().saveDesign({ quiet: true });
  expect((post.mock.calls[0][1] as any).designData.summary).toMatchObject({ panelCount: 200, annualKwh: shown });
  useAuthStore.setState({ accessToken: token } as any);
  post.mockRestore();
  warn.mockRestore();
});

it('leaves unwired panels out of the energy and the quote', () => {
  const warn = vi.spyOn(message, 'warning').mockReturnValue(undefined as any);
  wire([3, 200], 'overload');
  const state = useDesignStore.getState();
  const wiredOnly = { ...state, subArrays: [state.subArrays[1]] };
  const energy = calculateProjectYield(state)!;
  expect(energy.totalKw).toBeCloseTo((200 * spec.wattage) / 1000);
  expect(energy.annualKwh).toBeCloseTo(calculateProjectYield(wiredOnly)!.annualKwh);
  expect(summarizeDesign(getWiredSubArrays(state.inverters, state.subArrays)).panelCount).toBe(200);

  // Before the wiring, or with it half done, every panel counts
  const half = state.inverters.map(inv => ({ ...inv, strings: inv.strings.slice(0, 2) }));
  for (const inverters of [[], half]) {
    expect(calculateProjectYield({ ...state, inverters })!.totalKw).toBeCloseTo((203 * spec.wattage) / 1000);
  }
  warn.mockRestore();
});
