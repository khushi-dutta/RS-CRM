// =============================================================================
// Integration tests: horizon-from-DEM, electrical shading mismatch and
// view-factor bifacial + lifecycle wired into the system yield pipeline.
// =============================================================================

import { describe, it, expect } from 'vitest';
import { aggregateSystemYield, subArrayElectricalShadingFactor, energyOptionsToYield } from '../SystemYield';
import { computeSiteHorizonProfile } from '../HorizonProfileEngine';
import { TerrainSurface } from '../TerrainSurface';
import type { DesignSubArray, ModuleSpec } from '../../store/types';

const SPEC: ModuleSpec = {
  id: 'm', brand: 'T', model: 'X', wattage: 550, lengthMm: 2278, widthMm: 1134,
  voc: 49.9, isc: 14, vmpp: 41.9, impp: 13.1, efficiency: 0.21,
  tempCoeffVoc: -0.0025, weightKg: 27.5, bifacialityFactor: 0.75,
};

function makeSA(n = 10): DesignSubArray {
  return {
    id: 'sa1', roofId: 'r1', moduleSpecId: 'm',
    modules: Array.from({ length: n }, (_, i) => ({ id: `mod${i}`, subArrayId: 'sa1', x: i * 30, y: 0, row: 0, col: i })),
    tilt: 20, azimuth: 180, mountHeight: 1.0, rowSpacing: 6, rowSpacingMode: 'manual',
    orientation: 'portrait', tableRows: 1, tableCols: n, vSpacing: 0.02, hSpacing: 0.02,
    tableSpacing: 0.5, templateType: 'ground_mount', structureType: 'default',
  };
}

const baseInput = {
  subArrays: [makeSA()],
  getModuleSpec: () => SPEC,
  latitude: 28.6,
};

describe('electrical shading mismatch wiring', () => {
  // One heavily shaded module among ten: linear average 94%, but electrically
  // the shaded module drags the string.
  const solarAccess: Record<string, number> = {};
  for (let i = 0; i < 10; i++) solarAccess[`mod${i}`] = i === 0 ? 40 : 100;

  it('electrical factor is never better than linear', () => {
    const sa = makeSA();
    const electrical = subArrayElectricalShadingFactor(sa, solarAccess, true);
    const linear = 0.94; // (40 + 9×100)/10 / 100
    expect(electrical).toBeLessThanOrEqual(linear + 1e-9);
    expect(electrical).toBeGreaterThan(0.3);
  });

  it('enabling electricalMismatch reduces the system yield under partial shade', () => {
    const linearRun = aggregateSystemYield({ ...baseInput, solarAccess, solarAccessRun: true });
    const elecRun = aggregateSystemYield({ ...baseInput, solarAccess, solarAccessRun: true, electricalMismatch: true });
    expect(elecRun.annualKwh).toBeLessThanOrEqual(linearRun.annualKwh);
    expect(elecRun.annualKwh).toBeGreaterThan(0);
  });

  it('no shading → mismatch model changes nothing', () => {
    const a = aggregateSystemYield({ ...baseInput });
    const b = aggregateSystemYield({ ...baseInput, electricalMismatch: true });
    expect(b.annualKwh).toBeCloseTo(a.annualKwh, 6);
  });
});

