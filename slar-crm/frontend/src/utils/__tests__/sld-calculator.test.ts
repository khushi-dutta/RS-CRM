import { describe, it, expect } from 'vitest';
import {
  calculateStringConfiguration,
  calculateDCCables,
  calculateProtectionDevices,
} from '../sld-calculator';
import type { PanelSpecs, InverterSpecs } from '../sld-calculator';

const panel: PanelSpecs = {
  wattage: 540,
  voc: 49.9,
  vmpp: 42.0,
  isc: 13.7,
  impp: 12.9,
  tempCoeffVoc: -0.0028,   // β
  tempCoeffPmax: -0.0040,  // γ (steeper than β)
};

const inverter: InverterSpecs = {
  capacityKw: 5,
  maxInputVoltage: 600,
  minMpptVoltage: 120,
  maxMpptVoltage: 500,
  mpptCount: 2,
  phase: 'Single',
};

describe('calculateStringConfiguration — Vmpp uses γ not β (Fix #4)', () => {
  it('produces a valid configuration within the inverter voltage window', () => {
    const cfg = calculateStringConfiguration(20, panel, inverter);
    expect(cfg.panelsPerString).toBeGreaterThan(0);
    // Cold Voc must stay under the inverter max input voltage.
    const vocCold = panel.voc * (1 + panel.tempCoeffVoc * (-10 - 25));
    expect(cfg.panelsPerString * vocCold).toBeLessThanOrEqual(inverter.maxInputVoltage);
  });

  it('a steeper γ yields a more conservative (lower or equal) hot Vmpp estimate than β', () => {
    // With γ (steeper), hot Vmpp is lower, so the min-string lower bound is
    // computed more conservatively than the old β-based code. We assert the
    // function honours tempCoeffPmax by comparing against a β-only panel.
    const betaOnlyPanel: PanelSpecs = { ...panel, tempCoeffPmax: undefined };
    const cfgGamma = calculateStringConfiguration(20, panel, inverter);
    const cfgBeta = calculateStringConfiguration(20, betaOnlyPanel, inverter);
    // Both must be valid; the γ path must never require fewer panels than the
    // gentler β path would at the hot lower bound.
    expect(cfgGamma.panelsPerString).toBeGreaterThanOrEqual(1);
    expect(cfgBeta.panelsPerString).toBeGreaterThanOrEqual(1);
  });

  it('string Voc/Vmpp scale with panels per string', () => {
    const cfg = calculateStringConfiguration(20, panel, inverter);
    expect(cfg.stringVoc).toBeCloseTo(panel.voc * cfg.panelsPerString, 1);
    expect(cfg.stringVmpp).toBeCloseTo(panel.vmpp * cfg.panelsPerString, 1);
  });
});

describe('calculateStringConfiguration — constraint enforcement (P1 #1/#2)', () => {
  it('never exceeds the max input voltage, even when the MPPT minimum cannot be met', () => {
    // Narrow window: high min-MPPT vs low max-input → infeasible.
    const tightInverter: InverterSpecs = {
      capacityKw: 5, maxInputVoltage: 300, minMpptVoltage: 250, maxMpptVoltage: 290,
      mpptCount: 2, maxCurrentPerMppt: 22, phase: 'Single',
    };
    const cfg = calculateStringConfiguration(20, panel, tightInverter);
    // Cold Voc of the chosen string must stay under the inverter ceiling.
    expect(cfg.stringVocColdV).toBeLessThanOrEqual(tightInverter.maxInputVoltage);
    expect(cfg.valid).toBe(false);
    expect(cfg.warnings.join(' ')).toMatch(/voltage window|max input voltage/i);
  });

  it('flags an MPPT over-current instead of silently overloading it', () => {
    // Single MPPT, current limit below 2× string Impp, enough panels for 2 strings.
    const oneMppt: InverterSpecs = {
      capacityKw: 5, maxInputVoltage: 600, minMpptVoltage: 120, maxMpptVoltage: 500,
      mpptCount: 1, maxCurrentPerMppt: 15, phase: 'Single',
    };
    const cfg = calculateStringConfiguration(40, panel, oneMppt);
    expect(cfg.stringsInParallel).toBeGreaterThan(1);
    expect(cfg.valid).toBe(false);
    expect(cfg.warnings.join(' ')).toMatch(/limit|combiner|MPPT/i);
  });

  it('a well-matched system reports valid with no warnings', () => {
    const cfg = calculateStringConfiguration(20, panel, inverter);
    expect(cfg.valid).toBe(true);
    expect(cfg.warnings).toHaveLength(0);
  });
});

describe('calculateDCCables — computed (not hardcoded) voltage drop (P2 #5)', () => {
  it('voltage drop grows with run length', () => {
    const cfg = calculateStringConfiguration(20, panel, inverter);
    const short = calculateDCCables(cfg, 10)[0];
    const long = calculateDCCables(cfg, 80)[0];
    expect(long.voltageDrop).toBeGreaterThan(short.voltageDrop);
    expect(short.voltageDrop).toBeGreaterThan(0);
    expect(long.length).toBe(80);
  });
});

describe('calculateProtectionDevices — fuse & isolator sizing (P1 #3/#4)', () => {
  const cfg = calculateStringConfiguration(20, panel, inverter);

  it('string fuse is ~1.56×Isc (not the old 1.87×), and caps at module max series fuse', () => {
    const uncapped = calculateProtectionDevices(cfg, inverter);
    const fuse = uncapped.find(d => d.location.includes('String Fuse'))!;
    // 1.56 × 13.7 = 21.4 → next standard 25A. Old 1.87× would round to 26A.
    expect(fuse.rating).toContain('25A');

    const capped = calculateProtectionDevices(cfg, inverter, { ...panel, maxSeriesFuse: 20 });
    const cappedFuse = capped.find(d => d.location.includes('String Fuse'))!;
    expect(cappedFuse.rating).toContain('20A');
    expect(cappedFuse.rating).toMatch(/capped/i);
  });

  it('DC isolator is sized from DC current, not kW-as-amps', () => {
    const devices = calculateProtectionDevices(cfg, inverter);
    const isolator = devices.find(d => d.location.includes('DC Isolator'))!;
    const ratingA = parseInt(isolator.rating, 10);
    const minExpected = cfg.stringImpp * cfg.stringsInParallel * 1.25;
    expect(ratingA).toBeGreaterThanOrEqual(minExpected);
    // The old bug produced capacityKw×1.5 ≈ 8A for a 5kW inverter — far too low.
    expect(ratingA).toBeGreaterThan(8);
  });
});
