import { describe, expect, it } from 'vitest';
import {
  calculate3PhaseVoltageDrop,
  calculateEarthFaultLoop,
  calculateShortCircuitFaultLevel,
} from '../ThreePhaseElectrical';

describe('ThreePhaseElectrical Engine', () => {
  describe('Three-Phase AC Voltage Drop', () => {
    it('calculates voltage drop and compliance for a 400V feeder', () => {
      const res = calculate3PhaseVoltageDrop({
        voltageLineToLineV: 400,
        currentA: 100,
        lengthM: 50,
        resistanceOhmsPerKm: 0.386, // 50mm2 Cu
        reactanceOhmsPerKm: 0.08,
        powerFactor: 0.95,
        maxAllowableVDPct: 2.0,
      });

      expect(res.voltageDropV).toBeGreaterThan(0);
      expect(res.voltageDropPct).toBeLessThan(2.0);
      expect(res.isCompliant).toBe(true);
      expect(res.maxLengthM).toBeGreaterThan(50);
    });
  });

  describe('Earth-Fault Loop Impedance', () => {
    it('verifies safe loop impedance and touch voltage', () => {
      const res = calculateEarthFaultLoop({
        voltageLineToNeutralV: 230,
        externalImpedanceZeOhms: 0.35,
        phaseResistanceR1Ohms: 0.10,
        peResistanceR2Ohms: 0.10,
        disconnectionCurrentIa: 300, // e.g., MCCB magnetic trip
      });

      expect(res.totalLoopImpedanceZsOhms).toBeCloseTo(0.55, 2);
      expect(res.prospectiveFaultCurrentIefA).toBeGreaterThan(300);
      expect(res.touchVoltageUtV).toBeLessThanOrEqual(50);
      expect(res.isCompliant).toBe(true);
    });
  });

  describe('Short-Circuit Study', () => {
    it('calculates prospective Isc and checks switchgear breaking capacity', () => {
      const res = calculateShortCircuitFaultLevel({
        voltageLineToLineV: 400,
        sourceMva: 1.0,
        transformerImpedancePct: 5.0,
        cableResistanceOhms: 0.005,
        cableReactanceOhms: 0.008,
        switchgearIcuKa: 36, // 36 kA breaker
      });

      expect(res.shortCircuitCurrentIscKa).toBeGreaterThan(10);
      expect(res.shortCircuitCurrentIscKa).toBeLessThan(36);
      expect(res.isSwitchgearCompliant).toBe(true);
      expect(res.safetyMarginPct).toBeGreaterThan(0);
    });
  });
});