describe('view-factor bifacial wiring', () => {
  it('adds a geometric rear gain over a true monofacial baseline', () => {
    const monoSpec = { ...SPEC, bifacialityFactor: 0 };
    const mono = aggregateSystemYield({ ...baseInput, getModuleSpec: () => monoSpec, albedo: 0.25 });
    // View-factor run: bifacial module, geometric rear model replaces flat gain.
    const vf = aggregateSystemYield({ ...baseInput, albedo: 0.25, viewFactorBifacial: true });
    const flat = aggregateSystemYield({ ...baseInput, albedo: 0.25 }); // internal flat-gain model
    expect(vf.annualKwh).toBeGreaterThan(mono.annualKwh);      // rear gain > 0
    expect(vf.annualKwh / mono.annualKwh).toBeLessThan(1.3);   // physically sane
    expect(vf.annualKwh).not.toBeCloseTo(flat.annualKwh, 0);   // genuinely different model
  });

  it('monofacial modules (no bifaciality) get no view-factor gain', () => {
    const monoSpec = { ...SPEC, bifacialityFactor: 0 };
    const a = aggregateSystemYield({ ...baseInput, getModuleSpec: () => monoSpec });
    const b = aggregateSystemYield({ ...baseInput, getModuleSpec: () => monoSpec, viewFactorBifacial: true });
    expect(b.annualKwh).toBeCloseTo(a.annualKwh, 4);
  });

  it('energyOptionsToYield maps the new toggles', () => {
    const o = energyOptionsToYield({
      soilingEnabled: false, horizonElevationDeg: 0, bifacialEnabled: true,
      bifacialityFactor: 0.75, electricalMismatchEnabled: true, viewFactorBifacialEnabled: true,
    });
    expect(o.electricalMismatch).toBe(true);
    expect(o.viewFactorBifacial).toBe(true);
    // view-factor only active when bifacial itself is on
    const off = energyOptionsToYield({
      soilingEnabled: false, horizonElevationDeg: 0, bifacialEnabled: false,
      bifacialityFactor: 0.75, viewFactorBifacialEnabled: true,
    });
    expect(off.viewFactorBifacial).toBe(false);
  });
});

describe('lifecycle degradation on the yield result', () => {
  it('exposes yearly P50/P90 anchored on year-1 generation', () => {
    const r = aggregateSystemYield({ ...baseInput });
    expect(r.lifecycle.yearlyResults.length).toBeGreaterThanOrEqual(25);
    expect(r.lifecycle.yearlyResults[0].p50Yield).toBeLessThanOrEqual(r.annualKwh); // year-1 LID
    // Monotonic degradation
    const y = r.lifecycle.yearlyResults;
    expect(y[24].p50Yield).toBeLessThan(y[1].p50Yield);
    expect(r.lifecycle.totalP90LifetimeYield).toBeLessThan(r.lifecycle.totalP50LifetimeYield);
  });
});

describe('horizon-from-store wiring', () => {
  const PX = 25;
  const mods = Array.from({ length: 4 }, (_, i) => ({ id: `m${i}`, x: (10 + i) * PX, y: 10 * PX, row: 0, col: i }));

  it('returns null for a flat open site', () => {
    const store = { pxPerMeter: PX, demSurface: null, obstructions: [], subArrays: [{ modules: mods }] };
    expect(computeSiteHorizonProfile(store)).toBeNull();
  });

  it('a tall building to the east raises the eastern horizon', () => {
    const store = {
      pxPerMeter: PX, demSurface: null,
      obstructions: [{
        id: 'b1', height: 20,
        vertices: [
          { x: 30 * PX, y: 5 * PX }, { x: 40 * PX, y: 5 * PX },
          { x: 40 * PX, y: 15 * PX }, { x: 30 * PX, y: 15 * PX },
        ],
      }],
      subArrays: [{ modules: mods }],
    };
    const profile = computeSiteHorizonProfile(store);
    expect(profile).not.toBeNull();
    expect(Math.max(...profile!)).toBeGreaterThan(5); // 20m building ~20m away
  });

  it('a DEM ridge produces a non-null horizon profile', () => {
    const surface = new TerrainSurface([
      { x: 0, z: 0, elevation: 0 }, { x: 30, z: 0, elevation: 0 },
      { x: 0, z: 30, elevation: 0 }, { x: 30, z: 30, elevation: 0 },
      { x: 15, z: 28, elevation: 25 }, // steep hill north of the array
    ]);
    const store = { pxPerMeter: PX, demSurface: surface, obstructions: [], subArrays: [{ modules: mods }] };
    const profile = computeSiteHorizonProfile(store);
    expect(profile).not.toBeNull();
    expect(Math.max(...profile!)).toBeGreaterThan(3);
  });
});
